"""
FastAPI Backend for the Curio Gift Shop (`/api/social/shop*`), Central Achievements Hub
(`/api/social/achievements`), and Interactive User Profiles (`/api/social/profile/{user_id}`).
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
import logging
import os
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
import httpx
from pydantic import BaseModel, Field

from achievements_engine import (
    ACHIEVEMENT_CATEGORIES,
    ACHIEVEMENTS_CATALOG,
    build_user_achievements_payload,
    collect_user_achievement_metrics,
    evaluate_and_unlock_achievements,
    schedule_achievement_check,
    schedule_counter_and_achievement_check,
)
from curio_catalog import (
    CURIO_BY_KEY,
    CURIO_COLOR_BY_KEY,
    CURIO_COLOR_VARIANTS,
    CURIO_TIERS,
    CURIOS_CATALOG,
)
from database import db
from group_announcer import (
    announce_curio_collector_splurge,
    announce_curio_gift,
    schedule_group_announcement,
)
from handlers.cxp import _get_member_tag_string, calculate_level
from themes_catalog import (
    APP_BACKGROUND_BY_KEY,
    APP_BACKGROUNDS_CATALOG,
    APP_THEME_BY_KEY,
    APP_THEMES_CATALOG,
)
from titles_catalog import TITLE_BY_KEY, TITLES_CATALOG
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

social_router = APIRouter(prefix="/api/social", tags=["social"])


class BuyCurioRequest(BaseModel):
    curio_key: str = Field(min_length=1, max_length=64)
    color_variant: str = Field(default="symm_lime", min_length=1, max_length=32)
    recipient_user_id: int | None = None
    gift_message: str | None = Field(default=None, max_length=160)


class RegiftCurioRequest(BaseModel):
    curio_instance_id: int
    recipient_user_id: int
    gift_message: str | None = Field(default=None, max_length=160)


class SelectAppThemeRequest(BaseModel):
    theme_key: str = Field(min_length=1, max_length=40)


class SelectAppBackgroundRequest(BaseModel):
    bg_key: str = Field(min_length=1, max_length=40)


class SelectTitleRequest(BaseModel):
    title_key: str | None = Field(default=None, max_length=40)


async def _sync_telegram_member_tag(
    user_id: int, tag_label: str
) -> tuple[bool, str | None]:
    """
    Sync a citizen's equipped Title (<= 16 chars) as their Member Tag in the main
    Telegram group via Bot API `setChatMemberTag` (with admin custom-title fallback).
    """
    bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    if not bot_token or user_id <= 0:
        return False, None

    cfg = await db.get_config()
    main_group_id = cfg.get("main_group_id") if cfg else None
    if not main_group_id:
        return False, "Group chat not configured yet."

    clean_tag = (tag_label or "").strip()[:16]
    base_url = f"https://api.telegram.org/bot{bot_token}"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                f"{base_url}/setChatMemberTag",
                json={
                    "chat_id": int(main_group_id),
                    "user_id": int(user_id),
                    "tag": clean_tag,
                },
            )
            data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
            if resp.status_code == 200 and data.get("ok"):
                return True, None

            first_err = str(data.get("description") or f"HTTP {resp.status_code}")

            # Fallback for promoted group administrators if setChatMemberTag rejects admin targets
            resp2 = await client.post(
                f"{base_url}/setChatAdministratorCustomTitle",
                json={
                    "chat_id": int(main_group_id),
                    "user_id": int(user_id),
                    "custom_title": clean_tag,
                },
            )
            data2 = resp2.json() if resp2.headers.get("content-type", "").startswith("application/json") else {}
            if resp2.status_code == 200 and data2.get("ok"):
                return True, None

            logger.info(
                "Telegram member tag sync skipped for user %s (%r): %s",
                user_id,
                clean_tag,
                first_err,
            )
            return False, first_err
    except Exception as exc:
        logger.warning("Failed syncing Telegram member tag for %s: %s", user_id, exc)
        return False, str(exc)


def _display_name_for(row: dict[str, Any] | None, fallback_id: int = 0) -> str:
    if not row:
        return f"User {fallback_id}"
    dn = (row.get("display_name") or "").strip()
    if dn:
        return dn
    un = (row.get("username") or "").strip().lstrip("@")
    if un:
        return f"@{un}"
    return f"User {row.get('user_id') or fallback_id}"


def _parse_json_str_list(val: Any) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str):
        try:
            parsed = json.loads(val)
            if isinstance(parsed, list):
                return [str(x).strip() for x in parsed if str(x).strip()]
        except Exception:
            pass
    return []


def _hydrate_owned_curio_row(row: dict[str, Any]) -> dict[str, Any]:
    ck = row["curio_key"]
    cat = CURIO_BY_KEY.get(ck) or CURIOS_CATALOG[0]
    cv_key = row.get("color_variant") or "symm_lime"
    col = CURIO_COLOR_BY_KEY.get(cv_key) or CURIO_COLOR_VARIANTS[0]

    gifter_id = row.get("gifted_by_user_id")
    gifter_name = None
    if gifter_id:
        g_dn = (row.get("gifter_display_name") or "").strip()
        g_un = (row.get("gifter_username") or "").strip().lstrip("@")
        gifter_name = g_dn or (f"@{g_un}" if g_un else f"User {gifter_id}")

    acq = row.get("acquired_at")
    g_at = row.get("gifted_at")
    return {
        "instance_id": int(row["id"]),
        "owner_user_id": int(row["owner_user_id"]),
        "curio_key": ck,
        "shape_id": int(cat["shape_id"]),
        "number": int(cat["number"]),
        "name": cat["name"],
        "icon": cat["icon"],
        "tier": cat["tier"],
        "tier_label": cat["tier_label"],
        "tier_order": int(cat["tier_order"]),
        "price_cxp": int(cat["price_cxp"]),
        "description": cat["description"],
        "color_variant": col["key"],
        "color_label": col["label"],
        "color_badge": col["badge"],
        "color_hex": col["hex"],
        "color_secondary": col["secondary"],
        "color_glow": col["glow"],
        "color_bg": col["bg_tint"],
        "purchased_by_user_id": int(row.get("purchased_by_user_id") or row["owner_user_id"]),
        "gifted_by_user_id": int(gifter_id) if gifter_id else None,
        "gifted_by_name": gifter_name,
        "gift_message": row.get("gift_message"),
        "acquired_at": acq.isoformat() if hasattr(acq, "isoformat") else str(acq or ""),
        "gifted_at": g_at.isoformat() if hasattr(g_at, "isoformat") else None,
    }


async def _fetch_member_directory(conn, caller_id: int) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT u.user_id, u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp,
               u.equipped_title
        FROM users u
        LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
        WHERE cl.channel_id IS NULL
          AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
          AND u.user_id > 0
          AND u.user_id NOT IN (777000, 136817688, 1087968824)
        ORDER BY COALESCE(u.cxp, 0) DESC
        LIMIT 150
        """
    )
    out: list[dict[str, Any]] = []
    for idx, r in enumerate(rows):
        cxp_v = int(r["cxp"] or 0)
        uid = int(r["user_id"])
        if cxp_v <= 0 and uid != caller_id:
            continue
        lvl = calculate_level(max(0, cxp_v))
        t_key = r["equipped_title"]
        t_obj = TITLE_BY_KEY.get(t_key) if t_key else None
        out.append(
            {
                "rank": idx + 1,
                "user_id": uid,
                "display_name": _display_name_for(dict(r), uid),
                "username": r["username"],
                "cxp": cxp_v,
                "level": lvl,
                "title": t_obj["label"] if t_obj else _get_member_tag_string(lvl),
                "custom_title": t_obj["label"] if t_obj else None,
            }
        )
    return out


