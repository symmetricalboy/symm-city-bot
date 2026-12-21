"""
Centralized Group-Chat Event Announcer for symm.city Mini App & Bot Milestones.

Posts engaging, non-blocking announcements into `@symmcity` (`main_group_id` / `cxp_topic_id`)
with 1-tap Mini App deep-link buttons whenever users:
  - Unlock achievements (neatly bundled if multiple unlock simultaneously)
  - Hit 777 Jackpots or High-Roller Mega Wins in Symm Slots
  - Complete Symm Triad Story Chapters or pull/fuse ★5 Legendary cards
  - Send Curio Gifts from the Gift Shop (or acquire Mythic curios)
  - Trigger Reversal Traps, Targeted Heists, or max out upgrade tracks in the Mini App
Also archives announcements into `group_chat_messages` so the AI chatbot's floating context
window immediately sees what happened when members chat or react to the announcement!
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import html
import logging
import os
import re
from typing import Any

from telegram import InlineKeyboardButton, InlineKeyboardMarkup

from database import db

logger = logging.getLogger(__name__)

_ptb_application: Any = None


def set_announcer_application(app: Any) -> None:
    global _ptb_application
    _ptb_application = app


def get_announcer_application() -> Any:
    return _ptb_application


def build_miniapp_deep_link(bot_username: str | None, start_param: str = "") -> str:
    uname = (bot_username or "symmcitybot").lstrip("@")
    short_name = (os.getenv("MINI_APP_SHORT_NAME") or "").strip().strip("/")
    base = f"https://t.me/{uname}/{short_name}" if short_name else f"https://t.me/{uname}"
    if start_param:
        return f"{base}?startapp={start_param}"
    return f"{base}?startapp"


async def send_group_event_announcement(
    text_html: str,
    *,
    button_label: str | None = None,
    start_param: str | None = None,
    override_thread_id: int | None = None,
    use_override_thread: bool = False,
) -> int | None:
    if not _ptb_application or not getattr(_ptb_application, "bot", None):
        return None
    bot = _ptb_application.bot
    config = await db.get_config()
    if not config or not config.get("main_group_id"):
        return None

    main_group_id = int(config["main_group_id"])
    cxp_topic_id = config.get("cxp_topic_id")
    bot_uname = getattr(bot, "username", None) or "symmcitybot"
    thread_id = (
        override_thread_id
        if use_override_thread
        else (int(cxp_topic_id) if cxp_topic_id else None)
    )

    kb = None
    if button_label:
        deep_url = build_miniapp_deep_link(bot_uname, start_param or "")
        kb = InlineKeyboardMarkup([[InlineKeyboardButton(button_label, url=deep_url)]])

    sent = None
    try:
        sent = await bot.send_message(
            chat_id=main_group_id,
            message_thread_id=thread_id,
            text=text_html,
            parse_mode="HTML",
            reply_markup=kb,
        )
    except Exception as exc:
        if thread_id is not None:
            try:
                sent = await bot.send_message(
                    chat_id=main_group_id,
                    text=text_html,
                    parse_mode="HTML",
                    reply_markup=kb,
                )
                thread_id = None
            except Exception as exc2:
                logger.debug("Group announcement fallback send failed: %s", exc2)
                return None
        else:
            logger.debug("Group announcement send failed: %s", exc)
            return None

    if sent:
        try:
            plain_text = html.unescape(re.sub(r"<[^>]+>", "", text_html)).strip()
            await db.record_group_chat_message(
                chat_id=main_group_id,
                message_id=sent.message_id,
                user_id=getattr(bot, "id", None) or 0,
                sender_name=getattr(bot, "first_name", None) or "symm.city bot",
                sender_username=bot_uname,
                content=f"[Mini App Event] {plain_text}",
                is_bot=True,
                thread_id=thread_id,
                created_at=sent.date or datetime.now(timezone.utc),
            )
        except Exception as log_err:
            logger.debug("Could not archive announcement message: %s", log_err)
        return int(sent.message_id)
    return None


def schedule_group_announcement(coro) -> None:
    """Fire-and-forget wrapper so group chat HTTP sends never add latency to API responses."""
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_safe_run(coro))
    except RuntimeError:
        pass


async def _safe_run(coro) -> None:
    try:
        await coro
    except Exception as exc:
        logger.debug("Background group announcement error: %s", exc)


async def announce_achievements_unlocked(
    user_id: int,
    display_name: str,
    unlocked: list[dict[str, Any]],
    total_bonus_cxp: int,
) -> None:
    if not unlocked:
        return
    safe_user = html.escape(display_name or f"User {user_id}")
    if len(unlocked) == 1:
        a = unlocked[0]
        tier = str(a.get("tier") or "bronze").upper()
        text = (
            f"🏅 <b>ACHIEVEMENT UNLOCKED!</b>\n\n"
            f"{a.get('icon', '🏆')} <b>{safe_user}</b> unlocked "
            f"<b>{html.escape(a['name'])}</b> <code>[{tier}]</code>!\n"
            f"<i>“{html.escape(a.get('desc', ''))}”</i>\n"
            f"✨ <b>Bonus Reward:</b> <code>+{int(a.get('reward_cxp', 0)):,} CXP</code>"
        )
    else:
        shown = unlocked[:6]
        bullets = "\n".join(
            f"• {a.get('icon', '🏆')} <b>{html.escape(a['name'])}</b> "
            f"(<code>+{int(a.get('reward_cxp', 0)):,} CXP</code>)"
            for a in shown
        )
        more_note = (
            f"\n<i>…plus {len(unlocked) - len(shown)} more!</i>"
            if len(unlocked) > len(shown)
            else ""
        )
        text = (
            f"🏅 <b>{len(unlocked)} ACHIEVEMENTS UNLOCKED!</b> 🎉\n\n"
            f"<b>{safe_user}</b> just unlocked <b>{len(unlocked)} symm.city achievements</b> "
            f"for <code>+{total_bonus_cxp:,} CXP</code>:\n"
            f"{bullets}{more_note}"
        )

    await send_group_event_announcement(
        text,
        button_label="🏅 View Achievements",
        start_param="achievements",
    )


async def announce_slots_jackpot_or_megawin(
    user_id: int,
    display_name: str,
    *,
    is_jackpot: bool,
    payout_cxp: int,
    bet_per_spin: int,
    multiplier: int,
    is_raid: bool = False,
    profile_name: str | None = None,
    is_progressive: bool = False,
) -> None:
    safe_user = html.escape(display_name or f"User {user_id}")
    total_wager = bet_per_spin * multiplier
    cab_note = f" on the <b>{html.escape(profile_name)}</b> cabinet" if profile_name else ""
    if is_progressive:
        headline = "🏆 <b>SYMM SLOTS — PROGRESSIVE COMMUNITY POT CRACKED!!</b> 🚨"
        detail = (
            f"🎰 <b>{safe_user}</b> cracked the city-wide <b>Progressive Community Jackpot</b>"
            f"{cab_note} (<code>{bet_per_spin:,} CXP × {multiplier}×</code>) and swept "
            f"<b><code>+{payout_cxp:,} CXP</code></b>!!"
        )
    elif is_jackpot:
        headline = "🚨 <b>SYMM SLOTS — 777 JACKPOT!!</b> 🚨"
        detail = (
            f"🎰 <b>{safe_user}</b> lined up <b>TRIPLE SEVENS</b>{cab_note} on a "
            f"<code>{bet_per_spin:,} CXP × {multiplier}×</code> pull "
            f"(<code>{total_wager:,} CXP</code> wager) and won "
            f"<b><code>+{payout_cxp:,} CXP</code></b>!!"
        )
    elif is_raid:
        headline = "🐷 <b>SYMM SLOTS — MEGA VAULT RAID!</b> 🔨"
        detail = (
            f"💥 <b>{safe_user}</b> smashed the Piggy Vaults{cab_note} on a "
            f"<code>{bet_per_spin:,} CXP × {multiplier}×</code> raid for "
            f"<b><code>+{payout_cxp:,} CXP</code></b>!"
        )
    else:
        headline = "💎 <b>SYMM SLOTS — HIGH-ROLLER MEGA WIN!</b> 💎"
        detail = (
            f"🔥 <b>{safe_user}</b> ripped a <code>{bet_per_spin:,} CXP × {multiplier}×</code> "
            f"spin{cab_note} and hit <b><code>+{payout_cxp:,} CXP</code></b>!"
        )

    await send_group_event_announcement(
        f"{headline}\n\n{detail}",
        button_label="🎰 Spin Symm Slots",
        start_param="slots",
    )


async def announce_slots_hot_hour(
    user_id: int,
    display_name: str,
    *,
    raid_payout_cxp: int,
    duration_minutes: int = 15,
) -> None:
    safe_user = html.escape(display_name or f"User {user_id}")
    text = (
        f"🔥 <b>SYMM SLOTS — {duration_minutes}-MINUTE HOT HOUR ACTIVATED!</b> ⚡\n\n"
        f"🐷 <b>{safe_user}</b> just cracked a <b>MEGA PIGGY SAFE</b> "
        f"(<code>+{raid_payout_cxp:,} CXP</code>), triggering a chain-reaction hype buff across all of symm.city!\n"
        f"✨ For the next <b>{duration_minutes} minutes</b>, every cabinet gets a <b>+2.5% Hot Reel Boost</b> + bonus <b>Free Spin sparks</b>!"
    )
    await send_group_event_announcement(
        text,
        button_label="🔥 Join Hot Hour Spins",
        start_param="slots",
    )


async def announce_slots_rare_drop(
    user_id: int,
    display_name: str,
    *,
    drop_badge: str,
    drop_title: str,
    drop_subtitle: str,
) -> None:
    safe_user = html.escape(display_name or f"User {user_id}")
    text = (
        f"{html.escape(drop_badge)} <b>SYMM SLOTS — ULTRA-RARE REEL DROP!</b> ✨\n\n"
        f"🎰 <b>{safe_user}</b> just pulled an exclusive non-CXP chase drop off the reels:\n"
        f"🏆 <b>{html.escape(drop_title)}</b> — <i>{html.escape(drop_subtitle)}</i>"
    )
    await send_group_event_announcement(
        text,
        button_label="🎰 Chase Reel Drops",
        start_param="slots",
    )


async def announce_triad_story_chapter_clear(
    user_id: int,
    display_name: str,
    *,
    chapter_num: int,
    chapter_title: str,
    bonus_cxp: int,
    bonus_card_names: list[str],
    is_final_chapter: bool = False,
) -> None:
    safe_user = html.escape(display_name or f"User {user_id}")
    cards_str = ", ".join(f"<b>{html.escape(n)}</b>" for n in bonus_card_names)
    header = (
        "👑 <b>SYMM TRIAD — CAMPAIGN CONQUERED!!</b> 👑"
        if is_final_chapter
        else f"📖 <b>SYMM TRIAD — CHAPTER {chapter_num} COMPLETE!</b> 🏆"
    )
    cards_line = f"\n🃏 <b>Chapter Bonus Cards:</b> {cards_str}" if cards_str else ""
    text = (
        f"{header}\n\n"
        f"⚔️ <b>{safe_user}</b> conquered <b>{html.escape(chapter_title)}</b>!\n"
        f"✨ <b>Completion Bonus:</b> <code>+{bonus_cxp:,} CXP</code>{cards_line}"
    )
    await send_group_event_announcement(
        text,
        button_label="📖 Play Symm Triad Story",
        start_param="triad",
    )


async def announce_triad_legendary_acquisition(
    user_id: int,
    display_name: str,
    *,
    card_name: str,
    glyph: str,
    is_foil: bool,
    source_label: str,
) -> None:
    safe_user = html.escape(display_name or f"User {user_id}")
    foil_str = " ✨<b>PRISMATIC FOIL</b>" if is_foil else ""
    text = (
        f"🌟 <b>SYMM TRIAD — ★5 LEGENDARY ACQUIRED!</b> 🌟\n\n"
        f"<b>{safe_user}</b> pulled {glyph} <b>{html.escape(card_name)}</b>"
        f"{foil_str} via <i>{html.escape(source_label)}</i>!"
    )
    await send_group_event_announcement(
        text,
        button_label="🃏 Open Symm Triad",
        start_param="triad",
    )


async def announce_curio_gift(
    *,
    sender_id: int,
    sender_name: str,
    recipient_id: int,
    recipient_name: str,
    curio_name: str,
    curio_icon: str,
    color_label: str,
    tier_label: str,
    cost_cxp: int,
    gift_message: str | None = None,
) -> None:
    safe_sender = html.escape(sender_name or f"User {sender_id}")
    safe_recipient = html.escape(recipient_name or f"User {recipient_id}")
    note_line = (
        f"\n💌 <i>“{html.escape(gift_message.strip())}”</i>"
        if gift_message and gift_message.strip()
        else ""
    )
    text = (
        f"🎁 <b>CURIO GIFT SHOP DELIVERY!</b> ✨\n\n"
        f"💝 <b>{safe_sender}</b> gifted {curio_icon} <b>{html.escape(color_label)} {html.escape(curio_name)}</b> "
        f"<code>[{html.escape(tier_label)} • {cost_cxp:,} CXP]</code> to <b>{safe_recipient}</b>!"
        f"{note_line}"
    )
    await send_group_event_announcement(
        text,
        button_label="🎁 Visit Curio Gift Shop",
        start_param="shop",
    )


async def announce_curio_collector_splurge(
    *,
    buyer_id: int,
    buyer_name: str,
    curio_name: str,
    curio_icon: str,
    color_label: str,
    tier_label: str,
    cost_cxp: int,
) -> None:
    safe_buyer = html.escape(buyer_name or f"User {buyer_id}")
    text = (
        f"🏺 <b>RARE CURIO ACQUIRED!</b> ✨\n\n"
        f"<b>{safe_buyer}</b> added {curio_icon} <b>{html.escape(color_label)} {html.escape(curio_name)}</b> "
        f"<code>[{html.escape(tier_label)} • {cost_cxp:,} CXP]</code> to their Profile Curio Cabinet!"
    )
    await send_group_event_announcement(
        text,
        button_label="🏺 Browse Gift Shop",
        start_param="shop",
    )


async def announce_miniapp_steal_event(
    *,
    outcome_type: str,
    thief_name: str,
    target_name: str,
    amount_cxp: int,
    targeted: bool = False,
) -> None:
    safe_thief = html.escape(thief_name)
    safe_target = html.escape(target_name)
    tgt_badge = " 🎯 <i>(Targeted Heist)</i>" if targeted else ""

    if outcome_type == "trapped":
        text = (
            f"🪤 <b>REVERSAL TRAP SPRUNG!!</b> ⚡\n\n"
            f"<b>{safe_thief}</b> tried to rob <b>{safe_target}</b>{tgt_badge}, "
            f"but walked straight into a <b>Reversal Trap</b>! "
            f"<b>{safe_target}</b> Uno-reversed <code>+{amount_cxp:,} CXP</code> from {safe_thief}!"
        )
    elif outcome_type == "shielded":
        text = (
            f"🛡️ <b>AEGIS SHIELD BLOCKED A HEIST!</b>\n\n"
            f"<b>{safe_thief}</b> tried to steal from <b>{safe_target}</b>{tgt_badge}, "
            f"but <b>{safe_target}</b>'s Single-Use Shield shattered the heist for <code>0 CXP</code>!"
        )
    elif outcome_type == "half_shielded":
        text = (
            f"🔰 <b>DAMPENER FIELD HEIST!</b>\n\n"
            f"<b>{safe_thief}</b> stole <code>{amount_cxp:,} CXP</code> from <b>{safe_target}</b>{tgt_badge} "
            f"<i>(50% protected by {safe_target}'s Timed Dampener Shield!)</i>"
        )
    else:
        text = (
            f"🥷 <b>MINI APP HEIST!</b>{tgt_badge}\n\n"
            f"<b>{safe_thief}</b> yoinked <code>{amount_cxp:,} CXP</code> from <b>{safe_target}</b>!"
        )

    await send_group_event_announcement(
        text,
        button_label="🥷 Steal & Defenses",
        start_param="steal",
    )


async def announce_prestige_milestone(
    *,
    user_name: str,
    headline: str,
    detail: str,
    button_label: str,
    start_param: str,
) -> None:
    text = f"{headline}\n\n👤 <b>{html.escape(user_name)}</b> — {detail}"
    await send_group_event_announcement(
        text,
        button_label=button_label,
        start_param=start_param,
    )


async def announce_stripe_donation(
    *,
    display_name: str,
    amount_usd: int,
    cxp_reward: int,
    livemode: bool = True,
) -> None:
    safe_name = html.escape(display_name)
    mode_tag = "" if livemode else " <i>(Test Mode)</i>"
    text = (
        f"💚 <b>COMMUNITY SUPPORTER!</b>{mode_tag}\n\n"
        f"Huge thanks to <b>{safe_name}</b> for donating <b>${amount_usd:,}</b> to support <b>symm.city</b>! "
        f"As a thank-you gift, they received <code>+{cxp_reward:,} CXP</code>! ✨"
    )
    await send_group_event_announcement(
        text,
        button_label="💚 Visit Store",
        start_param="donate",
    )
