"""
Telegram bot that alerts group admins when '@admin' is mentioned.
"""

import logging
import os
import warnings
from dotenv import load_dotenv

from telegram import (
    Update,
    InlineKeyboardMarkup,
    InlineKeyboardButton,
    MenuButtonWebApp,
    WebAppInfo,
)
from telegram.ext import (
    Application,
    MessageHandler,
    CommandHandler,
    TypeHandler,
    filters,
    ApplicationHandlerStop,
    CallbackQueryHandler,
    MessageReactionHandler,
)
from telegram.constants import ParseMode
from telegram.request import HTTPXRequest

from database import db
from memory_engine import memory_engine
from handlers.owner_menu import get_config_conversation_handler
from handlers.channel_admin import get_channel_admin_conversation, handle_post_action, handle_forward_decision
from handlers.verification import welcome_new_member, verify_user
from handlers.service_cleaner import (
    clean_channel_auto_forward_pin,
    clean_service_messages,
    ensure_app_perma_pin,
)
from handlers.cxp import (
    track_message_activity,
    evaluate_reaction,
    user_stats_cmd,
    leaderboard_cmd,
    give_cxp_cmd,
    admin_give_cxp_cmd,
    get_id_cmd,
    set_admin_cmd,
    steal_cxp_cmd,
    setcontest_cmd,
    contest_cmd,
    syncperms_cmd,
)
from handlers.help import help_cmd, commands_cmd, rules_cmd
from handlers.translation import (
    translate_en_cmd,
    translate_pt_cmd,
    translate_id_cmd,
    translate_ru_cmd,
    translate_es_cmd,
    translate_fa_cmd,
    translate_tr_cmd,
    translate_fr_cmd,
    translate_uk_cmd,
    translate_nl_cmd,
    translate_el_cmd,
    translate_sk_cmd,
    translate_de_cmd,
    translate_it_cmd,
    translate_hi_cmd,
    translate_da_cmd,
    translate_dr_cmd,
    translate_ja_cmd,
    translate_ar_cmd,
    translate_interactive_cmd,
    translate_callback,
)
from handlers.moderation import mute_cmd, unmute_cmd, kick_cmd, ban_cmd
from handlers.ai_chat import ask_cmd, refresh_memory_cmd, reply_to_bot_cmd
from handlers.time import time_cmd, settime_cmd
from handlers.ping import ping_cmd
from handlers.channel_link import set_channel_cmd
from handlers.history import history_cmd
from handlers.games import (
    gamble_cmd,
    get_question_conversation_handler,
    handle_stale_question_callback,
    question_group_cmd,
    quiz_cmd,
    answer_cmd,
    cancel_question_cmd,
    start_quiz_expiration_worker,
    stop_quiz_expiration_worker,
)
from handlers.triad import clicker_cmd, triad_cmd, triad_start_dm_cmd
from triad_api import (
    get_mini_app_url,
    set_ptb_application,
    start_triad_background_worker,
    stop_triad_background_worker,
    triad_router,
)
from cxp_analytics_api import cxp_analytics_router
from clicker_api import clicker_router
from build_api import router as build_router
from donate_api import donate_router
from group_announcer import set_announcer_application
from memory_api import memory_router
from oidc_auth_api import oidc_auth_router
from quiz_api import quiz_router
from slots_api import slots_router
from social_api import social_router
from steal_api import steal_router

# Suppress Python 3.14 SyntaxWarning from anyio dependency
warnings.filterwarnings(
    "ignore", category=SyntaxWarning, message=".*'return' in a 'finally' block.*"
)
# Enable logging
logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s", level=logging.WARNING
)
logger = logging.getLogger(__name__)

load_dotenv()

TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
BOT_OWNER_ID = os.getenv("BOT_OWNER_ID")
if BOT_OWNER_ID:
    try:
        BOT_OWNER_ID = int(BOT_OWNER_ID)
    except ValueError:
        logger.error("BOT_OWNER_ID must be an integer.")
        BOT_OWNER_ID = None


