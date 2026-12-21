"""
FastAPI REST + WebSocket API, Telegram WebApp `initData` HMAC Authentication,
Group-Chat Open Invite Announcer, and Turn/Claim Timeout Watchdog for Symm Triad.
"""

from __future__ import annotations
import asyncio
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import html
import json
import logging
import os
import random
from typing import Any
from urllib.parse import parse_qsl

from fastapi import APIRouter, Depends, Header, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from telegram import InlineKeyboardButton, InlineKeyboardMarkup

from database import db
from group_announcer import (
    announce_triad_legendary_acquisition,
    announce_triad_story_chapter_clear,
    schedule_group_announcement,
)
from handlers.cxp import calculate_level
from oidc_auth_api import WEB_SESSION_PREFIX, verify_web_session_token
from themes_catalog import APP_BACKGROUNDS_CATALOG, APP_THEMES_CATALOG
from triad_catalog import (
    ALL_CARDS_LIST,
    CARDS_BY_KEY,
    FOIL_SCRAP_MULTIPLIER,
    FUSION_COST_BY_RARITY,
    PACK_CATALOG,
    RARITY_LABELS,
    SCRAP_CXP_BY_RARITY,
    TRIAD_BOARD_SKINS,
    TRIAD_DECK_COLORS,
)
from triad_engine import (
    ANOMALY_DEFINITIONS,
    apply_move,
    choose_npc_move,
)

logger = logging.getLogger(__name__)

DEFAULT_MINI_APP_URL = "https://symm.city"
TURN_TIMEOUT_SECONDS = 45
CLAIM_TIMEOUT_SECONDS = 25

triad_router = APIRouter(prefix="/api/triad", tags=["symm_triad"])

# Reference to the live python-telegram-bot Application (injected by bot.py on startup)
_ptb_application: Any = None
_watchdog_task: asyncio.Task | None = None
_match_locks: dict[int, asyncio.Lock] = {}


def set_ptb_application(app: Any) -> None:
    global _ptb_application
    _ptb_application = app


def get_mini_app_url() -> str:
    raw = (os.getenv("MINI_APP_URL") or DEFAULT_MINI_APP_URL).strip().rstrip("/")
    return raw


def build_mini_app_launch_url(match_id: int | None = None) -> str:
    base = get_mini_app_url()
    if match_id:
        sep = "&" if "?" in base else "?"
        return f"{base}{sep}match={int(match_id)}"
    return base


def build_group_deep_link(bot_username: str | None, match_id: int | None = None) -> str:
    """
    Build a 1-click Main Mini App direct link (`?startapp=...`) safe for group-chat InlineKeyboardButtons,
    opening the Mini App sheet directly over the group chat without redirecting users to bot DMs!
    """
    uname = (bot_username or "symmcitybot").lstrip("@")
    param = f"match_{int(match_id)}" if match_id else "triad"
    short_name = (os.getenv("MINI_APP_SHORT_NAME") or "").strip().strip("/")
    if short_name:
        return f"https://t.me/{uname}/{short_name}?startapp={param}"
    return f"https://t.me/{uname}?startapp={param}"


def _get_match_lock(match_id: int) -> asyncio.Lock:
    lock = _match_locks.get(match_id)
    if lock is None:
        lock = asyncio.Lock()
        _match_locks[match_id] = lock
        if len(_match_locks) > 1000:
            # Prune unlocked entries
            for k in list(_match_locks.keys())[:300]:
                if not _match_locks[k].locked():
                    _match_locks.pop(k, None)
    return lock


# =====================================================================
# 1. TELEGRAM WEBAPP `initData` CRYPTOGRAPHIC AUTHENTICATION
# =====================================================================


def verify_telegram_init_data(raw_init_data: str | None) -> dict[str, Any]:
    """
    Cryptographically validate Telegram Mini App `window.Telegram.WebApp.initData`
    using HMAC-SHA256(`HMAC-SHA256("WebAppData", TELEGRAM_BOT_TOKEN)`, `data_check_string`).
    """
    bot_token = (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()
    allow_dev = (os.getenv("TRIAD_ALLOW_DEV_AUTH") or "").strip().lower() == "true"

    if not raw_init_data or not raw_init_data.strip():
        if allow_dev:
            return {
                "user_id": int(os.getenv("BOT_OWNER_ID") or 1),
                "display_name": "Dev Preview",
                "username": "dev_preview",
            }
        raise HTTPException(
            status_code=401,
            detail="Authentication required — log in with Telegram on symm.city or open inside @symmcitybot.",
        )

    cleaned_token = raw_init_data.strip()
    if cleaned_token.startswith(WEB_SESSION_PREFIX):
        return verify_web_session_token(cleaned_token)

    if allow_dev and cleaned_token.startswith("dev:"):
        parts = cleaned_token.split(":")
        uid = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 1
        uname = parts[2] if len(parts) > 2 else f"dev_{uid}"
        return {"user_id": uid, "display_name": uname, "username": uname}

    if not bot_token:
        raise HTTPException(status_code=500, detail="Bot token is not configured.")

    pairs = parse_qsl(raw_init_data, keep_blank_values=True)
    data_map = dict(pairs)
    received_hash = data_map.pop("hash", None)
    if not received_hash:
        raise HTTPException(status_code=401, detail="Invalid initData: missing signature hash.")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(data_map.items()))
    secret_key = hmac.new(
        b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256
    ).digest()
    expected_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        raise HTTPException(status_code=401, detail="Invalid Telegram Mini App signature.")

    auth_date_str = data_map.get("auth_date")
    if auth_date_str and auth_date_str.isdigit():
        age_sec = datetime.now(timezone.utc).timestamp() - int(auth_date_str)
        if age_sec > 86400 * 3:
            raise HTTPException(
                status_code=401,
                detail="Telegram Mini App session expired — please reopen Symm Triad from Telegram.",
            )

    raw_user = data_map.get("user")
    if not raw_user:
        raise HTTPException(status_code=401, detail="Missing Telegram user payload.")
    try:
        user_obj = json.loads(raw_user)
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Malformed Telegram user payload.") from exc

    uid = int(user_obj["id"])
    first = (user_obj.get("first_name") or "").strip()
    last = (user_obj.get("last_name") or "").strip()
    full_name = f"{first} {last}".strip() or user_obj.get("username") or f"User {uid}"
    return {
        "user_id": uid,
        "display_name": full_name,
        "username": user_obj.get("username"),
    }


