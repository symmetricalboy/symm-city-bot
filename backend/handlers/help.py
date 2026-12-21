from telegram import Update
from telegram.ext import CallbackContext
from database import db


async def help_cmd(update: Update, context: CallbackContext):
    """Handler for /help (/info, /about) to show general bot info."""
    config = await db.get_config()
    img_on = (
        True
        if not config or config.get("image_gen_enabled") is None
        else bool(config.get("image_gen_enabled"))
    )
    ai_bullet = (
        "• **AI Assistant & Image Studio**: Powered by Gemini Helium & Nano Banana 3 — live Google Search & URL webpage reading, full reading of files sent in chat (`.txt`, `.json`, `.pdf`, code, `.csv`, `.zip`, etc.), long-term community memory, photo analysis, and search-grounded image generation & editing (`/ask`, `/?`, `/ai`, `/chat`, mention `@symmcitybot`, or just reply to anything I say!).\n\n"
        if img_on
        else "• **AI Assistant & Community Memory**: Powered by Gemini Helium — live Google Search & URL webpage reading, full reading of files sent in chat (`.txt`, `.json`, `.pdf`, code, `.csv`, `.zip`, etc.), long-term community memory, chat archive search, and photo inspection (`/ask`, `/?`, `/ai`, `/chat`, mention `@symmcitybot`, or just reply to anything I say!).\n\n"
    )
    msg = (
        "🏙️ **About symm.city Bot** 🤖\n\n"
        "Welcome to **symm.city**! I manage community engagement, CXP games & charts, translation, time zones, and the AI assistant.\n\n"
        "**Features & Quick Commands:**\n"
        "• **CXP & Stats**: Earn CXP by chatting and reacting, gift CXP to others with `/give` (`/gift`, `/donate`, `/send`), and check stats with `/level` (`/lvl`, `/xp`, `/rank`, `/bal`).\n"
        "• **Leaderboards & Podiums**: View the Top 3 Podium graphic & Top 10 rankings globally or by timeframe with `/leaderboard` (`/lb`, `/top`, `/ranks`) and `/contest` (`/event`), plus All-Games Leaderboards in the Mini App.\n"
        "• **CXP History & Charts**: View balance graphs, highs/lows, and source breakdowns with `/history` (`/h`, `/hist`, `/chart`, `/pnl`).\n"
        "• **Mini App Games, Quiz Show, Memory Library, Shop & Profiles**: Play **Symm Triad** (`/triad`, `/cards`, `/duel`, `/tt` — 256 cards, Best-of-3 duels, 12 rule modifiers, 6-Chapter Story Campaign & cosmetics), spin **Symm Slots** (`/slots`, `/gamble`, `/g`, `/spin`) with custom CXP wagers & `1×`–`25×` Multi-Spins, smash **CXP Clicker** (`/clicker`, `/button`), host & solve **Quiz Show** questions in chat or the Mini App (`/quiz` to view active question, `/question` in DM or Mini App to host, `/answer` to guess!), raid CXP with `/steal` (`/steal @user` for 50-CXP targeted heists, upgrades, shields & reversal traps!), search the **AI Memory Library** (everything `@symmcitybot` knows!), browse the **64-Item Curio Gift Shop**, unlock **12 App Themes**, track **100+ Achievements**, and explore **Member Profiles**!\n"
        "• **Translations**: Quick language codes (`/en`, `/es`, `/ru`, `/fa`, `/el` or `/gr`, `/ja` or `/jp`, `/uk` or `/ua`, etc.) and interactive menu (`/translate` or `/tl`).\n"
        "• **Time Zones**: Check worldwide or member times with `/time` (`/tz`, `/now`) and save yours with `/settime` (`/settz`).\n"
        + ai_bullet +
        "**Earning CXP:**\n"
        "• **Messages**: Earn `250 CXP` for chatting (limit 1 per minute).\n"
        "• **AI Chat Bonus**: Earn an additional `+250 CXP` per message when chatting with the AI assistant (`/ask`, `/?`, `@symmcitybot`, or replying to me).\n"
        "• **Reactions**: Earn or lose CXP when others react to your messages (`+100 CXP` base for positive, `-100 CXP` for negative).\n"
        "• **Influence**: Higher level members strongly multiply the CXP impact of their reactions (`+15%` per level)!\n\n"
        "**Level Titles:**\n"
        "• **Lvl 1-4:** Budding Symmetry\n"
        "• **Lvl 5-9:** Bilateral Balance\n"
        "• **Lvl 10-19:** Rotational Harmony\n"
        "• **Lvl 20-29:** Crystalline Order\n"
        "• **Lvl 30-39:** Exquisitely Symmetrical\n"
        "• **Lvl 40-49:** Supersymmetric\n"
        "• **Lvl 50-59:** Very Symmetrical\n"
        "• **Lvl 60+:** Pure Symmetry\n\n"
        "Type `/commands` (`/cmds` or `/aliases`) for the full list of commands and shortcuts. Visit **symm.city**!"
    )

    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=msg,
        parse_mode="Markdown",
    )
    if update.effective_user and not getattr(update.effective_user, "is_bot", True):
        try:
            from achievements_engine import schedule_counter_and_achievement_check

            schedule_counter_and_achievement_check(
                update.effective_user.id, "cmd_civic", delta=1
            )
        except Exception:
            pass