async def _fetch_user_curios(conn, owner_user_id: int) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT uc.*,
               gu.display_name AS gifter_display_name,
               gu.username AS gifter_username
        FROM user_curios uc
        LEFT JOIN users gu ON gu.user_id = uc.gifted_by_user_id
        WHERE uc.owner_user_id = $1
        ORDER BY COALESCE(uc.gifted_at, uc.acquired_at) DESC, uc.id DESC
        """,
        owner_user_id,
    )
    return [_hydrate_owned_curio_row(dict(r)) for r in rows]


async def _fetch_recent_gifts(conn, limit: int = 20) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT uc.*,
               gu.display_name AS gifter_display_name,
               gu.username AS gifter_username,
               ou.display_name AS owner_display_name,
               ou.username AS owner_username
        FROM user_curios uc
        LEFT JOIN users gu ON gu.user_id = uc.gifted_by_user_id
        LEFT JOIN users ou ON ou.user_id = uc.owner_user_id
        WHERE uc.gifted_by_user_id IS NOT NULL
        ORDER BY COALESCE(uc.gifted_at, uc.acquired_at) DESC, uc.id DESC
        LIMIT $1
        """,
        limit,
    )
    out = []
    for r in rows:
        hyd = _hydrate_owned_curio_row(dict(r))
        o_dn = (r["owner_display_name"] or "").strip()
        o_un = (r["owner_username"] or "").strip().lstrip("@")
        hyd["recipient_name"] = o_dn or (f"@{o_un}" if o_un else f"User {r['owner_user_id']}")
        out.append(hyd)
    return out


# =====================================================================
# 1. CURIO GIFT SHOP ENDPOINTS
# =====================================================================


