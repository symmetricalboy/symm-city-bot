import asyncio
import html
import io
import logging
import re
from datetime import datetime
from PIL import Image
from telegram import LinkPreviewOptions, Update
from telegram.constants import ChatAction, MessageLimit, ParseMode
from telegram.error import BadRequest
from telegram.ext import CallbackContext

from database import db
from gemini_service import get_gemini_client, parse_chat_file_payload
from handlers.common import is_user_admin
from handlers.cxp import (
    AI_CHAT_COOLDOWN_SECONDS,
    AI_CHAT_CXP,
    AI_CHAT_DAILY_CAP,
    AI_RATE_LIMIT_CACHE,
    _announce_level_up,
    _extract_message_content_and_media,
    award_chat_message_cxp_if_eligible,
    calculate_level,
    extract_file_attachment_info,
    extract_image_file_id,
    extract_message_hidden_urls,
)
from memory_engine import memory_engine

logger = logging.getLogger(__name__)


def _normalize_image_sync(raw: bytes) -> tuple[bytes, str]:
    img = Image.open(io.BytesIO(raw))
    fmt = (img.format or "PNG").upper()
    max_dim = max(img.size)
    if fmt in ("JPEG", "PNG", "WEBP") and max_dim <= 2048 and len(raw) <= 4_000_000:
        mime_map = {
            "JPEG": "image/jpeg",
            "PNG": "image/png",
            "WEBP": "image/webp",
        }
        return raw, mime_map[fmt]

    if max_dim > 2048:
        scale = 2048 / max_dim
        new_size = (int(img.size[0] * scale), int(img.size[1] * scale))
        img = img.resize(new_size, resample=Image.Resampling.LANCZOS)

    out = io.BytesIO()
    if img.mode in ("RGBA", "LA", "P") and len(raw) <= 2_500_000:
        img.convert("RGBA").save(out, format="PNG")
        return out.getvalue(), "image/png"
    img.convert("RGB").save(out, format="JPEG", quality=92)
    return out.getvalue(), "image/jpeg"


def _prepare_telegram_photo_sync(raw: bytes, mime: str) -> tuple[bytes, str]:
    """Ensure generated image fits comfortably within Telegram's 10MB / dimension limits and uploads fast."""
    try:
        img = Image.open(io.BytesIO(raw))
        max_dim = max(img.size)
        if max_dim <= 2048 and len(raw) <= 3_500_000:
            ext = "jpg" if "jpeg" in (mime or "").lower() else "png"
            return raw, f"symm_image.{ext}"

        if max_dim > 2048:
            scale = 2048 / max_dim
            img = img.resize(
                (int(img.size[0] * scale), int(img.size[1] * scale)),
                resample=Image.Resampling.LANCZOS,
            )
        out = io.BytesIO()
        img.convert("RGB").save(out, format="JPEG", quality=93, optimize=True)
        return out.getvalue(), "symm_image.jpg"
    except Exception:
        ext = "jpg" if "jpeg" in (mime or "").lower() else "png"
        return raw, f"symm_image.{ext}"


async def _download_telegram_image(bot, file_id: str | None) -> tuple[bytes, str] | None:
    """Download a Telegram image `file_id` with bounded timeout and normalize off the event loop."""
    if not bot or not file_id:
        return None
    try:
        tg_file = await asyncio.wait_for(bot.get_file(file_id), timeout=12.0)
        raw = bytes(
            await asyncio.wait_for(tg_file.download_as_bytearray(), timeout=20.0)
        )
        if not raw:
            return None
        return await asyncio.to_thread(_normalize_image_sync, raw)
    except Exception as e:
        logger.warning("Failed downloading Telegram image %s: %s", file_id, e)
        return None


TELEGRAM_BOT_DOWNLOAD_LIMIT_BYTES = 20 * 1024 * 1024


