"""
FastAPI Backend for the Stealing & Vault Defenses Menu (`/api/steal/*`) in the symm.city Mini App.

Features:
  - Permanent Upgrades:
      * Max Steal Ceiling: +10 CXP per level from 100 -> 200 CXP (10 levels)
      * Min Steal Floor:   +5 CXP per level from 25 -> 50 CXP (5 levels)
      * Cooldown Reduction: -5m per level from 60m -> 30m (6 levels)
  - Defensive Consumables:
      * Single-Use Aegis Shield (blocks 100% of 1 incoming heist; replaces random shields)
      * Single-Use Reversal Trap (reverses 1 incoming heist so target takes CXP from the thief!)
      * Multi-Use Timed 50% Dampener Shield (protects 50% of all steals for 6h / 24h / 72h)
  - Execute Heists directly from Mini App:
      * Random Heist (0 CXP fee)
      * Targeted Heist (50 CXP fee to target a specific member)
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from database import db
from group_announcer import (
    announce_miniapp_steal_event,
    schedule_group_announcement,
)
from handlers.cxp import calculate_level
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

steal_router = APIRouter(prefix="/api/steal", tags=["steal"])

TARGET_STEAL_FEE_CXP = 125
MAX_CONSUMABLE_STACK = 25

STEAL_UPGRADE_TRACKS: dict[str, dict[str, Any]] = {
    "max_steal": {
        "key": "max_steal",
        "name": "Max Heist Ceiling",
        "icon": "💰",
        "col": "max_steal_level",
        "max_level": 10,
        "base_value": 350,
        "step_value": 50,
        "unit": "CXP max",
        "description": "Permanently raises your maximum steal roll by +50 CXP per level (up to 850 CXP).",
        "costs": [250, 400, 600, 900, 1250, 1700, 2200, 2850, 3600, 4500],
    },
    "min_steal": {
        "key": "min_steal",
        "name": "Guaranteed Floor",
        "icon": "📈",
        "col": "min_steal_level",
        "max_level": 5,
        "base_value": 100,
        "step_value": 30,
        "unit": "CXP min",
        "description": "Permanently raises your minimum steal roll by +30 CXP per level (up to 250 CXP).",
        "costs": [350, 650, 1050, 1600, 2400],
    },
    "cooldown": {
        "key": "cooldown",
        "name": "Getaway Cooldown",
        "icon": "⚡",
        "col": "cooldown_level",
        "max_level": 6,
        "base_value": 60,
        "step_value": -5,
        "unit": "min cooldown",
        "description": "Permanently reduces your wait time between steals by 5 minutes per level (down to 30m).",
        "costs": [400, 750, 1200, 1850, 2750, 4000],
    },
}

STEAL_CONSUMABLES: list[dict[str, Any]] = [
    {
        "key": "single_shield",
        "name": "Aegis Single-Use Shield",
        "icon": "🛡️",
        "kind": "single_shield",
        "cost_cxp": 220,
        "max_stack": MAX_CONSUMABLE_STACK,
        "badge": "100% BLOCK • 1 USE",
        "description": "Shatters on contact to block 100% of one steal attempt against you.",
    },
    {
        "key": "trap",
        "name": "Uno-Reverse Vault Trap",
        "icon": "🪤",
        "kind": "trap",
        "cost_cxp": 350,
        "max_stack": MAX_CONSUMABLE_STACK,
        "badge": "REVERSAL • 1 USE",
        "description": "Triggers before shields! Reverses an incoming heist so YOU take the CXP from the would-be thief!",
    },
    {
        "key": "half_shield_6h",
        "name": "6-Hour Dampener Field",
        "icon": "🔰",
        "kind": "half_shield",
        "hours": 6,
        "cost_cxp": 400,
        "badge": "50% PROTECT • 6H",
        "description": "Multi-use energy barrier that cuts every steal against you in half for 6 hours (stacks time).",
    },
    {
        "key": "half_shield_24h",
        "name": "24-Hour Dampener Field",
        "icon": "💠",
        "kind": "half_shield",
        "hours": 24,
        "cost_cxp": 950,
        "badge": "50% PROTECT • 24H",
        "description": "Multi-use energy barrier that protects 50% of every steal against you for a full day (stacks time).",
    },
    {
        "key": "half_shield_72h",
        "name": "72-Hour Dampener Fortress",
        "icon": "🏰",
        "kind": "half_shield",
        "hours": 72,
        "cost_cxp": 2200,
        "badge": "50% PROTECT • 72H",
        "description": "Three full days of multi-use 50% heist protection (extends active duration).",
    },
]

CONSUMABLE_BY_KEY: dict[str, dict[str, Any]] = {c["key"]: c for c in STEAL_CONSUMABLES}


class StealUpgradeRequest(BaseModel):
    track: Literal["max_steal", "min_steal", "cooldown"]


class BuyStealItemRequest(BaseModel):
    item_key: Literal[
        "single_shield",
        "trap",
        "half_shield_6h",
        "half_shield_24h",
        "half_shield_72h",
    ]
    quantity: int = Field(default=1, ge=1, le=10)


class ExecuteStealRequest(BaseModel):
    target_user_id: int | None = None


def _schedule_steal_achievements(user_id: int, display_name: str | None = None) -> None:
    if not user_id or user_id <= 0:
        return

    async def _runner() -> None:
        try:
            from achievements_engine import evaluate_and_unlock_achievements

            await evaluate_and_unlock_achievements(user_id, display_name=display_name)
        except Exception as exc:
            logger.debug("Steal achievement check skipped for %s: %s", user_id, exc)

    try:
        asyncio.get_running_loop().create_task(_runner())
    except RuntimeError:
        pass


async def _ensure_steal_rows_in_tx(
    conn,
    user_id: int,
    display_name: str,
    username: str | None,
) -> tuple[dict[str, Any], dict[str, Any], int]:
    await conn.execute(
        """
        INSERT INTO users (user_id, cxp, display_name, username)
        VALUES ($1, 0, $2, $3)
        ON CONFLICT (user_id) DO UPDATE
        SET display_name = COALESCE(NULLIF($2, ''), users.display_name),
            username = COALESCE(NULLIF($3, ''), users.username)
        """,
        user_id,
        display_name,
        username,
    )
    await conn.execute(
        "INSERT INTO steal_user_state (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        user_id,
    )
    u_row = dict(await conn.fetchrow("SELECT * FROM users WHERE user_id = $1 FOR UPDATE", user_id))
    s_row = dict(
        await conn.fetchrow("SELECT * FROM steal_user_state WHERE user_id = $1 FOR UPDATE", user_id)
    )
    cd_lvl = min(6, max(0, int(s_row.get("cooldown_level") or 0)))
    cooldown_sec = (60 - 5 * cd_lvl) * 60
    rem_sec = 0
    if u_row.get("last_steal_time") is not None:
        elapsed = await conn.fetchval(
            "SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - $1::timestamp))",
            u_row["last_steal_time"],
        )
        if elapsed is not None and elapsed < cooldown_sec:
            rem_sec = max(1, int(cooldown_sec - elapsed))
    return u_row, s_row, rem_sec


def _serialize_steal_state(
    u_row: dict[str, Any],
    s_row: dict[str, Any],
    remaining_cooldown_sec: int,
    now_utc: datetime,
) -> dict[str, Any]:
    cxp_val = int(u_row.get("cxp") or 0)
    max_lvl = min(10, max(0, int(s_row.get("max_steal_level") or 0)))
    min_lvl = min(5, max(0, int(s_row.get("min_steal_level") or 0)))
    cd_lvl = min(6, max(0, int(s_row.get("cooldown_level") or 0)))

    max_steal = 350 + 50 * max_lvl
    min_steal = 100 + 30 * min_lvl
    cooldown_min = 60 - 5 * cd_lvl
    cooldown_sec = cooldown_min * 60

    half_until = s_row.get("half_shield_until")
    if half_until is not None and half_until.tzinfo is None:
        half_until = half_until.replace(tzinfo=timezone.utc)
    half_rem_sec = (
        max(0, int((half_until - now_utc).total_seconds()))
        if (half_until and half_until > now_utc)
        else 0
    )

    return {
        "user_id": int(u_row["user_id"]),
        "cxp": cxp_val,
        "level": calculate_level(max(0, cxp_val)),
        "max_steal_level": max_lvl,
        "min_steal_level": min_lvl,
        "cooldown_level": cd_lvl,
        "min_steal": min_steal,
        "max_steal": max_steal,
        "cooldown_minutes": cooldown_min,
        "cooldown_seconds": cooldown_sec,
        "remaining_cooldown_sec": remaining_cooldown_sec,
        "single_shields": int(s_row.get("single_shields") or 0),
        "traps": int(s_row.get("traps") or 0),
        "half_shield_active": half_rem_sec > 0,
        "half_shield_remaining_sec": half_rem_sec,
        "half_shield_until": half_until.isoformat() if half_rem_sec > 0 and half_until else None,
        "steals_succeeded": int(s_row.get("steals_succeeded") or 0),
        "steals_failed": int(s_row.get("steals_failed") or 0),
        "targeted_steals": int(s_row.get("targeted_steals") or 0),
        "total_stolen_cxp": int(s_row.get("total_stolen_cxp") or 0),
        "total_lost_to_thieves_cxp": int(s_row.get("total_lost_to_thieves_cxp") or 0),
        "shields_triggered": int(s_row.get("shields_triggered") or 0),
        "half_shields_triggered": int(s_row.get("half_shields_triggered") or 0),
        "traps_triggered": int(s_row.get("traps_triggered") or 0),
        "trap_reversed_cxp": int(s_row.get("trap_reversed_cxp") or 0),
        "total_spent_upgrades_cxp": int(s_row.get("total_spent_upgrades_cxp") or 0),
        "server_ts": int(now_utc.timestamp() * 1000),
    }


async def _fetch_steal_targets_and_leaderboard(conn, caller_id: int) -> tuple[list[dict], list[dict]]:
    t_rows = await conn.fetch(
        """
        SELECT u.user_id, u.display_name, u.username, u.cxp
        FROM users u
        LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
        WHERE u.user_id != $1
          AND u.user_id > 0
          AND u.user_id NOT IN (777000, 136817688, 1087968824)
          AND cl.channel_id IS NULL
          AND u.cxp >= 1
        ORDER BY u.cxp DESC
        LIMIT 80
        """,
        caller_id,
    )
    targets = []
    for r in t_rows:
        dn = (r["display_name"] or "").strip()
        un = (r["username"] or "").strip().lstrip("@")
        cxp_v = int(r["cxp"] or 0)
        targets.append(
            {
                "user_id": int(r["user_id"]),
                "display_name": dn or (f"@{un}" if un else f"User {r['user_id']}"),
                "username": un or None,
                "cxp": cxp_v,
                "level": calculate_level(max(0, cxp_v)),
            }
        )

    lb_rows = await conn.fetch(
        """
        SELECT s.user_id,
               s.steals_succeeded,
               s.targeted_steals,
               s.total_stolen_cxp,
               s.shields_triggered,
               s.traps_triggered,
               s.trap_reversed_cxp,
               s.max_steal_level,
               s.min_steal_level,
               s.cooldown_level,
               u.display_name,
               u.username,
               u.cxp
        FROM steal_user_state s
        JOIN users u ON u.user_id = s.user_id
        WHERE (s.total_stolen_cxp > 0 OR s.traps_triggered > 0 OR s.shields_triggered > 0 OR s.total_spent_upgrades_cxp > 0)
        ORDER BY (s.total_stolen_cxp + s.trap_reversed_cxp) DESC, s.steals_succeeded DESC
        LIMIT 30
        """
    )
    leaderboard = []
    for idx, r in enumerate(lb_rows):
        dn = (r["display_name"] or "").strip()
        un = (r["username"] or "").strip().lstrip("@")
        cxp_v = int(r["cxp"] or 0)
        leaderboard.append(
            {
                "rank": idx + 1,
                "user_id": int(r["user_id"]),
                "display_name": dn or (f"@{un}" if un else f"User {r['user_id']}"),
                "username": un or None,
                "level": calculate_level(max(0, cxp_v)),
                "steals_succeeded": int(r["steals_succeeded"] or 0),
                "targeted_steals": int(r["targeted_steals"] or 0),
                "total_stolen_cxp": int(r["total_stolen_cxp"] or 0),
                "shields_triggered": int(r["shields_triggered"] or 0),
                "traps_triggered": int(r["traps_triggered"] or 0),
                "trap_reversed_cxp": int(r["trap_reversed_cxp"] or 0),
                "min_steal": 25 + 5 * min(5, int(r["min_steal_level"] or 0)),
                "max_steal": 100 + 10 * min(10, int(r["max_steal_level"] or 0)),
                "cooldown_minutes": 60 - 5 * min(6, int(r["cooldown_level"] or 0)),
            }
        )
    return targets, leaderboard


@steal_router.get("/state")
async def get_steal_state(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, rem_sec = await _ensure_steal_rows_in_tx(conn, uid, disp, uname)
        targets, leaderboard = await _fetch_steal_targets_and_leaderboard(conn, uid)
        recent_rows = await conn.fetch(
            """
            SELECT id, summary, event_type, created_at
            FROM mini_app_activity_log
            WHERE domain = 'steal'
            ORDER BY created_at DESC, id DESC
            LIMIT 12
            """
        )

    return {
        "ok": True,
        "state": _serialize_steal_state(u_row, s_row, rem_sec, now_utc),
        "catalog": {
            "target_fee_cxp": TARGET_STEAL_FEE_CXP,
            "upgrades": STEAL_UPGRADE_TRACKS,
            "consumables": STEAL_CONSUMABLES,
        },
        "targets": targets,
        "leaderboard": leaderboard,
        "recent_events": [
            {
                "id": int(r["id"]),
                "summary": r["summary"],
                "event_type": r["event_type"],
                "created_at": r["created_at"].isoformat() if r["created_at"] else None,
            }
            for r in recent_rows
        ],
    }


@steal_router.post("/upgrade")
async def buy_steal_upgrade(
    payload: StealUpgradeRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    track = STEAL_UPGRADE_TRACKS.get(payload.track)
    if not track:
        raise HTTPException(status_code=400, detail="Unknown upgrade track.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    now_utc = datetime.now(timezone.utc)
    utc_date = now_utc.date()
    col_name = track["col"]

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, rem_sec = await _ensure_steal_rows_in_tx(conn, uid, disp, uname)
            cur_lvl = int(s_row.get(col_name) or 0)
            if cur_lvl >= int(track["max_level"]):
                raise HTTPException(status_code=400, detail="This upgrade track is already MAXED!")

            cost = int(track["costs"][cur_lvl])
            cur_cxp = int(u_row.get("cxp") or 0)
            if cur_cxp < cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                )

            new_lvl = cur_lvl + 1
            _, new_cxp = await db._adjust_cxp_in_tx(
                conn,
                uid,
                -cost,
                utc_date,
                category="steal",
                sub_type="upgrade_buy",
                metadata={"track": payload.track, "new_level": new_lvl, "cost_cxp": cost},
            )
            u_row["cxp"] = new_cxp

            s_after = await conn.fetchrow(
                f"""
                UPDATE steal_user_state
                SET {col_name} = $2,
                    total_spent_upgrades_cxp = total_spent_upgrades_cxp + $3,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                RETURNING *
                """,
                uid,
                new_lvl,
                cost,
            )
            s_row = dict(s_after)
            # Recompute remaining cooldown if cooldown track was upgraded
            cd_sec = (60 - 5 * min(6, int(s_row["cooldown_level"]))) * 60
            if u_row.get("last_steal_time") is not None:
                el = await conn.fetchval(
                    "SELECT EXTRACT(EPOCH FROM (LOCALTIMESTAMP - $1::timestamp))",
                    u_row["last_steal_time"],
                )
                rem_sec = max(1, int(cd_sec - el)) if (el is not None and el < cd_sec) else 0

        targets, leaderboard = await _fetch_steal_targets_and_leaderboard(conn, uid)

    if new_lvl == int(track["max_level"]):
        await db.log_mini_app_activity(
            domain="steal",
            user_id=uid,
            actor_name=disp,
            event_type="steal_upgrade_max",
            summary=f"{disp} MAXED out their '{track['name']}' stealing upgrade!",
            metadata={"track": payload.track, "level": new_lvl},
            importance=4,
        )

    _schedule_steal_achievements(uid, disp)
    return {
        "ok": True,
        "track": payload.track,
        "new_level": new_lvl,
        "cost_cxp": cost,
        "state": _serialize_steal_state(u_row, s_row, rem_sec, now_utc),
        "targets": targets,
        "leaderboard": leaderboard,
    }


@steal_router.post("/buy-item")
async def buy_steal_consumable(
    payload: BuyStealItemRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    item = CONSUMABLE_BY_KEY.get(payload.item_key)
    if not item:
        raise HTTPException(status_code=400, detail="Unknown defense consumable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    now_utc = datetime.now(timezone.utc)
    utc_date = now_utc.date()
    qty = 1 if item["kind"] == "half_shield" else int(payload.quantity)
    total_cost = int(item["cost_cxp"]) * qty

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, rem_sec = await _ensure_steal_rows_in_tx(conn, uid, disp, uname)
            cur_cxp = int(u_row.get("cxp") or 0)
            if cur_cxp < total_cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {total_cost:,} CXP (you have {cur_cxp:,} CXP).",
                )

            if item["kind"] == "single_shield":
                cur_cnt = int(s_row.get("single_shields") or 0)
                if cur_cnt + qty > MAX_CONSUMABLE_STACK:
                    raise HTTPException(
                        status_code=400,
                        detail=f"You can hold up to {MAX_CONSUMABLE_STACK} Single-Use Shields at once (you have {cur_cnt}).",
                    )
                s_after = await conn.fetchrow(
                    """
                    UPDATE steal_user_state
                    SET single_shields = single_shields + $2,
                        total_spent_upgrades_cxp = total_spent_upgrades_cxp + $3,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    RETURNING *
                    """,
                    uid,
                    qty,
                    total_cost,
                )
            elif item["kind"] == "trap":
                cur_cnt = int(s_row.get("traps") or 0)
                if cur_cnt + qty > MAX_CONSUMABLE_STACK:
                    raise HTTPException(
                        status_code=400,
                        detail=f"You can arm up to {MAX_CONSUMABLE_STACK} Reversal Traps at once (you have {cur_cnt}).",
                    )
                s_after = await conn.fetchrow(
                    """
                    UPDATE steal_user_state
                    SET traps = traps + $2,
                        total_spent_upgrades_cxp = total_spent_upgrades_cxp + $3,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    RETURNING *
                    """,
                    uid,
                    qty,
                    total_cost,
                )
            else:
                cur_until = s_row.get("half_shield_until")
                if cur_until is not None and cur_until.tzinfo is None:
                    cur_until = cur_until.replace(tzinfo=timezone.utc)
                anchor = cur_until if (cur_until and cur_until > now_utc) else now_utc
                new_until = anchor + timedelta(hours=int(item["hours"]) * qty)
                # Cap max stacked field duration at 14 days
                max_until = now_utc + timedelta(days=14)
                if new_until > max_until:
                    new_until = max_until
                s_after = await conn.fetchrow(
                    """
                    UPDATE steal_user_state
                    SET half_shield_until = $2,
                        total_spent_upgrades_cxp = total_spent_upgrades_cxp + $3,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE user_id = $1
                    RETURNING *
                    """,
                    uid,
                    new_until,
                    total_cost,
                )

            _, new_cxp = await db._adjust_cxp_in_tx(
                conn,
                uid,
                -total_cost,
                utc_date,
                category="steal",
                sub_type="defense_buy",
                metadata={"item_key": payload.item_key, "quantity": qty, "cost_cxp": total_cost},
            )
            u_row["cxp"] = new_cxp
            s_row = dict(s_after)

    _schedule_steal_achievements(uid, disp)
    return {
        "ok": True,
        "item_key": payload.item_key,
        "quantity": qty,
        "cost_cxp": total_cost,
        "state": _serialize_steal_state(u_row, s_row, rem_sec, now_utc),
    }


@steal_router.post("/execute")
async def execute_miniapp_steal(
    payload: ExecuteStealRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    disp = (auth_user.get("display_name") or f"User {uid}").strip()
    uname = auth_user.get("username")
    await db.update_user_display_name(uid, disp, uname)

    res = await db.attempt_steal(
        thief_id=uid,
        target_user_id=payload.target_user_id,
        target_fee_cxp=TARGET_STEAL_FEE_CXP,
    )
    if not res.get("ok"):
        reason = res.get("reason")
        if reason == "cooldown":
            rem = int(res.get("remaining_seconds") or 0)
            raise HTTPException(
                status_code=400,
                detail=f"You are on getaway cooldown! Wait {rem // 60}m {rem % 60:02d}s before stealing again.",
            )
        if reason == "insufficient_fee_cxp":
            raise HTTPException(
                status_code=400,
                detail=f"Targeted steals cost {TARGET_STEAL_FEE_CXP} CXP (you have {int(res.get('current_cxp') or 0):,} CXP).",
            )
        if reason == "self_target":
            raise HTTPException(status_code=400, detail="You cannot steal from yourself!")
        if reason in ("target_broke", "no_valid_target"):
            raise HTTPException(status_code=400, detail="That target doesn't have at least 1 CXP available to steal!")
        raise HTTPException(status_code=400, detail="Could not execute steal right now.")

    target_data = res["target"]
    t_id = int(target_data["user_id"])
    t_dn = (target_data.get("display_name") or "").strip()
    t_un = (target_data.get("username") or "").strip().lstrip("@")
    t_name = t_dn or (f"@{t_un}" if t_un else f"User {t_id}")
    outcome = res.get("outcome") or "stolen"
    is_targeted = bool(res.get("targeted"))

    if outcome == "trapped":
        amt = int(res.get("reversed_amount") or 0)
        summary = f"{disp} walked into {t_name}'s Reversal Trap and lost {amt:,} CXP to {t_name}!"
        imp = 5
    elif outcome == "shielded":
        amt = 0
        summary = f"{t_name}'s Single-Use Aegis Shield blocked a heist by {disp}!"
        imp = 4
    elif outcome == "half_shielded":
        amt = int(res.get("stolen_amount") or 0)
        summary = f"{disp} stole {amt:,} CXP from {t_name} (50% dampened by Timed Shield)!"
        imp = 3
    else:
        amt = int(res.get("stolen_amount") or 0)
        summary = f"{disp} stole {amt:,} CXP from {t_name}{' (Targeted Heist)' if is_targeted else ''}!"
        imp = 3

    await db.log_mini_app_activity(
        domain="steal",
        user_id=uid,
        actor_name=disp,
        target_user_id=t_id,
        target_name=t_name,
        event_type=f"steal_{outcome}",
        summary=summary,
        metadata={
            "outcome": outcome,
            "targeted": is_targeted,
            "amount": amt,
            "fee_paid_cxp": int(res.get("fee_paid_cxp") or 0),
        },
        importance=imp,
    )
    schedule_group_announcement(
        announce_miniapp_steal_event(
            outcome_type=outcome,
            thief_name=disp,
            target_name=t_name,
            amount_cxp=amt,
            targeted=is_targeted,
        )
    )

    _schedule_steal_achievements(uid, disp)
    _schedule_steal_achievements(t_id, t_name)

    now_utc = datetime.now(timezone.utc)
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, rem_sec = await _ensure_steal_rows_in_tx(conn, uid, disp, uname)
        targets, leaderboard = await _fetch_steal_targets_and_leaderboard(conn, uid)

    return {
        "ok": True,
        "result": {
            "outcome": outcome,
            "targeted": is_targeted,
            "fee_paid_cxp": int(res.get("fee_paid_cxp") or 0),
            "target_user_id": t_id,
            "target_name": t_name,
            "stolen_amount": int(res.get("stolen_amount") or 0),
            "reversed_amount": int(res.get("reversed_amount") or 0),
            "protected_amount": int(res.get("protected_amount") or 0),
            "desired_amount": int(res.get("desired_amount") or 0),
            "capped": bool(res.get("capped")),
        },
        "state": _serialize_steal_state(u_row, s_row, rem_sec, now_utc),
        "targets": targets,
        "leaderboard": leaderboard,
    }