@social_router.get("/shop")
async def get_curio_gift_shop(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")

    async with db.pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO users (user_id, cxp, display_name, username)
            VALUES ($1, 0, $2, $3)
            ON CONFLICT (user_id) DO UPDATE
            SET display_name = COALESCE(NULLIF($2, ''), users.display_name),
                username = COALESCE(NULLIF($3, ''), users.username)
            """,
            uid,
            disp,
            uname,
        )
        u_row = await conn.fetchrow("SELECT cxp FROM users WHERE user_id = $1", uid)
        cxp_val = int((u_row["cxp"] or 0) if u_row else 0)
        my_curios = await _fetch_user_curios(conn, uid)
        members = await _fetch_member_directory(conn, uid)
        recent_gifts = await _fetch_recent_gifts(conn, limit=20)

    return {
        "ok": True,
        "cxp": cxp_val,
        "level": calculate_level(max(0, cxp_val)),
        "catalog": {
            "curios": CURIOS_CATALOG,
            "colors": CURIO_COLOR_VARIANTS,
            "tiers": sorted(CURIO_TIERS.values(), key=lambda t: t["order"]),
        },
        "my_curios": my_curios,
        "members": members,
        "recent_gifts": recent_gifts,
    }


@social_router.post("/shop/buy")
async def buy_curio_from_shop(
    payload: BuyCurioRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    curio = CURIO_BY_KEY.get(payload.curio_key)
    if not curio:
        raise HTTPException(status_code=400, detail="Unknown Curio item.")
    color = CURIO_COLOR_BY_KEY.get(payload.color_variant)
    if not color:
        raise HTTPException(status_code=400, detail="Unknown Color Variant.")
    if color.get("slot_only"):
        raise HTTPException(
            status_code=400,
            detail="That prismatic Curio variant cannot be bought — it only drops from Symm Slots!",
        )

    buyer_id = int(auth_user["user_id"])
    buyer_name = (auth_user.get("display_name") or f"User {buyer_id}").strip()
    buyer_uname = auth_user.get("username")

    is_gift = bool(payload.recipient_user_id and int(payload.recipient_user_id) != buyer_id)
    recipient_id = int(payload.recipient_user_id) if is_gift else buyer_id
    if is_gift and (recipient_id <= 0 or recipient_id in (777000, 136817688, 1087968824)):
        raise HTTPException(status_code=400, detail="Invalid gift recipient.")

    clean_note = (payload.gift_message or "").strip()[:160] or None
    cost = int(curio["price_cxp"])
    utc_date = datetime.now(timezone.utc).date()

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO users (user_id, cxp, display_name, username)
                VALUES ($1, 0, $2, $3)
                ON CONFLICT (user_id) DO UPDATE
                SET display_name = COALESCE(NULLIF($2, ''), users.display_name),
                    username = COALESCE(NULLIF($3, ''), users.username)
                """,
                buyer_id,
                buyer_name,
                buyer_uname,
            )
            if is_gift:
                rec_row = await conn.fetchrow(
                    "SELECT user_id, display_name, username FROM users WHERE user_id = $1",
                    recipient_id,
                )
                if not rec_row:
                    raise HTTPException(status_code=404, detail="Recipient user not found.")
                recipient_name = _display_name_for(dict(rec_row), recipient_id)
            else:
                recipient_name = buyer_name

            u_row = await conn.fetchrow(
                "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", buyer_id
            )
            cur_cxp = int((u_row["cxp"] or 0) if u_row else 0)
            if cur_cxp < cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Not enough CXP! {curio['name']} costs {cost:,} CXP (you have {cur_cxp:,} CXP).",
                )

            _, new_cxp = await db._adjust_cxp_in_tx(
                conn,
                buyer_id,
                -cost,
                utc_date,
                category="curio",
                sub_type="gift_buy" if is_gift else "self_buy",
                counterparty_id=recipient_id if is_gift else None,
                metadata={
                    "curio_key": curio["key"],
                    "curio_name": curio["name"],
                    "color_variant": color["key"],
                    "is_gift": is_gift,
                    "cost_cxp": cost,
                },
            )

            ins_row = await conn.fetchrow(
                """
                INSERT INTO user_curios (
                    owner_user_id, curio_key, color_variant,
                    purchased_by_user_id, gifted_by_user_id, gift_message,
                    cost_cxp, gifted_at
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                RETURNING *
                """,
                recipient_id,
                curio["key"],
                color["key"],
                buyer_id,
                buyer_id if is_gift else None,
                clean_note if is_gift else None,
                cost,
                datetime.now(timezone.utc) if is_gift else None,
            )
            ins_dict = dict(ins_row)
            if is_gift:
                ins_dict["gifter_display_name"] = buyer_name
                ins_dict["gifter_username"] = buyer_uname

        my_curios = await _fetch_user_curios(conn, buyer_id)
        recent_gifts = await _fetch_recent_gifts(conn, limit=20)

    hydrated = _hydrate_owned_curio_row(ins_dict)

    if is_gift:
        await db.log_mini_app_activity(
            domain="shop",
            user_id=buyer_id,
            actor_name=buyer_name,
            target_user_id=recipient_id,
            target_name=recipient_name,
            event_type="curio_gift",
            summary=(
                f"{buyer_name} gifted a {color['label']} {curio['name']} ({cost:,} CXP) "
                f"to {recipient_name}" + (f' with note: "{clean_note}"' if clean_note else "!")
            ),
            metadata={
                "curio_key": curio["key"],
                "color_variant": color["key"],
                "cost_cxp": cost,
                "gift_message": clean_note,
            },
            importance=5 if cost >= 10000 else 4,
        )
        schedule_group_announcement(
            announce_curio_gift(
                sender_id=buyer_id,
                sender_name=buyer_name,
                recipient_id=recipient_id,
                recipient_name=recipient_name,
                curio_name=curio["name"],
                curio_icon=curio["icon"],
                color_label=color["label"],
                tier_label=curio["tier_label"],
                cost_cxp=cost,
                gift_message=clean_note,
            )
        )
        schedule_counter_and_achievement_check(
            buyer_id, "curios_gifted_sent", delta=1, display_name=buyer_name
        )
        schedule_achievement_check(recipient_id, recipient_name)
    else:
        await db.log_mini_app_activity(
            domain="shop",
            user_id=buyer_id,
            actor_name=buyer_name,
            event_type="curio_buy",
            summary=f"{buyer_name} collected a {color['label']} {curio['name']} ({cost:,} CXP) for their Curio Cabinet!",
            metadata={"curio_key": curio["key"], "color_variant": color["key"], "cost_cxp": cost},
            importance=4 if cost >= 12500 else 2,
        )
        if cost >= 12500:
            schedule_group_announcement(
                announce_curio_collector_splurge(
                    buyer_id=buyer_id,
                    buyer_name=buyer_name,
                    curio_name=curio["name"],
                    curio_icon=curio["icon"],
                    color_label=color["label"],
                    tier_label=curio["tier_label"],
                    cost_cxp=cost,
                )
            )
        schedule_achievement_check(buyer_id, buyer_name)

    return {
        "ok": True,
        "is_gift": is_gift,
        "recipient_name": recipient_name,
        "new_cxp": new_cxp,
        "curio": hydrated,
        "my_curios": my_curios,
        "recent_gifts": recent_gifts,
    }


