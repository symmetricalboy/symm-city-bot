import logging
import re
from telegram import Update
from telegram.ext import (
    CommandHandler,
    MessageHandler,
    MessageHandler,
    ConversationHandler,
    CallbackContext,
    CallbackQueryHandler,
    filters,
)

from telegram import InlineKeyboardMarkup, InlineKeyboardButton
import warnings
from telegram.warnings import PTBUserWarning

from database import db
from handlers.service_cleaner import ensure_app_perma_pin

logger = logging.getLogger(__name__)

# Define conversation states
MAIN_GROUP, PUBLIC_CHANNEL, ADMIN_CHANNEL, CXP_TOPIC = range(4)
# Additional states for individual edits
EDIT_MAIN, EDIT_CHANNEL, EDIT_ADMIN, EDIT_WELCOME, EDIT_CXP, EDIT_CHANNEL_FWD, ADD_CHANNEL_ADMIN, REMOVE_CHANNEL_ADMIN, EDIT_RULES = range(4, 13)
MANAGE_BLACKLIST, ADD_BLACKLIST, REMOVE_BLACKLIST = range(13, 16)


async def _extract_topic_id(message) -> int | None:
    """Extract topic ID from a forwarded message or topic link."""
    if getattr(message, "message_thread_id", None):
        return message.message_thread_id

    text = message.text.strip() if message.text else ""
    try:
        return int(text)
    except ValueError:
        pass

    match = re.search(r"t\.me/(?:c/\d+/|[\w_]+/)?(\d+)", text)
    if match:
        try:
            return int(match.group(1))
        except ValueError:
            pass

    return None


async def _resolve_chat_id(input_str: str, context: CallbackContext) -> int | None:
    """Try to resolve a Telegram username to a chat ID. Rejects numeric IDs."""
    if not input_str:
        return None

    # Strip URLs to allow users to paste t.me/ links
    input_str = (
        input_str.replace("https://", "").replace("http://", "").replace("t.me/", "")
    )
    input_str = input_str.rstrip("/").strip()

    # Check if the user tried to input a numeric ID
    try:
        int(input_str)
        # If it parses as an int, they didn't provide a username
        return None
    except ValueError:
        pass

    # Ensure it's formatted as a username
    username = input_str if input_str.startswith("@") else f"@{input_str}"

    try:
        chat = await context.bot.get_chat(username)
        return chat.id
    except Exception as e:
        logger.error(f"Failed to resolve username {username}: {e}")
        return None


def _is_bot_owner(user_id: int | None) -> bool:
    import os

    bot_owner_id_str = os.getenv("BOT_OWNER_ID")
    bot_owner_id = int(bot_owner_id_str) if bot_owner_id_str and bot_owner_id_str.strip().lstrip("-").isdigit() else None
    return bool(bot_owner_id is not None and user_id == bot_owner_id)


def _is_image_gen_enabled(config) -> bool:
    if not config or config.get("image_gen_enabled") is None:
        return True
    return bool(config.get("image_gen_enabled"))


def _build_owner_main_menu(config, *, is_owner: bool) -> tuple[str, InlineKeyboardMarkup]:
    img_on = _is_image_gen_enabled(config)
    img_status_line = (
        "🎨 **AI Image Generation & Editing:** `ENABLED` ✅"
        if img_on
        else "🎨 **AI Image Generation & Editing:** `DISABLED` 🚫"
    )
    pin_id = config.get("app_pinned_message_id") if config else None
    pin_status_line = (
        f"📌 **Group Mini App Perma-Pin:** `Active (#{pin_id})` ✅"
        if pin_id
        else "📌 **Group Mini App Perma-Pin:** `Not posted yet`"
    )
    keyboard = [
        [InlineKeyboardButton("⚙️ Group & Channel", callback_data="group_menu")],
        [InlineKeyboardButton("👥 Manage Channel Admins", callback_data="manage_channel_admins")],
        [InlineKeyboardButton("🛑 Manage Blacklist", callback_data="manage_blacklist")],
    ]
    if is_owner:
        toggle_label = (
            "🎨 Image Generation: ON ✅ (Tap to Disable)"
            if img_on
            else "🎨 Image Generation: OFF 🚫 (Tap to Enable)"
        )
        keyboard.append([InlineKeyboardButton(toggle_label, callback_data="toggle_image_gen")])
        keyboard.append([InlineKeyboardButton("📌 Post / Refresh App Perma-Pin", callback_data="refresh_app_pin")])
    keyboard.append([InlineKeyboardButton("📝 Draft Channel Post", callback_data="start_drafting")])

    welcome_text = (
        "👋 **Owner Menu**\n\n"
        "Your bot is currently configured and active! Use the buttons below to manage settings.\n\n"
        f"{img_status_line}\n"
        f"{pin_status_line}"
    )
    return welcome_text, InlineKeyboardMarkup(keyboard)