async def _download_telegram_file(bot, file_info: dict | None) -> dict | None:
    """
    Download a non-image Telegram file attachment (`.txt`, `.json`, `.pdf`, `.csv`, `.md`, code,
    `.zip`, Office docs, `.svg`, audio/voice) and parse it for Gemini Interactions input.
    """
    if not bot or not file_info or not file_info.get("file_id"):
        return None
    file_id = file_info["file_id"]
    file_name = file_info.get("file_name") or "attachment"
    mime_type = file_info.get("mime_type") or "application/octet-stream"
    declared_size = int(file_info.get("file_size") or 0)

    if declared_size > TELEGRAM_BOT_DOWNLOAD_LIMIT_BYTES:
        return {
            "kind": "too_large",
            "file_name": file_name,
            "mime_type": mime_type,
            "size_bytes": declared_size,
            "text": (
                f"[File `{file_name}` is {declared_size:,} bytes, which exceeds Telegram's "
                f"20 MB Bot API download limit. Ask the user to send a smaller excerpt or `.zip` under 20 MB.]"
            ),
        }

    try:
        tg_file = await asyncio.wait_for(bot.get_file(file_id), timeout=15.0)
        raw = bytes(
            await asyncio.wait_for(tg_file.download_as_bytearray(), timeout=30.0)
        )
        if not raw:
            return None
        return await asyncio.to_thread(
            parse_chat_file_payload, raw, file_name, mime_type
        )
    except Exception as e:
        logger.warning("Failed downloading Telegram file %s (%s): %s", file_name, file_id, e)
        return {
            "kind": "error",
            "file_name": file_name,
            "mime_type": mime_type,
            "size_bytes": declared_size,
            "text": f"[Could not download `{file_name}` from Telegram: {e}]",
        }
def _is_implicit_topic_root(update: Update, reply) -> bool:
    """Return True if `reply` is merely Telegram's implicit forum topic root rather than an explicit user reply."""
    if getattr(reply, "forum_topic_created", None) is not None:
        return True
    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    if not is_forum or not update.message:
        return False
    thread_id = update.message.message_thread_id
    return (thread_id is None and reply.message_id == 1) or (
        thread_id is not None and reply.message_id == thread_id
    )


def _extract_reply_context(update: Update, bot_id: int | None = None) -> dict | None:
    """Extract metadata, text, hidden hyperlink URLs, & image/file attachments of a replied-to message."""
    msg = update.message
    if not msg or not msg.reply_to_message:
        return None

    reply = msg.reply_to_message
    if _is_implicit_topic_root(update, reply):
        return None

    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    reply_text, _, _ = _extract_message_content_and_media(reply, is_forum=is_forum)
    hidden_urls = extract_message_hidden_urls(reply)
    if hidden_urls:
        links_str = " ".join(hidden_urls)
        reply_text = f"{reply_text} [Links: {links_str}]".strip()

    author_id = None
    author_name = "Unknown"

    if reply.sender_chat:
        author_id = reply.sender_chat.id
        author_name = (
            reply.sender_chat.title
            or reply.sender_chat.username
            or f"Channel {author_id}"
        )
    elif reply.from_user:
        author_id = reply.from_user.id
        first = reply.from_user.first_name or ""
        last = getattr(reply.from_user, "last_name", None) or ""
        author_name = f"{first} {last}".strip() or reply.from_user.username or str(author_id)

    is_self_bot = bool(bot_id is not None and author_id == bot_id)

    return {
        "message_id": reply.message_id,
        "author_id": author_id,
        "author_name": author_name,
        "text": reply_text,
        "is_self_bot": is_self_bot,
        "image_file_id": extract_image_file_id(reply),
        "file_attachment": extract_file_attachment_info(reply),
    }


async def _resolve_asker_identity(update: Update) -> tuple[int, str, str | None]:
    """Resolve the asking member's canonical user_id, display name, and username (handling linked channels)."""
    msg = update.message
    if msg and msg.sender_chat and getattr(msg.sender_chat, "type", "") == "channel":
        channel_id = msg.sender_chat.id
        owner_id = await db.get_channel_owner(channel_id)
        if owner_id:
            db_user = await db.get_user(owner_id)
            if db_user:
                return (
                    int(owner_id),
                    db_user.get("display_name") or db_user.get("username") or f"User {owner_id}",
                    db_user.get("username"),
                )
        return (
            int(channel_id),
            msg.sender_chat.title or msg.sender_chat.username or f"Channel {channel_id}",
            msg.sender_chat.username,
        )

    u = update.effective_user
    first = getattr(u, "first_name", "") or ""
    last = getattr(u, "last_name", "") or ""
    full_name = f"{first} {last}".strip() or getattr(u, "username", None) or f"User {u.id}"
    return int(u.id), full_name, getattr(u, "username", None)