async def get_authenticated_user(
    x_telegram_init_data: str | None = Header(default=None),
) -> dict[str, Any]:
    return verify_telegram_init_data(x_telegram_init_data)


# =====================================================================
# 2. WEBSOCKET ROOM MANAGER
# =====================================================================


class TriadRoomHub:
    def __init__(self) -> None:
        self.rooms: dict[int, set[WebSocket]] = {}

    async def connect(self, match_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self.rooms.setdefault(match_id, set()).add(ws)

    def disconnect(self, match_id: int, ws: WebSocket) -> None:
        conns = self.rooms.get(match_id)
        if conns:
            conns.discard(ws)
            if not conns:
                self.rooms.pop(match_id, None)

    async def broadcast(self, match_id: int, payload: dict[str, Any]) -> None:
        conns = list(self.rooms.get(match_id) or ())
        if not conns:
            return
        encoded = json.dumps(payload, default=str)
        stale: list[WebSocket] = []
        for ws in conns:
            try:
                await ws.send_text(encoded)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(match_id, ws)


room_hub = TriadRoomHub()


def serialize_match_row(row: dict[str, Any] | None) -> dict[str, Any] | None:
    if not row:
        return None
    out = dict(row)
    ms = out.get("match_state")
    if isinstance(ms, str):
        try:
            out["match_state"] = json.loads(ms)
        except Exception:
            out["match_state"] = {}
    for dt_key in ("created_at", "updated_at", "completed_at", "turn_deadline_at", "claim_deadline_at"):
        val = out.get(dt_key)
        if isinstance(val, datetime):
            out[dt_key] = val.astimezone(timezone.utc).isoformat()
    out["server_now"] = datetime.now(timezone.utc).isoformat()
    return out


# =====================================================================
# 3. GROUP CHAT INVITE & RESULT ANNOUNCEMENTS
# =====================================================================


async def _get_bot_and_group() -> tuple[Any, int | None, int | None, str]:
    if not _ptb_application or not getattr(_ptb_application, "bot", None):
        return None, None, None, "symmcitybot"
    bot = _ptb_application.bot
    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    cxp_topic_id = config.get("cxp_topic_id") if config else None
    uname = getattr(bot, "username", None) or "symmcitybot"
    return bot, main_group_id, cxp_topic_id, uname


async def post_open_invite_to_group(
    match: dict[str, Any],
    *,
    override_thread_id: int | None = None,
    use_override_thread: bool = False,
) -> int | None:
    """Post an interactive Symm Triad Open Duel Invite card into @symmcity group chat."""
    bot, main_group_id, cxp_topic_id, bot_uname = await _get_bot_and_group()
    if not bot or not main_group_id:
        return None

    match_id = int(match["id"])
    if match.get("group_message_id"):
        return int(match["group_message_id"])

    challenger_name = html.escape(match.get("challenger_name") or "A Duelist")
    anom = ANOMALY_DEFINITIONS.get(match.get("anomaly") or "pure_board", ANOMALY_DEFINITIONS["pure_board"])
    deep_link = build_group_deep_link(bot_uname, match_id=match_id)

    text = (
        f"🃏 <b>SYMM TRIAD — OPEN BEST-OF-3 DUEL INVITE!</b> 🃏\n\n"
        f"👤 <b>{challenger_name}</b> is looking for an opponent! <i>(Match #{match_id})</i>\n"
        f"🌀 <b>Rule Modifier:</b> {anom.get('badge', '🌀')} {html.escape(anom['name'])} <i>({html.escape(anom['short'])})</i>\n"
        f"🏆 <b>Stakes (Best of 3):</b> Winner steals <b>1 card for keeps</b> + earns <b>2,650–5,400 CXP</b> "
        f"<i>(+950 CXP runner-up reward)</i>!"
    )
    kb = InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    f"⚔️ Accept {match.get('challenger_name', 'Duel')[:20]}'s Challenge",
                    url=deep_link,
                )
            ]
        ]
    )
    thread_id = override_thread_id if use_override_thread else (cxp_topic_id if cxp_topic_id else None)
    try:
        sent = await bot.send_message(
            chat_id=main_group_id,
            message_thread_id=thread_id,
            text=text,
            parse_mode="HTML",
            reply_markup=kb,
        )
        await db.set_triad_match_group_message(match_id, sent.message_id, thread_id)
        return int(sent.message_id)
    except Exception as e:
        logger.warning("Failed to post Triad open invite #%d to group: %s", match_id, e)
        return None


async def update_group_invite_on_join(match: dict[str, Any]) -> None:
    bot, main_group_id, _, bot_uname = await _get_bot_and_group()
    msg_id = match.get("group_message_id")
    if not bot or not main_group_id or not msg_id:
        return

    c_name = html.escape(match.get("challenger_name") or "Player 1")
    o_name = html.escape(match.get("opponent_name") or "Player 2")
    anom = ANOMALY_DEFINITIONS.get(match.get("anomaly") or "pure_board", ANOMALY_DEFINITIONS["pure_board"])
    play_link = build_group_deep_link(bot_uname, match_id=None)

    text = (
        f"⚔️ <b>SYMM TRIAD — DUEL IN PROGRESS!</b> ⚔️\n\n"
        f"🔵 <b>{c_name}</b>  vs.  🔴 <b>{o_name}</b> <i>(Match #{match['id']})</i>\n"
        f"🌀 <b>Anomaly:</b> {html.escape(anom['name'])}"
    )
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🃏 Open Symm Triad", url=play_link)]]
    )
    try:
        await bot.edit_message_text(
            chat_id=main_group_id,
            message_id=int(msg_id),
            text=text,
            parse_mode="HTML",
            reply_markup=kb,
        )
    except Exception as e:
        logger.debug("Could not edit group invite message %s on join: %s", msg_id, e)


