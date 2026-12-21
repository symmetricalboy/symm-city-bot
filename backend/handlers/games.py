import asyncio
from datetime import datetime, timezone
import html
import logging
import math
import os
import random
import re
import warnings
from telegram import (
    ChatMember,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Update,
    WebAppInfo,
)
from telegram.constants import ParseMode
from telegram.warnings import PTBUserWarning
from telegram.ext import (
    CallbackContext,
    CallbackQueryHandler,
    CommandHandler,
    ConversationHandler,
    MessageHandler,
    filters,
)

from database import db
from handlers.common import is_user_admin
from handlers.cxp import _announce_level_up, calculate_level

logger = logging.getLogger(__name__)

# Conversation states for /question DM wizard
(
    Q_STATE_QUESTION,
    Q_STATE_ANSWER,
    Q_STATE_PRIZE,
    Q_STATE_COST,
    Q_STATE_CONFIRM,
) = range(5)

ANSWER_ALLOWED_RE = re.compile(r"^[a-zA-Z0-9 ]+$")


def _get_bot_owner_id() -> int | None:
    raw = os.getenv("BOT_OWNER_ID")
    if not raw:
        return None
    try:
        return int(raw)
    except ValueError:
        return None


def _normalize_answer(raw: str) -> str | None:
    """Validate a single answer (a-z 0-9 & spaces only), returning lowercase single-spaced string or None."""
    if not raw:
        return None
    stripped = raw.strip()
    if not stripped or len(stripped) > 200:
        return None
    if not ANSWER_ALLOWED_RE.fullmatch(stripped):
        return None
    normalized = " ".join(stripped.lower().split())
    return normalized if normalized else None


def _parse_accepted_answers(raw: str) -> list[str] | None:
    """
    Parse one or more comma-separated accepted answers for /question.
    Each answer must be 1-200 chars of only a-z, 0-9, and spaces (case-insensitive).
    Returns a deduplicated list of normalized answers (preserving order), or None if invalid.
    """
    if not raw or not raw.strip():
        return None
    raw_parts = raw.split(",")
    if len(raw_parts) > 1 and not raw_parts[-1].strip():
        raw_parts = raw_parts[:-1]
    if not raw_parts or len(raw_parts) > 25:
        return None

    seen: set[str] = set()
    normalized_list: list[str] = []
    for part in raw_parts:
        norm = _normalize_answer(part)
        if not norm:
            return None
        if norm not in seen:
            seen.add(norm)
            normalized_list.append(norm)

    if not normalized_list or len(", ".join(normalized_list)) > 1000:
        return None
    return normalized_list


def _format_answers_html(answer_text: str) -> tuple[list[str], str]:
    """Split stored comma-separated answer_text into (list_of_answers, html_code_joined_str)."""
    answers = [a.strip() for a in (answer_text or "").split(",") if a.strip()]
    formatted = ", ".join(f"<code>{html.escape(a)}</code>" for a in answers)
    return answers, formatted


def _parse_signed_int_amount(raw: str) -> int | None:
    """Parse a signed integer CXP value (allowing leading +/- and commas), or None if non-numeric."""
    if not raw:
        return None
    cleaned = raw.strip().replace(",", "").replace("_", "")
    if not cleaned:
        return None
    sign = 1
    if cleaned[0] in ("+", "-"):
        if cleaned[0] == "-":
            sign = -1
        cleaned = cleaned[1:]
    if not cleaned or not cleaned.isdigit():
        return None
    try:
        return sign * int(cleaned)
    except ValueError:
        return None


def _parse_int_amount(raw: str) -> int | None:
    """Parse a non-negative integer CXP value, tolerating commas (e.g. '1,000')."""
    val = _parse_signed_int_amount(raw)
    if val is None or val < 0:
        return None
    return val


async def _resolve_group_actor(update: Update):
    """
    Resolve the acting user in a group chat, supporting linked channels and anonymous group admins.
    Returns (actor_id, actor_name, user_obj_for_levelup, is_unlinked_channel).
    """
    if not update.message:
        return None, None, None, False

    if update.effective_user and not getattr(update.effective_user, "is_bot", True):
        u = update.effective_user
        full_name = u.first_name + (f" {u.last_name}" if u.last_name else "")
        return u.id, full_name, u, False

    if update.message.sender_chat:
        sender_chat = update.message.sender_chat
        if getattr(sender_chat, "type", "") == "channel":
            owner_id = await db.get_channel_owner(sender_chat.id)
            if owner_id:
                db_user = await db.get_user(owner_id)
                owner_name = (
                    (db_user.get("display_name") if db_user else None)
                    or sender_chat.title
                    or f"User {owner_id}"
                )

                class _MockUser:
                    def __init__(self, uid: int, name: str):
                        self.id = uid
                        self.first_name = name
                        self.last_name = None
                        self.is_bot = False

                return owner_id, owner_name, _MockUser(owner_id, owner_name), False
            return (
                sender_chat.id,
                sender_chat.title or f"Channel {sender_chat.id}",
                None,
                True,
            )

        return (
            sender_chat.id,
            sender_chat.title or "Group Admin",
            None,
            False,
        )

    return None, None, None, False


async def _maybe_announce_level_up(
    context: CallbackContext,
    user_id: int,
    old_cxp: int,
    new_cxp: int,
    fallback_user_obj=None,
):
    """Announce a level up in the group if new_cxp crosses into a higher level."""
    old_level = calculate_level(old_cxp)
    new_level = calculate_level(new_cxp)
    if new_level <= old_level:
        return

    user_obj = fallback_user_obj
    if not user_obj or getattr(user_obj, "id", None) != user_id:
        try:
            user_obj = await context.bot.get_chat(user_id)
        except Exception as e:
            logger.warning(
                "Could not fetch user %s for level up announcement: %s", user_id, e
            )
            return

    await _announce_level_up(context, user_obj, new_level)


# =====================================================================
# 1. SYMM SLOTS MINI APP LAUNCHER (/slots, /gamble, /g, /bet, /slot, /spin)
# =====================================================================


def _build_slots_group_url(bot_username: str | None) -> str:
    uname = (bot_username or "symmcitybot").lstrip("@")
    short_name = (os.getenv("MINI_APP_SHORT_NAME") or "").strip().strip("/")
    if short_name:
        return f"https://t.me/{uname}/{short_name}?startapp=slots"
    return f"https://t.me/{uname}?startapp=slots"


