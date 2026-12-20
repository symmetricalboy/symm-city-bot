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
from group_announcer import build_miniapp_deep_link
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
                f"⚔️ <b>Symm Triad — Best-of-3 Match #{match_id}</b>\n\n"
                f"👤 <b>Challenger:</b> {challenger}\n"
                f"🌀 <b>Rule Modifier:</b> {anom.get('badge', '🌀')} {html.escape(anom['name'])} <i>({html.escape(anom['short'])})</i>\n"
                f"🏆 <b>Stakes:</b> Steal 1 card for keeps + <b>2,650–5,400 CXP</b>!\n\n"
                f"Tap below to select your 5 cards &amp; enter the duel:"
            )
            btn_label = f"⚔️ Enter Duel #{match_id}"
        else:
            text = (
                f"ℹ️ <b>Match #{match_id}</b> has already finished or been claimed — "
                f"launch <b>Symm Triad</b> below to challenge someone new, play Story Mode, or open packs!"
            )
            launch_url = build_mini_app_launch_url(match_id=None)
            btn_label = "🃏 Launch Symm Triad"
    else:
        text = (
            "🃏 <b>Symm Triad — Best-of-3 Tactical Card Game</b>\n\n"
            "• Claim your free <b>8-card Starter Kit</b> &amp; collect <b>256 symm.city cards</b>\n"
            "• Conquer the <b>6-Chapter Story Campaign</b> for bonus cards &amp; boss rewards\n"
            "• Choose from <b>12 Rule Modifiers</b>, equip custom <b>Board &amp; Deck Cosmetics</b>, &amp; hand-pick 5 cards every match\n"
            "• Beat rivals in Best-of-3 duels to <b>steal 1 card for keeps</b> + earn <b>2,650–5,400 CXP</b>!"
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

    # `/duel` or `/triad invite` / `/triad open` launches directly into the 5-card + Rule Modifier setup!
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
        existing = await db.get_user_active_triad_match(actor_id)
        if existing:
            mid = int(existing["id"])
            if existing["status"] == "open" and not existing.get("group_message_id"):
                await post_open_invite_to_group(
                    existing,
                    override_thread_id=thread_id,
                    use_override_thread=True,
                )
                return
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

        invite_setup_link = build_miniapp_deep_link(bot_uname, "triad_invite")
        kb = InlineKeyboardMarkup(
            [[InlineKeyboardButton("⚔️ Pick 5 Cards & Rule Modifier", url=invite_setup_link)]]
        )
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=thread_id,
            text=(
                f"⚔️ <b>{html.escape(actor_name)}</b> wants to host a <b>Best-of-3 Symm Triad Duel</b>!\n"
                f"Tap below to choose your <b>Rule Modifier</b> &amp; hand-pick your <b>5 match cards</b> — "
                f"your open invite will post right here in chat!"
            ),
            parse_mode=ParseMode.HTML,
            reply_markup=kb,
        )
        return

    # Default `/triad` (`/cards`, `/tt`) overview + Play / Post Invite info
    play_link = build_group_deep_link(bot_uname, match_id=None)
    invite_link = build_miniapp_deep_link(bot_uname, "triad_invite")
    text = (
        "🃏 <b>Symm Triad — Best-of-3 Tactical Card Game</b>\n\n"
        "Collect <b>256 symm.city cards</b>, conquer the <b>6-Chapter Story Campaign</b> for bonus cards, "
        "equip custom <b>Board &amp; Deck Cosmetics</b>, choose from <b>12 Rule Modifiers</b>, "
        "and beat rivals in Best-of-3 duels to <b>steal 1 card for keeps</b> + earn <b>2,650–5,400 CXP</b>!"
    )
    kb = InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton("🃏 Open Symm Triad", url=play_link),
                InlineKeyboardButton("⚔️ Host Open Duel", url=invite_link),
            ]
        ]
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