async def commands_cmd(update: Update, context: CallbackContext):
    """Handler for /commands (/cmds, /cmd, /aliases) to show all commands and shorthand aliases."""
    config = await db.get_config()
    img_on = (
        True
        if not config or config.get("image_gen_enabled") is None
        else bool(config.get("image_gen_enabled"))
    )
    ask_desc = (
        "• `/ask <prompt>` (aliases: `/?`, `/ai`, `/chat`, `/symm`, `/bot`) — Chat with the AI assistant with live Google Search, URL reading, chat file reading (`.txt`, `.json`, `.pdf`, code, `.zip`, etc.), community memory, and search-grounded image generation & editing (you can also attach/reply to files or photos, mention `@symmcitybot`, or reply directly to anything the bot says!).\n"
        if img_on
        else "• `/ask <prompt>` (aliases: `/?`, `/ai`, `/chat`, `/symm`, `/bot`) — Chat with the AI assistant with live Google Search, URL reading, chat file reading (`.txt`, `.json`, `.pdf`, code, `.zip`, etc.), community memory, and chat archive search (you can also attach/reply to files or photos, mention `@symmcitybot`, or reply directly to anything the bot says!).\n"
    )
    msg = (
        "🌟 **symm.city Bot Commands & Shortcuts** 🌟\n\n"
        "**Community & CXP:**\n"
        "• `/level` (aliases: `/lvl`, `/xp`, `/cxp`, `/stats`, `/rank`, `/bal`, `/me`) — View your own or another user's CXP, level, and rank.\n"
        "• `/give <amount|all> [@user]` (aliases: `/gift`, `/donate`, `/send`) — Give CXP from your own balance to another player (or reply to their message).\n"
        "• `/leaderboard` (aliases: `/lb`, `/top`, `/ranks`, `/leaders`) — View the Top 3 Podium image & Top 10 CXP leaders (`/lb`, `/lb today`, `/lb week`, `/lb month`, `/lb contest`).\n"
        "• `/history` (aliases: `/h`, `/hist`, `/chart`, `/charts`, `/graph`, `/ledger`, `/pnl`) — View CXP history charts, highs/lows, and source breakdowns (`/h today`, `/chart @user month` in any order).\n"
        "• `/contest` (aliases: `/event`, `/tourney`) — View the current contest leaderboard.\n"
        "• `/setchannel` (alias: `/linkchannel`) — Link your Telegram channel (DM first) so channel posts earn CXP on your account.\n\n"
        "**Games & Quiz Show:**\n"
        "• `/triad` (aliases: `/cards`, `/duel`, `/tt`) — Launch **Symm Triad** (256 cards, Best-of-3 duels, 12 rule modifiers, 6-Chapter Story Mode & cosmetics; `/duel` opens the 5-card & modifier invite builder!).\n"
        "• `/slots` (aliases: `/gamble`, `/g`, `/bet`, `/slot`, `/spin`) — Launch **Symm Slots** (choose your CXP wager per spin, `1×`–`25×` Multi-Spins, 777 Jackpots & Piggy Vault Raids!).\n"
        "• `/clicker` (aliases: `/click`, `/button`) — Launch the **CXP Clicker** Big Dumb Button Mini App.\n"
        "• `/steal [@user]` (aliases: `/s`, `/rob`, `/yoink`, `/heist`, `/mug`) — Free random heist, or target a specific member/reply for `50 CXP` (watch out for Shields & Reversal Traps!).\n"
        "• `/quiz` (aliases: `/quizshow`, `/currentquiz`) — Re-send the current active **Quiz Show** question (with 24h expiry timer & Mini App button).\n"
        "• `/question` (aliases: `/trivia`, `/q`) — Host a **Quiz Show** question via the Mini App or DM wizard (24h expiration; 1 active + queue).\n"
        "• `/answer <guess>` (aliases: `/ans`, `/guess`, `/solve`, `/a`) — Answer the active **Quiz Show** question in chat (or answer inside the Mini App!).\n"
        "• `/cancel` (alias: `/abort`) — Cancel the active **Quiz Show** question and reveal its answer(s) (or cancel queued/active questions from the Mini App!).\n\n"
        "**AI & Utilities:**\n"
        + ask_desc +
        "• `/time [location | @user]` (aliases: `/tz`, `/clock`, `/now`) — Check current time anywhere or for a member (defaults to symm.city UTC).\n"
        "• `/settime <location>` (aliases: `/settz`, `/timezone`, `/setloc`) — Save your local time zone/location.\n"
        "• `/help` (aliases: `/info`, `/about`) — Show bot overview and CXP guide.\n"
        "• `/commands` (aliases: `/cmds`, `/cmd`, `/aliases`) — Show this command & alias reference.\n"
        "• `/rules` (aliases: `/rule`, `/guidelines`) — View the community rules.\n"
        "• `/ping` (aliases: `/status`, `/latency`, `/pong`) — Check bot latency and mode.\n\n"
        "**Translation Commands:**\n"
        "Start or reply to a message with a language code:\n"
        "`/en` (English), `/es` (Spanish), `/fr` (French), `/de` (German),\n"
        "`/it` (Italian), `/nl` (Dutch), `/pt` (Portuguese), `/ru` (Russian),\n"
        "`/uk` or `/ua` (Ukrainian), `/el` or `/gr` (Greek), `/sk` (Slovak), `/tr` (Turkish),\n"
        "`/fa` or `/farsi` (Persian), `/id` (Indonesian), `/hi` (Hindi),\n"
        "`/da` or `/dr` (Dari), `/ja` or `/jp` (Japanese), `/ar` (Arabic).\n"
        "Or reply with `/translate` (alias: `/tl`) for an interactive menu."
    )

    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=msg,
        parse_mode="Markdown",
    )
    if update.effective_user and not getattr(update.effective_user, "is_bot", True):
        try:
            from achievements_engine import schedule_counter_and_achievement_check

            schedule_counter_and_achievement_check(
                update.effective_user.id, "cmd_civic", delta=1
            )
        except Exception:
            pass


async def rules_cmd(update: Update, context: CallbackContext):
    """Handler for /rules (/rule, /guidelines) to show the rules message."""
    config = await db.get_config()
    msg_text = config.get("rules_message") if config else None
    if not msg_text:
        msg_text = (
            "📜 <b>symm.city Community Rules</b>:\n\n"
            "1. Be kind.\n"
            "2. Assume good intent.\n"
            "3. Be symmetrical.\n"
            "4. Be patient.\n"
            "5. Be <i>very</i> symmetrical."
        )

    await context.bot.send_message(
        chat_id=update.effective_chat.id,
        message_thread_id=update.message.message_thread_id,
        text=msg_text,
        parse_mode="HTML",
    )
    if update.effective_user and not getattr(update.effective_user, "is_bot", True):
        try:
            from achievements_engine import schedule_counter_and_achievement_check

            schedule_counter_and_achievement_check(
                update.effective_user.id, "cmd_civic", delta=1
            )
        except Exception:
            pass