async def gamble_cmd(update: Update, context: CallbackContext):
    """Launch the Symm Slots Mini App (with live Spin Bank status) in Group Chat or Private DM."""
    if not update.effective_chat or not update.message:
        return

    from slots_api import get_user_slots_summary_for_bot
    from triad_api import build_mini_app_launch_url

    bot_uname = (context.bot.username or "symmcitybot").lstrip("@")

    if update.effective_chat.type == "private":
        u = update.effective_user
        actor_id = u.id if u else None
        actor_name = (
            (u.first_name + (f" {u.last_name}" if u.last_name else ""))
            if u
            else "Member"
        )
        actor_uname = getattr(u, "username", None) if u else None
    else:
        config = await db.get_config()
        main_group_id = config.get("main_group_id") if config else None
        if not main_group_id or update.effective_chat.id != main_group_id:
            return
        actor_id, actor_name, user_obj, is_unlinked_channel = await _resolve_group_actor(
            update
        )
        actor_uname = getattr(user_obj, "username", None) if user_obj else None
        if is_unlinked_channel:
            actor_id = None

    bank_line = ""
    summary = None
    if actor_id and actor_id > 0:
        summary = await get_user_slots_summary_for_bot(
            actor_id, actor_name or f"User {actor_id}", actor_uname
        )
        if summary:
            spins = summary["spins"]
            cap = summary["bank_capacity"]
            batch = summary["regen_batch"]
            nxt = summary["next_drop_sec"]
            if spins >= cap:
                timer_note = "BANK FULL!" if spins == cap else "OVERCHARGED!"
            else:
                mins = nxt // 60
                secs = nxt % 60
                timer_note = f"+{batch} Spins in {mins}m {secs:02d}s"
            bank_line = (
                f"\n🎟️ <b>{html.escape(actor_name)}'s Spin Bank:</b> "
                f"<code>{spins} / {cap} Spins</code> <i>({timer_note})</i>\n"
            )

    hot_line = ""
    prog_line = ""
    if actor_id and actor_id > 0 and summary:
        pot_v = int(summary.get("progressive_pot_cxp") or 0)
        if pot_v > 0:
            prog_line = f"🏆 <b>Community Jackpot Pot:</b> <code>{pot_v:,} CXP</code>\n"
        hh_sec = int(summary.get("hot_hour_remaining_sec") or 0)
        if hh_sec > 0:
            hh_m = hh_sec // 60
            hh_s = hh_sec % 60
            hot_line = f"🔥 <b>HOT HOUR ACTIVE:</b> <code>+2.5% Boost ({hh_m}m {hh_s:02d}s left!)</code>\n"

    text = (
        "🎰 <b>Symm Slots — Arcade Casino Cabinets</b>\n"
        f"{bank_line}{prog_line}{hot_line}\n"
        "• <b>3 Identical-EV Volatility Cabinets:</b> Choose 🌊 <b>Steady</b> (frequent hits), 🕹️ <b>Arcade</b> (classic raids &amp; Fever), or ☢️ <b>Pure Symmetry</b> (brutal dry streaks, 65×–650× nukes!) at a locked <b>250 CXP/spin</b> (<code>1×–10×</code> Multi)\n"
        "• <b>Fever Overdrive, Pity &amp; Double-Up:</b> Charge your 100% <b>Dry-Streak Pity Bar</b>, drop into 8–12 Free <b>Fever Spins</b> (<code>2×→3×→5×→10×</code>), or risk wins on <b>Double or Dust?</b>\n"
        "• <b>Live Progressive Pot &amp; Rare Drops:</b> Crack the city-wide Progressive Pot, ignite 15-min <b>Hot Hours</b>, &amp; pull exclusive Cabinet Skins, Glitch-Foil Triad Cards, &amp; Prismatic Curios!"
    )

    if update.effective_chat.type == "private":
        base = build_mini_app_launch_url(match_id=None)
        sep = "&" if "?" in base else "?"
        kb = InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton(
                        "🎰 Spin Symm Slots",
                        web_app=WebAppInfo(url=f"{base}{sep}startapp=slots"),
                    )
                ]
            ]
        )
        await update.message.reply_text(
            text,
            parse_mode=ParseMode.HTML,
            reply_markup=kb,
        )
        return

    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("🎰 Spin Symm Slots", url=_build_slots_group_url(bot_uname))]]
    )
    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=text,
        parse_mode=ParseMode.HTML,
        reply_markup=kb,
    )


# =====================================================================
# 2. QUIZ SHOW (/quiz, /question, /answer, /cancel + 24h Expiration)
# =====================================================================

_quiz_expiry_task: asyncio.Task | None = None


def _build_quiz_group_url(bot_username: str | None) -> str:
    uname = (bot_username or "symmcitybot").lstrip("@")
    short_name = (os.getenv("MINI_APP_SHORT_NAME") or "").strip().strip("/")
    if short_name:
        return f"https://t.me/{uname}/{short_name}?startapp=quiz"
    return f"https://t.me/{uname}?startapp=quiz"


def build_quiz_miniapp_keyboard(
    bot_username: str | None,
    *,
    is_private: bool = False,
    label: str = "🎙️ Open Quiz Show",
) -> InlineKeyboardMarkup:
    if is_private:
        from triad_api import build_mini_app_launch_url

        base = build_mini_app_launch_url(match_id=None)
        sep = "&" if "?" in base else "?"
        return InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton(
                        label,
                        web_app=WebAppInfo(url=f"{base}{sep}startapp=quiz"),
                    )
                ]
            ]
        )
    return InlineKeyboardMarkup(
        [[InlineKeyboardButton(label, url=_build_quiz_group_url(bot_username))]]
    )


def format_remaining_duration(expires_at) -> str:
    if not expires_at:
        return "24h 00m"
    if isinstance(expires_at, str):
        try:
            expires_at = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
        except ValueError:
            return "24h 00m"
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    rem = max(0, int((expires_at - datetime.now(timezone.utc)).total_seconds()))
    if rem <= 0:
        return "Expiring now"
    hours = rem // 3600
    mins = (rem % 3600) // 60
    secs = rem % 60
    if hours > 0:
        return f"{hours}h {mins:02d}m"
    if mins > 0:
        return f"{mins}m {secs:02d}s"
    return f"{secs}s"


def _clear_question_flow(context: CallbackContext):
    if context.user_data is not None:
        context.user_data.pop("in_question_flow", None)
        context.user_data.pop("question_draft", None)


async def _resolve_asker_display_name(asker_id: int, cached_name: str | None, bot) -> str:
    if cached_name:
        return cached_name
    user_row = await db.get_user(asker_id)
    if user_row:
        if user_row.get("display_name"):
            return user_row["display_name"]
        if user_row.get("username"):
            return f"@{user_row['username']}"
    if bot is not None:
        try:
            chat = await bot.get_chat(asker_id)
            if chat.first_name:
                return chat.first_name + (f" {chat.last_name}" if chat.last_name else "")
            if chat.title:
                return chat.title
        except Exception:
            pass
    return f"User {asker_id}"


