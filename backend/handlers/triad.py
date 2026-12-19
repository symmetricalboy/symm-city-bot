"""
Telegram Bot Command & Deep-Link Handlers for Symm Triad:
  - `/start triad` & `/start triad_<match_id>` in Private DM -> instant 1-tap `WebAppInfo` launch card!
  - `/triad` (`/cards`, `/duel`, `/tt`) in Private DM or Group Chat -> open Mini App or post an Open Duel Invite (`invite` / `open`).
"""

from __future__ import annotations
import html
import logging
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.constants import ParseMode
from telegram.ext import CallbackContext

from database import db
from handlers.games import _resolve_group_actor
from triad_api import (
    build_group_deep_link,
    build_mini_app_launch_url,
    post_open_invite_to_group,
)
from triad_engine import ANOMALY_DEFINITIONS

logger = logging.getLogger(__name__)


async def _send_dm_webapp_launcher(
    update: Update,
    match_id: int | None = None,
) -> None:
    if not update.message:
        return

    launch_url = build_mini_app_launch_url(match_id=match_id)
    if match_id:
        m = await db.get_triad_match(match_id)
        if m and m["status"] in ("open", "active", "claiming"):
            challenger = html.escape(m.get("challenger_name") or "Challenger")
            anom = ANOMALY_DEFINITIONS.get(m.get("anomaly") or "pure_board", ANOMALY_DEFINITIONS["pure_board"])
            text = (
                f"⚔️ <b>Symm Triad — Match #{match_id}</b>\n\n"
                f"👤 <b>Challenger:</b> {challenger}\n"
                f"🌀 <b>Board Anomaly:</b> {html.escape(anom['name'])} <i>({html.escape(anom['short'])})</i>\n"
                f"🏆 <b>Stakes:</b> Steal 1 card for keeps + <b>1,200–2,000 CXP</b>!\n\n"
                f"Tap below to jump straight into the duel:"
            )
            btn_label = f"⚔️ Enter Duel #{match_id}"
        else:
            text = (
                f"ℹ️ <b>Match #{match_id}</b> has already finished or been claimed — "
                f"launch <b>Symm Triad</b> below to challenge someone new, open packs, or edit your deck!"
            )
            launch_url = build_mini_app_launch_url(match_id=None)
            btn_label = "🃏 Launch Symm Triad"
    else:
        text = (
            "🃏 <b>Symm Triad — 3×3 Tactical Card Game</b>\n\n"
            "• Claim your free <b>8-card Starter Kit</b> &amp; collect <b>128 symm.city cards</b>\n"
            "• Spend CXP on <b>Card Packs</b> &amp; fuse duplicates into <b>Prismatic Foils</b>\n"
            "• Trigger <b>Symmetry Flips</b>, <b>Ripple Combos</b>, &amp; <b>Axis Resonance</b>\n"
            "• Beat rivals to <b>steal 1 card for keeps</b> + earn <b>1,200–2,000 CXP</b>!"
        )
        btn_label = "🃏 Launch Symm Triad"

    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton(btn_label, web_app=WebAppInfo(url=launch_url))]]
    )
    await update.message.reply_text(
        text,
        parse_mode=ParseMode.HTML,
        reply_markup=kb,
    )


async def triad_start_dm_cmd(update: Update, context: CallbackContext) -> None:
    """Handle `/start triad` and `/start triad_<match_id>` deep links in Private DM (for ALL users, including owner)."""
    if not update.effective_chat or update.effective_chat.type != "private":
        return
    arg = (context.args[0].strip().lower() if context.args else "")
    match_id: int | None = None
    if arg.startswith("triad_"):
        tail = arg[len("triad_"):]
        if tail.isdigit():
            match_id = int(tail)
    await _send_dm_webapp_launcher(update, match_id=match_id)