async def update_group_invite_on_cancel(match: dict[str, Any]) -> None:
    bot, main_group_id, _, bot_uname = await _get_bot_and_group()
    msg_id = match.get("group_message_id")
    if not bot or not main_group_id or not msg_id:
        return

    c_name = html.escape(match.get("challenger_name") or "Challenger")
    play_link = build_group_deep_link(bot_uname, match_id=None)
    text = f"🃏 <i>Symm Triad Match #{match['id']} ({c_name}'s open invite) was cancelled.</i>"
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🃏 Open Symm Triad", url=play_link)]]
    )
    try:
        await bot.edit_message_text(
            chat_id=main_group_id,
            message_id=int(msg_id),
            text=text,
            parse_mode="HTML",
            reply_markup=kb,
        )
    except Exception as e:
        logger.debug("Could not edit cancelled group invite %s: %s", msg_id, e)


async def announce_pvp_settlement(settlement: dict[str, Any]) -> None:
    """Announce PvP duel completion (and any CXP level-ups!) in @symmcity."""
    if not settlement.get("ok") or settlement.get("already_completed"):
        return
    match = settlement.get("match") or {}
    if match.get("mode") != "pvp":
        return

    bot, main_group_id, cxp_topic_id, bot_uname = await _get_bot_and_group()
    if not bot or not main_group_id:
        return

    ms = match.get("match_state")
    if isinstance(ms, str):
        try:
            ms = json.loads(ms)
        except Exception:
            ms = {}
    outcome_obj = ms.get("outcome") or {}
    scores = outcome_obj.get("final_scores") or ms.get("scores") or {"A": 5, "B": 5}
    r_wins = outcome_obj.get("round_wins") or ms.get("round_wins") or {"A": 0, "B": 0}

    c_id = int(match["challenger_id"])
    o_id = int(match.get("opponent_id") or 0)
    c_name = html.escape(match.get("challenger_name") or "Player 1")
    o_name = html.escape(match.get("opponent_name") or "Player 2")
    c_delta = int(match.get("challenger_cxp_delta") or 0)
    o_delta = int(match.get("opponent_cxp_delta") or 0)
    winner_id = match.get("winner_id")
    is_draw = bool(match.get("is_draw"))

    stolen_key = match.get("stolen_card_key")
    stolen_cat = CARDS_BY_KEY.get(stolen_key) if stolen_key else None
    stolen_card = settlement.get("stolen_card") or {}

    if is_draw or not winner_id:
        headline = f"🤝 <b>True Symmetry Bo3 Draw!</b> <b>{c_name}</b> &amp; <b>{o_name}</b> split the series (<code>{r_wins.get('A', 1)}–{r_wins.get('B', 1)}</code> rounds)!"
        trophy_line = "🛡️ <b>Trophy:</b> No card stolen in a True Draw."
    else:
        if int(winner_id) == c_id:
            w_name, l_name = c_name, o_name
            w_rw, l_rw = r_wins.get("A", 2), r_wins.get("B", 0)
            w_sc, l_sc = scores.get("A", 6), scores.get("B", 4)
        else:
            w_name, l_name = o_name, c_name
            w_rw, l_rw = r_wins.get("B", 2), r_wins.get("A", 0)
            w_sc, l_sc = scores.get("B", 6), scores.get("A", 4)
        forfeit_note = " <i>(by forfeit)</i>" if outcome_obj.get("forfeited_by") else ""
        headline = f"🏆 <b>{w_name}</b> defeated <b>{l_name}</b> <code>{w_rw}–{l_rw}</code> in rounds (final board <code>{w_sc}–{l_sc}</code>){forfeit_note}!"
        if stolen_cat:
            stars = "★" * int(stolen_cat["rarity"]) if stolen_cat["rarity"] > 0 else "★0"
            foil_tag = " ✨Foil" if stolen_card.get("is_foil") else ""
            trophy_line = (
                f"🃏 <b>Stolen for Keeps:</b> {stolen_cat['glyph']} "
                f"<b>{html.escape(stolen_cat['name'])}</b> <code>[{stars} {RARITY_LABELS.get(stolen_cat['rarity'], '')}{foil_tag}]</code>"
            )
        else:
            trophy_line = "🃏 <b>Trophy:</b> No card transferred."

    text = (
        f"⚔️ <b>SYMM TRIAD — DUEL COMPLETE!</b> ⚔️\n\n"
        f"{headline}\n"
        f"{trophy_line}\n"
        f"✨ <b>CXP Rewards:</b> {c_name} <code>+{c_delta:,} CXP</code>  •  {o_name} <code>+{o_delta:,} CXP</code>"
    )
    play_link = build_group_deep_link(bot_uname, match_id=None)
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🃏 Play Symm Triad", url=play_link)]]
    )

    msg_id = match.get("group_message_id")
    thread_id = match.get("group_thread_id") or (cxp_topic_id if cxp_topic_id else None)
    try:
        if msg_id:
            await bot.edit_message_text(
                chat_id=main_group_id,
                message_id=int(msg_id),
                text=text,
                parse_mode="HTML",
                reply_markup=kb,
            )
        else:
            await bot.send_message(
                chat_id=main_group_id,
                message_thread_id=thread_id,
                text=text,
                parse_mode="HTML",
                reply_markup=kb,
            )
    except Exception as e:
        logger.debug("Could not post/edit Triad settlement #%s: %s", match.get("id"), e)

    # Check level-ups for both participants
    old_b = settlement.get("old_balances") or {}
    new_b = settlement.get("new_balances") or {}
    for uid, disp in ((c_id, c_name), (o_id, o_name)):
        if uid > 0 and uid in old_b and uid in new_b:
            old_lvl = calculate_level(int(old_b[uid]))
            new_lvl = calculate_level(int(new_b[uid]))
            if new_lvl > old_lvl:
                try:
                    mention = f'<a href="tg://user?id={uid}">{disp}</a>'
                    await bot.send_message(
                        chat_id=main_group_id,
                        message_thread_id=cxp_topic_id if cxp_topic_id else None,
                        text=f"🎉 {mention} has reached <b>Level {new_lvl}</b>!",
                        parse_mode="HTML",
                    )
                except Exception as le:
                    logger.debug("Level-up announce skipped for %s: %s", uid, le)


# =====================================================================
# 4. TURN EXECUTION, NPC AUTO-PLAY, & TIMEOUT WATCHDOG
# =====================================================================


