# symm.city bot & Mini App 🏙️

[@symmcitybot](https://t.me/symmcitybot) | [symm.city](https://symm.city)

Monorepo powering the **symm.city** Telegram community bot (`backend/`) and its companion Telegram Mini App (`mini-app/`), deployed as separate services on Railway.

---

## 📁 Repository Structure

```text
symm-city-bot/
├── backend/       # Python 3.14+ Telegram bot & FastAPI service (Poetry, asyncpg/pgvector, Gemini)
│   ├── handlers/  # Modular Telegram command, game, moderation, AI chat, & owner DM handlers
│   ├── bot.py     # Application entrypoint (FastAPI health/webhook server + python-telegram-bot)
│   ├── pyproject.toml
│   └── railway.toml
└── mini-app/      # Telegram Mini App frontend (Vite + React + TypeScript SPA)
    ├── src/
    ├── index.html
    ├── package.json
    └── vite.config.ts
```

---

## 🌟 Backend Bot Features (`backend/`)

### 🛡️ Community Management & Moderation
- **Welcome Verification**: Greets new users with community rules, restricts permissions until verified, and kicks unverified accounts after 5 minutes.
- **Service Message Cleaner**: Automatically removes noisy Telegram join/pin service messages.
- **Admin Alerts & Moderation**: Mention `@admin` to alert administrators; includes `/mute`, `/unmute`, `/kick`, and `/ban`.

### 🎮 CXP (Community Experience Points) & Games
- **Chat & Reaction Economy**: Earn `50 CXP` per message (1-minute cooldown) and `±50 CXP` from emoji reactions scaled by the reactor's level influence.
- **Leaderboards, Podiums, & History Charts**: Dark-mode Top 3 Podium renders (`/leaderboard`, `/lb`, `/contest`) and balance/source breakdown charts (`/history`, `/h`, `/chart`, `/pnl`).
- **Player Gifting & Admin Grants**: Transfer CXP with `/give` (`/gift`, `/donate`, `/send`) or manage balances via `/admingive`.
- **Mini-Games & Trivia**: `/steal` (`/s`), 5-line `/gamble` (`/g`, `/slots`) slot machine with adjacent & split-pair payouts across all 8 symbols, and DM-authored group trivia (`/question`, `/answer`, `/cancel`).

### 🤖 Continual-Memory AI & Image Studio (`/ask`, `/?`, & Direct Replies)
- **Conversational Memory**: Powered by `gemini-3.5-flash-lite` (`thinking_level="high"`) and `768`-dim `gemini-embedding-2` (`pgvector`) with a 100-message floating chat window, member profiles, and agentic archive search (`search_chat_history`, `get_member_memories`, `remember_fact`).
- **Contextual Image Studio (`gemini-nano-banana-3`)**: Static image generation, multi-turn editing, and photo inspection (`inspect_chat_image`), controllable live from the Owner DM `/start` panel.

### 🌐 Translations, Time Zones, & Channel Tools
- **Translations**: Fast `/en`, `/es`, `/fr`, `/de`, `/it`, `/nl`, `/pt`, `/ru`, `/uk`, `/el`, `/sk`, `/tr`, `/fa`, `/id`, `/hi`, `/da`, `/ja`, `/ar` commands and `/translate` interactive menu (`gemini-3.5-flash-lite`, `thinking_level="minimal"`).
- **Time Zones**: `/time` and `/settime`.
- **Channel Drafting**: `/draft` in DM with inline URL buttons and discussion forwarding.

---

## 📱 Telegram Mini App (`mini-app/`)

Companion web application served as a Telegram Mini App inside `@symmcitybot`. Built with **Vite**, **React 19**, and **TypeScript**, integrating Telegram's `WebApp` theme/session bridge (`telegram-web-app.js`).

---

## 🚀 Local Development

### 1. Backend (`backend/`)
```bash
cd backend
cp .env.example .env   # Fill in TELEGRAM_BOT_TOKEN, BOT_OWNER_ID, DATABASE_URL, GEMINI_API_KEY
poetry install
poetry run python bot.py
```

### 2. Mini App (`mini-app/`)
```bash
cd mini-app
npm install
npm run dev            # Local Vite dev server
npm run build          # Production bundle -> mini-app/dist
```

---

## ☁️ Railway Monorepo Deployment

This repository deploys as two isolated services inside the same Railway project:

1. **`symm-city-bot` (`backend/`)**
   - **Root Directory**: `/backend`
   - **Watch Patterns**: `/backend/**`
   - **Config**: Uses `backend/railway.toml` (`python bot.py`) with `TELEGRAM_BOT_TOKEN`, `BOT_OWNER_ID`, `DATABASE_URL`, and `GEMINI_API_KEY`.
2. **`mini-app` (`mini-app/`)**
   - **Root Directory**: `/mini-app`
   - **Watch Patterns**: `/mini-app/**`
   - **Builder**: Railpack SPA (`RAILPACK_SPA_OUTPUT_DIR=dist`) exposed over an HTTPS domain for Telegram BotFather Mini App configuration.

---

*Developed for [symm.city](https://symm.city) by [@symmetricalboy](https://symmetricalboy.com)*