def _build_group_question_html(
    question: dict,
    asker_name: str,
    *,
    is_reminder: bool = False,
    queued_count: int = 0,
) -> str:
    safe_asker = html.escape(asker_name)
    safe_q = html.escape(question["question_text"])
    prize = int(question["prize_cxp"] or 0)
    cost = int(question["guess_cost"] or 0)
    guesses = int(question.get("guess_count") or 0)
    collected = int(question.get("collected_cxp") or 0)
    cost_str = f"{cost:,} CXP" if cost > 0 else "FREE (0 CXP)"
    time_left = format_remaining_duration(question.get("expires_at"))

    heading = (
        "🎙️ <b>ACTIVE QUIZ SHOW QUESTION</b> 🎙️"
        if is_reminder
        else "🎙️ <b>NEW QUIZ SHOW QUESTION!</b> 🎙️"
    )
    extra_lines = ""
    if is_reminder or guesses > 0:
        pot_note = f" (<code>{collected:,} CXP</code> fees collected)" if collected > 0 else ""
        extra_lines += f"\n🔢 <b>Guesses So Far:</b> <code>{guesses}</code>{pot_note}"
    extra_lines += f"\n⏳ <b>Expires In:</b> <code>{time_left}</code>"
    if queued_count > 0:
        extra_lines += f"\n📚 <b>In Queue Next:</b> <code>{queued_count}</code>"

    return (
        f"{heading}\n\n"
        f"👤 <b>Host:</b> {safe_asker}\n"
        f"🏆 <b>Prize:</b> <code>{prize:,} CXP</code>\n"
        f"🎟️ <b>Cost to Guess:</b> <code>{cost_str}</code>"
        f"{extra_lines}\n\n"
        f"💬 <b>Question:</b>\n{safe_q}\n\n"
        f"👉 Guess with <code>/answer &lt;your guess&gt;</code> or tap below to play in <b>Quiz Show</b>!\n"
        f"<i>(Case-insensitive • letters a-z, numbers 0-9 &amp; spaces only)</i>"
    )


async def _send_to_main_group(
    bot,
    text_html: str,
    *,
    reply_markup: InlineKeyboardMarkup | None = None,
    target_chat_id: int | None = None,
    target_thread_id: int | None = None,
    use_target_thread: bool = False,
):
    if bot is None:
        return None
    config = await db.get_config()
    main_group_id = (
        int(target_chat_id)
        if target_chat_id is not None
        else (int(config["main_group_id"]) if config and config.get("main_group_id") else None)
    )
    if not main_group_id:
        return None

    cxp_topic_id = config.get("cxp_topic_id") if config else None
    thread_id = (
        target_thread_id
        if use_target_thread
        else (int(cxp_topic_id) if cxp_topic_id else None)
    )

    sent_msg = None
    if thread_id is not None:
        try:
            sent_msg = await bot.send_message(
                chat_id=main_group_id,
                message_thread_id=thread_id,
                text=text_html,
                parse_mode=ParseMode.HTML,
                reply_markup=reply_markup,
            )
        except Exception as e:
            logger.warning(
                "Failed sending Quiz Show msg to thread %s, retrying without thread: %s",
                thread_id,
                e,
            )
    if sent_msg is None:
        sent_msg = await bot.send_message(
            chat_id=main_group_id,
            text=text_html,
            parse_mode=ParseMode.HTML,
            reply_markup=reply_markup,
        )
    return sent_msg


async def _post_question_to_group(bot, question: dict) -> int | None:
    """Post a newly activated Quiz Show question to the main group (in cxp_topic_id if configured)."""
    if bot is None:
        return None
    queued_count = await db.get_queued_questions_count()
    asker_name = await _resolve_asker_display_name(
        question["asker_id"], question.get("asker_name"), bot
    )
    text = _build_group_question_html(
        question, asker_name, is_reminder=False, queued_count=queued_count
    )
    kb = build_quiz_miniapp_keyboard(getattr(bot, "username", None), is_private=False)
    sent_msg = await _send_to_main_group(bot, text, reply_markup=kb)
    if sent_msg is None:
        return None
    await db.set_question_message_id(question["id"], sent_msg.message_id)
    return sent_msg.message_id


async def _activate_and_announce_next_question(bot, next_question: dict | None):
    """If a queued question was promoted to active, post it to the group and notify its author."""
    if not next_question or bot is None:
        return

    try:
        await _post_question_to_group(bot, next_question)
    except Exception as e:
        logger.error("Failed to post next queued question %s: %s", next_question.get("id"), e)
        return

    try:
        await bot.send_message(
            chat_id=next_question["asker_id"],
            text=(
                "🚀 <b>Your queued Quiz Show question is now LIVE in the group chat!</b>\n"
                "⏳ It will remain active for <b>24 hours</b> unless answered or cancelled.\n\n"
                f"❓ {html.escape(next_question['question_text'])}"
            ),
            parse_mode=ParseMode.HTML,
            reply_markup=build_quiz_miniapp_keyboard(
                getattr(bot, "username", None), is_private=True
            ),
        )
    except Exception:
        pass


async def settle_and_announce_expired_quiz_if_any(bot) -> int:
    """
    Check for any active Quiz Show question that has passed its 24-hour expiration,
    refund the host, reveal the correct answer(s) in the group chat, and promote the next queued question.
    """
    expired_total = 0
    while True:
        exp_res = await db.expire_overdue_active_question()
        if not exp_res:
            break
        expired_total += 1
        expired_q = exp_res["expired_question"]
        asker_id = int(expired_q["asker_id"])
        asker_name = await _resolve_asker_display_name(
            asker_id, expired_q.get("asker_name"), bot
        )
        safe_asker = html.escape(asker_name)
        safe_q = html.escape(expired_q["question_text"])
        _, formatted_answers = _format_answers_html(expired_q.get("answer_text") or "")
        prize_returned = int(exp_res["prize_returned"] or 0)
        guessers_refunded = int(exp_res.get("guessers_refunded_cxp") or 0)
        guess_count = int(exp_res["guess_count"] or 0)

        exp_msg = (
            f"⌛ <b>QUIZ SHOW QUESTION EXPIRED (24H)</b> ⌛\n\n"
            f"24 hours elapsed with no winning guess on <b>{safe_asker}</b>'s question!\n\n"
            f"💬 <b>Question:</b> {safe_q}\n"
            f"🔑 <b>Correct Answer(s):</b> {formatted_answers}\n"
            f"↩️ <b>Prize Refunded:</b> <code>+{prize_returned:,} CXP</code> returned to <b>{safe_asker}</b>\n"
            f"🎟️ <b>Guess Fees Refunded:</b> <code>{guessers_refunded:,} CXP</code> returned across <code>{guess_count}</code> guess(es)"
        )

        if bot is not None:
            try:
                kb = build_quiz_miniapp_keyboard(
                    getattr(bot, "username", None),
                    is_private=False,
                    label="🎙️ Host Next in Quiz Show",
                )
                await _send_to_main_group(bot, exp_msg, reply_markup=kb)
            except Exception as e:
                logger.warning("Failed sending Quiz Show expiry announcement: %s", e)

            try:
                await bot.send_message(
                    chat_id=asker_id,
                    text=(
                        f"⌛ <b>Your Quiz Show question expired after 24 hours!</b>\n\n"
                        f"❓ {safe_q}\n"
                        f"🔑 <b>Answer(s) Revealed:</b> {formatted_answers}\n"
                        f"↩️ <b>Prize Refunded:</b> <code>+{prize_returned:,} CXP</code>\n"
                        f"🎟️ <b>Guess Fees:</b> <code>{guessers_refunded:,} CXP</code> refunded to guessers ({guess_count} guess(es))"
                    ),
                    parse_mode=ParseMode.HTML,
                )
            except Exception:
                pass

            await _activate_and_announce_next_question(bot, exp_res.get("next_question"))

    return expired_total