def _schedule_triad_achievements(user_id: int, display_name: str | None = None) -> None:
    if user_id <= 0:
        return

    async def _runner() -> None:
        try:
            from achievements_engine import evaluate_and_unlock_achievements

            await evaluate_and_unlock_achievements(user_id, display_name=display_name)
        except Exception as exc:
            logger.debug("Triad achievement check skipped for %s: %s", user_id, exc)

    try:
        asyncio.get_running_loop().create_task(_runner())
    except RuntimeError:
        pass


async def _handle_post_settlement_side_effects(settlement: dict[str, Any]) -> None:
    if not settlement.get("ok") or settlement.get("already_completed"):
        return
    match = settlement.get("match") or {}
    mode = match.get("mode")
    c_id = int(match.get("challenger_id") or 0)
    c_name = match.get("challenger_name") or f"User {c_id}"
    o_id = int(match.get("opponent_id") or 0)
    o_name = match.get("opponent_name") or f"User {o_id}"
    winner_id = match.get("winner_id")

    if mode == "story":
        sr = settlement.get("story_rewards") or {}
        if winner_id and int(winner_id) == c_id:
            ch_comp = sr.get("chapter_completed")
            if ch_comp:
                card_names = [c.get("name", c.get("card_key", "Card")) for c in (ch_comp.get("bonus_cards") or [])]
                await db.log_mini_app_activity(
                    domain="triad",
                    user_id=c_id,
                    actor_name=c_name,
                    event_type="triad_chapter_clear",
                    summary=f"{c_name} conquered Symm Triad {ch_comp['chapter_title']} (+{ch_comp['bonus_cxp']:,} CXP & bonus cards: {', '.join(card_names)})!",
                    metadata=ch_comp,
                    importance=5,
                )
                schedule_group_announcement(
                    announce_triad_story_chapter_clear(
                        c_id,
                        c_name,
                        chapter_num=int(ch_comp["chapter_num"]),
                        chapter_title=ch_comp["chapter_title"],
                        bonus_cxp=int(ch_comp["bonus_cxp"]),
                        bonus_card_names=card_names,
                        is_final_chapter=bool(ch_comp.get("is_final_chapter")),
                    )
                )
            elif sr.get("first_clear"):
                await db.log_mini_app_activity(
                    domain="triad",
                    user_id=c_id,
                    actor_name=c_name,
                    event_type="triad_story_stage",
                    summary=f"{c_name} cleared Symm Triad Story stage {sr.get('stage_key')} vs {o_name} (+{int(match.get('challenger_cxp_delta') or 0):,} CXP)!",
                    metadata={"stage_key": sr.get("stage_key"), "opponent": o_name},
                    importance=3,
                )
        _schedule_triad_achievements(c_id, c_name)
    elif mode == "pvp":
        stolen_key = match.get("stolen_card_key")
        stolen_cat = CARDS_BY_KEY.get(stolen_key) if stolen_key else None
        if winner_id:
            w_name = c_name if int(winner_id) == c_id else o_name
            l_name = o_name if int(winner_id) == c_id else c_name
            card_note = f" and stole {stolen_cat['name']}" if stolen_cat else ""
            await db.log_mini_app_activity(
                domain="triad",
                user_id=int(winner_id),
                actor_name=w_name,
                event_type="triad_pvp_win",
                summary=f"{w_name} defeated {l_name} in a Best-of-3 Symm Triad duel{card_note}!",
                metadata={"match_id": match.get("id"), "stolen_card_key": stolen_key},
                importance=4,
            )
        _schedule_triad_achievements(c_id, c_name)
        if o_id > 0:
            _schedule_triad_achievements(o_id, o_name)
    else:
        _schedule_triad_achievements(c_id, c_name)


async def _drive_npc_turns_if_needed(match_id: int) -> None:
    """If `match_id` is an active practice or story match and it's Side B's (NPC) turn, play after a short beat."""
    await asyncio.sleep(0.65)
    lock = _get_match_lock(match_id)
    async with lock:
        m = await db.get_triad_match(match_id)
        if not m or m["mode"] not in ("practice", "story") or m["status"] != "active":
            return
        state = (
            json.loads(m["match_state"])
            if isinstance(m["match_state"], str)
            else dict(m["match_state"])
        )
        if state.get("turn_side") != "B":
            return

        diff = m.get("npc_difficulty") or "tactician"
        cid, r_idx, c_idx = choose_npc_move(state, "B", difficulty=diff)
        next_state = apply_move(state, "B", cid, r_idx, c_idx)
        outcome = next_state.get("outcome")

        if outcome is not None:
            settled = await db.settle_triad_match(match_id, final_state=next_state)
            await room_hub.broadcast(
                match_id,
                {"type": "match_updated", "match": serialize_match_row(settled.get("match"))},
            )
            asyncio.create_task(_handle_post_settlement_side_effects(settled))
            return

        next_deadline = datetime.now(timezone.utc) + timedelta(seconds=TURN_TIMEOUT_SECONDS)
        updated = await db.save_triad_match_progress(
            match_id,
            next_state,
            status="active",
            turn_deadline_at=next_deadline,
        )
        await room_hub.broadcast(
            match_id,
            {"type": "match_updated", "match": serialize_match_row(updated)},
        )

        # If next Best-of-3 round started with NPC ('B') going first, schedule NPC's opening move!
        if next_state.get("turn_side") == "B":
            asyncio.create_task(_drive_npc_turns_if_needed(match_id))