async def _run_ask_flow(
    update: Update,
    context: CallbackContext,
    *,
    question: str,
    raw_archive_text: str,
    reply_ctx: dict | None,
    media_type: str | None = None,
    is_command: bool = False,
):
    """Shared execution flow for `/ask`, `/?`, `@bot` mentions, and direct replies to the bot."""
    if not get_gemini_client():
        await update.message.reply_text(
            "The AI agent is currently offline. (API key not configured).",
        )
        return

    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    thread_id = update.message.message_thread_id
    send_thread_id = thread_id if is_forum else None
    action_thread_id = (thread_id or 1) if is_forum else None
    chat_id = update.effective_chat.id

    # Maintain a live Telegram chat action indicator ("typing..." -> "sending photo..." during image gen/edit).
    # In non-forum supergroups, `action_thread_id` MUST be `None` so the indicator stays visible on reply chains.
    current_action = [ChatAction.TYPING]
    action_switch_event = asyncio.Event()
    stop_action = False

    async def _action_pulse_loop():
        while not stop_action:
            action_switch_event.clear()
            sent_action = current_action[0]
            try:
                await context.bot.send_chat_action(
                    chat_id=chat_id,
                    action=sent_action,
                    message_thread_id=action_thread_id,
                )
            except asyncio.CancelledError:
                break
            except Exception as act_err:
                logger.debug("send_chat_action skipped: %s", act_err)
            if stop_action or current_action[0] != sent_action:
                continue
            try:
                await asyncio.wait_for(action_switch_event.wait(), timeout=4.0)
            except asyncio.CancelledError:
                break
            except asyncio.TimeoutError:
                pass

    action_task = asyncio.create_task(_action_pulse_loop())
    await asyncio.sleep(0)

    async def _switch_to_upload_photo():
        current_action[0] = ChatAction.UPLOAD_PHOTO
        action_switch_event.set()

    def _stop_action_pulse():
        nonlocal stop_action
        stop_action = True
        action_switch_event.set()
        if action_task and not action_task.done():
            action_task.cancel()

    try:
        asker_id, asker_name, asker_username = await _resolve_asker_identity(update)

        # Gather any directly attached image on the message and/or replied-to message
        attached_images: list[tuple[bytes, str]] = []
        seen_fids: set[str] = set()

        msg_fid = extract_image_file_id(update.message)
        if msg_fid:
            seen_fids.add(msg_fid)
            dl = await _download_telegram_image(context.bot, msg_fid)
            if dl:
                attached_images.append(dl)

        reply_fid = reply_ctx.get("image_file_id") if reply_ctx else None
        if reply_fid and reply_fid not in seen_fids:
            seen_fids.add(reply_fid)
            dl = await _download_telegram_image(context.bot, reply_fid)
            if dl:
                attached_images.append(dl)

        # Gather any directly attached non-image file (`.txt`, `.json`, `.pdf`, `.csv`, code, `.zip`, etc.)
        attached_files: list[dict] = []
        seen_doc_fids: set[str] = set()

        msg_file_info = extract_file_attachment_info(update.message)
        if msg_file_info and msg_file_info["file_id"] not in seen_doc_fids:
            seen_doc_fids.add(msg_file_info["file_id"])
            dl_file = await _download_telegram_file(context.bot, msg_file_info)
            if dl_file:
                attached_files.append(dl_file)

        reply_file_info = reply_ctx.get("file_attachment") if reply_ctx else None
        if reply_file_info and reply_file_info["file_id"] not in seen_doc_fids:
            seen_doc_fids.add(reply_file_info["file_id"])
            dl_file = await _download_telegram_file(context.bot, reply_file_info)
            if dl_file:
                attached_files.append(dl_file)

        # Append any hidden `text_link` entity URLs on the user's own message so `url_context` sees them
        own_hidden_urls = extract_message_hidden_urls(update.message)
        effective_question = (
            f"{question}\n[Referenced URLs: {' '.join(own_hidden_urls)}]"
            if own_hidden_urls
            else question
        )

        async def _fetch_chat_msg_image(target_msg_id: int) -> tuple[bytes, str] | None:
            fid_map = await db.get_message_media_file_ids(chat_id, [target_msg_id])
            fid = fid_map.get(int(target_msg_id))
            if not fid:
                return None
            return await _download_telegram_image(context.bot, fid)

        async def _fetch_chat_msg_file(target_msg_id: int) -> dict | None:
            rec_map = await db.get_message_file_records(chat_id, [target_msg_id])
            rec = rec_map.get(int(target_msg_id))
            if not rec or not rec.get("media_file_id"):
                return None
            return await _download_telegram_file(
                context.bot,
                {
                    "file_id": rec["media_file_id"],
                    "file_name": rec.get("media_file_name") or "attachment",
                    "mime_type": rec.get("media_mime_type") or "application/octet-stream",
                    "file_size": 0,
                    "media_type": rec.get("media_type") or "document",
                },
            )

        ai_res = await asyncio.wait_for(
            memory_engine.answer_ask_query(
                chat_id=chat_id,
                asker_id=asker_id,
                asker_name=asker_name,
                asker_username=asker_username,
                question=effective_question,
                reply_context=reply_ctx,
                attached_images=attached_images if attached_images else None,
                attached_files=attached_files if attached_files else None,
                fetch_message_image=_fetch_chat_msg_image,
                fetch_message_file=_fetch_chat_msg_file,
                on_image_action=_switch_to_upload_photo,
            ),
            timeout=360.0,
        )

        _stop_action_pulse()

        answer_text = (ai_res.get("text") or "").strip()
        gen_img_bytes: bytes | None = ai_res.get("image_bytes")
        gen_img_mime: str = ai_res.get("image_mime") or "image/png"

        if gen_img_bytes:
            upload_bytes, fname = await asyncio.to_thread(
                _prepare_telegram_photo_sync, gen_img_bytes, gen_img_mime
            )
            try:
                await context.bot.send_chat_action(
                    chat_id=chat_id,
                    action=ChatAction.UPLOAD_PHOTO,
                    message_thread_id=action_thread_id,
                )
            except Exception:
                pass

            visible_caption_len = len(html.unescape(re.sub(r"<[^>]+>", "", answer_text)))
            if visible_caption_len <= MessageLimit.CAPTION_LENGTH:
                try:
                    sent_msg = await context.bot.send_photo(
                        chat_id=chat_id,
                        message_thread_id=send_thread_id,
                        photo=io.BytesIO(upload_bytes),
                        filename=fname,
                        caption=answer_text or None,
                        parse_mode=ParseMode.HTML if answer_text else None,
                        reply_to_message_id=update.message.message_id,
                    )
                except BadRequest as html_err:
                    logger.warning("HTML caption fallback in /ask photo (%s)", html_err)
                    plain_cap = html.unescape(re.sub(r"<[^>]+>", "", answer_text)).strip()
                    sent_msg = await context.bot.send_photo(
                        chat_id=chat_id,
                        message_thread_id=send_thread_id,
                        photo=io.BytesIO(upload_bytes),
                        filename=fname,
                        caption=plain_cap[: MessageLimit.CAPTION_LENGTH] or None,
                        reply_to_message_id=update.message.message_id,
                    )
            else:
                sent_msg = await context.bot.send_photo(
                    chat_id=chat_id,
                    message_thread_id=send_thread_id,
                    photo=io.BytesIO(upload_bytes),
                    filename=fname,
                    reply_to_message_id=update.message.message_id,
                )
                try:
                    visible_follow = html.unescape(re.sub(r"<[^>]+>", "", answer_text))
                    follow_html = (
                        answer_text
                        if len(visible_follow) <= 4000
                        else html.escape(visible_follow[:3997] + "...")
                    )
                    await context.bot.send_message(
                        chat_id=chat_id,
                        message_thread_id=send_thread_id,
                        text=follow_html,
                        parse_mode=ParseMode.HTML,
                        link_preview_options=LinkPreviewOptions(is_disabled=True),
                        reply_to_message_id=sent_msg.message_id,
                    )
                except BadRequest:
                    plain_fallback = html.unescape(re.sub(r"<[^>]+>", "", answer_text))
                    await context.bot.send_message(
                        chat_id=chat_id,
                        message_thread_id=send_thread_id,
                        text=plain_fallback[:3900],
                        link_preview_options=LinkPreviewOptions(is_disabled=True),
                        reply_to_message_id=sent_msg.message_id,
                    )
        else:
            visible_text = html.unescape(re.sub(r"<[^>]+>", "", answer_text))
            if len(visible_text) > 4000:
                answer_text = html.escape(visible_text[:3997] + "...")

            try:
                sent_msg = await context.bot.send_message(
                    chat_id=chat_id,
                    message_thread_id=send_thread_id,
                    text=answer_text,
                    parse_mode=ParseMode.HTML,
                    link_preview_options=LinkPreviewOptions(is_disabled=True),
                    reply_to_message_id=update.message.message_id,
                )
            except BadRequest as html_err:
                logger.warning("HTML parse fallback in /ask (%s); retrying plain text.", html_err)
                plain_fallback = html.unescape(re.sub(r"<[^>]+>", "", answer_text))
                sent_msg = await context.bot.send_message(
                    chat_id=chat_id,
                    message_thread_id=send_thread_id,
                    text=plain_fallback[:3900],
                    link_preview_options=LinkPreviewOptions(is_disabled=True),
                    reply_to_message_id=update.message.message_id,
                )

        # Archive both the user's message and the bot's response (including any Telegram image/file file_id)
        # into `group_chat_messages` so multi-turn follow-ups, file reads, & image edits flow seamlessly!
        try:
            config = await db.get_config()
            main_group_id = config.get("main_group_id") if config else None
            if main_group_id and chat_id == main_group_id:
                archive_fid = msg_fid or (msg_file_info["file_id"] if msg_file_info else None)
                archive_fname = msg_file_info["file_name"] if msg_file_info else None
                archive_fmime = msg_file_info["mime_type"] if msg_file_info else None
                await db.record_group_chat_message(
                    chat_id=chat_id,
                    message_id=update.message.message_id,
                    user_id=asker_id,
                    sender_name=asker_name,
                    sender_username=asker_username,
                    content=raw_archive_text,
                    is_bot=False,
                    reply_to_message_id=reply_ctx["message_id"] if reply_ctx else None,
                    thread_id=thread_id,
                    media_type=media_type or ("photo" if msg_fid else None),
                    media_file_id=archive_fid,
                    media_file_name=archive_fname,
                    media_mime_type=archive_fmime,
                    created_at=update.message.date,
                )
                plain_bot_reply = html.unescape(re.sub(r"<[^>]+>", "", answer_text)).strip()
                if gen_img_bytes:
                    bot_archive_text = f"[Generated Image] {plain_bot_reply}".strip()
                    bot_media_type = "photo"
                    default_tag = "[Generated Image]"
                else:
                    bot_archive_text = plain_bot_reply
                    bot_media_type = None
                    default_tag = ""

                bot_sent_fid = extract_image_file_id(sent_msg)
                bot_me = context.bot
                await db.record_group_chat_message(
                    chat_id=chat_id,
                    message_id=sent_msg.message_id,
                    user_id=bot_me.id,
                    sender_name=getattr(bot_me, "first_name", None) or "symm.city bot",
                    sender_username=getattr(bot_me, "username", None) or "symmcitybot",
                    content=bot_archive_text or default_tag,
                    is_bot=True,
                    reply_to_message_id=update.message.message_id,
                    thread_id=thread_id,
                    media_type=bot_media_type,
                    media_file_id=bot_sent_fid,
                    created_at=sent_msg.date,
                )
                memory_engine.notify_new_message()
        except Exception as log_err:
            logger.warning("Failed to archive /ask exchange: %s", log_err)

        # Award AI Chat CXP (+150 CXP bonus in main group only, 60s cd, max 20/day)
        # plus regular 1/min chat CXP when triggered via slash commands in the main group
        try:
            if asker_id > 0:
                await db.update_user_display_name(asker_id, asker_name, asker_username)
                if is_command:
                    await award_chat_message_cxp_if_eligible(
                        context,
                        chat_id,
                        update.message.message_id,
                        asker_id,
                        asker_name,
                        asker_username,
                        tg_user=update.effective_user,
                    )

                cfg = await db.get_config()
                main_gid = cfg.get("main_group_id") if cfg else None
                now_ai = datetime.now()
                last_ai = AI_RATE_LIMIT_CACHE.get(asker_id)
                ai_off_cd = not last_ai or (now_ai - last_ai).total_seconds() >= AI_CHAT_COOLDOWN_SECONDS
                if main_gid and chat_id == main_gid and ai_off_cd:
                    user_data = await db.get_user(asker_id)
                    if not (user_data and user_data.get("is_blacklisted")):
                        ai_today = await db.count_user_category_events_today(asker_id, "ai_chat")
                        if ai_today < AI_CHAT_DAILY_CAP:
                            AI_RATE_LIMIT_CACHE.put(asker_id, now_ai)
                            current_cxp = (user_data.get("cxp", 0) if user_data else 0) or 0
                            old_level = calculate_level(current_cxp)
                            ai_cxp_ok = await db.update_user_cxp(
                                asker_id,
                                AI_CHAT_CXP,
                                update_timestamp=False,
                                category="ai_chat",
                                sub_type="ai_message",
                                reference_id=update.message.message_id,
                                metadata={
                                    "chat_id": chat_id,
                                    "has_image": bool(attached_images),
                                    "generated_image": bool(gen_img_bytes),
                                },
                            )
                            if ai_cxp_ok:
                                new_level = calculate_level(current_cxp + AI_CHAT_CXP)
                                if new_level > old_level and update.effective_user:
                                    await _announce_level_up(
                                        context, update.effective_user, new_level
                                    )
        except Exception as ai_cxp_err:
            logger.warning("Failed to award AI chat CXP to %s: %s", asker_id, ai_cxp_err)

        # Increment AI usage counters & evaluate achievements asynchronously
        try:
            if asker_id > 0:
                from achievements_engine import (
                    schedule_achievement_check,
                )

                await db.increment_activity_counter(asker_id, "ai_asks", 1)
                if attached_images:
                    await db.increment_activity_counter(asker_id, "ai_vision_queries", 1)
                if gen_img_bytes:
                    await db.increment_activity_counter(asker_id, "ai_images_generated", 1)
                schedule_achievement_check(asker_id, asker_name)
        except Exception:
            pass

    except asyncio.TimeoutError:
        _stop_action_pulse()
        logger.warning("Timed out handling AI chat request for chat %s", chat_id)
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=send_thread_id,
            text="⏳ That request timed out waiting on the AI model — please try again!",
            reply_to_message_id=update.message.message_id,
        )
    except Exception as e:
        _stop_action_pulse()
        logger.error("Error handling AI chat response: %s", e, exc_info=True)
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=send_thread_id,
            text="My connection is experiencing interference right now. Please try again in a moment.",
            reply_to_message_id=update.message.message_id,
        )
    finally:
        _stop_action_pulse()


