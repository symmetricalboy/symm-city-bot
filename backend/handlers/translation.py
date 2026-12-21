from collections import OrderedDict
import html
import logging
import math
import os
import re
import time

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.constants import ChatAction
from telegram.ext import CallbackContext

from database import db
from gemini_service import (
    GEMINI_TRANSLATION_MODEL,
    generate_text,
    get_gemini_client,
)

logger = logging.getLogger(__name__)

TRANSLATION_MAX_CHARS = max(
    200, int(os.getenv("TRANSLATION_MAX_CHARS") or "2500")
)
TRANSLATION_MAX_RAW_CHARS = TRANSLATION_MAX_CHARS * 2 + 600
TRANSLATION_COOLDOWN_SECONDS = max(
    0.0, float(os.getenv("TRANSLATION_COOLDOWN_SECONDS") or "8")
)
TRANSLATION_MAX_OUTPUT_TOKENS = 2048

LANG_CODE_TO_NAME: dict[str, str] = {
    "en": "English",
    "es": "Spanish",
    "fr": "French",
    "de": "German",
    "it": "Italian",
    "nl": "Dutch",
    "pt": "Portuguese",
    "ru": "Russian",
    "uk": "Ukrainian",
    "el": "Greek",
    "sk": "Slovak",
    "tr": "Turkish",
    "fa": "Persian",
    "id": "Indonesian",
    "hi": "Hindi",
    "da": "Dari",
    "dr": "Dari",
    "ja": "Japanese",
    "ar": "Arabic",
}

LANG_CODE_ALIASES: dict[str, str] = {
    "dr": "da",
    "ua": "uk",
    "gr": "el",
    "greek": "el",
    "jp": "ja",
    "farsi": "fa",
    "persian": "fa",
}

FLAG_MAP: dict[str, str] = {
    "English": "🇺🇸 [EN]",
    "Spanish": "🇲🇽 [ES]",
    "French": "🇫🇷 [FR]",
    "German": "🇩🇪 [DE]",
    "Italian": "🇮🇹 [IT]",
    "Dutch": "🇳🇱 [NL]",
    "Portuguese": "🇵🇹 [PT]",
    "Russian": "🇷🇺 [RU]",
    "Ukrainian": "🇺🇦 [UK]",
    "Greek": "🇬🇷 [EL]",
    "Slovak": "🇸🇰 [SK]",
    "Turkish": "🇹🇷 [TR]",
    "Persian": "🇮🇷 [FA]",
    "Indonesian": "🇮🇩 [ID]",
    "Hindi": "🇮🇳 [HI]",
    "Dari": "🇦🇫 [DA]",
    "Japanese": "🇯🇵 [JA]",
    "Arabic": "🇸🇦 [AR]",
}


class _BoundedLRU:
    """Small bounded OrderedDict cache for per-user translation cooldowns and inline text hits."""

    def __init__(self, capacity: int):
        self._data: OrderedDict = OrderedDict()
        self._capacity = capacity

    def get(self, key):
        if key not in self._data:
            return None
        self._data.move_to_end(key)
        return self._data[key]

    def put(self, key, value) -> None:
        self._data[key] = value
        self._data.move_to_end(key)
        if len(self._data) > self._capacity:
            self._data.popitem(last=False)


_USER_TRANSLATION_LAST_TS = _BoundedLRU(5000)
_USER_TRANSLATION_WARNED_UNTIL = _BoundedLRU(5000)
_INLINE_TRANSLATION_CACHE = _BoundedLRU(512)


def _canonical_lang_code(code: str) -> str:
    norm = (code or "").strip().lower()
    return LANG_CODE_ALIASES.get(norm, norm)


def _visible_char_length(html_or_text: str) -> int:
    if not html_or_text:
        return 0
    plain = html.unescape(re.sub(r"<[^>]+>", "", html_or_text))
    return len(plain.strip())


def _is_over_length_cap(html_or_text: str) -> tuple[bool, int]:
    vis_len = _visible_char_length(html_or_text)
    over = vis_len > TRANSLATION_MAX_CHARS or len(html_or_text) > TRANSLATION_MAX_RAW_CHARS
    return over, vis_len