async def auth_middleware(update: Update, context) -> None:
    """Global middleware to enforce owner-only access and initialization state."""
    if not update.effective_chat:
        return

    chat_type = update.effective_chat.type

    if chat_type == "private":
        user_id = update.effective_user.id if update.effective_user else None
        is_allowed = False
        
        if not BOT_OWNER_ID:
            if update.message:
                await update.message.reply_text("Owner ID is not configured in the bot's environment.")
            raise ApplicationHandlerStop()
            
        if user_id == BOT_OWNER_ID:
            is_allowed = True
        elif user_id:
            db_user = await db.get_user(user_id)
            if db_user and db_user.get("is_channel_admin"):
                is_allowed = True
                
        if not is_allowed:
            # Check if attempting to run an allowed user-facing command
            message_text = update.message.text.lower() if update.message and update.message.text else ""
            callback_data = update.callback_query.data if update.callback_query and update.callback_query.data else ""
            in_question_flow = bool(context.user_data and context.user_data.get("in_question_flow"))
            first_cmd = (
                message_text.split()[0].split("@")[0] if message_text else ""
            )
            if (
                message_text.startswith("/start setchannel")
                or message_text.startswith("/start linkchannel")
                or first_cmd in ("/setchannel", "/linkchannel")
                or message_text.startswith("/start question")
                or message_text.startswith("/start trivia")
                or first_cmd in ("/question", "/trivia", "/quiz", "/q", "/cancel", "/abort", "/refreshmemory", "/compilememory", "/curatememory")
                or message_text.startswith("/start triad")
                or message_text.startswith("/start slots")
                or message_text.startswith("/start gamble")
                or message_text.startswith("/start clicker")
                or message_text.startswith("/start shop")
                or message_text.startswith("/start steal")
                or message_text.startswith("/start achievements")
                or message_text.startswith("/start profile")
                or first_cmd in (
                    "/triad",
                    "/cards",
                    "/duel",
                    "/tt",
                    "/slots",
                    "/slot",
                    "/spin",
                    "/gamble",
                    "/g",
                    "/bet",
                    "/clicker",
                    "/click",
                    "/button",
                )
                or in_question_flow
                or callback_data.startswith("qconfirm_")
            ):
                # Allow users to use the bot in DM for channel linking, trivia creation, and Mini App game launches
                pass
            else:
                if update.message:
                    await update.message.reply_text(
                        "This bot provides direct-message access for Symm Triad (/triad), Symm Slots (/slots), CXP Clicker (/clicker), linking channels (/setchannel), and submitting trivia questions (/question or /trivia)."
                    )
                raise ApplicationHandlerStop()

    if chat_type in ("group", "supergroup"):
        config = await db.get_config()
        if config:
            main_group_id = config.get("main_group_id")
            if main_group_id and update.effective_chat.id != main_group_id:
                raise ApplicationHandlerStop()


async def admin_mention(update: Update, context) -> None:
    """Handle @admin mentions to notify all admins, restricted to the public topic group."""
    message_text = update.message.text.lower()
    if "@admin" in message_text:
        chat = update.effective_chat

        # Check if the bot is configured and if the current chat matches the public topic group
        config = await db.get_config()
        if not config:
            return

        main_group_id = config.get("main_group_id")

        # If no public main group is configured, or if the current chat doesn't match, ignore the mention
        if not main_group_id or chat.id != main_group_id:
            return

        admins = await chat.get_administrators()
        admin_mentions = []
        for admin in admins:
            if not admin.user.is_bot:
                admin_mentions.append(
                    f'<a href="tg://user?id={admin.user.id}">&#8205;</a>'
                )
                # Pre-emptively register their admin status in the DB
                await db.update_user_admin_status(admin.user.id, True)

        await update.message.reply_text(
            "<code>All group admins have been alerted!</code>\n"
            + "".join(admin_mentions),
            parse_mode=ParseMode.HTML,
            reply_to_message_id=update.message.message_id,
        )


async def post_init(application: Application) -> None:
    """Initialize resources after the bot starts."""
    # DB initialization moved to explicit call in orchestrator loop
    pass


async def post_shutdown(application: Application) -> None:
    """Clean up resources when the bot stops."""
    # DB disconnect moved to explicit call in orchestrator loop
    pass