async def _watchdog_loop() -> None:
    """Periodically auto-resolve expired Trophy Claims and AFK PvP turn timers."""
    while True:
        try:
            await asyncio.sleep(5.0)
            if not db.pool:
                continue

            now_utc = datetime.now(timezone.utc)
            claim_cutoff = now_utc - timedelta(seconds=2)
            turn_cutoff = now_utc - timedelta(seconds=5)
            async with db.pool.acquire() as conn:
                expired_claims = await conn.fetch(
                    """
                    SELECT id FROM triad_matches
                    WHERE status = 'claiming'
                      AND claim_deadline_at IS NOT NULL
                      AND claim_deadline_at < $1
                    LIMIT 20
                    """,
                    claim_cutoff,
                )
                expired_turns = await conn.fetch(
                    """
                    SELECT id FROM triad_matches
                    WHERE status = 'active'
                      AND mode = 'pvp'
                      AND turn_deadline_at IS NOT NULL
                      AND turn_deadline_at < $1
                    LIMIT 20
                    """,
                    turn_cutoff,
                )

            for row in expired_claims:
                mid = int(row["id"])
                async with _get_match_lock(mid):
                    settled = await db.settle_triad_match(mid)
                    if settled.get("ok") and not settled.get("already_completed"):
                        await room_hub.broadcast(
                            mid,
                            {"type": "match_updated", "match": serialize_match_row(settled.get("match"))},
                        )
                        await announce_pvp_settlement(settled)
                        asyncio.create_task(_handle_post_settlement_side_effects(settled))

            for row in expired_turns:
                mid = int(row["id"])
                async with _get_match_lock(mid):
                    m = await db.get_triad_match(mid)
                    if not m or m["status"] != "active" or not m.get("turn_deadline_at"):
                        continue
                    if m["turn_deadline_at"] >= now_utc - timedelta(seconds=3):
                        continue
                    state = (
                        json.loads(m["match_state"])
                        if isinstance(m["match_state"], str)
                        else dict(m["match_state"])
                    )
                    side = state.get("turn_side")
                    if side not in ("A", "B"):
                        continue
                    hand = state["hands"][side]
                    empty = [
                        (r, c)
                        for r in range(3)
                        for c in range(3)
                        if state["board"][r][c] is None
                    ]
                    if not hand or not empty:
                        continue
                    picked_card = random.choice(hand)
                    r_idx, c_idx = random.choice(empty)
                    next_state = apply_move(
                        state, side, int(picked_card["instance_id"]), r_idx, c_idx
                    )
                    await _persist_post_move_state(mid, m, next_state)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning("Triad watchdog iteration error: %s", e)


async def _persist_post_move_state(
    match_id: int, match_row: dict[str, Any], next_state: dict[str, Any]
) -> dict[str, Any]:
    """Save `next_state` after a valid move (entering `claiming`, `completed`, or next `active` turn)."""
    now_utc = datetime.now(timezone.utc)
    outcome = next_state.get("outcome")

    if outcome is None:
        updated = await db.save_triad_match_progress(
            match_id,
            next_state,
            status="active",
            turn_deadline_at=now_utc + timedelta(seconds=TURN_TIMEOUT_SECONDS),
        )
        ser = serialize_match_row(updated)
        await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
        return ser

    winner_side = outcome.get("winner_side")
    if match_row["mode"] in ("practice", "story") or winner_side is None:
        settled = await db.settle_triad_match(match_id, final_state=next_state)
        ser = serialize_match_row(settled.get("match"))
        await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
        if match_row["mode"] == "pvp":
            await announce_pvp_settlement(settled)
        asyncio.create_task(_handle_post_settlement_side_effects(settled))
        return ser

    # Decisive PvP win -> enter 25-second Trophy Claim window so winner picks 1 of loser's 5 cards!
    winner_uid = (
        int(match_row["challenger_id"])
        if winner_side == "A"
        else int(match_row["opponent_id"])
    )
    updated = await db.save_triad_match_progress(
        match_id,
        next_state,
        status="claiming",
        winner_id=winner_uid,
        is_draw=False,
        turn_deadline_at=None,
        claim_deadline_at=now_utc + timedelta(seconds=CLAIM_TIMEOUT_SECONDS),
    )
    ser = serialize_match_row(updated)
    await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
    return ser


def start_triad_background_worker() -> None:
    global _watchdog_task
    if _watchdog_task is None or _watchdog_task.done():
        _watchdog_task = asyncio.create_task(_watchdog_loop())


async def stop_triad_background_worker() -> None:
    global _watchdog_task
    if _watchdog_task and not _watchdog_task.done():
        _watchdog_task.cancel()
        try:
            await _watchdog_task
        except asyncio.CancelledError:
            pass
    _watchdog_task = None


# =====================================================================
# 5. FASTAPI REQUEST SCHEMAS & ENDPOINTS
# =====================================================================


class SaveDeckRequest(BaseModel):
    card_instance_ids: list[int]


class BuyPackRequest(BaseModel):
    pack_type: str


class ScrapCardRequest(BaseModel):
    card_instance_id: int


class FuseCardRequest(BaseModel):
    card_key: str


class CosmeticActionRequest(BaseModel):
    kind: str  # "board" or "deck"
    item_key: str


class CreateMatchRequest(BaseModel):
    mode: str = "pvp"  # "pvp", "practice", or "story"
    card_instance_ids: list[int]
    npc_difficulty: str | None = "tactician"
    anomaly: str | None = None
    story_stage_key: str | None = None
    post_to_group: bool = False


class JoinMatchRequest(BaseModel):
    card_instance_ids: list[int]


class PlayMoveRequest(BaseModel):
    card_instance_id: int
    row: int
    col: int


class ClaimTrophyRequest(BaseModel):
    card_instance_id: int