async def ask_cmd(update: Update, context: CallbackContext):
    """Handle `/ask`, `/?`, `/ai`, `/chat`, `/symm`, and `/bot` (text, photo captions, and replies)."""
    if not update.effective_user or not update.message or not update.effective_chat:
        return

    raw_text = (update.message.text or update.message.caption or "").strip()
    parts = raw_text.split(maxsplit=1)
    question = parts[1].strip() if len(parts) > 1 else ""
    if not question and context.args:
        question = " ".join(context.args).strip()

    bot_id = getattr(context.bot, "id", None)
    reply_ctx = _extract_reply_context(update, bot_id=bot_id)
    has_direct_image = bool(
        extract_image_file_id(update.message)
        or (reply_ctx and reply_ctx.get("image_file_id"))
    )
    direct_file = extract_file_attachment_info(update.message) or (
        reply_ctx.get("file_attachment") if reply_ctx else None
    )

    if not question and direct_file:
        question = f"Read the attached file `{direct_file['file_name']}` and summarize or explain what's inside!"
    elif not question and reply_ctx and reply_ctx.get("text"):
        question = reply_ctx["text"]
    elif not question and has_direct_image:
        question = "Take a look at this image and tell me what you notice!"

    if not question:
        config = await db.get_config()
        img_on = (
            True
            if not config or config.get("image_gen_enabled") is None
            else bool(config.get("image_gen_enabled"))
        )
        hint = (
            "Please provide a prompt after `/ask` or `/?` (or attach/reply to an image, or reply to me directly!), e.g.:\n"
            "`/? Draw a neon cyberpunk skyline of symm.city`"
            if img_on
            else "Please provide a question after `/ask` or `/?` (or reply directly to any message from me!), e.g.:\n"
            "`/? What's everyone been talking about today?`"
        )
        await update.message.reply_text(
            hint,
            parse_mode=ParseMode.MARKDOWN,
        )
        return

    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    _, media_type, _ = _extract_message_content_and_media(update.message, is_forum=is_forum)

    await _run_ask_flow(
        update,
        context,
        question=question,
        raw_archive_text=raw_text or f"/ask {question}",
        reply_ctx=reply_ctx,
        media_type=media_type,
        is_command=True,
    )