async def start(update: Update, context: CallbackContext) -> int:
    """Entry point for the owner. Checks DB and routes to either the setup wizard or the main menu."""
    if update.effective_chat.type != "private":
        return ConversationHandler.END

    if context.args and context.args[0] == "setchannel":
        from handlers.channel_link import set_channel_cmd
        await set_channel_cmd(update, context)
        return ConversationHandler.END

    # Check owner/admin status securely
    user_id = update.effective_user.id
    is_owner = _is_bot_owner(user_id)
    is_allowed = is_owner
    if not is_allowed:
        db_user = await db.get_user(user_id)
        if db_user and db_user.get("is_channel_admin"):
            is_allowed = True
    if not is_allowed:
        await update.message.reply_text("You are not authorized to access the owner menu.")
        return ConversationHandler.END

    # Check database status
    config = await db.get_config()
    is_configured = False
    if config:
        if (
            config.get("main_group_id")
            and config.get("channel_id")
            and config.get("admin_group_id")
        ):
            is_configured = True

    if not is_configured:
        # Auto-start setup wizard mapping
        await update.message.reply_text(
            "⚙️ **Welcome! Let's initialize your bot configuration.**\n\n"
            "**CRITICAL REQUIREMENT:** For security and routing consistency, **ALL** groups and channels "
            "(including the admin group) **MUST HAVE A PUBLIC @USERNAME SET** to be linked "
            "linked to this bot. We strongly advise that you turn on 'Approve New Members' for the admin group "
            "so the public username does not expose it to unauthorized users.\n\n"
            "First, please send me the **@username** of your **main group**.\n\n"
            "Note: You must add me to this group and give me ALL permissions (except 'Remain Anonymous').\n\n"
            "Please send the group @username now (or type /restart to abort):",
            parse_mode="Markdown",
        )
        return MAIN_GROUP
    else:
        welcome_text, reply_markup = _build_owner_main_menu(config, is_owner=is_owner)
        await update.message.reply_text(
            welcome_text, reply_markup=reply_markup, parse_mode="Markdown"
        )
        return ConversationHandler.END


async def group_menu(update: Update, context: CallbackContext) -> int:
    """Show the Group & Channel submenu."""
    query = update.callback_query
    await query.answer()

    keyboard = [
        [InlineKeyboardButton("🔄 Change Main Group", callback_data="edit_main")],
        [InlineKeyboardButton("🔄 Change Channel", callback_data="edit_channel")],
        [InlineKeyboardButton("🔄 Change Admin Group", callback_data="edit_admin")],
        [InlineKeyboardButton("💬 Edit Welcome Msg", callback_data="edit_welcome")],
        [InlineKeyboardButton("💬 Edit Rules Msg", callback_data="edit_rules")],
        [InlineKeyboardButton("🎯 Edit CXP Topic", callback_data="edit_cxp")],
        [InlineKeyboardButton("⚙️ Edit Channel Fwd Topic", callback_data="edit_channel_fwd")],
        [InlineKeyboardButton("🛡️ Check Permissions", callback_data="check_perms")],
        [InlineKeyboardButton("🔙 Back to Main Menu", callback_data="back_main")],
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)

    await query.edit_message_text(
        "⚙️ **Group & Channel Settings**\n\n"
        "Select an option to update individual chat IDs or verify the bot's permissions.",
        reply_markup=reply_markup,
        parse_mode="Markdown",
    )
    return ConversationHandler.END


async def back_to_main(update: Update, context: CallbackContext) -> int:
    """Return to the main owner menu from a submenu."""
    query = update.callback_query
    await query.answer()

    config = await db.get_config()
    is_owner = _is_bot_owner(update.effective_user.id if update.effective_user else None)
    welcome_text, reply_markup = _build_owner_main_menu(config, is_owner=is_owner)

    await query.edit_message_text(
        welcome_text, reply_markup=reply_markup, parse_mode="Markdown"
    )
    return ConversationHandler.END