def _check_translation_cooldown(user_id: int | None) -> int:
    """Return remaining cooldown seconds (> 0) if `user_id` is rate-limited, else 0."""
    if not user_id or user_id <= 0 or TRANSLATION_COOLDOWN_SECONDS <= 0:
        return 0
    now_m = time.monotonic()
    last_ts = _USER_TRANSLATION_LAST_TS.get(int(user_id))
    if last_ts is None:
        return 0
    elapsed = now_m - float(last_ts)
    if elapsed >= TRANSLATION_COOLDOWN_SECONDS:
        return 0
    return max(1, math.ceil(TRANSLATION_COOLDOWN_SECONDS - elapsed))


def _record_translation_use(user_id: int | None) -> None:
    if user_id and user_id > 0 and TRANSLATION_COOLDOWN_SECONDS > 0:
        _USER_TRANSLATION_LAST_TS.put(int(user_id), time.monotonic())


def _should_emit_cooldown_notice(user_id: int | None) -> bool:
    """Emit at most one chat cooldown warning per active cooldown window to avoid spam."""
    if not user_id or user_id <= 0:
        return True
    now_m = time.monotonic()
    warned_until = _USER_TRANSLATION_WARNED_UNTIL.get(int(user_id))
    if warned_until is not None and now_m < float(warned_until):
        return False
    _USER_TRANSLATION_WARNED_UNTIL.put(
        int(user_id), now_m + max(2.0, TRANSLATION_COOLDOWN_SECONDS)
    )
    return True


def _strip_code_fence(raw_text: str) -> str:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```html"):
        cleaned = cleaned[7:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
    elif cleaned.startswith("```"):
        cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
    return cleaned.strip()


def _format_author_mention_link(author_id: int, author_name: str) -> str:
    safe_name = html.escape(author_name or "User")
    if author_id < 0:
        chat_id_str = str(author_id)
        if chat_id_str.startswith("-100"):
            chat_id_str = chat_id_str[4:]
        return f'<b><a href="https://t.me/c/{chat_id_str}/999999999">{safe_name}</a></b>'
    return f'<b><a href="tg://user?id={author_id}">{safe_name}</a></b>'


async def _run_gemini_translation(text_to_translate: str, target_language: str) -> str:
    """Translate `text_to_translate` into `target_language` via `gemini-3.5-flash-lite` (minimal thinking)."""
    prompt = (
        f"Translate this message into {target_language}. Respond ONLY with the translated text, "
        f"no additional commentary. Preserve any existing formatting and adapt it to Telegram HTML "
        f"(use <b>, <i>, <a>, <code>, <pre>). Do not wrap the response in markdown code blocks:\n\n"
        f"{text_to_translate}"
    )
    raw = await generate_text(
        prompt,
        model=GEMINI_TRANSLATION_MODEL,
        thinking_level="minimal",
        max_output_tokens=TRANSLATION_MAX_OUTPUT_TOKENS,
    )
    return _strip_code_fence(raw)


async def _typing_indicator_job(context: CallbackContext):
    """Job to continually send typing indicator."""
    chat_id = context.job.data.get("chat_id")
    message_thread_id = context.job.data.get("message_thread_id")

    try:
        await context.bot.send_chat_action(
            chat_id=chat_id,
            action=ChatAction.TYPING,
            message_thread_id=message_thread_id,
        )
    except Exception as e:  # pylint: disable=broad-except
        logger.warning("Failed to send typing action: %s", e)