async def announce_quiz_cancelled_to_group(
    bot,
    cancel_res: dict,
    actor_name: str,
    *,
    target_chat_id: int | None = None,
    target_thread_id: int | None = None,
    use_target_thread: bool = False,
):
    """Announce active question cancellation in the group chat (revealing the answer) and promote next question."""
    if not cancel_res.get("was_active", True):
        return
    cancelled_q = cancel_res["cancelled_question"]
    asker_id = int(cancelled_q["asker_id"])
    asker_name = await _resolve_asker_display_name(
        asker_id, cancelled_q.get("asker_name"), bot
    )
    safe_asker = html.escape(asker_name)
    safe_actor = html.escape(actor_name)
    safe_q = html.escape(cancelled_q["question_text"])
    _, formatted_answers = _format_answers_html(cancelled_q.get("answer_text") or "")
    prize_returned = int(cancel_res["prize_returned"] or 0)
    guessers_refunded = int(cancel_res.get("guessers_refunded_cxp") or 0)
    guess_count = int(cancel_res["guess_count"] or 0)

    cancel_msg = (
        f"🛑 <b>QUIZ SHOW QUESTION CANCELLED</b> 🛑\n\n"
        f"The active question by <b>{safe_asker}</b> was cancelled by <b>{safe_actor}</b>.\n\n"
        f"💬 <b>Question:</b> {safe_q}\n"
        f"🔑 <b>Correct Answer(s):</b> {formatted_answers}\n"
        f"↩️ <b>Prize Returned:</b> <code>+{prize_returned:,} CXP</code> refunded to <b>{safe_asker}</b>.\n"
        f"🎟️ <b>Guess Fees Refunded:</b> <code>{guessers_refunded:,} CXP</code> returned across <code>{guess_count}</code> guess(es)."
    )

    if bot is not None:
        kb = build_quiz_miniapp_keyboard(getattr(bot, "username", None), is_private=False)
        await _send_to_main_group(
            bot,
            cancel_msg,
            reply_markup=kb,
            target_chat_id=target_chat_id,
            target_thread_id=target_thread_id,
            use_target_thread=use_target_thread,
        )
        await _activate_and_announce_next_question(bot, cancel_res.get("next_question"))


async def announce_quiz_win_to_group(
    bot,
    win_res: dict,
    guesser_id: int,
    guesser_name: str,
    *,
    via_mini_app: bool = False,
    target_chat_id: int | None = None,
    target_thread_id: int | None = None,
    use_target_thread: bool = False,
):
    """Announce a correct Quiz Show answer in the group chat, DM the host, and promote next queued question."""
    question = win_res["question"]
    asker_id = int(question["asker_id"])
    asker_name = await _resolve_asker_display_name(
        asker_id, question.get("asker_name"), bot
    )
    safe_guesser = html.escape(guesser_name)
    safe_asker = html.escape(asker_name)
    cost = int(win_res["guess_cost"] or 0)
    prize = int(win_res["prize_cxp"] or 0)
    collected = int(win_res["collected_cxp"] or 0)
    guesses = int(win_res["guess_count"] or 0)
    cost_paid_note = f" (paid <code>{cost:,} CXP</code> to guess)" if cost > 0 else ""
    matched_answer = win_res.get("matched_answer") or ""
    all_answers, formatted_all_answers = _format_answers_html(question["answer_text"])
    also_accepted_line = (
        f"🔑 <b>All Accepted Answers:</b> {formatted_all_answers}\n"
        if len(all_answers) > 1
        else ""
    )
    source_tag = " <i>(in Quiz Show Mini App)</i>" if via_mini_app else ""

    win_msg = (
        f"🎉 <b>QUIZ SHOW WINNER!</b> 🎉\n\n"
        f"🏆 <b>{safe_guesser}</b> answered correctly{source_tag}: <code>{html.escape(matched_answer)}</code>!\n"
        f"{also_accepted_line}"
        f"💰 <b>Prize Won:</b> <code>+{prize:,} CXP</code>{cost_paid_note}\n"
        f"🏦 <b>{safe_asker}</b> collected <code>{collected:,} CXP</code> across <code>{guesses}</code> guess(es)!"
    )

    if bot is not None:
        kb = build_quiz_miniapp_keyboard(getattr(bot, "username", None), is_private=False)
        await _send_to_main_group(
            bot,
            win_msg,
            reply_markup=kb,
            target_chat_id=target_chat_id,
            target_thread_id=target_thread_id,
            use_target_thread=use_target_thread,
        )
        try:
            await bot.send_message(
                chat_id=asker_id,
                text=(
                    f"🎉 <b>Your Quiz Show question was answered!</b>\n\n"
                    f"🏆 <b>Winner:</b> {safe_guesser}\n"
                    f"🔑 <b>Winning Guess:</b> <code>{html.escape(matched_answer)}</code>\n"
                    f"🏦 <b>Guess Fees Earned:</b> <code>+{collected:,} CXP</code> ({guesses} guess(es))"
                ),
                parse_mode=ParseMode.HTML,
            )
        except Exception:
            pass
        await _activate_and_announce_next_question(bot, win_res.get("next_question"))


async def _quiz_expiry_loop(app):
    while True:
        try:
            await asyncio.sleep(20)
            bot = getattr(app, "bot", None)
            if bot is not None:
                await settle_and_announce_expired_quiz_if_any(bot)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.debug("Quiz Show expiry watchdog error: %s", e)


def start_quiz_expiration_worker(app) -> None:
    global _quiz_expiry_task
    if _quiz_expiry_task is None or _quiz_expiry_task.done():
        _quiz_expiry_task = asyncio.create_task(_quiz_expiry_loop(app))


async def stop_quiz_expiration_worker() -> None:
    global _quiz_expiry_task
    if _quiz_expiry_task is not None and not _quiz_expiry_task.done():
        _quiz_expiry_task.cancel()
        try:
            await _quiz_expiry_task
        except asyncio.CancelledError:
            pass
    _quiz_expiry_task = None


async def quiz_cmd(update: Update, context: CallbackContext):
    """
    /quiz command: sends the current active Quiz Show question message again
    (with remaining time out of 24h, guess count, queue count, and Mini App button).
    """
    if not update.effective_chat or not update.message:
        return

    is_priv = update.effective_chat.type == "private"
    if not is_priv:
        config = await db.get_config()
        main_group_id = config.get("main_group_id") if config else None
        if main_group_id and update.effective_chat.id != main_group_id:
            return

    await settle_and_announce_expired_quiz_if_any(context.bot)

    active_q = await db.get_active_question()
    queued_count = await db.get_queued_questions_count()
    bot_uname = getattr(context.bot, "username", None)
    kb = build_quiz_miniapp_keyboard(
        bot_uname,
        is_private=is_priv,
        label="🎙️ Answer or Host in Quiz Show" if active_q else "🎙️ Host a Question in Quiz Show",
    )

    if not active_q:
        empty_text = (
            "🎙️ <b>Quiz Show — Stage Open!</b>\n\n"
            "There is currently <b>no active question</b> on the stage.\n"
            "Tap below to host a new question right inside the <b>Mini App</b> (or DM me <code>/question</code>)!"
        )
        if is_priv:
            await update.message.reply_text(
                empty_text, parse_mode=ParseMode.HTML, reply_markup=kb
            )
        else:
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=update.message.message_thread_id,
                text=empty_text,
                parse_mode=ParseMode.HTML,
                reply_markup=kb,
            )
        return

    asker_name = await _resolve_asker_display_name(
        active_q["asker_id"], active_q.get("asker_name"), context.bot
    )
    text = _build_group_question_html(
        active_q, asker_name, is_reminder=True, queued_count=queued_count
    )
    if is_priv:
        await update.message.reply_text(text, parse_mode=ParseMode.HTML, reply_markup=kb)
    else:
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=update.message.message_thread_id,
            text=text,
            parse_mode=ParseMode.HTML,
            reply_markup=kb,
        )