async def toggle_image_gen(update: Update, context: CallbackContext) -> int:
    """Toggle Nano Banana 3 image generation & editing tools on/off immediately from the Owner Menu."""
    query = update.callback_query
    user_id = update.effective_user.id if update.effective_user else None
    if not _is_bot_owner(user_id):
        await query.answer("Only the bot owner can toggle image generation.", show_alert=True)
        return ConversationHandler.END

    config = await db.get_config()
    current_enabled = _is_image_gen_enabled(config)
    new_enabled = not current_enabled

    try:
        await db.update_config(image_gen_enabled=new_enabled)
    except Exception as e:
        logger.error("Failed to toggle image_gen_enabled: %s", e)
        await query.answer(f"Database update failed: {e}", show_alert=True)
        return ConversationHandler.END

    updated_config = await db.get_config()
    toast = (
        "🎨 Image generation & editing ENABLED."
        if new_enabled
        else "🚫 Image generation & editing DISABLED."
    )
    await query.answer(toast)

    welcome_text, reply_markup = _build_owner_main_menu(updated_config, is_owner=True)
    await query.edit_message_text(
        welcome_text, reply_markup=reply_markup, parse_mode="Markdown"
    )
    return ConversationHandler.END


async def refresh_app_pin(update: Update, context: CallbackContext) -> int:
    """Post or refresh the persistent Mini App pinned launcher message in the main group."""
    query = update.callback_query
    user_id = update.effective_user.id if update.effective_user else None
    if not _is_bot_owner(user_id):
        await query.answer("Only the bot owner can manage the group perma-pin.", show_alert=True)
        return ConversationHandler.END

    try:
        new_pin_id = await ensure_app_perma_pin(context.bot, force_repost=True)
    except Exception as e:
        logger.error("Failed to refresh app perma-pin: %s", e)
        await query.answer(f"Failed to pin message: {e}", show_alert=True)
        return ConversationHandler.END

    if not new_pin_id:
        await query.answer("Main group is not configured yet.", show_alert=True)
        return ConversationHandler.END

    await query.answer(f"📌 Posted & pinned Mini App launcher (#{new_pin_id})!")
    updated_config = await db.get_config()
    welcome_text, reply_markup = _build_owner_main_menu(updated_config, is_owner=True)
    await query.edit_message_text(
        welcome_text, reply_markup=reply_markup, parse_mode="Markdown"
    )
    return ConversationHandler.END