async def reply_to_bot_cmd(update: Update, context: CallbackContext):
    """
    Respond contextually (including text, vision, image generation, & image editing) whenever
    a member replies directly to anything sent by the bot OR mentions `@<bot_username>` in the group.
    """
    msg = update.message
    if not update.effective_user or not msg or not update.effective_chat:
        return

    if getattr(update.effective_user, "is_bot", False) and not msg.sender_chat:
        return

    bot_id = getattr(context.bot, "id", None)
    bot_username = (getattr(context.bot, "username", None) or "").lower()

    is_target_this_bot = False
    reply = msg.reply_to_message
    if reply and not _is_implicit_topic_root(update, reply):
        reply_from = getattr(reply, "from_user", None)
        if reply_from:
            reply_username = (getattr(reply_from, "username", None) or "").lower()
            if (bot_id is not None and reply_from.id == bot_id) or (
                bool(bot_username) and reply_username == bot_username
            ):
                is_target_this_bot = True

    raw_body = (msg.text or msg.caption or "").strip()
    is_bot_mentioned = bool(
        bot_username and re.search(rf"@{re.escape(bot_username)}\b", raw_body, flags=re.IGNORECASE)
    )

    if not is_target_this_bot and not is_bot_mentioned:
        return

    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    content, media_type, _ = _extract_message_content_and_media(msg, is_forum=is_forum)
    msg_file_info = extract_file_attachment_info(msg)
    if not content and not msg_file_info:
        return

    cleaned_question = raw_body or content
    if is_bot_mentioned and bot_username:
        cleaned_question = re.sub(
            rf"@{re.escape(bot_username)}\b\s*[,:-]?\s*",
            "",
            cleaned_question,
            count=1,
            flags=re.IGNORECASE,
        ).strip()
    if not cleaned_question and msg_file_info:
        cleaned_question = f"Read the attached file `{msg_file_info['file_name']}` and summarize or explain what's inside!"
    elif not cleaned_question:
        cleaned_question = content

    reply_ctx = _extract_reply_context(update, bot_id=bot_id)
    await _run_ask_flow(
        update,
        context,
        question=cleaned_question,
        raw_archive_text=content,
        reply_ctx=reply_ctx,
        media_type=media_type,
    )