async def question_group_cmd(update: Update, context: CallbackContext):
    """If a user types /question in the group chat, direct them to the Quiz Show Mini App or private DM."""
    if not update.effective_chat or not update.message:
        return
    if update.effective_chat.type == "private":
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if main_group_id and update.effective_chat.id != main_group_id:
        return

    bot_username = context.bot.username
    rows = []
    if bot_username:
        rows.append(
            [
                InlineKeyboardButton(
                    "🎙️ Host in Quiz Show (Mini App)",
                    url=_build_quiz_group_url(bot_username),
                )
            ]
        )
        rows.append(
            [
                InlineKeyboardButton(
                    "💬 Or DM Bot to Ask via Chat",
                    url=f"https://t.me/{bot_username}?start=question",
                )
            ]
        )
    keyboard = InlineKeyboardMarkup(rows) if rows else None

    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=(
            "🤫 To keep your answer secret, host your <b>Quiz Show</b> question inside the "
            "<b>Mini App</b> or send <code>/question</code> to me in a <b>Direct Message</b>!\n"
            "<i>(Want to see the current live question again? Type <code>/quiz</code>!)</i>"
        ),
        parse_mode=ParseMode.HTML,
        reply_markup=keyboard,
    )


async def question_start_dm(update: Update, context: CallbackContext) -> int:
    """Entry point in Private DM for /question (or /start question)."""
    if not update.effective_chat or update.effective_chat.type != "private":
        return ConversationHandler.END
    if not update.effective_user or not update.message:
        return ConversationHandler.END

    _clear_question_flow(context)

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id:
        await update.message.reply_text(
            "❌ The bot's main group is not configured yet."
        )
        return ConversationHandler.END

    user = update.effective_user
    user_id = user.id
    owner_id = _get_bot_owner_id()

    # Verify the user is a member of the main group
    if user_id != owner_id:
        try:
            member = await context.bot.get_chat_member(main_group_id, user_id)
            if member.status in (ChatMember.LEFT, ChatMember.BANNED):
                await update.message.reply_text(
                    "❌ You must be a member of the group chat to create trivia questions."
                )
                return ConversationHandler.END
        except Exception as e:
            logger.warning("Membership check failed for user %s: %s", user_id, e)
            await update.message.reply_text(
                "❌ Could not verify your membership in the group chat."
            )
            return ConversationHandler.END

    full_name = user.first_name + (f" {user.last_name}" if user.last_name else "")
    await db.update_user_display_name(user_id, full_name, user.username)

    user_data = await db.get_user(user_id)
    current_cxp = (user_data.get("cxp") or 0) if user_data else 0
    if current_cxp < 1:
        if current_cxp < 0:
            err_msg = (
                f"❌ You cannot create a trivia question right now because your balance is negative "
                f"(<code>{current_cxp:,} CXP</code>). You need at least <code>1 CXP</code> available to offer as a prize!"
            )
        else:
            err_msg = (
                "❌ You cannot create a trivia question right now because you have <code>0 CXP</code>. "
                "You need at least <code>1 CXP</code> available to offer as a prize!"
            )
        await update.message.reply_text(err_msg, parse_mode=ParseMode.HTML)
        return ConversationHandler.END

    active_q = await db.get_active_question()
    queued_count = await db.get_queued_questions_count()
    queue_note = ""
    if active_q:
        queue_note = (
            f"\n\n<i>ℹ️ Note: A question is currently live in the group"
            f"{f' ({queued_count} queued)' if queued_count else ''}. "
            f"Yours will automatically enter the queue once confirmed!</i>"
        )

    context.user_data["in_question_flow"] = True
    context.user_data["question_draft"] = {
        "asker_id": user_id,
        "asker_name": full_name,
    }

    await update.message.reply_text(
        f"🎙️ <b>Create a Quiz Show Question (Step 1/4)</b>\n\n"
        f"💰 <b>Your Balance:</b> <code>{current_cxp:,} CXP</code>{queue_note}\n\n"
        f"Please send the <b>question</b> you want to ask the group chat:\n"
        f"<i>(Active questions expire after 24 hours • Type /cancel at any time to abort)</i>",
        parse_mode=ParseMode.HTML,
    )
    return Q_STATE_QUESTION


async def receive_question_text(update: Update, context: CallbackContext) -> int:
    text = (update.message.text or "").strip()
    if not text:
        await update.message.reply_text(
            "⚠️ Question cannot be empty. Please send your question text (or /cancel to abort):"
        )
        return Q_STATE_QUESTION

    if len(text) > 1000:
        await update.message.reply_text(
            f"⚠️ That question is too long ({len(text)} chars). Please keep it under 1,000 characters:"
        )
        return Q_STATE_QUESTION

    context.user_data["question_draft"]["question_text"] = text

    await update.message.reply_text(
        "✅ <b>Question saved! (Step 2/4)</b>\n\n"
        "Now send the <b>correct answer(s)</b> for your question.\n"
        "• Matching is <b>case-insensitive</b>\n"
        "• Each answer may only contain letters (<code>a-z</code>), numbers (<code>0-9</code>), and spaces\n"
        "• You can provide <b>multiple accepted answers</b> separated by commas (e.g. <code>united states, usa, us</code>)\n\n"
        "<i>(Type /cancel to abort)</i>",
        parse_mode=ParseMode.HTML,
    )
    return Q_STATE_ANSWER