async def triad_cmd(update: Update, context: CallbackContext) -> None:
    """Handle `/triad` (`/cards`, `/duel`, `/tt`) in Private DM and Group Chat."""
    if not update.effective_chat or not update.message:
        return

    if update.effective_chat.type == "private":
        match_id = None
        if context.args and context.args[0].isdigit():
            match_id = int(context.args[0])
        await _send_dm_webapp_launcher(update, match_id=match_id)
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id or update.effective_chat.id != main_group_id:
        return

    thread_id = update.message.message_thread_id
    bot_uname = context.bot.username or "symmcitybot"
    sub_arg = context.args[0].strip().lower() if context.args else ""
    invoked_cmd = (update.message.text or "").split()[0].split("@")[0].lower().lstrip("/")

    # `/duel` or `/triad invite` / `/triad open` immediately creates & posts an Open Duel Invite in chat!
    if sub_arg in ("invite", "open", "challenge", "pvp") or (invoked_cmd == "duel" and not sub_arg):
        actor_id, actor_name, _, is_unlinked_channel = await _resolve_group_actor(update)
        if not actor_id:
            return
        if is_unlinked_channel:
            kb = InlineKeyboardMarkup(
                [[InlineKeyboardButton("🔗 Link Channel", url=f"https://t.me/{bot_uname}?start=setchannel")]]
            )
            await update.message.reply_text(
                "⚠️ Please link your channel to your user account first before hosting a Symm Triad duel.",
                reply_markup=kb,
            )
            return
        if actor_id < 0:
            await update.message.reply_text(
                "⚠️ Anonymous group admins cannot host a personal card duel — switch to your personal account!"
            )
            return

        await db.ensure_triad_user_initialized(actor_id, display_name=actor_name)
        res = await db.create_triad_match(
            challenger_id=actor_id,
            challenger_name=actor_name,
            mode="pvp",
        )
        if not res.get("ok"):
            if res.get("reason") == "already_in_match":
                mid = int(res["match_id"])
                deep = build_group_deep_link(bot_uname, match_id=mid)
                kb = InlineKeyboardMarkup(
                    [[InlineKeyboardButton(f"⚔️ Open Match #{mid}", url=deep)]]
                )
                await context.bot.send_message(
                    chat_id=update.effective_chat.id,
                    message_thread_id=thread_id,
                    text=f"🃏 <b>{html.escape(actor_name)}</b>, you already have an open or active Symm Triad duel (<b>Match #{mid}</b>)!",
                    parse_mode=ParseMode.HTML,
                    reply_markup=kb,
                )
            return

        await post_open_invite_to_group(
            res["match"],
            override_thread_id=thread_id,
            use_override_thread=True,
        )
        return

    # Default `/triad` (`/cards`, `/tt`) overview + Play / Post Invite info
    play_link = build_group_deep_link(bot_uname, match_id=None)
    text = (
        "🃏 <b>Symm Triad — 3×3 Tactical Card Game</b>\n\n"
        "Collect <b>128 symm.city cards</b>, spend CXP on packs, trigger <b>Symmetry Flips &amp; Ripple Combos</b>, "
        "and beat rivals to <b>steal 1 card for keeps</b> + earn <b>1,200–2,000 CXP</b>!\n\n"
        "💡 <i>Tip: Type</i> <code>/duel</code> <i>(or</i> <code>/triad invite</code><i>) to drop an open match invite right here in chat, "
        "or post one directly from inside the Mini App!</i>"
    )
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🃏 Play Symm Triad", url=play_link)]]
    )
    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=thread_id,
        text=text,
        parse_mode=ParseMode.HTML,
        reply_markup=kb,
    )


async def clicker_cmd(update: Update, context: CallbackContext) -> None:
    """Handle `/clicker` (`/click`, `/button`) in Private DM and Group Chat."""
    if not update.effective_chat or not update.message:
        return

    bot_uname = context.bot.username or "symmcitybot"
    text = (
        "🔘 <b>CXP Clicker — Big Dumb Button</b>\n\n"
        "Smash a big dumb button for <b>+1 CXP</b> per tap with outrageous glitter &amp; fanfare, "
        "upgrade tap power &amp; auto-clicker bank capacity, and unlock purely decorative button colorways &amp; synth sounds!"
    )

    if update.effective_chat.type == "private":
        base = build_mini_app_launch_url(match_id=None)
        sep = "&" if "?" in base else "?"
        kb = InlineKeyboardMarkup(
            [[InlineKeyboardButton("🔘 Open CXP Clicker", web_app=WebAppInfo(url=f"{base}{sep}startapp=clicker"))]]
        )
        await update.message.reply_text(text, parse_mode=ParseMode.HTML, reply_markup=kb)
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id or update.effective_chat.id != main_group_id:
        return

    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🔘 Open CXP Clicker", url=f"https://t.me/{bot_uname}?startapp=clicker")]]
    )
    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=text,
        parse_mode=ParseMode.HTML,
        reply_markup=kb,
    )