async def _translate_message(
    update: Update,
    context: CallbackContext,
    target_language: str,
    lang_code: str,
    *,
    command_label: str | None = None,
):
    """Generic function to handle translating a message to a target language."""
    if not update.effective_user or not update.message or not update.effective_chat:
        return

    if (
        getattr(update.effective_user, "is_bot", True)
        and not update.message.sender_chat
    ):
        return

    cache_lang_code = _canonical_lang_code(lang_code)
    cmd_name = command_label or lang_code
    chat_id = update.effective_chat.id

    command_user = update.effective_user
    command_user_name = command_user.first_name + (
        f" {command_user.last_name}" if getattr(command_user, "last_name", None) else ""
    )
    command_user_id = command_user.id

    text_to_translate = ""
    reply_target_msg = update.message.reply_to_message

    # Determine if it's a topic root message
    is_topic_root = False
    if reply_target_msg and update.effective_chat.is_forum:
        thread_id = update.message.message_thread_id
        if thread_id is None:
            thread_id = reply_target_msg.message_thread_id

        if (thread_id is None and reply_target_msg.message_id == 1) or (
            thread_id is not None and reply_target_msg.message_id == thread_id
        ):
            is_topic_root = True

    if is_topic_root:
        reply_target_msg = None

    author_name = command_user_name
    author_id = command_user_id
    should_reply_to_target = False
    target_msg_id = None
    is_inline_custom_text = bool(context.args)

    if is_inline_custom_text:
        base_html = (
            getattr(update.message, "text_html", update.message.text)
            or getattr(update.message, "caption_html", update.message.caption)
            or ""
        )

        # Split off the command (e.g. "/es") and take the rest of the HTML payload
        parts = base_html.split(maxsplit=1)
        text_to_translate = parts[1] if len(parts) > 1 else ""

        if reply_target_msg:
            should_reply_to_target = True
            target_msg_id = reply_target_msg.message_id
    elif reply_target_msg:
        text_to_translate = (
            getattr(reply_target_msg, "text_html", reply_target_msg.text)
            or getattr(reply_target_msg, "caption_html", reply_target_msg.caption)
            or ""
        )
        should_reply_to_target = True
        target_msg_id = reply_target_msg.message_id

        is_chained = False
        # Check if the target message was actually sent by the bot (a previous translation)
        if getattr(reply_target_msg.from_user, "id", None) == context.bot.id:
            link = await db.get_translation_link(chat_id, reply_target_msg.message_id)
            if link:
                is_chained = True
                target_msg_id = link["original_message_id"]
                author_id = link["author_id"]
                author_name = link["author_name"]

                # Retrieve the true original text to translate again
                original_text = await db.get_translation_original_text(
                    chat_id, target_msg_id
                )
                if original_text:
                    text_to_translate = original_text

        if not is_chained and (
            not target_msg_id or target_msg_id == reply_target_msg.message_id
        ):
            # Normal extraction if it wasn't a bot translation chained message
            if reply_target_msg.sender_chat:
                author_id = reply_target_msg.sender_chat.id
                author_name = (
                    reply_target_msg.sender_chat.title
                    or reply_target_msg.sender_chat.username
                    or f"Channel {author_id}"
                )
            elif reply_target_msg.from_user:
                target_user = reply_target_msg.from_user
                author_name = target_user.first_name + (
                    f" {target_user.last_name}"
                    if getattr(target_user, "last_name", None)
                    else ""
                )
                author_id = target_user.id

    if not text_to_translate:
        await update.message.reply_text(
            f"Please reply to a message with `/{cmd_name}` or type `/{cmd_name} <text>` to translate.",
            parse_mode="Markdown",
        )
        return

    over_cap, vis_len = _is_over_length_cap(text_to_translate)
    if over_cap:
        await update.message.reply_text(
            f"⚠️ That message is too long to translate ({vis_len:,} characters; max {TRANSLATION_MAX_CHARS:,}).",
        )
        return

    rem_cd = _check_translation_cooldown(command_user_id)
    if rem_cd > 0:
        if _should_emit_cooldown_notice(command_user_id):
            warn_msg = await update.message.reply_text(
                f"⏳ Please wait {rem_cd}s before translating again."
            )
            if context.job_queue:
                context.job_queue.run_once(
                    _delete_message_job,
                    when=max(4, rem_cd + 1),
                    data={"chat_id": chat_id, "message_id": warn_msg.message_id},
                )
        return

    thread_id = update.message.message_thread_id
    if thread_id is None and reply_target_msg:
        thread_id = reply_target_msg.message_thread_id

    # 1. Check PostgreSQL + in-memory translation cache BEFORE calling Gemini!
    cached_text: str | None = None
    if not is_inline_custom_text and should_reply_to_target and target_msg_id:
        stored_orig = await db.get_translation_original_text(chat_id, target_msg_id)
        if stored_orig is None or stored_orig == text_to_translate:
            cached_text = await db.get_translation(
                chat_id, target_msg_id, cache_lang_code
            )
    if not cached_text:
        cached_text = _INLINE_TRANSLATION_CACHE.get(
            (cache_lang_code, text_to_translate)
        )

    lang_header = FLAG_MAP.get(target_language, f"[{target_language}]")
    mention_link = _format_author_mention_link(author_id, author_name)

    if cached_text:
        _record_translation_use(command_user_id)
        final_message = (
            f"<b>{lang_header}</b>\n<blockquote>{mention_link}\n{cached_text}</blockquote>"
        )
        send_kwargs = {
            "chat_id": chat_id,
            "message_thread_id": thread_id,
            "text": final_message,
            "parse_mode": "HTML",
        }
        if should_reply_to_target and target_msg_id:
            send_kwargs["reply_to_message_id"] = target_msg_id

        sent_msg = await context.bot.send_message(**send_kwargs)
        if author_id:
            await db.record_message(chat_id, sent_msg.message_id, author_id)

        cache_root_id = (
            target_msg_id
            if (not is_inline_custom_text and should_reply_to_target and target_msg_id)
            else sent_msg.message_id
        )
        if author_id and author_name:
            await db.link_translation(
                chat_id, sent_msg.message_id, cache_root_id, author_id, author_name
            )
        await db.save_original_translation_text(
            chat_id, cache_root_id, text_to_translate
        )
        await db.save_translation(
            chat_id, cache_root_id, cache_lang_code, cached_text
        )
        if command_user_id and command_user_id > 0:
            try:
                from achievements_engine import schedule_counter_and_achievement_check

                schedule_counter_and_achievement_check(
                    command_user_id,
                    "cmd_translate",
                    delta=1,
                    display_name=command_user_name,
                )
            except Exception:
                pass
        return

    if not get_gemini_client():
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=update.message.message_thread_id,
            text="Translation is currently unavailable (API key not configured).",
        )
        return

    _record_translation_use(command_user_id)

    typing_job = None
    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    action_thread_id = (thread_id or 1) if is_forum else None

    await context.bot.send_chat_action(
        chat_id=chat_id,
        action=ChatAction.TYPING,
        message_thread_id=action_thread_id,
    )
    if context.job_queue:
        typing_job = context.job_queue.run_repeating(
            _typing_indicator_job,
            interval=4,
            first=4,
            data={
                "chat_id": chat_id,
                "message_thread_id": action_thread_id,
            },
        )

    try:
        translated_text = await _run_gemini_translation(
            text_to_translate, target_language
        )

        if translated_text:
            _INLINE_TRANSLATION_CACHE.put(
                (cache_lang_code, text_to_translate), translated_text
            )
            final_message = (
                f"<b>{lang_header}</b>\n<blockquote>{mention_link}\n{translated_text}</blockquote>"
            )

            send_kwargs = {
                "chat_id": chat_id,
                "message_thread_id": thread_id,
                "text": final_message,
                "parse_mode": "HTML",
            }
            if should_reply_to_target and target_msg_id:
                send_kwargs["reply_to_message_id"] = target_msg_id

            sent_msg = await context.bot.send_message(**send_kwargs)

            # Record message for CXP attribution and translation linkage
            if author_id:
                await db.record_message(chat_id, sent_msg.message_id, author_id)

            # For inline custom text (`/es hello`), anchor cache to `sent_msg.message_id` so we never
            # overwrite a replied-to message's own original text or cached translation.
            cache_root_id = (
                target_msg_id
                if (not is_inline_custom_text and should_reply_to_target and target_msg_id)
                else sent_msg.message_id
            )

            if author_id and author_name:
                await db.link_translation(
                    chat_id,
                    sent_msg.message_id,
                    cache_root_id,
                    author_id,
                    author_name,
                )

            # Ensure the `translations` row exists first, then persist the `lang_<code>` column!
            await db.save_original_translation_text(
                chat_id, cache_root_id, text_to_translate
            )
            await db.save_translation(
                chat_id, cache_root_id, cache_lang_code, translated_text
            )

            if command_user_id and command_user_id > 0:
                try:
                    from achievements_engine import schedule_counter_and_achievement_check

                    schedule_counter_and_achievement_check(
                        command_user_id,
                        "cmd_translate",
                        delta=1,
                        display_name=command_user_name,
                    )
                except Exception:
                    pass
        else:
            await context.bot.send_message(
                chat_id=chat_id,
                message_thread_id=thread_id,
                text="Failed to generate translation.",
            )

    except Exception as e:  # pylint: disable=broad-except
        logger.error("Error during translation to %s: %s", target_language, e)
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=thread_id,
            text="An error occurred while trying to translate the message.",
        )
    finally:
        if typing_job:
            typing_job.schedule_removal()