@triad_router.get("/bootstrap")
async def triad_bootstrap(auth_user: dict = Depends(get_authenticated_user)):
    uid = auth_user["user_id"]
    init_res = await db.ensure_triad_user_initialized(
        uid,
        display_name=auth_user.get("display_name"),
        username=auth_user.get("username"),
    )
    if not init_res.get("ok"):
        raise HTTPException(status_code=503, detail="Database unavailable.")

    active_match = await db.get_user_active_triad_match(uid)
    open_matches = await db.list_open_triad_matches(limit=20)
    leaderboard = await db.get_triad_leaderboard(limit=20)
    story_chapters = await db.get_triad_story_state(uid)
    theme_state = await db.get_user_app_themes(uid)
    bg_state = await db.get_user_app_backgrounds(uid)
    _, _, _, bot_uname = await _get_bot_and_group()

    if init_res.get("just_granted_starter"):
        _schedule_triad_achievements(uid, auth_user.get("display_name"))

    return {
        "ok": True,
        "bot_username": bot_uname,
        "catalog": ALL_CARDS_LIST,
        "packs": list(PACK_CATALOG.values()),
        "anomalies": ANOMALY_DEFINITIONS,
        "board_skins": TRIAD_BOARD_SKINS,
        "deck_colors": TRIAD_DECK_COLORS,
        "app_themes": APP_THEMES_CATALOG,
        "equipped_app_theme": theme_state["equipped_app_theme"],
        "unlocked_app_themes": theme_state["unlocked_app_themes"],
        "app_backgrounds": APP_BACKGROUNDS_CATALOG,
        "equipped_app_bg": bg_state["equipped_app_bg"],
        "unlocked_app_bgs": bg_state["unlocked_app_bgs"],
        "story_chapters": story_chapters,
        "scrap_values": SCRAP_CXP_BY_RARITY,
        "foil_scrap_mult": FOIL_SCRAP_MULTIPLIER,
        "fusion_costs": FUSION_COST_BY_RARITY,
        "profile": {
            "user": init_res["user"],
            "level": calculate_level(int(init_res["user"].get("cxp") or 0)),
            "stats": init_res["stats"],
            "deck_card_ids": init_res["deck_card_ids"],
            "cards": init_res["cards"],
            "just_granted_starter": init_res["just_granted_starter"],
        },
        "active_match": serialize_match_row(active_match),
        "open_matches": [serialize_match_row(m) for m in open_matches],
        "leaderboard": leaderboard,
    }


@triad_router.get("/story")
async def triad_get_story(auth_user: dict = Depends(get_authenticated_user)):
    uid = auth_user["user_id"]
    return {
        "ok": True,
        "story_chapters": await db.get_triad_story_state(uid),
    }


@triad_router.post("/cosmetics")
async def triad_buy_or_equip_cosmetic(
    body: CosmeticActionRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    await db.ensure_triad_user_initialized(
        uid,
        display_name=auth_user.get("display_name"),
        username=auth_user.get("username"),
    )
    res = await db.buy_or_equip_triad_cosmetic(uid, body.kind, body.item_key)
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP! Need {res['required_cxp']:,} CXP (you have {res['current_cxp']:,} CXP).",
            )
        raise HTTPException(status_code=400, detail=res.get("reason", "Cosmetic action failed."))
    if res.get("purchased"):
        await db.log_mini_app_activity(
            domain="triad",
            user_id=uid,
            actor_name=auth_user.get("display_name"),
            event_type="triad_cosmetic",
            summary=f"{auth_user.get('display_name')} unlocked Symm Triad {body.kind} style '{body.item_key}' ({int(res.get('cost_cxp') or 0):,} CXP).",
            metadata={"kind": body.kind, "item_key": body.item_key},
            importance=2,
        )
        _schedule_triad_achievements(uid, auth_user.get("display_name"))
    return res


@triad_router.get("/lobby")
async def triad_lobby(auth_user: dict = Depends(get_authenticated_user)):
    uid = auth_user["user_id"]
    active_match = await db.get_user_active_triad_match(uid)
    open_matches = await db.list_open_triad_matches(limit=20)
    leaderboard = await db.get_triad_leaderboard(limit=20)
    u_row = await db.get_user(uid)
    return {
        "ok": True,
        "cxp": int((u_row.get("cxp") or 0) if u_row else 0),
        "active_match": serialize_match_row(active_match),
        "open_matches": [serialize_match_row(m) for m in open_matches],
        "leaderboard": leaderboard,
    }


@triad_router.put("/deck")
async def triad_save_deck(
    body: SaveDeckRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    res = await db.save_triad_deck(auth_user["user_id"], body.card_instance_ids)
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("reason", "Invalid deck."))
    return res


@triad_router.post("/packs/buy")
async def triad_buy_pack(
    body: BuyPackRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    disp = auth_user.get("display_name") or f"User {uid}"
    await db.ensure_triad_user_initialized(
        uid,
        display_name=disp,
        username=auth_user.get("username"),
    )
    res = await db.buy_triad_pack(uid, body.pack_type)
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP! Need {res['required_cxp']:,} CXP (you have {res['current_cxp']:,} CXP).",
            )
        raise HTTPException(status_code=400, detail=res.get("reason", "Could not open pack."))

    pack_info = PACK_CATALOG.get(body.pack_type) or {}
    pack_label = pack_info.get("name", f"{body.pack_type.title()} Pack")
    for p in res.get("pulled_cards") or []:
        cat = CARDS_BY_KEY.get(p["card_key"])
        if cat and int(cat["rarity"]) == 5:
            await db.log_mini_app_activity(
                domain="triad",
                user_id=uid,
                actor_name=disp,
                event_type="triad_legendary_pull",
                summary=f"{disp} pulled ★5 Legendary '{cat['name']}'{' (Prismatic Foil)' if p.get('is_foil') else ''} from a {pack_label}!",
                metadata={"card_key": p["card_key"], "is_foil": bool(p.get("is_foil")), "pack_type": body.pack_type},
                importance=5,
            )
            schedule_group_announcement(
                announce_triad_legendary_acquisition(
                    uid,
                    disp,
                    card_name=cat["name"],
                    glyph=cat["glyph"],
                    is_foil=bool(p.get("is_foil")),
                    source_label=pack_label,
                )
            )
    _schedule_triad_achievements(uid, disp)
    return res


