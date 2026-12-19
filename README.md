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
- **Mini-Games & Trivia**: `/steal` (`/s`), 5-line `/gamble` (`/g`, `/slots`) slot machine with adjacent & split-pair payouts across all 8 symbols, DM-authored group trivia (`/question`, `/answer`, `/cancel`), and **Symm Triad** (`/triad`, `/cards`, `/duel`, `/tt`) 3×3 tactical card duels.

### 🤖 Continual-Memory AI & Image Studio (`/ask`, `/?`, & Direct Replies)
- **Conversational Memory**: Powered by `gemini-3.5-flash-lite` (`thinking_level="high"`) and `768`-dim `gemini-embedding-2` (`pgvector`) with a 100-message floating chat window, member profiles, and agentic archive search (`search_chat_history`, `get_member_memories`, `remember_fact`).
- **Contextual Image Studio (`gemini-nano-banana-3`)**: Static image generation, multi-turn editing, and photo inspection (`inspect_chat_image`), controllable live from the Owner DM `/start` panel.

### 🌐 Translations, Time Zones, & Channel Tools
- **Translations**: Fast `/en`, `/es`, `/fr`, `/de`, `/it`, `/nl`, `/pt`, `/ru`, `/uk`, `/el`, `/sk`, `/tr`, `/fa`, `/id`, `/hi`, `/da`, `/ja`, `/ar` commands and `/translate` interactive menu (`gemini-3.5-flash-lite`, `thinking_level="minimal"`).
- **Time Zones**: `/time` and `/settime`.
- **Channel Drafting**: `/draft` in DM with inline URL buttons and discussion forwarding.

---

## 📱 Telegram Mini App (`mini-app/`)

Built natively for `@symmcitybot` with **Vite**, **React 19**, **TypeScript**, and **FastAPI** (`/api/triad/*` & `/api/cxp/*`), the **symm.city Mini App** features three top-level sections:

### 1. 🎮 Games Menu — Symm Triad
**Symm Triad** is a *Triple Triad (Final Fantasy VIII)*–inspired 3×3 tactical card game nested inside the Mini App's **Games** arcade menu (`⚔️ Arena`, `🃏 Deck`, `📦 Packs`, `🏆 Ranks`):
- **128 Collectible Season 1 Cards**: Five community themes (`GEOMETRY`, `SYNTH`, `ARCADE`, `CYBER`, `LORE`) across 5 rarity tiers (`★1` Common to `★5` Legendary) rendered with strictly symmetrical bilateral/dihedral SVG emblems and Prismatic Foil variants.
- **Unique `symm.city` Mechanics**:
  - **Symmetry Flip & Ripple Combo**: Matching edge ranks (`Your Edge == Neighbor Edge`) on 2+ adjacent sides flips matching opponent cards regardless of their other edges and cascades into a BFS Ripple Combo.
  - **Single Board Anomaly & Axis Resonance**: Rotating match anomalies (*Nexus Overcharge*, *Pure Symmetry Board*, *Mirror Inversion*, *Crystalline Lock*) plus intrinsic `+1` center-row/column resonance for symmetric cards and 1-round *Sudden Symmetry* overtime on `5–5` ties.
- **Permanent Card Stealing & Hefty CXP Rewards**: Every player claims a free 8-card Starter Kit, buys packs (*Street Pack*, *Harmonic Pack*, *Pure Symmetry Vault* with 12-Vault `★5` pity), scraps or fuses duplicates, practices against 3 AI bots for CXP, or posts 1-click open duel invites to the group chat (`/duel`) where PvP winners permanently steal 1 card from the opponent's match hand and earn `+1,200` to `+2,000 CXP` (`+350 CXP` loser, `+600 CXP` draw, no daily tapering).

### 2. 📈 Interactive CXP History Graphs & Multi-User Comparison
- **Compare 1–6 Members Side-by-Side**: Color-coded series pills, searchable community member picker, and 1-tap presets (`Just Me`, `Me vs Top 3`, `Nearest Rivals`, `Top 5 Leaders`).
- **Timeframes & Custom Ranges**: `24H`, `7D`, `30D`, `90D`, `Week`, `Month`, `Year`, `🏁 Contest` (when active), `All-Time`, and `📅 Custom` start/end date pickers.
- **5 Chart Modes & Display Toggles**: `📈 Balance`, `🏁 Net Race (Δ 0)`, `📐 % Growth`, `📊 Daily Bars`, and `🧩 Sources` breakdown, with `Linear / Log₁₀` symlog scale, `Linear / Step` interpolation, area fill, `▲/▼` peak/low markers, per-category source filters (`Chat`, `Reacts`, `Slots`, `Steal`, `Trivia`, `Triad`, `Gifts`, `Admin`, `Legacy`), and interactive touch/pointer crosshair scrubbing.

### 3. 🏆 Interactive CXP Leaderboards
- **Flexible Ranking & Filtering**: Rank all community members across any timeframe by `Auto`, `Total CXP`, `Net Δ`, `+Earned`, `-Spent`, or `Activity`, flip `↓ Highest / ↑ Lowest` sort order, filter to any individual CXP source category, toggle `👥 Admins Shown / 🏅 Non-Admins Only`, or search by name/handle.
- **3 Display Views & Direct Graph Integration**: Switch between `🥇 Podium + Cards`, `📊 Source Bars` stacked category composition, and a compact `📋 Table`, or select up to 6 members (`+📈` / `Plot`) to jump straight into a multi-user `📈 CXP Graphs` comparison.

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