async def refresh_memory_cmd(update: Update, context: CallbackContext):
    """
    Admin-only `/refreshmemory` (aliases: `/compilememory`, `/curatememory`):
    Triggers a complete on-demand run of chat digestion, embedding backfill,
    multi-pass search-grounded memory curation, and exhaustive recompilation
    of all citizen dossiers.
    """
    if not update.effective_user or not update.message or not update.effective_chat:
        return

    if getattr(update.effective_user, "is_bot", True) and not update.message.sender_chat:
        return

    from bot import BOT_OWNER_ID

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    chat_id = update.effective_chat.id
    check_chat_id = main_group_id or chat_id

    actor_id = update.effective_user.id
    is_authorized = bool(BOT_OWNER_ID and actor_id == BOT_OWNER_ID)

    if not is_authorized and update.message.sender_chat:
        sc = update.message.sender_chat
        if main_group_id and sc.id == main_group_id:
            is_authorized = True
        elif getattr(sc, "type", "") == "channel":
            owner_id = await db.get_channel_owner(sc.id)
            if owner_id:
                actor_id = int(owner_id)
                if (BOT_OWNER_ID and actor_id == BOT_OWNER_ID) or await is_user_admin(
                    actor_id, check_chat_id, context
                ):
                    is_authorized = True

    if not is_authorized and await is_user_admin(actor_id, check_chat_id, context):
        is_authorized = True

    if not is_authorized:
        await update.message.reply_text("⛔ Only group admins can run /refreshmemory.")
        return

    if not get_gemini_client():
        await update.message.reply_text(
            "❌ Cannot refresh memory: Gemini API key is not configured."
        )
        return

    if memory_engine.is_manual_refresh_running:
        await update.message.reply_text(
            "⏳ A full Memory Compiler &amp; Dossier refresh is already running — hang tight for the completion summary!",
            parse_mode=ParseMode.HTML,
        )
        return

    is_forum = bool(getattr(update.effective_chat, "is_forum", False))
    thread_id = update.message.message_thread_id
    send_thread_id = thread_id if is_forum else None

    status_msg = await context.bot.send_message(
        chat_id=chat_id,
        message_thread_id=send_thread_id,
        text=(
            "🧠 <b>Memory Compiler &amp; Exhaustive Dossier Refresh Started</b>\n"
            "<i>Initializing full pipeline on <code>gemini-4-helium</code> (High Thinking + Google Search grounding)...</i>"
        ),
        parse_mode=ParseMode.HTML,
        reply_to_message_id=update.message.message_id,
    )

    async def _update_stage(stage_text: str) -> None:
        try:
            await context.bot.edit_message_text(
                chat_id=chat_id,
                message_id=status_msg.message_id,
                text=(
                    "🧠 <b>Memory Compiler &amp; Exhaustive Dossier Refresh Running...</b>\n"
                    f"⏳ {html.escape(stage_text)}"
                ),
                parse_mode=ParseMode.HTML,
            )
        except Exception:
            pass

    try:
        stats = await memory_engine.run_full_memory_refresh(on_progress=_update_stage)
    except Exception as exc:
        logger.exception("Manual /refreshmemory failed: %s", exc)
        err_html = (
            f"❌ <b>Memory Refresh Error:</b> <code>{html.escape(str(exc)[:300])}</code>"
        )
        try:
            await context.bot.edit_message_text(
                chat_id=chat_id,
                message_id=status_msg.message_id,
                text=err_html,
                parse_mode=ParseMode.HTML,
            )
        except Exception:
            await update.message.reply_text(err_html, parse_mode=ParseMode.HTML)
        return

    summary_html = (
        "✅ <b>Memory Compiler &amp; Exhaustive Dossier Refresh Complete</b> "
        f"(<code>{stats['elapsed_seconds']:.1f}s</code>)\n\n"
        f"• <b>Chat Digestion:</b> <code>{stats['undigested_msgs_processed']:,}</code> message(s) across "
        f"<code>{stats['chat_batches_digested']}</code> batch(es)\n"
        f"• <b>Embeddings Backfilled:</b> <code>{stats['embeddings_backfilled']:,}</code>\n"
        f"• <b>Curation Sweeps:</b> <code>{stats['curation_passes']}</code> grounded pass(es)\n"
        f"• <b>Telemetry &amp; Audit Pruned:</b> <code>{stats['purged'] + stats['audited_pruned']:,}</code>\n"
        f"• <b>Semantic Duplicates Consolidated:</b> <code>{stats['merged']:,}</code> "
        f"(<code>{stats['initial_docs']:,}</code> → <code>{stats['final_docs']:,}</code> canonical memories)\n"
        f"• <b>Scores Reweighted / Decayed:</b> <code>{stats['reweighted']:,}</code>\n"
        f"• <b>Citizen Dossiers Recompiled:</b> <code>{stats['dossiers_compiled']} / {stats['total_citizens']}</code> citizens\n\n"
        "<i>Next automatic background curator sweep scheduled in 3 hours.</i>"
    )
    try:
        await context.bot.edit_message_text(
            chat_id=chat_id,
            message_id=status_msg.message_id,
            text=summary_html,
            parse_mode=ParseMode.HTML,
        )
    except Exception:
        await context.bot.send_message(
            chat_id=chat_id,
            message_thread_id=send_thread_id,
            text=summary_html,
            parse_mode=ParseMode.HTML,
            reply_to_message_id=update.message.message_id,
        )