@social_router.post("/shop/regift")
async def regift_owned_curio(
    payload: RegiftCurioRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    sender_id = int(auth_user["user_id"])
    sender_name = (auth_user.get("display_name") or f"User {sender_id}").strip()
    sender_uname = auth_user.get("username")
    recipient_id = int(payload.recipient_user_id)

    if recipient_id == sender_id:
        raise HTTPException(status_code=400, detail="You already own this Curio!")
    if recipient_id <= 0 or recipient_id in (777000, 136817688, 1087968824):
        raise HTTPException(status_code=400, detail="Invalid recipient.")

    clean_note = (payload.gift_message or "").strip()[:160] or None

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            rec_row = await conn.fetchrow(
                "SELECT user_id, display_name, username FROM users WHERE user_id = $1",
                recipient_id,
            )
            if not rec_row:
                raise HTTPException(status_code=404, detail="Recipient user not found.")
            recipient_name = _display_name_for(dict(rec_row), recipient_id)

            c_row = await conn.fetchrow(
                """
                SELECT * FROM user_curios
                WHERE id = $1 AND owner_user_id = $2
                FOR UPDATE
                """,
                int(payload.curio_instance_id),
                sender_id,
            )
            if not c_row:
                raise HTTPException(status_code=404, detail="That Curio is no longer on your shelf.")

            updated = await conn.fetchrow(
                """
                UPDATE user_curios
                SET owner_user_id = $2,
                    gifted_by_user_id = $3,
                    gift_message = $4,
                    gifted_at = CURRENT_TIMESTAMP
                WHERE id = $1
                RETURNING *
                """,
                int(payload.curio_instance_id),
                recipient_id,
                sender_id,
                clean_note,
            )
            up_dict = dict(updated)
            up_dict["gifter_display_name"] = sender_name
            up_dict["gifter_username"] = sender_uname

        my_curios = await _fetch_user_curios(conn, sender_id)
        recent_gifts = await _fetch_recent_gifts(conn, limit=20)

    hydrated = _hydrate_owned_curio_row(up_dict)
    curio = CURIO_BY_KEY.get(hydrated["curio_key"]) or CURIOS_CATALOG[0]
    color = CURIO_COLOR_BY_KEY.get(hydrated["color_variant"]) or CURIO_COLOR_VARIANTS[0]

    await db.log_mini_app_activity(
        domain="shop",
        user_id=sender_id,
        actor_name=sender_name,
        target_user_id=recipient_id,
        target_name=recipient_name,
        event_type="curio_regift",
        summary=(
            f"{sender_name} gifted their {color['label']} {curio['name']} ({curio['price_cxp']:,} CXP value) "
            f"to {recipient_name}" + (f' with note: "{clean_note}"' if clean_note else "!")
        ),
        metadata={"curio_key": curio["key"], "color_variant": color["key"]},
        importance=4,
    )
    schedule_group_announcement(
        announce_curio_gift(
            sender_id=sender_id,
            sender_name=sender_name,
            recipient_id=recipient_id,
            recipient_name=recipient_name,
            curio_name=curio["name"],
            curio_icon=curio["icon"],
            color_label=color["label"],
            tier_label=curio["tier_label"],
            cost_cxp=int(curio["price_cxp"]),
            gift_message=clean_note,
        )
    )
    schedule_counter_and_achievement_check(
        sender_id, "curios_gifted_sent", delta=1, display_name=sender_name
    )
    schedule_achievement_check(recipient_id, recipient_name)

    return {
        "ok": True,
        "recipient_name": recipient_name,
        "curio": hydrated,
        "my_curios": my_curios,
        "recent_gifts": recent_gifts,
    }


# =====================================================================
# 2. CENTRAL ACHIEVEMENTS ENDPOINT
# =====================================================================


@social_router.get("/achievements")
async def get_achievements_hub(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    if db.pool:
        await db.update_user_display_name(uid, disp, uname)
    return await build_user_achievements_payload(uid, display_name=disp)


# =====================================================================
# 3. INTERACTIVE USER PROFILES ENDPOINT
# =====================================================================


@social_router.get("/profile/{target_user_id}")
async def get_user_profile(
    target_user_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    caller_id = int(auth_user["user_id"])
    caller_disp = (auth_user.get("display_name") or f"User {caller_id}").strip()
    await db.update_user_display_name(caller_id, caller_disp, auth_user.get("username"))

    uid = caller_id if target_user_id <= 0 else int(target_user_id)
    is_self = uid == caller_id

    # Evaluate unlocks (announcing only when viewing own profile)
    await evaluate_and_unlock_achievements(
        uid,
        display_name=caller_disp if is_self else None,
        announce=is_self,
    )

    async with db.pool.acquire() as conn:
        u_row = await conn.fetchrow("SELECT * FROM users WHERE user_id = $1", uid)
        if not u_row:
            raise HTTPException(status_code=404, detail="Member profile not found.")
        u_dict = dict(u_row)

        cxp_val = max(0, int(u_dict.get("cxp") or 0))
        level = calculate_level(cxp_val)
        title = _get_member_tag_string(level)

        rank_val = await conn.fetchval(
            """
            SELECT COUNT(*) + 1
            FROM users u
            LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
            WHERE cl.channel_id IS NULL
              AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
              AND u.user_id > 0
              AND COALESCE(u.cxp, 0) > $1
            """,
            int(u_dict.get("cxp") or 0),
        )

        # Parse saved timezone/location if set
        location_label = None
        timezone_name = None
        if u_dict.get("location"):
            try:
                loc_obj = json.loads(u_dict["location"])
                location_label = loc_obj.get("location_name")
                timezone_name = loc_obj.get("timezone")
            except Exception:
                location_label = str(u_dict["location"])

        # Full AI Citizen Dossier (`user_memory_profiles` + associated memory count)
        mem_prof = await conn.fetchrow(
            """
            SELECT canonical_name, username, known_aliases, bio_summary,
                   personality_and_style, interests, notable_facts, updated_at
            FROM user_memory_profiles
            WHERE user_id = $1
            """,
            uid,
        )
        bio_summary = ""
        personality_and_style = ""
        canonical_name = _display_name_for(u_dict, uid)
        known_aliases: list[str] = []
        interests: list[str] = []
        notable_facts: list[str] = []
        dossier_updated_at: str | None = None
        if mem_prof:
            canonical_name = (mem_prof["canonical_name"] or "").strip() or canonical_name
            bio_summary = (mem_prof["bio_summary"] or "").strip()
            personality_and_style = (mem_prof["personality_and_style"] or "").strip()
            known_aliases = _parse_json_str_list(mem_prof["known_aliases"])[:12]
            interests = _parse_json_str_list(mem_prof["interests"])[:24]
            notable_facts = _parse_json_str_list(mem_prof["notable_facts"])[:20]
            if mem_prof["updated_at"]:
                dossier_updated_at = mem_prof["updated_at"].isoformat()

        candidate_subject_names = {
            s.lower()
            for s in [
                (u_dict.get("display_name") or "").strip(),
                f"@{(u_dict.get('username') or '').strip().lstrip('@')}" if u_dict.get("username") else "",
                (u_dict.get("username") or "").strip().lstrip("@"),
                canonical_name,
                *known_aliases,
            ]
            if s and len(s) >= 2
        }
        if candidate_subject_names:
            user_memory_count = int(
                await conn.fetchval(
                    """
                    SELECT COUNT(*)::int
                    FROM memory_documents md
                    WHERE md.subject_user_id = $1
                       OR ((md.subject_user_id IS NULL OR md.subject_user_id <= 0)
                           AND LOWER(TRIM(md.subject_name)) = ANY($2::text[]))
                    """,
                    uid,
                    list(candidate_subject_names),
                )
                or 0
            )
        else:
            user_memory_count = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::int FROM memory_documents WHERE subject_user_id = $1",
                    uid,
                )
                or 0
            )

        metrics = await collect_user_achievement_metrics(conn, uid)

        # Detailed per-game rows
        tr_st = await conn.fetchrow("SELECT * FROM triad_user_stats WHERE user_id = $1", uid)
        tr_total_cards = await conn.fetchval(
            "SELECT COUNT(*) FROM triad_user_cards WHERE owner_user_id = $1", uid
        )
        sl_st = await conn.fetchrow("SELECT * FROM slots_user_state WHERE user_id = $1", uid)
        cl_st = await conn.fetchrow("SELECT * FROM clicker_user_state WHERE user_id = $1", uid)
        st_st = await conn.fetchrow("SELECT * FROM steal_user_state WHERE user_id = $1", uid)

        # Achievements unlocked & closest in-progress
        ach_rows = await conn.fetch(
            "SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = $1 ORDER BY unlocked_at DESC",
            uid,
        )
        unlocked_ts_map = {
            r["achievement_key"]: (r["unlocked_at"].isoformat() if r["unlocked_at"] else "")
            for r in ach_rows
        }

        tier_order = {"mythic": 5, "diamond": 4, "gold": 3, "silver": 2, "bronze": 1}
        unlocked_badges: list[dict[str, Any]] = []
        locked_progress: list[dict[str, Any]] = []
        all_achievement_items: list[dict[str, Any]] = []
        cat_stats: dict[str, dict[str, int]] = {
            c["key"]: {"unlocked": 0, "total": 0, "earned_cxp": 0, "possible_cxp": 0}
            for c in ACHIEVEMENT_CATEGORIES
        }
        earned_ach_cxp = 0
        possible_ach_cxp = 0

        for ach in ACHIEVEMENTS_CATALOG:
            ak = ach["key"]
            cur_v = int(metrics.get(ach["metric_key"], 0))
            tgt_v = int(ach["target"])
            rew_v = int(ach["reward_cxp"])
            is_un = ak in unlocked_ts_map
            possible_ach_cxp += rew_v

            cs = cat_stats[ach["category"]]
            cs["total"] += 1
            cs["possible_cxp"] += rew_v

            if is_un:
                earned_ach_cxp += rew_v
                cs["unlocked"] += 1
                cs["earned_cxp"] += rew_v
                unlocked_badges.append(
                    {
                        "key": ak,
                        "category": ach["category"],
                        "name": ach["name"],
                        "icon": ach["icon"],
                        "tier": ach["tier"],
                        "tier_rank": tier_order.get(ach["tier"], 1),
                        "reward_cxp": rew_v,
                        "desc": ach["desc"],
                        "unlocked_at": unlocked_ts_map[ak],
                    }
                )
                pct = 100
            else:
                pct = min(99, int((cur_v / max(1, tgt_v)) * 100))
                if cur_v > 0:
                    locked_progress.append(
                        {
                            "key": ak,
                            "category": ach["category"],
                            "name": ach["name"],
                            "icon": ach["icon"],
                            "tier": ach["tier"],
                            "current": cur_v,
                            "target": tgt_v,
                            "progress_pct": pct,
                            "reward_cxp": rew_v,
                            "desc": ach["desc"],
                        }
                    )

            all_achievement_items.append(
                {
                    "key": ak,
                    "category": ach["category"],
                    "name": ach["name"],
                    "icon": ach["icon"],
                    "tier": ach["tier"],
                    "target": tgt_v,
                    "current": max(tgt_v, cur_v) if is_un else cur_v,
                    "progress_pct": pct,
                    "reward_cxp": rew_v,
                    "desc": ach["desc"],
                    "unlocked": is_un,
                    "unlocked_at": unlocked_ts_map.get(ak),
                }
            )

        achievement_categories_out = [
            {
                "key": c["key"],
                "name": c["label"],
                "label": c["label"],
                "icon": c["icon"],
                **cat_stats[c["key"]],
            }
            for c in ACHIEVEMENT_CATEGORIES
        ]

        unlocked_badges.sort(
            key=lambda b: (b["tier_rank"], b["unlocked_at"]),
            reverse=True,
        )
        locked_progress.sort(key=lambda b: b["progress_pct"], reverse=True)

        # Curio Cabinet
        curios = await _fetch_user_curios(conn, uid)
        unique_curio_cnt = len({c["curio_key"] for c in curios})
        curio_total_val = sum(int(c["price_cxp"]) for c in curios)
        gifts_received_cnt = sum(1 for c in curios if c["gifted_by_user_id"] and c["gifted_by_user_id"] != uid)

        # Recent Activity Feed (Mini App Activity Log + CXP Highlights)
        act_rows = await conn.fetch(
            """
            SELECT id, domain, event_type, summary, created_at
            FROM mini_app_activity_log
            WHERE user_id = $1 OR target_user_id = $1
            ORDER BY created_at DESC, id DESC
            LIMIT 18
            """,
            uid,
        )
        activity_feed = [
            {
                "id": f"app_{r['id']}",
                "domain": r["domain"],
                "event_type": r["event_type"],
                "summary": r["summary"],
                "created_at": r["created_at"].isoformat() if r["created_at"] else "",
            }
            for r in act_rows
        ]

        if len(activity_feed) < 12:
            hist_rows = await conn.fetch(
                """
                SELECT id, delta_cxp, category, sub_type, created_at
                FROM cxp_history
                WHERE user_id = $1 AND ABS(delta_cxp) >= 50
                ORDER BY created_at DESC, id DESC
                LIMIT 12
                """,
                uid,
            )
            disp_u = _display_name_for(u_dict, uid)
            for hr in hist_rows:
                d = int(hr["delta_cxp"] or 0)
                sign = "+" if d > 0 else ""
                cat_l = (hr["category"] or "cxp").replace("_", " ").title()
                sub_l = f" ({hr['sub_type'].replace('_', ' ')})" if hr["sub_type"] else ""
                activity_feed.append(
                    {
                        "id": f"cxp_{hr['id']}",
                        "domain": hr["category"] or "cxp",
                        "event_type": hr["sub_type"] or "ledger",
                        "summary": f"{disp_u}: {sign}{d:,} CXP via {cat_l}{sub_l}",
                        "created_at": hr["created_at"].isoformat() if hr["created_at"] else "",
                    }
                )
            activity_feed.sort(key=lambda x: x["created_at"], reverse=True)
            activity_feed = activity_feed[:20]

        members = await _fetch_member_directory(conn, caller_id)

    equipped_theme_key = u_dict.get("equipped_app_theme") or "cyber_nexus"
    equipped_theme_obj = APP_THEME_BY_KEY.get(equipped_theme_key) or APP_THEMES_CATALOG[0]
    equipped_bg_key = u_dict.get("equipped_app_bg") or "cyber_skyline"
    equipped_bg_obj = APP_BACKGROUND_BY_KEY.get(equipped_bg_key) or APP_BACKGROUNDS_CATALOG[0]
    equipped_title_key = u_dict.get("equipped_title") or None
    equipped_title_obj = TITLE_BY_KEY.get(equipped_title_key) if equipped_title_key else None

    return {
        "ok": True,
        "is_self": is_self,
        "profile": {
            "user_id": uid,
            "display_name": _display_name_for(u_dict, uid),
            "username": u_dict.get("username"),
            "is_admin": bool(u_dict.get("is_admin", False)),
            "cxp": int(u_dict.get("cxp") or 0),
            "peak_cxp": int(metrics.get("peak_or_cur_cxp") or cxp_val),
            "level": level,
            "title": equipped_title_obj["label"] if equipped_title_obj else (title or "Budding Symmetry"),
            "equipped_title": equipped_title_obj["key"] if equipped_title_obj else None,
            "equipped_title_label": equipped_title_obj["label"] if equipped_title_obj else None,
            "level_title": title or "Budding Symmetry",
            "rank": int(rank_val or 1),
            "location": location_label,
            "timezone": timezone_name,
            "bio_summary": bio_summary,
            "interests": interests[:8],
            "equipped_app_theme": equipped_theme_obj["key"],
            "equipped_app_theme_name": equipped_theme_obj["name"],
            "equipped_app_bg": equipped_bg_obj["key"],
            "equipped_app_bg_name": equipped_bg_obj["name"],
        },
        "dossier": {
            "has_dossier": bool(
                bio_summary
                or personality_and_style
                or interests
                or notable_facts
                or known_aliases
            ),
            "canonical_name": canonical_name,
            "known_aliases": known_aliases,
            "bio_summary": bio_summary,
            "personality_and_style": personality_and_style,
            "interests": interests,
            "notable_facts": notable_facts,
            "memory_count": user_memory_count,
            "updated_at": dossier_updated_at,
        },
        "stats": {
            "chat": {
                "messages_sent": metrics.get("chat_messages", 0),
                "pos_reactions_received": metrics.get("pos_reactions_recv", 0),
                "pos_reactions_given": metrics.get("pos_reactions_given", 0),
                "give_sent_count": metrics.get("give_sent_count", 0),
                "give_sent_cxp": metrics.get("give_sent_cxp", 0),
                "ai_asks": metrics.get("ai_asks", 0),
                "ai_images_generated": metrics.get("ai_images_generated", 0),
                "translations": metrics.get("cmd_translate", 0),
            },
            "triad": {
                "initialized": bool(tr_st and tr_st.get("starter_claimed")),
                "pvp_wins": int((tr_st["pvp_wins"] or 0) if tr_st else 0),
                "pvp_losses": int((tr_st["pvp_losses"] or 0) if tr_st else 0),
                "pvp_draws": int((tr_st["pvp_draws"] or 0) if tr_st else 0),
                "story_wins": int((tr_st.get("story_wins") or 0) if tr_st else 0),
                "story_chapters_cleared": metrics.get("triad_story_chapters_cleared", 0),
                "story_stages_cleared": metrics.get("triad_story_stages_cleared", 0),
                "practice_wins": int((tr_st["practice_wins"] or 0) if tr_st else 0),
                "cards_stolen": int((tr_st["cards_stolen"] or 0) if tr_st else 0),
                "cards_lost": int((tr_st["cards_lost"] or 0) if tr_st else 0),
                "unique_cards": metrics.get("triad_unique_cards", 0),
                "total_cards": int(tr_total_cards or 0),
                "catalog_total": 256,
                "packs_opened": int((tr_st["packs_opened"] or 0) if tr_st else 0),
                "cards_fused": int((tr_st.get("cards_fused") or 0) if tr_st else 0),
                "equipped_board_skin": (tr_st.get("equipped_board_skin") if tr_st else "obsidian_nexus"),
                "equipped_deck_color": (tr_st.get("equipped_deck_color") if tr_st else "cyber_cyan"),
            },
            "slots": {
                "total_pulls": int((sl_st["total_pulls"] or 0) if sl_st else 0),
                "total_spins_spent": int((sl_st["total_spins_spent"] or 0) if sl_st else 0),
                "total_wins": int((sl_st["total_wins"] or 0) if sl_st else 0),
                "total_jackpots": int((sl_st["total_jackpots"] or 0) if sl_st else 0),
                "total_raids": int((sl_st["total_raids"] or 0) if sl_st else 0),
                "biggest_win_cxp": int((sl_st["biggest_win_cxp"] or 0) if sl_st else 0),
                "biggest_bet_cxp": int((sl_st.get("biggest_bet_cxp") or 0) if sl_st else 0),
                "total_won_cxp": int((sl_st["total_won_cxp"] or 0) if sl_st else 0),
                "equipped_skin": (sl_st["equipped_skin"] if sl_st else "vegas_gold"),
            },
            "clicker": {
                "total_taps": int((cl_st["total_taps"] or 0) if cl_st else 0),
                "total_crits": int((cl_st["total_crits"] or 0) if cl_st else 0),
                "total_orbs": int((cl_st["total_orbs"] or 0) if cl_st else 0),
                "total_earned_cxp": int(
                    ((cl_st["total_tap_cxp"] or 0) + (cl_st["total_bank_cxp"] or 0))
                    if cl_st
                    else 0
                ),
                "equipped_colorway": (cl_st["equipped_colorway"] if cl_st else "classic_red"),
            },
            "steal": {
                "steals_succeeded": int((st_st["steals_succeeded"] or 0) if st_st else 0),
                "steals_failed": int((st_st["steals_failed"] or 0) if st_st else 0),
                "targeted_steals": int((st_st["targeted_steals"] or 0) if st_st else 0),
                "total_stolen_cxp": int((st_st["total_stolen_cxp"] or 0) if st_st else 0),
                "shields_triggered": int((st_st["shields_triggered"] or 0) if st_st else 0),
                "half_shields_triggered": int((st_st["half_shields_triggered"] or 0) if st_st else 0),
                "traps_triggered": int((st_st["traps_triggered"] or 0) if st_st else 0),
                "trap_reversed_cxp": int((st_st["trap_reversed_cxp"] or 0) if st_st else 0),
                "min_steal": 25 + 5 * min(5, int((st_st["min_steal_level"] or 0) if st_st else 0)),
                "max_steal": 100 + 10 * min(10, int((st_st["max_steal_level"] or 0) if st_st else 0)),
                "cooldown_minutes": 60 - 5 * min(6, int((st_st["cooldown_level"] or 0) if st_st else 0)),
            },
            "trivia": {
                "questions_hosted": metrics.get("trivia_hosted", 0),
                "questions_won": metrics.get("trivia_won", 0),
                "max_prize_won": metrics.get("trivia_max_prize_won", 0),
                "fees_collected": metrics.get("trivia_fees_collected", 0),
            },
        },
        "achievements": {
            "unlocked_count": len(unlocked_badges),
            "total_count": len(ACHIEVEMENTS_CATALOG),
            "completion_pct": round((len(unlocked_badges) / max(1, len(ACHIEVEMENTS_CATALOG))) * 100, 1),
            "bonus_cxp_earned": earned_ach_cxp,
            "possible_cxp": possible_ach_cxp,
            "categories": achievement_categories_out,
            "items": all_achievement_items,
            "unlocked": unlocked_badges,
            "in_progress": locked_progress[:6],
        },
        "curios": {
            "total_owned": len(curios),
            "unique_owned": unique_curio_cnt,
            "catalog_total": len(CURIOS_CATALOG),
            "total_value_cxp": curio_total_val,
            "gifts_sent_count": metrics.get("curios_gifted_sent", 0),
            "gifts_received_count": gifts_received_cnt,
            "items": curios,
        },
        "recent_activity": activity_feed,
        "members": members,
    }


# =====================================================================
# 4. MINI APP PURCHASABLE THEMES / COLORWAYS (12 THEMES)
# =====================================================================


@social_router.get("/themes")
async def get_app_themes(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")
    uid = int(auth_user["user_id"])
    st = await db.get_user_app_themes(uid)
    return {
        "ok": True,
        "cxp": st["cxp"],
        "equipped_app_theme": st["equipped_app_theme"],
        "unlocked_app_themes": st["unlocked_app_themes"],
        "themes": APP_THEMES_CATALOG,
    }


@social_router.post("/themes/select")
async def select_or_purchase_app_theme(
    req: SelectAppThemeRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    theme = APP_THEME_BY_KEY.get(req.theme_key)
    if not theme:
        raise HTTPException(status_code=404, detail="Unknown app theme.")

    cost = int(theme["cost_cxp"] or 0)
    res = await db.select_user_app_theme(uid, theme["key"], cost_cxp=cost)
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            cur = int(res.get("current_cxp") or 0)
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP! {theme['name']} costs {cost:,} CXP (you have {cur:,} CXP).",
            )
        raise HTTPException(status_code=500, detail="Could not update app theme.")

    if res.get("purchased"):
        await db.log_mini_app_activity(
            domain="themes",
            user_id=uid,
            actor_name=disp,
            event_type="app_theme_unlock",
            summary=f"{disp} unlocked the {theme['name']} Mini App theme ({cost:,} CXP)!",
            metadata={"theme_key": theme["key"], "theme_name": theme["name"], "cost_cxp": cost},
            importance=4 if cost >= 10000 else 3,
        )
        schedule_achievement_check(uid, disp)

    return {
        "ok": True,
        "purchased": bool(res.get("purchased")),
        "cost_cxp": int(res.get("cost_cxp") or 0),
        "new_cxp": int(res["new_cxp"]),
        "equipped_app_theme": res["equipped_app_theme"],
        "unlocked_app_themes": res["unlocked_app_themes"],
        "themes": APP_THEMES_CATALOG,
    }


# =====================================================================
# 5. CITIZEN DIRECTORY & 128 HUMOROUS TITLES (TELEGRAM MEMBER TAG SYNC)
# =====================================================================


@social_router.get("/citizens")
async def get_citizens_directory(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")
    caller_id = int(auth_user["user_id"])
    caller_disp = (auth_user.get("display_name") or f"User {caller_id}").strip()
    await db.update_user_display_name(caller_id, caller_disp, auth_user.get("username"))
    async with db.pool.acquire() as conn:
        members = await _fetch_member_directory(conn, caller_id)
    return {
        "ok": True,
        "my_user_id": caller_id,
        "members": members,
    }


@social_router.get("/titles")
async def get_citizen_titles(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")
    uid = int(auth_user["user_id"])
    st = await db.get_user_titles(uid)
    eq_key = st["equipped_title"]
    eq_obj = TITLE_BY_KEY.get(eq_key) if eq_key else None
    return {
        "ok": True,
        "cxp": st["cxp"],
        "equipped_title": eq_obj["key"] if eq_obj else None,
        "equipped_title_label": eq_obj["label"] if eq_obj else None,
        "unlocked_titles": st["unlocked_titles"],
        "titles": TITLES_CATALOG,
    }


@social_router.post("/titles/select")
async def select_or_purchase_citizen_title(
    req: SelectTitleRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    clean_key = (req.title_key or "").strip() or None
    title_obj = None
    cost = 0
    if clean_key is not None:
        title_obj = TITLE_BY_KEY.get(clean_key)
        if not title_obj:
            raise HTTPException(status_code=404, detail="Unknown citizen title.")
        cost = int(title_obj["cost_cxp"] or 0)

    res = await db.select_user_title(uid, clean_key, cost_cxp=cost)
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            cur = int(res.get("current_cxp") or 0)
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP! {title_obj['label']} costs {cost:,} CXP (you have {cur:,} CXP).",
            )
        raise HTTPException(status_code=500, detail="Could not update citizen title.")

    tag_label = title_obj["label"] if title_obj else ""
    tg_synced, tg_note = await _sync_telegram_member_tag(uid, tag_label)

    if res.get("purchased") and title_obj:
        await db.log_mini_app_activity(
            domain="titles",
            user_id=uid,
            actor_name=disp,
            event_type="title_unlock",
            summary=f"{disp} unlocked the title \"{title_obj['label']}\" ({cost:,} CXP)!",
            metadata={"title_key": title_obj["key"], "title_label": title_obj["label"], "cost_cxp": cost},
            importance=3 if cost >= 10000 else 2,
        )

    return {
        "ok": True,
        "purchased": bool(res.get("purchased")),
        "cost_cxp": int(res.get("cost_cxp") or 0),
        "new_cxp": int(res["new_cxp"]),
        "equipped_title": res["equipped_title"],
        "equipped_title_label": tag_label or None,
        "unlocked_titles": res["unlocked_titles"],
        "telegram_tag_synced": tg_synced,
        "telegram_tag_note": tg_note,
        "titles": TITLES_CATALOG,
    }


# =========================================================================
# 5B. ANIMATED APP & PROFILE BACKGROUNDS (8 BACKGROUNDS)
# =========================================================================


@social_router.get("/backgrounds")
async def get_app_backgrounds(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    st = await db.get_user_app_backgrounds(uid)
    return {
        "ok": True,
        "cxp": st["cxp"],
        "equipped_app_bg": st["equipped_app_bg"],
        "unlocked_app_bgs": st["unlocked_app_bgs"],
        "backgrounds": APP_BACKGROUNDS_CATALOG,
    }


@social_router.post("/backgrounds/select")
async def select_app_background(
    body: SelectAppBackgroundRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    disp = auth_user.get("display_name") or auth_user.get("username") or f"User {uid}"
    bg = APP_BACKGROUND_BY_KEY.get(body.bg_key)
    if not bg:
        raise HTTPException(status_code=400, detail="Unknown background key.")

    res = await db.select_user_app_background(
        user_id=uid,
        bg_key=bg["key"],
        cost_cxp=int(bg["cost_cxp"]),
    )
    if not res.get("ok"):
        reason = res.get("reason")
        if reason == "insufficient_cxp":
            raise HTTPException(
                status_code=400,
                detail=f"You need {int(res.get('needed') or bg['cost_cxp']):,} CXP to unlock {bg['name']}.",
            )
        raise HTTPException(status_code=500, detail="Could not select background.")

    if res.get("purchased"):
        await db.log_mini_app_activity(
            domain="themes",
            user_id=uid,
            actor_name=disp,
            event_type="bg_unlock",
            summary=f"{disp} unlocked the {bg['name']} animated background ({int(bg['cost_cxp']):,} CXP)!",
            metadata={"bg_key": bg["key"], "bg_name": bg["name"], "cost_cxp": int(bg["cost_cxp"])},
            importance=3 if int(bg["cost_cxp"]) >= 6500 else 2,
        )

    return {
        "ok": True,
        "purchased": bool(res.get("purchased")),
        "cost_cxp": int(res.get("cost_cxp") or 0),
        "new_cxp": int(res["new_cxp"]),
        "equipped_app_bg": res["equipped_app_bg"],
        "unlocked_app_bgs": res["unlocked_app_bgs"],
        "backgrounds": APP_BACKGROUNDS_CATALOG,
    }


# =========================================================================
# 6. CACHED TELEGRAM PROFILE AVATAR PROXY
# =========================================================================

# Cache: user_id -> (expires_monotonic, image_bytes_or_none, content_type)
_AVATAR_CACHE: dict[int, tuple[float, bytes | None, str]] = {}
_AVATAR_TTL_FOUND = 6 * 3600.0
_AVATAR_TTL_MISSING = 30 * 60.0


@social_router.get("/avatar/{target_user_id}")
async def get_telegram_user_avatar(target_user_id: int):
    """
    Proxy & cache a citizen's Telegram profile photo via Bot API `getUserProfilePhotos` + `getFile`.
    Never exposes TELEGRAM_BOT_TOKEN to the client. Returns 404 if the user has no public photo.
    """
    if target_user_id <= 0:
        raise HTTPException(status_code=404, detail="No avatar.")

    now = time.monotonic()
    cached = _AVATAR_CACHE.get(target_user_id)
    if cached and cached[0] > now:
        img_bytes, ctype = cached[1], cached[2]
        if not img_bytes:
            raise HTTPException(status_code=404, detail="No avatar.")
        return Response(
            content=img_bytes,
            media_type=ctype,
            headers={"Cache-Control": "public, max-age=21600"},
        )

    bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    if not bot_token:
        raise HTTPException(status_code=404, detail="Bot token unavailable.")

    base_url = f"https://api.telegram.org/bot{bot_token}"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r1 = await client.get(
                f"{base_url}/getUserProfilePhotos",
                params={"user_id": int(target_user_id), "limit": 1},
            )
            d1 = r1.json() if r1.status_code == 200 else {}
            photos = (d1.get("result") or {}).get("photos") or []
            if not photos or not photos[0]:
                _AVATAR_CACHE[target_user_id] = (now + _AVATAR_TTL_MISSING, None, "image/jpeg")
                raise HTTPException(status_code=404, detail="No public profile photo.")

            # Pick a crisp medium size (around 160-320px) for fast loading
            sizes = photos[0]
            chosen = sizes[min(1, len(sizes) - 1)]
            file_id = chosen.get("file_id")
            if not file_id:
                _AVATAR_CACHE[target_user_id] = (now + _AVATAR_TTL_MISSING, None, "image/jpeg")
                raise HTTPException(status_code=404, detail="No file_id.")

            r2 = await client.get(f"{base_url}/getFile", params={"file_id": file_id})
            d2 = r2.json() if r2.status_code == 200 else {}
            file_path = (d2.get("result") or {}).get("file_path")
            if not file_path:
                _AVATAR_CACHE[target_user_id] = (now + _AVATAR_TTL_MISSING, None, "image/jpeg")
                raise HTTPException(status_code=404, detail="No file_path.")

            r3 = await client.get(f"https://api.telegram.org/file/bot{bot_token}/{file_path}")
            if r3.status_code != 200 or not r3.content:
                _AVATAR_CACHE[target_user_id] = (now + _AVATAR_TTL_MISSING, None, "image/jpeg")
                raise HTTPException(status_code=404, detail="Could not download avatar.")

            ctype = "image/webp" if file_path.lower().endswith(".webp") else "image/jpeg"
            # Keep memory bounded if cache grows very large
            if len(_AVATAR_CACHE) > 600:
                _AVATAR_CACHE.clear()
            _AVATAR_CACHE[target_user_id] = (now + _AVATAR_TTL_FOUND, r3.content, ctype)
            return Response(
                content=r3.content,
                media_type=ctype,
                headers={"Cache-Control": "public, max-age=21600"},
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.debug("Avatar fetch failed for user %s: %s", target_user_id, exc)
        _AVATAR_CACHE[target_user_id] = (now + 300.0, None, "image/jpeg")
        raise HTTPException(status_code=404, detail="Avatar unavailable.")