# Feature wrappers
async def translate_en_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "English", "en")


async def translate_pt_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Portuguese", "pt")


async def translate_id_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Indonesian", "id")


async def translate_ru_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Russian", "ru")


async def translate_es_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Spanish", "es")


async def translate_fr_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "French", "fr")


async def translate_fa_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Persian", "fa")


async def translate_tr_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Turkish", "tr")


async def translate_uk_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Ukrainian", "uk")


async def translate_nl_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Dutch", "nl")


async def translate_el_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Greek", "el")


async def translate_sk_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Slovak", "sk")


async def translate_de_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "German", "de")


async def translate_it_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Italian", "it")


async def translate_hi_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Hindi", "hi")


async def translate_da_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Dari", "da")


async def translate_dr_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Dari", "da", command_label="dr")


async def translate_ja_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Japanese", "ja")


async def translate_ar_cmd(update: Update, context: CallbackContext):
    await _translate_message(update, context, "Arabic", "ar")


async def _delete_message_job(context: CallbackContext):
    """Job to automatically delete a message."""
    chat_id = context.job.data.get("chat_id")
    message_id = context.job.data.get("message_id")
    try:
        await context.bot.delete_message(chat_id=chat_id, message_id=message_id)
    except Exception:  # pylint: disable=broad-except
        pass