async def receive_answer_text(update: Update, context: CallbackContext) -> int:
    raw = update.message.text or ""
    accepted_answers = _parse_accepted_answers(raw)
    if not accepted_answers:
        await update.message.reply_text(
            "⚠️ <b>Invalid answer(s)!</b>\n"
            "Each answer must be 1–200 characters and may <b>only</b> contain letters (<code>a-z</code>), "
            "numbers (<code>0-9</code>), and spaces — separated by commas if providing multiple accepted answers "
            "(e.g. <code>apollo 11, apollo xi</code>).\n\n"
            "Please enter valid answer(s) (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_ANSWER

    joined_answers = ", ".join(accepted_answers)
    context.user_data["question_draft"]["answer_text"] = joined_answers

    user_data = await db.get_user(update.effective_user.id)
    current_cxp = (user_data.get("cxp") or 0) if user_data else 0
    if current_cxp < 1:
        _clear_question_flow(context)
        await update.message.reply_text(
            f"❌ Question creation cancelled — your balance is now <code>{current_cxp:,} CXP</code>, "
            f"so you no longer have at least <code>1 CXP</code> available to offer as a prize.",
            parse_mode=ParseMode.HTML,
        )
        return ConversationHandler.END

    _, formatted_answers = _format_answers_html(joined_answers)
    ans_label = (
        f"Accepted answers saved ({len(accepted_answers)}):"
        if len(accepted_answers) > 1
        else "Answer saved:"
    )

    await update.message.reply_text(
        f"✅ <b>{ans_label}</b> {formatted_answers} <b>(Step 3/4)</b>\n\n"
        f"How much <b>CXP</b> are you offering as the <b>prize</b>?\n"
        f"💰 <b>Available Balance:</b> <code>{current_cxp:,} CXP</code>\n\n"
        f"<i>(Enter a whole number ≥ 1, or /cancel to abort)</i>",
        parse_mode=ParseMode.HTML,
    )
    return Q_STATE_PRIZE


async def receive_prize_amount(update: Update, context: CallbackContext) -> int:
    user_data = await db.get_user(update.effective_user.id)
    current_cxp = (user_data.get("cxp") or 0) if user_data else 0
    if current_cxp < 1:
        _clear_question_flow(context)
        await update.message.reply_text(
            f"❌ Question creation cancelled — your balance dropped to <code>{current_cxp:,} CXP</code>, "
            f"so you no longer have at least <code>1 CXP</code> available to offer as a prize.",
            parse_mode=ParseMode.HTML,
        )
        return ConversationHandler.END

    prize = _parse_signed_int_amount(update.message.text or "")
    if prize is None:
        await update.message.reply_text(
            f"❌ Invalid prize amount! Please enter a whole number of at least <code>1 CXP</code> "
            f"(up to your available balance of <code>{current_cxp:,} CXP</code>, or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_PRIZE

    if prize < 1:
        await update.message.reply_text(
            f"❌ You cannot offer <code>{prize:,} CXP</code> as a prize — the prize must be at least <code>1 CXP</code>!\n\n"
            f"Please enter an amount between <code>1</code> and <code>{current_cxp:,}</code> (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_PRIZE

    if prize > 50000:
        await update.message.reply_text(
            f"❌ The maximum Quiz Show prize is <code>50,000 CXP</code>.\n\n"
            f"Please enter an amount between <code>1</code> and <code>{min(50000, current_cxp):,}</code> (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_PRIZE

    if prize > current_cxp:
        await update.message.reply_text(
            f"❌ You cannot offer a prize of <code>{prize:,} CXP</code> because you only have "
            f"<code>{current_cxp:,} CXP</code> available.\n\n"
            f"Please enter an amount up to <code>{current_cxp:,}</code> (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_PRIZE

    context.user_data["question_draft"]["prize_cxp"] = prize
    max_guess_cost = min(2500, max(25, prize // 4))

    await update.message.reply_text(
        f"✅ <b>Prize set to <code>{prize:,} CXP</code>! (Step 4/4)</b>\n\n"
        f"How much <b>CXP</b> should players pay <b>per guess</b> to try answering?\n"
        f"<i>(95% of guess fees go to you when answered; refunded to guessers if unanswered! Enter <code>0</code> to <code>{max_guess_cost:,}</code>, or /cancel to abort)</i>",
        parse_mode=ParseMode.HTML,
    )
    return Q_STATE_COST


async def receive_guess_cost(update: Update, context: CallbackContext) -> int:
    cost = _parse_signed_int_amount(update.message.text or "")
    if cost is None:
        await update.message.reply_text(
            "❌ Invalid guess price! Please enter a whole number of CXP (<code>0</code> or higher, e.g. <code>25</code>, or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_COST

    if cost < 0:
        await update.message.reply_text(
            f"❌ You cannot set a negative guess price (<code>{cost:,} CXP</code>)! "
            f"Please enter <code>0</code> (for free guesses) or a positive whole number (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_COST

    draft = context.user_data["question_draft"]
    max_guess_cost = min(2500, max(25, int(draft["prize_cxp"]) // 4))
    if cost > max_guess_cost:
        await update.message.reply_text(
            f"❌ Guess price cannot exceed <code>{max_guess_cost:,} CXP</code> for a <code>{draft['prize_cxp']:,} CXP</code> prize "
            f"(max 25% of prize, up to 2,500 CXP). Please enter <code>0</code>–<code>{max_guess_cost:,}</code> (or /cancel to abort):",
            parse_mode=ParseMode.HTML,
        )
        return Q_STATE_COST
    draft["guess_cost"] = cost

    keyboard = InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(
                    "✅ Confirm & Submit", callback_data="qconfirm_yes"
                ),
                InlineKeyboardButton("❌ Cancel", callback_data="qconfirm_no"),
            ]
        ]
    )

    cost_display = f"{cost:,} CXP" if cost > 0 else "FREE (0 CXP)"
    ans_list, formatted_answers = _format_answers_html(draft["answer_text"])
    ans_heading = (
        f"Accepted Answers ({len(ans_list)})"
        if len(ans_list) > 1
        else "Correct Answer"
    )
    summary = (
        f"📋 <b>Confirm Your Trivia Question</b>\n\n"
        f"❓ <b>Question:</b>\n{html.escape(draft['question_text'])}\n\n"
        f"🔑 <b>{ans_heading}:</b> {formatted_answers} <i>(case-insensitive)</i>\n"
        f"🏆 <b>Prize Offered:</b> <code>{draft['prize_cxp']:,} CXP</code> <i>(escrowed from your CXP now)</i>\n"
        f"🎟️ <b>Price to Guess:</b> <code>{cost_display}</code> <i>(paid to you!)</i>\n\n"
        f"Ready to submit this question?"
    )

    await update.message.reply_text(
        summary,
        parse_mode=ParseMode.HTML,
        reply_markup=keyboard,
    )
    return Q_STATE_CONFIRM


async def _finalize_question_submission(
    update: Update, context: CallbackContext, reply_func
) -> int:
    draft = (context.user_data or {}).get("question_draft")
    _clear_question_flow(context)

    if not draft:
        await reply_func("❌ Question draft expired. Please start again with /question.")
        return ConversationHandler.END

    res = await db.create_question(
        asker_id=draft["asker_id"],
        asker_name=draft["asker_name"],
        question_text=draft["question_text"],
        answer_text=draft["answer_text"],
        prize_cxp=draft["prize_cxp"],
        guess_cost=draft["guess_cost"],
    )

    if not res.get("ok"):
        if res.get("reason") == "insufficient_cxp":
            cur_cxp = res.get("current_cxp", 0)
            prize = draft["prize_cxp"]
            if cur_cxp <= 0:
                err_msg = (
                    f"❌ Cannot submit your question: you offered a prize of <code>{prize:,} CXP</code>, "
                    f"but your current balance is <code>{cur_cxp:,} CXP</code>, so you have no CXP available to offer."
                )
            else:
                err_msg = (
                    f"❌ Cannot submit your question: you offered a prize of <code>{prize:,} CXP</code>, "
                    f"which is more than your available balance of <code>{cur_cxp:,} CXP</code>."
                )
            await reply_func(err_msg, parse_mode=ParseMode.HTML)
        else:
            await reply_func("❌ Database error while submitting your question.")
        return ConversationHandler.END

    question = res["question"]
    remaining_cxp = res["remaining_cxp"]
    try:
        from achievements_engine import schedule_achievement_check

        schedule_achievement_check(draft["asker_id"], draft.get("asker_name"))
    except Exception:
        pass

    if res["became_active"]:
        try:
            await _post_question_to_group(context.bot, question)
        except Exception as e:
            logger.error("Failed to post newly created question to group: %s", e)
            # Refund immediately so user never loses escrowed CXP on send failure
            await db.cancel_active_question(actor_id=draft["asker_id"], is_admin=True)
            await reply_func(
                "❌ Failed to post question to the group chat. Your prize CXP has been refunded."
            )
            return ConversationHandler.END

        await reply_func(
            f"🚀 <b>Confirmed &amp; Posted!</b>\n\n"
            f"Your question is now <b>LIVE</b> in the group chat!\n"
            f"🏆 <b>Escrowed Prize:</b> <code>{draft['prize_cxp']:,} CXP</code>\n"
            f"💰 <b>Remaining Balance:</b> <code>{remaining_cxp:,} CXP</code>",
            parse_mode=ParseMode.HTML,
        )
    else:
        pos = res["queue_position"]
        await reply_func(
            f"⏳ <b>Confirmed &amp; Queued!</b>\n\n"
            f"Another question is currently active, so your question is <b>#{pos} in the queue</b> "
            f"and will be posted automatically once the preceding question closes.\n"
            f"🏆 <b>Escrowed Prize:</b> <code>{draft['prize_cxp']:,} CXP</code>\n"
            f"💰 <b>Remaining Balance:</b> <code>{remaining_cxp:,} CXP</code>",
            parse_mode=ParseMode.HTML,
        )

    return ConversationHandler.END


async def confirm_question_callback(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    if query.data == "qconfirm_no":
        _clear_question_flow(context)
        await query.edit_message_text(
            "❌ Question creation cancelled. No CXP was deducted."
        )
        return ConversationHandler.END

    return await _finalize_question_submission(
        update, context, query.edit_message_text
    )


async def confirm_question_text(update: Update, context: CallbackContext) -> int:
    text = (update.message.text or "").strip().lower()
    if text in ("yes", "y", "confirm", "post", "submit"):
        return await _finalize_question_submission(
            update, context, update.message.reply_text
        )
    if text in ("no", "n", "cancel", "abort"):
        _clear_question_flow(context)
        await update.message.reply_text(
            "❌ Question creation cancelled. No CXP was deducted."
        )
        return ConversationHandler.END

    await update.message.reply_text(
        "Please tap <b>✅ Confirm &amp; Submit</b> or <b>❌ Cancel</b> above (or type <code>yes</code> / <code>/cancel</code>).",
        parse_mode=ParseMode.HTML,
    )
    return Q_STATE_CONFIRM


async def cancel_question_draft(update: Update, context: CallbackContext) -> int:
    """Fallback /cancel while inside the DM /question wizard."""
    _clear_question_flow(context)
    if update.message:
        await update.message.reply_text(
            "❌ Question creation cancelled. No CXP was deducted."
        )
    return ConversationHandler.END


async def non_text_in_question_flow(update: Update, context: CallbackContext):
    """Handle unexpected media/stickers during the /question text steps without dropping state."""
    if update.message:
        await update.message.reply_text(
            "⚠️ Please send plain text for this step (or type /cancel to abort)."
        )
    return None


async def unknown_command_in_question_flow(update: Update, context: CallbackContext):
    """Remind user they are in the /question wizard if they send another slash command."""
    if update.message:
        await update.message.reply_text(
            "ℹ️ You are currently creating a trivia question. "
            "Please reply with plain text for the current step, or type /cancel to abort."
        )
    return None


async def handle_stale_question_callback(update: Update, context: CallbackContext):
    """Gracefully answer expired confirmation buttons (e.g. after a bot restart)."""
    query = update.callback_query
    if query:
        await query.answer()
        _clear_question_flow(context)
        try:
            await query.edit_message_text(
                "⚠️ This question draft expired. Please send /question to start a new one."
            )
        except Exception:
            pass


def get_question_conversation_handler() -> ConversationHandler:
    warnings.filterwarnings("ignore", category=PTBUserWarning)
    return ConversationHandler(
        entry_points=[
            CommandHandler(
                ["question", "trivia", "q"],
                question_start_dm,
                filters=filters.ChatType.PRIVATE,
            ),
            CommandHandler(
                "start",
                question_start_dm,
                filters=filters.ChatType.PRIVATE
                & filters.Regex(r"^/start(?:@\w+)?\s+(?:question|trivia|quiz)\s*$"),
            ),
        ],
        states={
            Q_STATE_QUESTION: [
                MessageHandler(
                    filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
                    receive_question_text,
                )
            ],
            Q_STATE_ANSWER: [
                MessageHandler(
                    filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
                    receive_answer_text,
                )
            ],
            Q_STATE_PRIZE: [
                MessageHandler(
                    filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
                    receive_prize_amount,
                )
            ],
            Q_STATE_COST: [
                MessageHandler(
                    filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
                    receive_guess_cost,
                )
            ],
            Q_STATE_CONFIRM: [
                CallbackQueryHandler(
                    confirm_question_callback, pattern=r"^qconfirm_(yes|no)$"
                ),
                MessageHandler(
                    filters.ChatType.PRIVATE & filters.TEXT & ~filters.COMMAND,
                    confirm_question_text,
                ),
            ],
        },
        fallbacks=[
            CommandHandler(
                ["cancel", "abort"],
                cancel_question_draft,
                filters=filters.ChatType.PRIVATE,
            ),
            MessageHandler(
                filters.ChatType.PRIVATE & ~filters.TEXT & ~filters.COMMAND,
                non_text_in_question_flow,
            ),
            MessageHandler(
                filters.ChatType.PRIVATE & filters.COMMAND,
                unknown_command_in_question_flow,
            ),
        ],
        allow_reentry=True,
        per_message=False,
    )


async def answer_cmd(update: Update, context: CallbackContext):
    """Group command: /answer <guess> to pay the guess fee and try winning the active question."""
    if not update.effective_chat or not update.message:
        return

    if update.effective_chat.type == "private":
        await update.message.reply_text(
            "💬 Please use `/answer <your guess>` inside the group chat!",
            parse_mode=ParseMode.MARKDOWN,
        )
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id or update.effective_chat.id != main_group_id:
        return

    thread_id = update.message.message_thread_id
    actor_id, actor_name, user_obj, is_unlinked_channel = await _resolve_group_actor(
        update
    )
    if not actor_id:
        return

    if is_unlinked_channel:
        bot_username = context.bot.username
        keyboard = InlineKeyboardMarkup(
            [
                [
                    InlineKeyboardButton(
                        "🔗 Link Channel",
                        url=f"https://t.me/{bot_username}?start=setchannel",
                    )
                ]
            ]
        )
        await update.message.reply_text(
            "⚠️ Please link your channel to your user account first before answering trivia questions.",
            reply_markup=keyboard,
        )
        return

    await settle_and_announce_expired_quiz_if_any(context.bot)

    # If invoked without arguments, display the current live question
    if not context.args:
        await quiz_cmd(update, context)
        return

    if actor_id < 0:
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=thread_id,
            text="⚠️ Anonymous group admins don't have a personal CXP account — please switch to your personal account (or a linked channel) to submit an answer!",
        )
        return

    raw_guess = " ".join(context.args)
    normalized_guess = _normalize_answer(raw_guess)
    if not normalized_guess:
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=thread_id,
            text=(
                "⚠️ Answers only use letters (<code>a-z</code>), numbers (<code>0-9</code>), and spaces "
                "(no punctuation or symbols). <i>You were not charged — try again!</i>"
            ),
            parse_mode=ParseMode.HTML,
        )
        return

    res = await db.submit_question_answer(
        actor_id, normalized_guess, guesser_name=actor_name
    )
    if not res.get("ok"):
        reason = res.get("reason")
        if reason == "question_expired":
            await settle_and_announce_expired_quiz_if_any(context.bot)
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=thread_id,
                text="⌛ That Quiz Show question just hit its 24-hour expiration! You were not charged.",
                parse_mode=ParseMode.HTML,
            )
            return
        if reason == "no_active_question":
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=thread_id,
                text="ℹ️ There is currently no active Quiz Show question! Host one in the Mini App or DM me <code>/question</code>.",
                parse_mode=ParseMode.HTML,
            )
        elif reason == "self_answer":
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=thread_id,
                text="🚫 You can't answer your own Quiz Show question! (Use <code>/cancel</code> or cancel in the Mini App.)",
                parse_mode=ParseMode.HTML,
            )
        elif reason == "insufficient_cxp":
            cur_cxp = res.get("current_cxp", 0)
            cost = res.get("guess_cost", 0)
            safe_guesser_err = html.escape(actor_name)
            if cur_cxp < 0:
                err_msg = (
                    f"❌ You cannot submit a guess, <b>{safe_guesser_err}</b> — guessing costs <code>{cost:,} CXP</code>, "
                    f"and your balance is currently negative (<code>{cur_cxp:,} CXP</code>)."
                )
            elif cur_cxp == 0:
                err_msg = (
                    f"❌ You cannot submit a guess, <b>{safe_guesser_err}</b> — guessing costs <code>{cost:,} CXP</code>, "
                    f"and you currently have <code>0 CXP</code> available."
                )
            else:
                err_msg = (
                    f"❌ You cannot submit a guess, <b>{safe_guesser_err}</b> — guessing costs <code>{cost:,} CXP</code>, "
                    f"and you only have <code>{cur_cxp:,} CXP</code> available."
                )
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=thread_id,
                text=err_msg,
                parse_mode=ParseMode.HTML,
            )
        else:
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=thread_id,
                text="❌ Could not submit your guess right now. Please try again.",
            )
        return

    question = res["question"]
    asker_id = question["asker_id"]
    asker_name = await _resolve_asker_display_name(
        asker_id, question.get("asker_name"), context.bot
    )
    safe_guesser = html.escape(actor_name)
    safe_asker = html.escape(asker_name)
    cost = res["guess_cost"]

    if not res["correct"]:
        cost_note = (
            f" (<code>-{cost:,} CXP</code> paid to <b>{safe_asker}</b>)"
            if cost > 0
            else ""
        )
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=thread_id,
            text=f"❌ Incorrect guess, <b>{safe_guesser}</b>!{cost_note}",
            parse_mode=ParseMode.HTML,
        )
        return

    # Correct answer! Announce in group, DM host, and advance queue
    await announce_quiz_win_to_group(
        context.bot,
        res,
        actor_id,
        actor_name,
        via_mini_app=False,
        target_chat_id=update.effective_chat.id,
        target_thread_id=thread_id,
        use_target_thread=True,
    )

    # Check level-ups for both the winner and the question creator
    await _maybe_announce_level_up(
        context,
        actor_id,
        res["guesser_old_cxp"],
        res["guesser_new_cxp"],
        fallback_user_obj=user_obj,
    )
    if res["collected_cxp"] > 0:
        await _maybe_announce_level_up(
            context,
            asker_id,
            res["asker_old_cxp"],
            res["asker_new_cxp"],
        )
    try:
        from achievements_engine import schedule_achievement_check

        schedule_achievement_check(actor_id, actor_name)
        schedule_achievement_check(asker_id, asker_name)
    except Exception:
        pass


async def cancel_question_cmd(update: Update, context: CallbackContext):
    """
    /cancel command for admins and the active question's author.
    Cancels the current active question, returns the offered prize to the asker,
    pays out any collected guess fees to the asker, and activates the next queued question.
    """
    if not update.effective_chat or not update.message:
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id:
        return

    chat_type = update.effective_chat.type
    if chat_type in ("group", "supergroup") and update.effective_chat.id != main_group_id:
        return

    if chat_type == "private":
        if not update.effective_user:
            return
        actor_id = update.effective_user.id
        actor_name = update.effective_user.first_name + (
            f" {update.effective_user.last_name}"
            if update.effective_user.last_name
            else ""
        )
    else:
        actor_id, actor_name, _, _ = await _resolve_group_actor(update)
        if not actor_id:
            return

    owner_id = _get_bot_owner_id()
    is_admin = (
        (owner_id is not None and actor_id == owner_id)
        or actor_id == main_group_id  # Anonymous admin posting as the group itself
        or await is_user_admin(actor_id, main_group_id, context)
    )

    await settle_and_announce_expired_quiz_if_any(context.bot)

    res = await db.cancel_active_question(actor_id=actor_id, is_admin=is_admin)
    if not res.get("ok"):
        reason = res.get("reason")
        reply_thread = (
            update.message.message_thread_id if chat_type != "private" else None
        )
        if reason == "no_active_question":
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=reply_thread,
                text="ℹ️ There is currently no active Quiz Show question to cancel. (To cancel a queued question, open Quiz Show in the Mini App!)",
            )
        elif reason == "forbidden":
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=reply_thread,
                text="❌ Only group admins or the person who hosted the current question can use /cancel.",
            )
        else:
            await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=reply_thread,
                text="❌ Failed to cancel the active question.",
            )
        return

    cancelled_q = res["cancelled_question"]
    asker_id = cancelled_q["asker_id"]
    prize_returned = res["prize_returned"]
    collected_paid = res["collected_paid"]
    _, formatted_answers = _format_answers_html(cancelled_q.get("answer_text") or "")

    if chat_type == "private":
        guessers_refunded = int(res.get("guessers_refunded_cxp") or 0)
        await update.message.reply_text(
            f"✅ Cancelled the active Quiz Show question!\n"
            f"🔑 <b>Revealed Answer(s):</b> {formatted_answers}\n"
            f"↩️ <code>{prize_returned:,} CXP</code> prize refunded to host (<code>{guessers_refunded:,} CXP</code> refunded to guessers).",
            parse_mode=ParseMode.HTML,
        )
        await announce_quiz_cancelled_to_group(
            context.bot,
            res,
            actor_name,
        )
    else:
        await announce_quiz_cancelled_to_group(
            context.bot,
            res,
            actor_name,
            target_chat_id=update.effective_chat.id,
            target_thread_id=update.message.message_thread_id,
            use_target_thread=True,
        )

    if collected_paid > 0:
        await _maybe_announce_level_up(
            context,
            asker_id,
            res["asker_old_cxp"],
            res["asker_new_cxp"],
        )