async def get_main_group(update: Update, context: CallbackContext) -> int:
    """Handle main group input and ask for public channel."""
    group_input = update.message.text.strip()
    group_id = await _resolve_chat_id(group_input, context)

    if group_id is None:
        await update.message.reply_text(
            "Could not resolve the group. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return MAIN_GROUP

    context.user_data["main_group"] = group_id

    await update.message.reply_text(
        f"✅ Validated Main Group (ID: `{group_id}`)\n\n"
        "Next, please send me the **@username** of your **channel**.\n\n"
        "Note: You must also add me to this channel as an admin with ALL permissions (except 'Remain Anonymous').\n\n"
        "Please send the channel @username now:",
        parse_mode="Markdown",
    )
    return PUBLIC_CHANNEL


async def get_public_channel(update: Update, context: CallbackContext) -> int:
    """Handle public channel input and ask for admin channel."""
    channel_input = update.message.text.strip()
    channel_id = await _resolve_chat_id(channel_input, context)

    if channel_id is None:
        await update.message.reply_text(
            "Could not resolve the channel. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return PUBLIC_CHANNEL

    context.user_data["public_channel"] = channel_id

    await update.message.reply_text(
        f"✅ Validated Channel (ID: `{channel_id}`)\n\n"
        "Finally, please send me the **@username** of your **admin group**.\n\n"
        "*(Reminder: You must set a public link/username for your admin group so the bot can link to it. "
        "Please turn on 'Approve New Members' in the admin group to keep it secure!)*\n\n"
        "Note: I need ALL admin permissions here as well, except 'Remain Anonymous'.\n\n"
        "Please send the admin group @username now:",
        parse_mode="Markdown",
    )
    return ADMIN_CHANNEL


async def get_admin_channel(update: Update, context: CallbackContext) -> int:
    """Handle admin channel input, save to context, ask for CXP topic."""
    admin_channel_input = update.message.text.strip()
    admin_group_id = await _resolve_chat_id(admin_channel_input, context)

    if admin_group_id is None:
        await update.message.reply_text(
            "Could not resolve the admin group. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return ADMIN_CHANNEL

    context.user_data["admin_channel"] = admin_group_id

    await update.message.reply_text(
        f"✅ Validated Admin Group (ID: `{admin_group_id}`)\n\n"
        "If your group has forum topics enabled, please send the link to your **CXP Topic** or forward a message from it.\n\n"
        "If your group has only a single chat thread without topics, simply type `skip`.\n\n"
        "Please send the topic link or type `skip` now:",
        parse_mode="Markdown",
    )
    return CXP_TOPIC


async def get_cxp_topic(update: Update, context: CallbackContext) -> int:
    """Handle CXP topic input, save config to database, and finish."""
    text_input = update.message.text.strip().lower() if update.message.text else ""
    if text_input in ("skip", "none", "no"):
        topic_id = None
    else:
        topic_id = await _extract_topic_id(update.message)
        if topic_id is None:
            await update.message.reply_text(
                "Could not extract a Topic ID. Please send a valid topic link, forward a message, or type `skip` if you don't use topics."
            )
            return CXP_TOPIC

    main_group_id = context.user_data.get("main_group")
    channel_id = context.user_data.get("public_channel")
    admin_group_id = context.user_data.get("admin_channel")

    try:
        success = await db.update_config(
            main_group_id=main_group_id,
            channel_id=channel_id,
            admin_group_id=admin_group_id,
            cxp_topic_id=topic_id,
        )
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")

        topic_display = f"`{topic_id}`" if topic_id else "None (Single-thread mode)"
        await update.message.reply_text(
            "Configuration Complete!\n\n"
            "I have updated the database with the following settings:\n"
            f"- Main Group: {main_group_id}\n"
            f"- Channel: {channel_id}\n"
            f"- Admin Group: {admin_group_id}\n"
            f"- CXP Topic ID: {topic_display}\n\n"
            "Please ensure I have been added to all of these with ALL permissions (except anonymous).\n"
            "Have a great day!"
        )
    except Exception as e:
        logger.error(f"Failed to update database configuraton: {e}")
        await update.message.reply_text(
            f"An error occurred while saving the configuration to the database. "
            f"Error details: {e}\nPlease check the logs and try again."
        )

    context.user_data.clear()
    return await start(update, context)


async def prompt_edit_main(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new Main Group username."""
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "📝 **Change Main Group**\n\n"
        "Please send me the **@username** of your new **main group**.\n\n"
        "*(Type /restart to cancel this edit and return to the main menu)*",
        parse_mode="Markdown",
    )
    return EDIT_MAIN


async def save_edit_main(update: Update, context: CallbackContext) -> int:
    """Save the new Main Group."""
    group_input = update.message.text.strip()
    group_id = await _resolve_chat_id(group_input, context)

    if group_id is None:
        await update.message.reply_text(
            "Could not resolve the group. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return EDIT_MAIN

    try:
        success = await db.update_config(main_group_id=group_id)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        await update.message.reply_text(
            f"✅ Main Group updated successfully (ID: `{group_id}`).",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update Main Group: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


async def prompt_edit_channel(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new Channel username."""
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "📝 **Change Channel**\n\n"
        "Please send me the **@username** of your new **channel**.\n\n"
        "*(Type /restart to cancel this edit and return to the main menu)*",
        parse_mode="Markdown",
    )
    return EDIT_CHANNEL


async def save_edit_channel(update: Update, context: CallbackContext) -> int:
    """Save the new Channel."""
    channel_input = update.message.text.strip()
    channel_id = await _resolve_chat_id(channel_input, context)

    if channel_id is None:
        await update.message.reply_text(
            "Could not resolve the channel. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return EDIT_CHANNEL

    try:
        success = await db.update_config(channel_id=channel_id)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        await update.message.reply_text(
            f"✅ Channel updated successfully (ID: `{channel_id}`).",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update Channel: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


async def prompt_edit_admin(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new Admin Group username."""
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "📝 **Change Admin Group**\n\n"
        "Please send me the **@username** of your new **admin group**.\n\n"
        "*(Type /restart to cancel this edit and return to the main menu)*",
        parse_mode="Markdown",
    )
    return EDIT_ADMIN


async def save_edit_admin(update: Update, context: CallbackContext) -> int:
    """Save the new Admin Group."""
    admin_input = update.message.text.strip()
    admin_id = await _resolve_chat_id(admin_input, context)

    if admin_id is None:
        await update.message.reply_text(
            "Could not resolve the admin group. Please provide a valid public @username. "
            "(Numeric IDs are no longer supported for security reasons)."
        )
        return EDIT_ADMIN

    try:
        success = await db.update_config(admin_group_id=admin_id)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        await update.message.reply_text(
            f"✅ Admin Group updated successfully (ID: `{admin_id}`).",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update Admin Group: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


async def check_permissions(update: Update, context: CallbackContext) -> int:
    """Check the bot's permissions in the configured chats."""
    query = update.callback_query
    await query.answer()

    config = await db.get_config()
    if not config:
        await query.message.reply_text("Database is unconfigured.")
        return ConversationHandler.END

    main_group_id = config.get("main_group_id")
    channel_id = config.get("channel_id")
    admin_id = config.get("admin_group_id")

    results = []

    # Helper to check a specific chat
    async def _check_chat(chat_id: int, chat_name: str):
        if not chat_id:
            results.append(f"❌ **{chat_name}**: Not Configured")
            return
        try:
            chat = await context.bot.get_chat(chat_id)
            member = await chat.get_member(context.bot.id)

            if member.status == "creator":
                results.append(f"✅ **{chat_name}**: Creator (All Permissions OK)")
                return
            elif member.status == "administrator":
                missing_perms = []

                # Remain Anonymous must be OFF (False or None)
                if getattr(member, "is_anonymous", False):
                    missing_perms.append("Remain Anonymous (MUST BE DISABLED)")

                if chat.type == "channel":
                    if not getattr(member, "can_post_messages", False):
                        missing_perms.append("Post Messages")
                    if not getattr(member, "can_edit_messages", False):
                        missing_perms.append("Edit Messages")
                    if not getattr(member, "can_delete_messages", False):
                        missing_perms.append("Delete Messages")
                else:
                    # Check group permissions
                    group_perms = [
                        ("can_manage_chat", "Manage Chat"),
                        ("can_delete_messages", "Delete Messages"),
                        ("can_manage_video_chats", "Manage Video Chats"),
                        ("can_restrict_members", "Restrict Members"),
                        ("can_promote_members", "Promote Members"),
                        ("can_change_info", "Change Info"),
                        ("can_invite_users", "Invite Users"),
                        ("can_pin_messages", "Pin Messages"),
                    ]
                    # Also check handle topics if applicable
                    # Telegram's API sets `is_forum` to True if Topics are enabled in the supergroup
                    if chat.is_forum:
                        group_perms.append(("can_manage_topics", "Manage Topics"))

                    for attr, name in group_perms:
                        if getattr(member, attr, None) is False:
                            missing_perms.append(name)

                if missing_perms:
                    results.append(
                        f"⚠️ **{chat_name}**: Missing permissions: {', '.join(missing_perms)}"
                    )
                else:
                    results.append(f"✅ **{chat_name}**: Admin Access OK")
            else:
                results.append(
                    f"⚠️ **{chat_name}**: Present, but NOT an Admin. Please promote the bot."
                )
        except Exception as e:
            results.append(
                f"❌ **{chat_name}**: Error Accessing (Is the bot a member?) - `{e}`"
            )

    await _check_chat(main_group_id, "Main Group")
    await _check_chat(channel_id, "Channel")
    await _check_chat(admin_id, "Admin Group")

    cxp_topic_id = config.get("cxp_topic_id")
    if cxp_topic_id:
        results.append(f"✅ **CXP Topic ID Configured**: `{cxp_topic_id}`")
    else:
        results.append("❌ **CXP Topic**: Not Configured")

    report = "🛡️ **Permission Check Results**\n\n" + "\n\n".join(results)

    keyboard = [
        [InlineKeyboardButton("🔄 Check Again", callback_data="check_perms")],
        [InlineKeyboardButton("🔙 Back to Main Menu", callback_data="back_main")],
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)

    await query.edit_message_text(
        report, reply_markup=reply_markup, parse_mode="Markdown"
    )
    return ConversationHandler.END


async def restart(update: Update, context: CallbackContext) -> int:
    """Restart the configuration completely."""
    await update.message.reply_text(
        "Configuration restarted. Type /start to begin again."
    )
    context.user_data.clear()
    return ConversationHandler.END


async def prompt_edit_welcome(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new Welcome Message."""
    query = update.callback_query
    await query.answer()

    config = await db.get_config()
    current_msg = config.get("welcome_message") if config else "Not set"

    await query.message.reply_text(
        f"💬 <b>Change Welcome Message</b>\n\n"
        f"Here is your current welcome message:\n"
        f"----------------------\n"
        f"{current_msg}\n"
        f"----------------------\n\n"
        f"Please send me the <b>new welcome message text</b>. You can use <code>{{mention}}</code> "
        f"to mention the user.\n\n"
        f"<i>(Type /restart to cancel this edit and return to the main menu)</i>",
        parse_mode="HTML",
        disable_web_page_preview=True,
    )
    return EDIT_WELCOME


async def save_edit_welcome(update: Update, context: CallbackContext) -> int:
    """Save the new Welcome Message."""
    welcome_input = getattr(update.message, "text_html", update.message.text)
    if welcome_input:
        welcome_input = welcome_input.strip()

    try:
        success = await db.update_config(welcome_message=welcome_input)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        await update.message.reply_text(
            f"✅ Welcome message updated successfully.",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update Welcome Message: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


async def prompt_edit_rules(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new Rules Message."""
    query = update.callback_query
    await query.answer()

    config = await db.get_config()
    current_msg = config.get("rules_message") if config else "Not set"

    await query.message.reply_text(
        f"💬 <b>Change Rules Message</b>\n\n"
        f"Here is your current rules message:\n"
        f"----------------------\n"
        f"{current_msg}\n"
        f"----------------------\n\n"
        f"Please send me the <b>new rules message text</b>.\n\n"
        f"<i>(Type /restart to cancel this edit and return to the main menu)</i>",
        parse_mode="HTML",
        disable_web_page_preview=True,
    )
    return EDIT_RULES


async def save_edit_rules(update: Update, context: CallbackContext) -> int:
    """Save the new Rules Message."""
    rules_input = getattr(update.message, "text_html", update.message.text)
    if rules_input:
        rules_input = rules_input.strip()

    try:
        success = await db.update_config(rules_message=rules_input)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        await update.message.reply_text(
            f"✅ Rules message updated successfully.",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update Rules Message: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


async def prompt_edit_cxp(update: Update, context: CallbackContext) -> int:
    """Prompt the user for a new CXP Topic."""
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "📝 **Change CXP Topic**\n\n"
        "Please send me the link to your **CXP Dedicated Topic**, or forward a message from it.\n\n"
        "*(Type /restart to cancel this edit and return to the main menu)*",
        parse_mode="Markdown",
    )
    return EDIT_CXP


async def save_edit_cxp(update: Update, context: CallbackContext) -> int:
    """Save the new CXP Topic ID or clear it."""
    text_input = update.message.text.strip().lower() if update.message.text else ""
    if text_input in ("none", "clear", "disable", "skip"):
        topic_id = None
    else:
        topic_id = await _extract_topic_id(update.message)
        if topic_id is None:
            await update.message.reply_text(
                "Could not extract a Topic ID. Please send a valid topic link, forward a message, or type `none` to disable topic restriction."
            )
            return EDIT_CXP

    try:
        success = await db.update_config(cxp_topic_id=topic_id)
        if not success:
            raise Exception(f"Database returned False. Pool is None: {db.pool is None}")
        display_str = f"ID: `{topic_id}`" if topic_id else "Disabled (Single-thread mode)"
        await update.message.reply_text(
            f"✅ CXP Topic updated successfully ({display_str}).",
            parse_mode="Markdown",
        )
    except Exception as e:
        logger.error(f"Failed to update CXP Topic ID: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)


# Note: Additional edit states and check_perms will be implemented in subsequent functions.


async def prompt_edit_channel_fwd(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "📝 **Change Channel Forward Topic**\n\n"
        "Please send me the link to your **Channel Forward Dedicated Topic**, or forward a message from it.\n\n"
        "*(Type /restart to cancel this edit and return to the main menu)*",
        parse_mode="Markdown",
    )
    return EDIT_CHANNEL_FWD

async def save_edit_channel_fwd(update: Update, context: CallbackContext) -> int:
    topic_id = await _extract_topic_id(update.message)
    if topic_id is None:
        await update.message.reply_text("Could not extract a Topic ID. Please send a valid topic link or forward a message.")
        return EDIT_CHANNEL_FWD

    try:
        success = await db.update_config(channel_forward_topic_id=topic_id)
        if not success:
            raise Exception("Database update failed.")
        await update.message.reply_text(f"✅ Channel Forward Topic updated successfully (ID: `{topic_id}`).", parse_mode="Markdown")
    except Exception as e:
        logger.error(f"Failed to update Channel Forward Topic ID: {e}")
        await update.message.reply_text(f"Database update failed: {e}")

    return await start(update, context)

async def manage_channel_admins(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    admins = await db.get_channel_admins()
    admin_list = "\n".join([f"- {a['display_name'] or a['username']} (`{a['user_id']}`)" for a in admins])
    if not admin_list:
        admin_list = "No channel admins configured yet."

    keyboard = [
        [InlineKeyboardButton("➕ Add Channel Admin", callback_data="add_channel_admin")],
        [InlineKeyboardButton("➖ Remove Channel Admin", callback_data="remove_channel_admin")],
        [InlineKeyboardButton("🔙 Back to Main Menu", callback_data="back_main")],
    ]
    
    await query.edit_message_text(
        f"👥 **Manage Channel Admins**\n\n"
        f"Current Channel Admins:\n{admin_list}\n\n"
        f"Select an action below.",
        reply_markup=InlineKeyboardMarkup(keyboard),
        parse_mode="Markdown"
    )
    return ConversationHandler.END

async def prompt_add_channel_admin(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "➕ **Add Channel Admin**\n\n"
        "Please send me the **@username** or forward a message from the user you want to add.\n"
        "The user must have interacted with the bot in a group or DM before.\n\n"
        "*(Type /restart to cancel)*",
        parse_mode="Markdown",
    )
    return ADD_CHANNEL_ADMIN

async def save_add_channel_admin(update: Update, context: CallbackContext) -> int:
    if update.message.forward_origin:
        if update.message.forward_origin.type == "user":
            user_id = update.message.forward_origin.sender_user.id
            db_user = await db.get_user(user_id)
            if not db_user:
                await update.message.reply_text("This user has not interacted with me yet. Cannot add them.")
                return ADD_CHANNEL_ADMIN
        else:
             await update.message.reply_text("Could not determine user from forward. Please try a direct forward or username.")
             return ADD_CHANNEL_ADMIN
    else:
        username = update.message.text.strip()
        db_user = await db.get_user_by_username(username)
        if not db_user:
            await update.message.reply_text("Could not find this user in the database.")
            return ADD_CHANNEL_ADMIN
        user_id = db_user["user_id"]

    await db.update_user_channel_admin_status(user_id, True)
    await update.message.reply_text(f"✅ Added `{db_user.get('display_name', db_user.get('username'))}` as a Channel Admin.", parse_mode="Markdown")
    return await start(update, context)

async def prompt_remove_channel_admin(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "➖ **Remove Channel Admin**\n\n"
        "Please send me the **@username** or numeric ID of the user you want to remove.\n\n"
        "*(Type /restart to cancel)*",
        parse_mode="Markdown",
    )
    return REMOVE_CHANNEL_ADMIN

async def save_remove_channel_admin(update: Update, context: CallbackContext) -> int:
    input_str = update.message.text.strip()
    try:
        user_id = int(input_str)
        db_user = await db.get_user(user_id)
    except ValueError:
        db_user = await db.get_user_by_username(input_str)
        
    if not db_user:
        await update.message.reply_text("Could not find this user in the database.")
        return REMOVE_CHANNEL_ADMIN

    user_id = db_user["user_id"]
    await db.update_user_channel_admin_status(user_id, False)
    await update.message.reply_text(f"✅ Removed `{db_user.get('display_name', db_user.get('username'))}` from Channel Admins.", parse_mode="Markdown")
    return await start(update, context)

async def manage_blacklist(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    blacklisted = await db.get_blacklisted_users()
    blacklisted_list = "\n".join([f"- {u['display_name'] or u['username']} (`{u['user_id']}`)" for u in blacklisted])
    if not blacklisted_list:
        blacklisted_list = "No users are currently blacklisted."

    keyboard = [
        [InlineKeyboardButton("➕ Add to Blacklist", callback_data="add_blacklist")],
        [InlineKeyboardButton("➖ Remove from Blacklist", callback_data="remove_blacklist")],
        [InlineKeyboardButton("🔙 Back to Main Menu", callback_data="back_main")],
    ]
    
    await query.edit_message_text(
        f"🛑 **Manage Leaderboard Blacklist**\n\n"
        f"Blacklisted users earn CXP but are hidden from leaderboards and shown as 'Unranked'.\n\n"
        f"Current Blacklisted Users:\n{blacklisted_list}\n\n"
        f"Select an action below.",
        reply_markup=InlineKeyboardMarkup(keyboard),
        parse_mode="Markdown"
    )
    return ConversationHandler.END

async def prompt_add_blacklist(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "➕ **Add to Blacklist**\n\n"
        "Please send me the **@username** or forward a message from the user you want to blacklist.\n"
        "The user must have interacted with the bot in a group or DM before.\n\n"
        "*(Type /restart to cancel)*",
        parse_mode="Markdown",
    )
    return ADD_BLACKLIST

async def save_add_blacklist(update: Update, context: CallbackContext) -> int:
    if update.message.forward_origin:
        if update.message.forward_origin.type == "user":
            user_id = update.message.forward_origin.sender_user.id
            db_user = await db.get_user(user_id)
            if not db_user:
                await update.message.reply_text("This user has not interacted with me yet. Cannot add them.")
                return ADD_BLACKLIST
        else:
             await update.message.reply_text("Could not determine user from forward. Please try a direct forward or username.")
             return ADD_BLACKLIST
    else:
        username = update.message.text.strip()
        db_user = await db.get_user_by_username(username)
        if not db_user:
            await update.message.reply_text("Could not find this user in the database.")
            return ADD_BLACKLIST
        user_id = db_user["user_id"]

    await db.update_user_blacklist_status(user_id, True)
    await update.message.reply_text(f"✅ Added `{db_user.get('display_name', db_user.get('username'))}` to the leaderboard blacklist.", parse_mode="Markdown")
    return await start(update, context)

async def prompt_remove_blacklist(update: Update, context: CallbackContext) -> int:
    query = update.callback_query
    await query.answer()

    await query.message.reply_text(
        "➖ **Remove from Blacklist**\n\n"
        "Please send me the **@username** or numeric ID of the user you want to remove.\n\n"
        "*(Type /restart to cancel)*",
        parse_mode="Markdown",
    )
    return REMOVE_BLACKLIST

async def save_remove_blacklist(update: Update, context: CallbackContext) -> int:
    input_str = update.message.text.strip()
    try:
        user_id = int(input_str)
        db_user = await db.get_user(user_id)
    except ValueError:
        db_user = await db.get_user_by_username(input_str)
        
    if not db_user:
        await update.message.reply_text("Could not find this user in the database.")
        return REMOVE_BLACKLIST

    user_id = db_user["user_id"]
    await db.update_user_blacklist_status(user_id, False)
    await update.message.reply_text(f"✅ Removed `{db_user.get('display_name', db_user.get('username'))}` from the leaderboard blacklist.", parse_mode="Markdown")
    return await start(update, context)

def get_config_conversation_handler() -> ConversationHandler:
    warnings.filterwarnings("ignore", category=PTBUserWarning)
    return ConversationHandler(
        entry_points=[
            CommandHandler("start", start),
            CallbackQueryHandler(group_menu, pattern="^group_menu$"),
            CallbackQueryHandler(back_to_main, pattern="^back_main$"),
            CallbackQueryHandler(toggle_image_gen, pattern="^toggle_image_gen$"),
            CallbackQueryHandler(refresh_app_pin, pattern="^refresh_app_pin$"),
            CallbackQueryHandler(check_permissions, pattern="^check_perms$"),
            CallbackQueryHandler(manage_channel_admins, pattern="^manage_channel_admins$"),
            CallbackQueryHandler(prompt_add_channel_admin, pattern="^add_channel_admin$"),
            CallbackQueryHandler(prompt_remove_channel_admin, pattern="^remove_channel_admin$"),
            CallbackQueryHandler(prompt_edit_main, pattern="^edit_main$"),
            CallbackQueryHandler(prompt_edit_channel, pattern="^edit_channel$"),
            CallbackQueryHandler(prompt_edit_admin, pattern="^edit_admin$"),
            CallbackQueryHandler(prompt_edit_welcome, pattern="^edit_welcome$"),
            CallbackQueryHandler(prompt_edit_rules, pattern="^edit_rules$"),
            CallbackQueryHandler(prompt_edit_cxp, pattern="^edit_cxp$"),
            CallbackQueryHandler(prompt_edit_channel_fwd, pattern="^edit_channel_fwd$"),
            CallbackQueryHandler(manage_blacklist, pattern="^manage_blacklist$"),
            CallbackQueryHandler(prompt_add_blacklist, pattern="^add_blacklist$"),
            CallbackQueryHandler(prompt_remove_blacklist, pattern="^remove_blacklist$"),
        ],
        states={
            MAIN_GROUP: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, get_main_group)
            ],
            PUBLIC_CHANNEL: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, get_public_channel)
            ],
            ADMIN_CHANNEL: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, get_admin_channel)
            ],
            CXP_TOPIC: [MessageHandler(filters.ALL & ~filters.COMMAND, get_cxp_topic)],
            EDIT_MAIN: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, save_edit_main)
            ],
            EDIT_CHANNEL: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, save_edit_channel)
            ],
            EDIT_ADMIN: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, save_edit_admin)
            ],
            EDIT_WELCOME: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, save_edit_welcome)
            ],
            EDIT_RULES: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, save_edit_rules)
            ],
            EDIT_CXP: [MessageHandler(filters.ALL & ~filters.COMMAND, save_edit_cxp)],
            EDIT_CHANNEL_FWD: [MessageHandler(filters.ALL & ~filters.COMMAND, save_edit_channel_fwd)],
            ADD_CHANNEL_ADMIN: [MessageHandler(filters.ALL & ~filters.COMMAND, save_add_channel_admin)],
            REMOVE_CHANNEL_ADMIN: [MessageHandler(filters.TEXT & ~filters.COMMAND, save_remove_channel_admin)],
            ADD_BLACKLIST: [MessageHandler(filters.ALL & ~filters.COMMAND, save_add_blacklist)],
            REMOVE_BLACKLIST: [MessageHandler(filters.TEXT & ~filters.COMMAND, save_remove_blacklist)],
        },
        fallbacks=[CommandHandler("restart", restart)],
        per_message=False,
    )