async def translate_interactive_cmd(update: Update, context: CallbackContext):
    """Handler for the /translate command providing an interactive inline keyboard."""
    if not update.effective_user or not update.message or not update.effective_chat:
        return

    reply = update.message.reply_to_message

    # Determine if it's a topic root message
    is_topic_root = False
    if reply and update.effective_chat.is_forum:
        thread_id = update.message.message_thread_id
        if thread_id is None:
            thread_id = reply.message_thread_id

        if (thread_id is None and reply.message_id == 1) or (
            thread_id is not None and reply.message_id == thread_id
        ):
            is_topic_root = True

    if is_topic_root:
        reply = None

    if not reply or context.args:
        thread_id = update.message.message_thread_id
        if thread_id is None and update.message.reply_to_message:
            thread_id = update.message.reply_to_message.message_thread_id

        send_thread_id = thread_id
        if update.effective_chat.is_forum and thread_id is None:
            send_thread_id = 1

        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=send_thread_id,
            text=(
                "The `/translate` command only works as a reply with no extra text. "
                "Please reply to a message with `/translate` to choose a language."
            ),
            parse_mode="Markdown",
        )
        return

    thread_id = update.message.message_thread_id
    if thread_id is None and reply:
        thread_id = reply.message_thread_id

    send_thread_id = thread_id
    if update.effective_chat.is_forum and thread_id is None:
        send_thread_id = 1

    text_to_translate = (
        getattr(reply, "text_html", reply.text)
        or getattr(reply, "caption_html", reply.caption)
        or ""
    )
    if not text_to_translate:
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=send_thread_id,
            text="The replied message does not contain text.",
        )
        return

    target_msg_id = reply.message_id
    if getattr(reply.from_user, "id", None) == context.bot.id:
        link = await db.get_translation_link(update.effective_chat.id, reply.message_id)
        if link:
            target_msg_id = link["original_message_id"]

            original_text = await db.get_translation_original_text(
                update.effective_chat.id, target_msg_id
            )
            if original_text:
                text_to_translate = original_text

    over_cap, vis_len = _is_over_length_cap(text_to_translate)
    if over_cap:
        await context.bot.send_message(
            chat_id=update.effective_chat.id,
            message_thread_id=send_thread_id,
            text=f"⚠️ That message is too long to translate ({vis_len:,} characters; max {TRANSLATION_MAX_CHARS:,}).",
            reply_to_message_id=update.message.message_id,
        )
        return

    rem_cd = _check_translation_cooldown(update.effective_user.id)
    if rem_cd > 0:
        if _should_emit_cooldown_notice(update.effective_user.id):
            warn_msg = await context.bot.send_message(
                chat_id=update.effective_chat.id,
                message_thread_id=send_thread_id,
                text=f"⏳ Please wait {rem_cd}s before translating again.",
                reply_to_message_id=update.message.message_id,
            )
            if context.job_queue:
                context.job_queue.run_once(
                    _delete_message_job,
                    when=max(4, rem_cd + 1),
                    data={"chat_id": update.effective_chat.id, "message_id": warn_msg.message_id},
                )
        return

    # Store the original text in DB to retrieve it during callback
    chat_id = update.effective_chat.id
    message_id = target_msg_id
    await db.save_original_translation_text(chat_id, message_id, text_to_translate)

    # Build Keyboard (3 per line)
    # Callback data format: tr_{chat_id}_{message_id}_{lang}
    keyboard = [
        [
            InlineKeyboardButton(
                "🇺🇸 [EN]", callback_data=f"tr_{chat_id}_{message_id}_en"
            ),
            InlineKeyboardButton(
                "🇲🇽 [ES]", callback_data=f"tr_{chat_id}_{message_id}_es"
            ),
            InlineKeyboardButton(
                "🇫🇷 [FR]", callback_data=f"tr_{chat_id}_{message_id}_fr"
            ),
        ],
        [
            InlineKeyboardButton(
                "🇩🇪 [DE]", callback_data=f"tr_{chat_id}_{message_id}_de"
            ),
            InlineKeyboardButton(
                "🇮🇹 [IT]", callback_data=f"tr_{chat_id}_{message_id}_it"
            ),
            InlineKeyboardButton(
                "🇳🇱 [NL]", callback_data=f"tr_{chat_id}_{message_id}_nl"
            ),
        ],
        [
            InlineKeyboardButton(
                "🇵🇹 [PT]", callback_data=f"tr_{chat_id}_{message_id}_pt"
            ),
            InlineKeyboardButton(
                "🇷🇺 [RU]", callback_data=f"tr_{chat_id}_{message_id}_ru"
            ),
            InlineKeyboardButton(
                "🇺🇦 [UK]", callback_data=f"tr_{chat_id}_{message_id}_uk"
            ),
        ],
        [
            InlineKeyboardButton(
                "🇬🇷 [EL]", callback_data=f"tr_{chat_id}_{message_id}_el"
            ),
            InlineKeyboardButton(
                "🇸🇰 [SK]", callback_data=f"tr_{chat_id}_{message_id}_sk"
            ),
            InlineKeyboardButton(
                "🇹🇷 [TR]", callback_data=f"tr_{chat_id}_{message_id}_tr"
            ),
        ],
        [
            InlineKeyboardButton(
                "🇮🇷 [FA]", callback_data=f"tr_{chat_id}_{message_id}_fa"
            ),
            InlineKeyboardButton(
                "🇮🇩 [ID]", callback_data=f"tr_{chat_id}_{message_id}_id"
            ),
            InlineKeyboardButton(
                "🇮🇳 [HI]", callback_data=f"tr_{chat_id}_{message_id}_hi"
            ),
        ],
        [
            InlineKeyboardButton(
                "🇦🇫 [DA]", callback_data=f"tr_{chat_id}_{message_id}_da"
            ),
            InlineKeyboardButton(
                "🇯🇵 [JA]", callback_data=f"tr_{chat_id}_{message_id}_ja"
            ),
            InlineKeyboardButton(
                "🇸🇦 [AR]", callback_data=f"tr_{chat_id}_{message_id}_ar"
            ),
        ],
    ]

    await context.bot.send_message(
        chat_id=chat_id,
        message_thread_id=thread_id,
        text="Select a language to translate to:",
        reply_markup=InlineKeyboardMarkup(keyboard),
        reply_to_message_id=reply.message_id,
    )


