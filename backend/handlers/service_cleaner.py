import asyncio
import logging
from telegram import Bot, InlineKeyboardButton, InlineKeyboardMarkup, Message, Update
from telegram.constants import ParseMode
from telegram.error import BadRequest, TelegramError
from telegram.ext import ContextTypes

from database import db

logger = logging.getLogger(__name__)


def _is_linked_channel_message(msg: Message | None, channel_id: int | None) -> bool:
    """Return True if `msg` is an auto-forwarded post from the attached broadcast channel."""
    if not msg:
        return False
    if getattr(msg, "is_automatic_forward", False):
        return True
    sender_chat = getattr(msg, "sender_chat", None)
    if sender_chat and channel_id and int(sender_chat.id) == int(channel_id):
        return True
    return False


async def _unpin_auto_forward_with_retries(
    bot: Bot,
    chat_id: int,
    forwarded_msg_id: int,
) -> None:
    """
    Unpin an auto-forwarded channel post in `chat_id` (leaving the post itself in chat!)
    and ensure `app_pinned_message_id` remains the sole top pinned bar.
    Retries briefly because Telegram applies linked-channel auto-pins asynchronously (~0.1-2s).
    """
    for idx, delay in enumerate((0.25, 1.5, 4.5)):
        await asyncio.sleep(delay)
        try:
            await bot.unpin_chat_message(chat_id=chat_id, message_id=forwarded_msg_id)
        except BadRequest:
            # Not pinned yet, or already unpinned on an earlier pass
            pass
        except TelegramError as err:
            logger.debug("unpin_chat_message retry %d for %s failed: %s", idx + 1, forwarded_msg_id, err)

        # On the final pass, inspect the chat's active top pin to catch media-group sibling pins
        # and re-assert the App Perma-Pin if no pin is currently active.
        if idx == 2:
            try:
                config = await db.get_config()
                if not config:
                    return
                channel_id = config.get("channel_id")
                app_pin_id = config.get("app_pinned_message_id")

                chat = await bot.get_chat(chat_id)
                top_pin = getattr(chat, "pinned_message", None)
                if _is_linked_channel_message(top_pin, channel_id) and top_pin:
                    try:
                        await bot.unpin_chat_message(
                            chat_id=chat_id, message_id=top_pin.message_id
                        )
                    except TelegramError:
                        pass
                    chat = await bot.get_chat(chat_id)
                    top_pin = getattr(chat, "pinned_message", None)

                if app_pin_id and top_pin is None:
                    try:
                        await bot.pin_chat_message(
                            chat_id=chat_id,
                            message_id=int(app_pin_id),
                            disable_notification=True,
                        )
                    except TelegramError as repin_err:
                        logger.warning("Could not re-assert app perma-pin #%s: %s", app_pin_id, repin_err)
            except Exception as check_err:
                logger.debug("Final channel auto-pin verification failed: %s", check_err)


async def clean_channel_auto_forward_pin(
    update: Update, context: ContextTypes.DEFAULT_TYPE
) -> None:
    """
    Triggered whenever Telegram auto-forwards a post from the attached broadcast channel
    into the main discussion group (`filters.IS_AUTOMATIC_FORWARD`).
    Removes Telegram's automatic pin so only the Mini App perma-pin stays pinned at the top.
    """
    msg = update.message
    if not msg or not update.effective_chat:
        return

    config = await db.get_config()
    main_group_id = config.get("main_group_id") if config else None
    if not main_group_id or int(update.effective_chat.id) != int(main_group_id):
        return

    asyncio.create_task(
        _unpin_auto_forward_with_retries(
            context.bot,
            int(main_group_id),
            int(msg.message_id),
        )
    )