@triad_router.post("/cards/scrap")
async def triad_scrap_card(
    body: ScrapCardRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    res = await db.scrap_triad_card(auth_user["user_id"], body.card_instance_id)
    if not res.get("ok"):
        reason_map = {
            "in_active_or_open_match": "Finish or cancel your open/active match before scrapping cards.",
            "min_5_cards_required": "You must keep at least 5 cards in your collection!",
            "cannot_scrap_recruit": "City Recruit floor cards cannot be scrapped.",
        }
        raise HTTPException(
            status_code=400,
            detail=reason_map.get(res.get("reason", ""), res.get("reason", "Scrap failed.")),
        )
    _schedule_triad_achievements(auth_user["user_id"], auth_user.get("display_name"))
    return res


@triad_router.post("/cards/fuse")
async def triad_fuse_cards(
    body: FuseCardRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    disp = auth_user.get("display_name") or f"User {uid}"
    res = await db.fuse_triad_duplicates(uid, body.card_key)
    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            raise HTTPException(
                status_code=400,
                detail=f"Not enough CXP to fuse! Need {int(res.get('required_cxp') or 0):,} CXP (you have {int(res.get('current_cxp') or 0):,} CXP).",
            )
        reason_map = {
            "in_active_or_open_match": "Finish or cancel your open/active match before fusing cards.",
            "need_3_copies": "You need at least 3 copies of that card to Symmetrize-Fuse!",
            "min_5_cards_required": "You need at least 6 total cards before fusing 3 into 2.",
        }
        raise HTTPException(
            status_code=400,
            detail=reason_map.get(res.get("reason", ""), res.get("reason", "Fusion failed.")),
        )

    for created in res.get("created_cards") or []:
        cat = CARDS_BY_KEY.get(created["card_key"])
        if cat and int(cat["rarity"]) == 5 and created.get("acquired_via") == "fusion_upgrade":
            await db.log_mini_app_activity(
                domain="triad",
                user_id=uid,
                actor_name=disp,
                event_type="triad_legendary_fuse",
                summary=f"{disp} fused duplicates into ★5 Legendary '{cat['name']}'!",
                metadata={"card_key": created["card_key"], "is_foil": bool(created.get("is_foil"))},
                importance=5,
            )
            schedule_group_announcement(
                announce_triad_legendary_acquisition(
                    uid,
                    disp,
                    card_name=cat["name"],
                    glyph=cat["glyph"],
                    is_foil=bool(created.get("is_foil")),
                    source_label="Symmetrize Fusion",
                )
            )
    _schedule_triad_achievements(uid, disp)
    return res


@triad_router.post("/matches/create")
async def triad_create_match(
    body: CreateMatchRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    await db.ensure_triad_user_initialized(
        uid,
        display_name=auth_user.get("display_name"),
        username=auth_user.get("username"),
    )
    mode = body.mode if body.mode in ("pvp", "practice", "story") else "pvp"
    selected_anomaly = (
        None
        if (not body.anomaly or body.anomaly == "random")
        else body.anomaly
    )
    res = await db.create_triad_match(
        challenger_id=uid,
        challenger_name=auth_user["display_name"],
        card_instance_ids=body.card_instance_ids,
        mode=mode,
        npc_difficulty=body.npc_difficulty,
        anomaly=selected_anomaly,
        story_stage_key=body.story_stage_key,
    )
    if not res.get("ok"):
        if res.get("reason") == "already_in_match":
            existing = await db.get_triad_match(int(res["match_id"]))
            return {
                "ok": True,
                "resumed_existing": True,
                "match": serialize_match_row(existing),
            }
        reason_map = {
            "must_select_5_cards": "Select 5 distinct cards from your collection before starting a match!",
            "cards_not_owned": "One or more selected cards are no longer in your collection.",
            "story_stage_locked": "Complete the preceding Story match first to unlock this battle!",
            "invalid_story_stage": "Unknown Story Campaign match.",
        }
        raise HTTPException(
            status_code=400,
            detail=reason_map.get(res.get("reason", ""), res.get("reason", "Could not create match.")),
        )

    match_row = res["match"]
    mid = int(match_row["id"])
    posted_to_group = False

    if mode == "pvp" and body.post_to_group:
        g_msg_id = await post_open_invite_to_group(match_row)
        if g_msg_id:
            match_row["group_message_id"] = g_msg_id
            posted_to_group = True

    if mode in ("practice", "story"):
        ms = (
            json.loads(match_row["match_state"])
            if isinstance(match_row["match_state"], str)
            else match_row["match_state"]
        )
        if ms.get("turn_side") == "B":
            asyncio.create_task(_drive_npc_turns_if_needed(mid))

    chapter_play_bonus_cards = res.get("chapter_play_bonus_cards") or []
    return {
        "ok": True,
        "posted_to_group": posted_to_group,
        "chapter_play_bonus_cards": chapter_play_bonus_cards,
        "match": serialize_match_row(match_row),
    }


@triad_router.post("/matches/{match_id}/post-invite")
async def triad_post_match_invite(
    match_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    m = await db.get_triad_match(match_id)
    if not m:
        raise HTTPException(status_code=404, detail="Match not found.")
    if int(m["challenger_id"]) != auth_user["user_id"]:
        raise HTTPException(status_code=403, detail="Only the challenger can post this invite.")
    if m["status"] != "open":
        raise HTTPException(status_code=400, detail="Match is no longer open.")
    if m.get("group_message_id"):
        return {"ok": True, "already_posted": True, "group_message_id": m["group_message_id"]}
    g_msg_id = await post_open_invite_to_group(m)
    if not g_msg_id:
        raise HTTPException(status_code=503, detail="Could not post invite to group chat.")
    return {"ok": True, "posted_to_group": True, "group_message_id": g_msg_id}


@triad_router.post("/matches/{match_id}/cancel")
async def triad_cancel_match(
    match_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    res = await db.cancel_open_triad_match(match_id, auth_user["user_id"])
    if not res.get("ok"):
        raise HTTPException(status_code=400, detail=res.get("reason", "Cannot cancel match."))
    await update_group_invite_on_cancel(res["match"])
    await room_hub.broadcast(match_id, {"type": "match_cancelled", "match_id": match_id})
    return {"ok": True}


@triad_router.post("/matches/{match_id}/join")
async def triad_join_match(
    match_id: int,
    body: JoinMatchRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    await db.ensure_triad_user_initialized(
        uid,
        display_name=auth_user.get("display_name"),
        username=auth_user.get("username"),
    )
    async with _get_match_lock(match_id):
        m_existing = await db.get_triad_match(match_id)
        if m_existing and m_existing["status"] in ("active", "claiming", "completed"):
            if uid in (int(m_existing["challenger_id"]), int(m_existing.get("opponent_id") or 0)):
                return {"ok": True, "match": serialize_match_row(m_existing)}

        res = await db.join_triad_match(
            match_id,
            uid,
            auth_user["display_name"],
            card_instance_ids=body.card_instance_ids,
        )
        if not res.get("ok"):
            reason_map = {
                "cannot_join_own_match": "Waiting for another community member to accept your invite!",
                "match_not_open": "Someone else already accepted (or cancelled) this duel!",
                "already_in_active_match": "Finish your current active duel before joining another!",
                "must_select_5_cards": "Select 5 distinct cards from your collection before joining this duel!",
                "cards_not_owned": "One or more selected cards are no longer in your collection.",
            }
            raise HTTPException(
                status_code=400,
                detail=reason_map.get(res.get("reason", ""), res.get("reason", "Could not join match.")),
            )
        ser = serialize_match_row(res["match"])
        await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
        asyncio.create_task(update_group_invite_on_join(res["match"]))
        return {"ok": True, "match": ser}


@triad_router.get("/matches/{match_id}")
async def triad_get_match(
    match_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    m = await db.get_triad_match(match_id)
    if not m:
        raise HTTPException(status_code=404, detail="Match not found.")
    return {"ok": True, "match": serialize_match_row(m)}


@triad_router.post("/matches/{match_id}/move")
async def triad_play_move(
    match_id: int,
    body: PlayMoveRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    async with _get_match_lock(match_id):
        m = await db.get_triad_match(match_id)
        if not m:
            raise HTTPException(status_code=404, detail="Match not found.")
        if m["status"] != "active":
            raise HTTPException(status_code=400, detail="Match is not active.")

        if uid == int(m["challenger_id"]):
            my_side = "A"
        elif m.get("opponent_id") and uid == int(m["opponent_id"]):
            my_side = "B"
        else:
            raise HTTPException(status_code=403, detail="You are not a player in this duel.")

        state = (
            json.loads(m["match_state"])
            if isinstance(m["match_state"], str)
            else dict(m["match_state"])
        )
        try:
            next_state = apply_move(
                state, my_side, body.card_instance_id, body.row, body.col
            )
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve)) from ve

        ser = await _persist_post_move_state(match_id, m, next_state)

        if m["mode"] in ("practice", "story") and ser.get("status") == "active":
            if (ser.get("match_state") or {}).get("turn_side") == "B":
                asyncio.create_task(_drive_npc_turns_if_needed(match_id))

        return {"ok": True, "match": ser}


@triad_router.post("/matches/{match_id}/claim")
async def triad_claim_trophy(
    match_id: int,
    body: ClaimTrophyRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    async with _get_match_lock(match_id):
        m = await db.get_triad_match(match_id)
        if not m:
            raise HTTPException(status_code=404, detail="Match not found.")
        if m["status"] == "completed":
            return {"ok": True, "match": serialize_match_row(m)}
        if m["status"] != "claiming":
            raise HTTPException(status_code=400, detail="Match is not awaiting a Trophy Claim.")
        if int(m.get("winner_id") or 0) != uid:
            raise HTTPException(status_code=403, detail="Only the match winner can claim a card!")

        settled = await db.settle_triad_match(
            match_id,
            chosen_trophy_instance_id=body.card_instance_id,
        )
        if not settled.get("ok"):
            raise HTTPException(status_code=400, detail=settled.get("reason", "Claim failed."))

        ser = serialize_match_row(settled["match"])
        await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
        asyncio.create_task(announce_pvp_settlement(settled))
        asyncio.create_task(_handle_post_settlement_side_effects(settled))
        return {"ok": True, "match": ser, "stolen_card": settled.get("stolen_card")}


@triad_router.post("/matches/{match_id}/forfeit")
async def triad_forfeit_match(
    match_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = auth_user["user_id"]
    async with _get_match_lock(match_id):
        m = await db.get_triad_match(match_id)
        if not m:
            raise HTTPException(status_code=404, detail="Match not found.")
        if m["status"] != "active":
            raise HTTPException(status_code=400, detail="Match is not active.")
        if uid not in (int(m["challenger_id"]), int(m.get("opponent_id") or 0)):
            raise HTTPException(status_code=403, detail="You are not in this match.")

        state = (
            json.loads(m["match_state"])
            if isinstance(m["match_state"], str)
            else dict(m["match_state"])
        )
        total_turns = int(state.get("total_turns_played") or 0)

        # In PvP when >= 5 turns were played, enter `claiming` so the victor still picks their stolen card!
        if m["mode"] == "pvp" and total_turns >= 5:
            forfeit_side = "A" if uid == int(m["challenger_id"]) else "B"
            winner_side = "B" if forfeit_side == "A" else "A"
            winner_uid = (
                int(m["challenger_id"]) if winner_side == "A" else int(m["opponent_id"])
            )
            state["turn_side"] = None
            state["outcome"] = {
                "winner_side": winner_side,
                "is_draw": False,
                "forfeited_by": forfeit_side,
                "final_scores": state.get("scores") or {"A": 5, "B": 5},
                "round_wins": state.get("round_wins") or {"A": 0, "B": 0},
                "series_points": state.get("series_points") or {"A": 0, "B": 0},
            }
            updated = await db.save_triad_match_progress(
                match_id,
                state,
                status="claiming",
                winner_id=winner_uid,
                is_draw=False,
                turn_deadline_at=None,
                claim_deadline_at=datetime.now(timezone.utc) + timedelta(seconds=CLAIM_TIMEOUT_SECONDS),
            )
            ser = serialize_match_row(updated)
            await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
            return {"ok": True, "match": ser}

        settled = await db.settle_triad_match(
            match_id,
            early_forfeit_user_id=uid,
        )
        ser = serialize_match_row(settled.get("match"))
        await room_hub.broadcast(match_id, {"type": "match_updated", "match": ser})
        if m["mode"] == "pvp":
            asyncio.create_task(announce_pvp_settlement(settled))
        asyncio.create_task(_handle_post_settlement_side_effects(settled))
        return {"ok": True, "match": ser}


@triad_router.websocket("/ws/matches/{match_id}")
async def triad_match_websocket(
    websocket: WebSocket,
    match_id: int,
    init_data: str | None = Query(default=None),
):
    try:
        verify_telegram_init_data(init_data)
    except HTTPException:
        await websocket.close(code=4401)
        return

    await room_hub.connect(match_id, websocket)
    try:
        snap = await db.get_triad_match(match_id)
        if snap:
            await websocket.send_text(
                json.dumps({"type": "match_updated", "match": serialize_match_row(snap)}, default=str)
            )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        room_hub.disconnect(match_id, websocket)