async def translate_callback(update: Update, context: CallbackContext):
    """Handle callback button presses from the interactive /translate keyboard."""
    query = update.callback_query
    if not query or not query.data or not query.data.startswith("tr_"):
        return

    clicker_id = query.from_user.id if query.from_user else None
    rem_cd = _check_translation_cooldown(clicker_id)
    if rem_cd > 0:
        await query.answer(
            f"⏳ Please wait {rem_cd}s before translating again.", show_alert=True
        )
        return

    # Parse tr_{chat_id}_{message_id}_{lang}
    parts = query.data.split("_")
    if len(parts) != 4:
        await query.answer("Invalid callback data.", show_alert=True)
        return

    chat_id = int(parts[1])
    message_id = int(parts[2])
    lang_code = parts[3]
    cache_lang_code = _canonical_lang_code(lang_code)

    target_language = LANG_CODE_TO_NAME.get(lang_code) or LANG_CODE_TO_NAME.get(
        cache_lang_code
    )
    if not target_language:
        await query.answer("Unsupported language.", show_alert=True)
        return

    # Delete the button menu message once validated
    try:
        if query.message:
            await query.message.delete()
    except Exception:
        pass

    # Extract original author info for the header
    target_msg = query.message.reply_to_message if query.message else None
    if target_msg:
        if getattr(target_msg.from_user, "id", None) == context.bot.id:
            link = await db.get_translation_link(chat_id, target_msg.message_id)
            if link:
                author_id = link["author_id"]
                author_name = link["author_name"]
            else:
                author_id = context.bot.id
                author_name = context.bot.first_name
        elif target_msg.sender_chat:
            author_id = target_msg.sender_chat.id
            author_name = (
                target_msg.sender_chat.title
                or target_msg.sender_chat.username
                or f"Channel {author_id}"
            )
        elif target_msg.from_user:
            author_id = target_msg.from_user.id
            author_name = target_msg.from_user.first_name + (
                f" {target_msg.from_user.last_name}"
                if target_msg.from_user.last_name
                else ""
            )
        else:
            author_id = 0
            author_name = "User"
    else:
        author_id = 0
        author_name = "User"

    thread_id = query.message.message_thread_id if query.message else None
    if thread_id is None and target_msg:
        thread_id = target_msg.message_thread_id

    # Check cache first
    cached_text = await db.get_translation(chat_id, message_id, cache_lang_code)
    mention_link = _format_author_mention_link(author_id, author_name)
    lang_header = FLAG_MAP.get(target_language, f"[{target_language}]")

    if cached_text:
        _record_translation_use(clicker_id)
        final_message = (
            f"<b>{lang_header}</b>\n<blockquote>{mention_link}\n{cached_text}</blockquote>"
        )
        sent_msg = await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=thread_id,
            text=final_message,
            parse_mode="HTML",
            reply_to_message_id=message_id,
        )
        if author_id:
            await db.record_message(chat_id, sent_msg.message_id, author_id)
        if author_name and author_id:
            await db.link_translation(
                chat_id, sent_msg.message_id, message_id, author_id, author_name
            )
        return

    # Load original text to translate
    original_text = await db.get_translation_original_text(chat_id, message_id)
    if not original_text:
        await query.answer(
            "Could not find the original message to translate. It may have expired.",
            show_alert=True,
        )
        return

    over_cap, vis_len = _is_over_length_cap(original_text)
    if over_cap:
        await query.answer(
            f"Message is too long to translate ({vis_len:,} chars; max {TRANSLATION_MAX_CHARS:,}).",
            show_alert=True,
        )
        return

    cached_inline = _INLINE_TRANSLATION_CACHE.get((cache_lang_code, original_text))
    if cached_inline:
        _record_translation_use(clicker_id)
        await db.save_translation(chat_id, message_id, cache_lang_code, cached_inline)
        final_message = (
            f"<b>{lang_header}</b>\n<blockquote>{mention_link}\n{cached_inline}</blockquote>"
        )
        sent_msg = await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=thread_id,
            text=final_message,
            parse_mode="HTML",
            reply_to_message_id=message_id,
        )
        if author_id:
            await db.record_message(chat_id, sent_msg.message_id, author_id)
        if author_name and author_id:
            await db.link_translation(
                chat_id, sent_msg.message_id, message_id, author_id, author_name
            )
        return

    if not get_gemini_client():
        await query.answer(
            "Translation is currently unavailable (API key not configured).",
            show_alert=True,
        )
        return

    _record_translation_use(clicker_id)

    typing_job = None
    if update.effective_chat:
        is_forum = bool(getattr(update.effective_chat, "is_forum", False))
        action_thread_id = (thread_id or 1) if is_forum else None

        try:
            await context.bot.send_chat_action(
                chat_id=chat_id,
                action=ChatAction.TYPING,
                message_thread_id=action_thread_id,
            )
        except Exception as e:  # pylint: disable=broad-except
            logger.warning("Initial typing indicator failed: %s", e)

        if context.job_queue:
            typing_job = context.job_queue.run_repeating(
                _typing_indicator_job,
                interval=4,
                first=4,
                data={
                    "chat_id": chat_id,
                    "message_thread_id": action_thread_id,
                },
            )

    try:
        translated_text = await _run_gemini_translation(
            original_text, target_language
        )

        if translated_text:
            _INLINE_TRANSLATION_CACHE.put(
                (cache_lang_code, original_text), translated_text
            )
            root_msg_id = message_id
            if target_msg and getattr(target_msg.from_user, "id", None) == context.bot.id:
                link = await db.get_translation_link(chat_id, message_id)
                if link:
                    root_msg_id = link["original_message_id"]

            # Ensure original text row exists under root_msg_id, then persist cached translation
            await db.save_original_translation_text(chat_id, root_msg_id, original_text)
            await db.save_translation(
                chat_id, root_msg_id, cache_lang_code, translated_text
            )
            if root_msg_id != message_id:
                await db.save_translation(
                    chat_id, message_id, cache_lang_code, translated_text
                )

            final_message = (
                f"<b>{lang_header}</b>\n<blockquote>{mention_link}\n{translated_text}</blockquote>"
            )
            sent_msg = await context.bot.send_message(
                chat_id=chat_id,
                message_thread_id=thread_id,
                text=final_message,
                parse_mode="HTML",
                reply_to_message_id=message_id,
            )

            if author_id:
                await db.record_message(chat_id, sent_msg.message_id, author_id)
            if author_name and author_id:
                await db.link_translation(
                    chat_id, sent_msg.message_id, root_msg_id, author_id, author_name
                )

            if query.from_user and not getattr(query.from_user, "is_bot", True):
                try:
                    from achievements_engine import schedule_counter_and_achievement_check

                    schedule_counter_and_achievement_check(
                        query.from_user.id, "cmd_translate", delta=1
                    )
                except Exception:
                    pass
        else:
            await query.answer("Failed to generate translation.", show_alert=True)

    except Exception as e:  # pylint: disable=broad-except
        logger.error(
            "Error during interactive translation callback to %s: %s",
            target_language,
            e,
        )
        await query.answer(
            "An error occurred while generating the translation.", show_alert=True
        )
    finally:
        if typing_job:
            typing_job.schedule_removal()