def main() -> None:
    """Start the bot."""
    # Dedicated HTTPX pools + concurrent_updates so AI/chart/translation tasks never block fast commands
    bot_request = HTTPXRequest(
        connection_pool_size=32,
        read_timeout=60.0,
        write_timeout=90.0,
        connect_timeout=10.0,
        pool_timeout=10.0,
    )
    updates_request = HTTPXRequest(
        connection_pool_size=4,
        read_timeout=35.0,
        write_timeout=15.0,
        connect_timeout=10.0,
        pool_timeout=10.0,
    )

    # Create the Application
    application = (
        Application.builder()
        .token(TELEGRAM_BOT_TOKEN)
        .request(bot_request)
        .get_updates_request(updates_request)
        .concurrent_updates(16)
        .post_init(post_init)
        .post_shutdown(post_shutdown)
        .build()
    )

    # Add handlers
    application.add_handler(TypeHandler(Update, auth_middleware), group=-1)

    application.add_handler(get_question_conversation_handler())
    application.add_handler(CallbackQueryHandler(handle_stale_question_callback, pattern="^qconfirm_"))
    application.add_handler(
        CommandHandler(
            "start",
            triad_start_dm_cmd,
            filters=filters.ChatType.PRIVATE & filters.Regex(r"^/start(?:@\w+)?\s+triad"),
        )
    )
    application.add_handler(
        CommandHandler(
            "start",
            gamble_cmd,
            filters=filters.ChatType.PRIVATE
            & filters.Regex(r"^/start(?:@\w+)?\s+(?:slots|gamble|spin)"),
        )
    )
    application.add_handler(
        CommandHandler(
            "start",
            clicker_cmd,
            filters=filters.ChatType.PRIVATE
            & filters.Regex(r"^/start(?:@\w+)?\s+(?:clicker|click|button)"),
        )
    )
    application.add_handler(get_config_conversation_handler())
    application.add_handler(get_channel_admin_conversation())
    application.add_handler(CallbackQueryHandler(handle_post_action, pattern="^draft_"))
    application.add_handler(CallbackQueryHandler(handle_forward_decision, pattern="^(forward_post_|skip_forward_)"))
    application.add_handler(MessageHandler(filters.Regex(r"@admin"), admin_mention))
    application.add_handler(
        MessageHandler(filters.StatusUpdate.NEW_CHAT_MEMBERS, welcome_new_member)
    )
    application.add_handler(
        MessageHandler(filters.StatusUpdate.ALL, clean_service_messages)
    )
    application.add_handler(
        MessageHandler(
            filters.IS_AUTOMATIC_FORWARD,
            clean_channel_auto_forward_pin,
            block=False,
        ),
        group=2,
    )
    application.add_handler(CallbackQueryHandler(verify_user, pattern=r"^verify_"))
    application.add_handler(CallbackQueryHandler(translate_callback, pattern=r"^tr_"))

    # Telegram does not emit a bot_command entity for punctuation commands like `/?`,
    # and CommandHandler only inspects `message.text` (not `message.caption` on attached files/photos),
    # so we define dedicated filters for `/?` and caption slash commands.
    ask_qmark_filter = filters.Regex(r"^/\?(?:@\w+)?(?:\s|$)") | filters.CaptionRegex(
        r"^/\?(?:@\w+)?(?:\s|$)"
    )
    ask_caption_cmd_filter = filters.CaptionRegex(
        r"^/(?:ask|ai|chat|symm|bot)(?:@\w+)?(?:\s|$)"
    )

    # CXP Handlers
    application.add_handler(
        MessageHandler(
            filters.ALL
            & ~filters.COMMAND
            & ~ask_qmark_filter
            & ~ask_caption_cmd_filter
            & ~filters.StatusUpdate.ALL,
            track_message_activity,
        ),
        group=1,
    )
    application.add_handler(MessageReactionHandler(evaluate_reaction))
    application.add_handler(
        CommandHandler(
            ["level", "lvl", "xp", "cxp", "stats", "rank", "bal", "balance", "me"],
            user_stats_cmd,
        )
    )
    application.add_handler(
        CommandHandler(
            ["history", "h", "hist", "chart", "charts", "graph", "ledger", "pnl"],
            history_cmd,
        )
    )
    application.add_handler(
        CommandHandler(
            ["leaderboard", "lb", "top", "ranks", "leaders"],
            leaderboard_cmd,
        )
    )
    application.add_handler(CommandHandler(["help", "info", "about"], help_cmd))
    application.add_handler(
        CommandHandler(["commands", "cmds", "cmd", "aliases"], commands_cmd)
    )
    application.add_handler(
        CommandHandler(["rules", "rule", "guidelines"], rules_cmd)
    )
    application.add_handler(
        CommandHandler(["give", "gift", "donate", "send"], give_cxp_cmd)
    )
    application.add_handler(
        CommandHandler(
            ["admingive", "admingift", "admindonate", "adminsend"],
            admin_give_cxp_cmd,
        )
    )
    application.add_handler(CommandHandler(["checkid", "uid", "whois"], get_id_cmd))
    application.add_handler(CommandHandler("setadmin", set_admin_cmd))
    application.add_handler(
        CommandHandler(["steal", "s", "rob", "yoink", "heist", "mug"], steal_cxp_cmd)
    )
    application.add_handler(
        CommandHandler(["gamble", "g", "bet", "slots", "slot", "spin"], gamble_cmd)
    )
    application.add_handler(
        CommandHandler(["triad", "cards", "duel", "tt"], triad_cmd)
    )
    application.add_handler(
        CommandHandler(["clicker", "click", "button"], clicker_cmd)
    )
    application.add_handler(
        CommandHandler(["question", "trivia", "q"], question_group_cmd)
    )
    application.add_handler(
        CommandHandler(["quiz", "quizshow", "currentquiz"], quiz_cmd)
    )
    application.add_handler(
        CommandHandler(["answer", "ans", "guess", "solve", "a"], answer_cmd)
    )
    application.add_handler(
        CommandHandler(["cancel", "abort"], cancel_question_cmd)
    )
    application.add_handler(CommandHandler("setcontest", setcontest_cmd))
    application.add_handler(
        CommandHandler(["contest", "event", "tourney"], contest_cmd)
    )
    application.add_handler(CommandHandler("syncperms", syncperms_cmd))

    # Translation Handlers
    application.add_handler(CommandHandler("en", translate_en_cmd))
    application.add_handler(CommandHandler("pt", translate_pt_cmd))
    application.add_handler(CommandHandler("id", translate_id_cmd))
    application.add_handler(CommandHandler("ru", translate_ru_cmd))
    application.add_handler(CommandHandler("es", translate_es_cmd))
    application.add_handler(CommandHandler(["fa", "farsi", "persian"], translate_fa_cmd))
    application.add_handler(CommandHandler("tr", translate_tr_cmd))
    application.add_handler(CommandHandler("fr", translate_fr_cmd))
    application.add_handler(CommandHandler(["uk", "ua"], translate_uk_cmd))
    application.add_handler(CommandHandler("nl", translate_nl_cmd))
    application.add_handler(CommandHandler(["el", "gr", "greek"], translate_el_cmd))
    application.add_handler(CommandHandler("sk", translate_sk_cmd))
    application.add_handler(CommandHandler("de", translate_de_cmd))
    application.add_handler(CommandHandler("it", translate_it_cmd))
    application.add_handler(CommandHandler("hi", translate_hi_cmd))
    application.add_handler(CommandHandler("da", translate_da_cmd))
    application.add_handler(CommandHandler("dr", translate_dr_cmd))
    application.add_handler(CommandHandler(["ja", "jp"], translate_ja_cmd))
    application.add_handler(CommandHandler("ar", translate_ar_cmd))
    application.add_handler(
        CommandHandler(["translate", "tl"], translate_interactive_cmd)
    )

    # Moderation Handlers
    application.add_handler(CommandHandler("mute", mute_cmd))
    application.add_handler(CommandHandler("unmute", unmute_cmd))
    application.add_handler(CommandHandler("kick", kick_cmd))
    application.add_handler(CommandHandler("ban", ban_cmd))

    # AI Chat (/ask, /?, aliases, file/photo caption commands, @bot mentions, direct replies, & admin /refreshmemory)
    application.add_handler(
        CommandHandler(
            ["refreshmemory", "compilememory", "curatememory"],
            refresh_memory_cmd,
            block=False,
        )
    )
    application.add_handler(
        CommandHandler(["ask", "ai", "chat", "symm", "bot"], ask_cmd, block=False)
    )
    application.add_handler(
        MessageHandler(ask_qmark_filter | ask_caption_cmd_filter, ask_cmd, block=False)
    )
    application.add_handler(
        MessageHandler(
            filters.ChatType.GROUPS
            & (
                filters.REPLY
                | filters.Entity("mention")
                | filters.CaptionEntity("mention")
            )
            & ~filters.COMMAND
            & ~ask_qmark_filter
            & ~ask_caption_cmd_filter
            & ~filters.StatusUpdate.ALL,
            reply_to_bot_cmd,
            block=False,
        )
    )

    # Time Features
    application.add_handler(
        CommandHandler(["time", "tz", "clock", "now"], time_cmd)
    )
    application.add_handler(
        CommandHandler(["settime", "settz", "timezone", "setloc"], settime_cmd)
    )

    # Ping Feature
    application.add_handler(
        CommandHandler(["ping", "status", "latency", "pong"], ping_cmd)
    )

    # Channel Claiming
    application.add_handler(
        CommandHandler(["setchannel", "linkchannel"], set_channel_cmd)
    )

    # Start the Bot
    PORT = int(os.environ.get("PORT", "443"))
    RAILWAY_PUBLIC_DOMAIN = os.environ.get("RAILWAY_PUBLIC_DOMAIN")
    raw_public_domain = (
        RAILWAY_PUBLIC_DOMAIN
        if RAILWAY_PUBLIC_DOMAIN
        else os.environ.get("PUBLIC_DOMAIN")
    )

    PUBLIC_DOMAIN = None
    if raw_public_domain:
        # Strip scheme if user provided one manually
        PUBLIC_DOMAIN = (
            raw_public_domain.replace("https://", "").replace("http://", "").strip("/")
        )

    # We need a FastAPI application to serve the bot webhooks & Symm Triad Mini App API
    from fastapi import FastAPI, Request, Response
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse, RedirectResponse
    import uvicorn

    fastapi_app = FastAPI(title="symm.city bot & Symm Triad API")
    allowed_origins = [
        get_mini_app_url(),
        "https://symm.city",
        "https://www.symm.city",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    extra_cors = (os.environ.get("MINI_APP_CORS_ORIGINS") or "").strip()
    if extra_cors:
        allowed_origins.extend(
            [o.strip().rstrip("/") for o in extra_cors.split(",") if o.strip()]
        )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=list(dict.fromkeys(allowed_origins)),
        allow_origin_regex=r"^https://.*\.up\.railway\.app$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @fastapi_app.exception_handler(Exception)
    async def unhandled_api_exception_handler(request: Request, exc: Exception):
        logger.exception("Unhandled API exception on %s %s: %s", request.method, request.url.path, exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Server error while processing request."},
        )
    fastapi_app.include_router(oidc_auth_router)
    fastapi_app.include_router(triad_router)
    fastapi_app.include_router(cxp_analytics_router)
    fastapi_app.include_router(clicker_router)
    fastapi_app.include_router(slots_router)
    fastapi_app.include_router(steal_router)
    fastapi_app.include_router(social_router)
    fastapi_app.include_router(quiz_router)
    fastapi_app.include_router(memory_router)
    fastapi_app.include_router(build_router)
    fastapi_app.include_router(donate_router)
    set_ptb_application(application)
    set_announcer_application(application)

    @fastapi_app.get("/health")
    async def health_check():
        return {"status": "ok", "bot": "symm.city bot", "mini_app": get_mini_app_url()}

    @fastapi_app.get("/chat", include_in_schema=False)
    @fastapi_app.get("/chat/", include_in_schema=False)
    async def chat_redirect():
        return RedirectResponse(url="https://t.me/symmcity", status_code=302)

    # ---------------------------------------------------------
    # Webhook and FastAPI Startup
    # ---------------------------------------------------------
    webhook_info_url = (
        f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/getWebhookInfo"
    )
    expected_webhook_url = (
        f"https://{PUBLIC_DOMAIN}/telegram" if PUBLIC_DOMAIN else None
    )

    # We only set up the webhook route if a public domain is configured
    if PUBLIC_DOMAIN:

        @fastapi_app.post("/telegram")
        async def telegram_webhook(request: Request):
            # Process the update synchronously in the background task using process_update
            # or update_queue.put. We'll use update_queue.put as recommended.
            await application.update_queue.put(
                Update.de_json(data=await request.json(), bot=application.bot)
            )
            return Response()

    async def run_fastapi_and_bot():
        # Setup explicit database connection before initializing
        try:
            logger.info("Initializing explicit database connection...")
            await db.connect()
            logger.info(f"Database Pool Initialized: {db.pool}")
        except Exception as e:
            logger.error(f"FATAL: Database rejected connection during startup: {e}")
            raise

        # Start continuous chat memory & pgvector embedding worker + Symm Triad & Quiz Show workers
        memory_engine.start_background_worker()
        start_triad_background_worker()
        start_quiz_expiration_worker(application)

        # Initialize telegram-related dependencies
        await application.initialize()
        await application.start()

        # Keep DM persistent WebApp menu button on the generic "Open" label
        try:
            await application.bot.set_chat_menu_button(
                menu_button=MenuButtonWebApp(
                    text="Open",
                    web_app=WebAppInfo(url=get_mini_app_url()),
                )
            )
        except Exception as menu_err:
            logger.warning("Could not configure WebApp chat menu button: %s", menu_err)

        # Ensure the Mini App perma-pin is active in the main group & clear any channel auto-pins
        try:
            await ensure_app_perma_pin(application.bot)
        except Exception as pin_err:
            logger.warning("Could not ensure Mini App perma-pin on startup: %s", pin_err)

        using_polling = True
        if PUBLIC_DOMAIN:
            logger.info(
                f"Starting webhook via FastAPI on port {PORT} for domain {PUBLIC_DOMAIN}"
            )
            webhook_registered = False
            for wh_attempt in range(3):
                try:
                    await application.bot.set_webhook(
                        url=expected_webhook_url,
                        allowed_updates=Update.ALL_TYPES,
                        drop_pending_updates=False,
                    )
                    webhook_registered = True
                    using_polling = False
                    break
                except Exception as wh_err:
                    logger.warning(
                        "set_webhook attempt %d/3 failed for %s: %s",
                        wh_attempt + 1,
                        expected_webhook_url,
                        wh_err,
                    )
                    await asyncio.sleep(2.0 * (wh_attempt + 1))

            if not webhook_registered:
                logger.warning("Falling back to long polling after set_webhook failure.")
                await application.bot.delete_webhook(drop_pending_updates=False)
                await application.updater.start_polling(
                    allowed_updates=Update.ALL_TYPES,
                    bootstrap_retries=-1,
                )
        else:
            logger.info(
                "No public domain provided. Starting FastAPI and proceeding with long polling (getUpdates)."
            )
            # Clear webhook to ensure polling works
            await application.bot.delete_webhook(drop_pending_updates=False)
            await application.updater.start_polling(
                allowed_updates=Update.ALL_TYPES,
                bootstrap_retries=-1,
            )

        # Run the FastAPI server concurrently
        config = uvicorn.Config(
            app=fastapi_app, host="0.0.0.0", port=PORT, log_level="info"
        )
        server = uvicorn.Server(config)
        await server.serve()

        # Shutdown sequence
        logger.info("Shutting down application...")
        await stop_quiz_expiration_worker()
        await stop_triad_background_worker()
        await memory_engine.stop_background_worker()
        if using_polling:
            await application.updater.stop()
        await application.stop()
        await application.shutdown()
        await db.disconnect()

    import asyncio

    asyncio.run(run_fastapi_and_bot())


if __name__ == "__main__":
    main()