async def clean_service_messages(
    update: Update, context: ContextTypes.DEFAULT_TYPE
) -> None:
    """Delete service messages (and unpin if a service notice indicates an attached-channel auto-pin)."""
    msg = update.message
    if not msg:
        return

    try:
        pinned = getattr(msg, "pinned_message", None)
        if pinned and update.effective_chat:
            config = await db.get_config()
            main_group_id = config.get("main_group_id") if config else None
            channel_id = config.get("channel_id") if config else None
            if (
                main_group_id
                and int(update.effective_chat.id) == int(main_group_id)
                and _is_linked_channel_message(pinned, channel_id)
            ):
                asyncio.create_task(
                    _unpin_auto_forward_with_retries(
                        context.bot,
                        int(main_group_id),
                        int(pinned.message_id),
                    )
                )
    except Exception as err:
        logger.debug("Error checking pinned_message inside clean_service_messages: %s", err)

    try:
        await msg.delete()
    except Exception:
        pass


async def ensure_app_perma_pin(
    bot: Bot,
    *,
    force_repost: bool = False,
) -> int | None:
    """
    Ensure the persistent Mini App launcher message is posted and pinned in `main_group_id`,
    and clear away any active auto-pinned post from the attached broadcast channel.
    """
    config = await db.get_config()
    if not config or not config.get("main_group_id"):
        return None

    main_group_id = int(config["main_group_id"])
    channel_id = config.get("channel_id")
    existing_pin_id = config.get("app_pinned_message_id")

    # Clean away any currently top-pinned linked-channel post first
    try:
        chat = await bot.get_chat(main_group_id)
        top_pin = getattr(chat, "pinned_message", None)
        if _is_linked_channel_message(top_pin, channel_id) and top_pin:
            try:
                await bot.unpin_chat_message(
                    chat_id=main_group_id, message_id=top_pin.message_id
                )
            except TelegramError:
                pass
            chat = await bot.get_chat(main_group_id)
            top_pin = getattr(chat, "pinned_message", None)
    except Exception as err:
        logger.warning("Could not inspect main_group_id chat pin state: %s", err)
        top_pin = None

    bot_uname = (bot.username or "").lstrip("@")
    if not bot_uname:
        me = await bot.get_me()
        bot_uname = (me.username or "symmcitybot").lstrip("@")

    # Single inline Main Mini App direct-link button so Telegram renders it right inside the sticky top Pinned Bar!
    direct_app_url = f"https://t.me/{bot_uname}?startapp"
    text = "Explore the symm.city Mini App for games, prizes, info, & more!"
    kb = InlineKeyboardMarkup(
        [[InlineKeyboardButton("Open", url=direct_app_url)]]
    )

    if existing_pin_id and not force_repost:
        msg_still_exists = True
        try:
            await bot.edit_message_text(
                chat_id=main_group_id,
                message_id=int(existing_pin_id),
                text=text,
                reply_markup=kb,
            )
        except BadRequest as edit_br:
            if "message is not modified" not in str(edit_br).lower():
                msg_still_exists = False
        except TelegramError:
            pass

        if msg_still_exists:
            if top_pin and int(top_pin.message_id) == int(existing_pin_id):
                return int(existing_pin_id)
            # Try re-pinning the existing message without posting a duplicate message
            try:
                await bot.pin_chat_message(
                    chat_id=main_group_id,
                    message_id=int(existing_pin_id),
                    disable_notification=True,
                )
                return int(existing_pin_id)
            except BadRequest as br:
                logger.info(
                    "Stored app_pinned_message_id #%s can no longer be pinned (%s); posting a fresh perma-pin.",
                    existing_pin_id,
                    br,
                )
            except TelegramError as te:
                logger.warning("Could not re-pin existing app perma-pin #%s: %s", existing_pin_id, te)
                return int(existing_pin_id)

    if existing_pin_id and force_repost:
        try:
            await bot.unpin_chat_message(
                chat_id=main_group_id, message_id=int(existing_pin_id)
            )
        except TelegramError:
            pass

    sent = await bot.send_message(
        chat_id=main_group_id,
        text=text,
        reply_markup=kb,
        disable_notification=True,
    )
    await bot.pin_chat_message(
        chat_id=main_group_id,
        message_id=sent.message_id,
        disable_notification=True,
    )
    await db.update_config(app_pinned_message_id=int(sent.message_id))
    logger.warning(
        "Posted and pinned symm.city Mini App perma-pin #%s in chat %s",
        sent.message_id,
        main_group_id,
    )
    return int(sent.message_id)
