"""
Global Achievement System for symm.city (`109` achievements across `10` categories).

Evaluates real-time user metrics across:
  1. CXP & Level Milestones (`cxp`)
  2. Chat & Reaction Milestones (`chat`)
  3. Symm Triad — Duels, Story, 256-Card Dex, Packs, Fusions, Cosmetics (`triad`, boosted CXP!)
  4. Symm Slots — Spins, High-Roller Bets, Multi-Spin, 777 Jackpots, Vault Raids (`slots`)
  5. CXP Clicker — Taps, Crits, Disco Orbs, Bank Cashouts, Upgrades & Colorways (`clicker`)
  6. Stealing & Defenses — Heists, Targeted Steals, Shields, Traps, Upgrades (`steal`)
  7. Group Trivia — Questions Hosted, Questions Won, Fees & Jackpots (`trivia`)
  8. Social, Giving & Curio Gift Shop — `/give`, Curio Cabinet, Colorways & Gifting (`social`)
  9. AI Assistant & Image Studio — `/ask`, Vision, Nano Banana 3, Long-Term Memories (`ai`)
  10. Bot Commands & Utilities — `/settime`, `/time`, `/translate`, `/history`, `/lb`, `/level`, `/help`, `/ping` (`commands`)

Automatically awards bonus CXP (`category='achievement'`), logs notable unlocks to
`mini_app_activity_log`, and announces newly unlocked achievements in `@symmcity`!
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
from typing import Any

from curio_catalog import CURIO_BY_KEY
from database import db
from group_announcer import (
    announce_achievements_unlocked,
    schedule_group_announcement,
)
from handlers.cxp import calculate_level

logger = logging.getLogger(__name__)

ACHIEVEMENT_CATEGORIES: list[dict[str, str]] = [
    {"key": "cxp", "label": "CXP & Levels", "icon": "💎"},
    {"key": "chat", "label": "Chat & Karma", "icon": "💬"},
    {"key": "triad", "label": "Symm Triad", "icon": "🃏"},
    {"key": "slots", "label": "Symm Slots", "icon": "🎰"},
    {"key": "clicker", "label": "CXP Clicker", "icon": "🔘"},
    {"key": "build", "label": "Districts", "icon": "🏙️"},
    {"key": "steal", "label": "Steal & Traps", "icon": "🥷"},
    {"key": "trivia", "label": "Quiz Show", "icon": "🎙️"},
    {"key": "social", "label": "Gifts & Curios", "icon": "🎁"},
    {"key": "ai", "label": "AI & Studio", "icon": "🤖"},
    {"key": "commands", "label": "Bot Commands", "icon": "⚡"},
]

# Tuple format: (key, category, name, icon, tier, metric_key, target, reward_cxp, desc)
_RAW_ACHIEVEMENTS: list[tuple[str, str, str, str, str, str, int, int, str]] = [
    # =====================================================================
    # 1. CXP & LEVEL MILESTONES (11)
    # =====================================================================
    ("cxp_500", "cxp", "Pocket Change", "🪙", "bronze", "peak_or_cur_cxp", 500, 100, "Reach 500 CXP in symm.city."),
    ("cxp_2500", "cxp", "Budding Nest Egg", "💰", "bronze", "peak_or_cur_cxp", 2500, 250, "Reach 2,500 CXP."),
    ("cxp_10000", "cxp", "Five-Figure Citizen", "💵", "silver", "peak_or_cur_cxp", 10000, 500, "Accumulate 10,000 CXP."),
    ("cxp_25000", "cxp", "District Treasurer", "🏦", "silver", "peak_or_cur_cxp", 25000, 900, "Accumulate 25,000 CXP."),
    ("cxp_50000", "cxp", "Vault Sovereign", "💎", "gold", "peak_or_cur_cxp", 50000, 1500, "Accumulate 50,000 CXP."),
    ("cxp_100000", "cxp", "Six-Figure Architect", "🏛️", "gold", "peak_or_cur_cxp", 100000, 2500, "Accumulate 100,000 CXP."),
    ("cxp_250000", "cxp", "Quarter-Million Magnate", "👑", "diamond", "peak_or_cur_cxp", 250000, 6000, "Accumulate 250,000 CXP."),
    ("cxp_1000000", "cxp", "Symmetry Millionaire", "🌌", "mythic", "peak_or_cur_cxp", 1000000, 15000, "Hold 1,000,000 CXP!"),
    ("lvl_5", "cxp", "Bilateral Balance", "⚖️", "bronze", "user_level", 5, 200, "Reach Level 5 (Bilateral Balance)."),
    ("lvl_20", "cxp", "Crystalline Order", "🔷", "gold", "user_level", 20, 1200, "Reach Level 20 (Crystalline Order)."),
    ("lvl_40", "cxp", "Supersymmetric", "✨", "diamond", "user_level", 40, 5000, "Reach Level 40 (Supersymmetric)."),

    # =====================================================================
    # 2. CHAT & REACTION MILESTONES (11)
    # =====================================================================
    ("chat_1", "chat", "Hello symm.city!", "👋", "bronze", "chat_messages", 1, 100, "Send your first message in the group chat."),
    ("chat_25", "chat", "Neighborhood Regular", "💬", "bronze", "chat_messages", 25, 200, "Send 25 messages in @symmcity."),
    ("chat_100", "chat", "Town Square Voice", "🗣️", "silver", "chat_messages", 100, 400, "Send 100 messages in @symmcity."),
    ("chat_500", "chat", "Pillar of the Plaza", "🏙️", "silver", "chat_messages", 500, 900, "Send 500 messages in @symmcity."),
    ("chat_1500", "chat", "Neon Raconteur", "🎙️", "gold", "chat_messages", 1500, 1800, "Send 1,500 messages in @symmcity."),
    ("chat_5000", "chat", "Living Chronicle", "📜", "diamond", "chat_messages", 5000, 5000, "Send 5,000 messages in @symmcity."),
    ("chat_10000", "chat", "Ten-Thousand Echoes", "🌟", "mythic", "chat_messages", 10000, 11000, "Send 10,000 messages in @symmcity!"),
    ("react_recv_5", "chat", "Good Vibes", "👍", "bronze", "pos_reactions_recv", 5, 150, "Receive 5 positive karma reactions on your messages."),
    ("react_recv_50", "chat", "Crowd Favorite", "❤️‍🔥", "silver", "pos_reactions_recv", 50, 500, "Receive 50 positive karma reactions."),
    ("react_recv_250", "chat", "Beloved Icon", "🤩", "gold", "pos_reactions_recv", 250, 1600, "Receive 250 positive karma reactions."),
    ("react_given_25", "chat", "Hype Bestower", "🙌", "silver", "pos_reactions_given", 25, 350, "Give 25 positive karma reactions to fellow members."),

    # =====================================================================
    # 3. SYMM TRIAD — BOOSTED CXP REWARDS! (18)
    # =====================================================================
    ("triad_starter", "triad", "Deck Initiated", "🃏", "bronze", "triad_initialized", 1, 500, "Claim your 8-card Symm Triad Starter Kit."),
    ("triad_pvp_1", "triad", "First Blood on the Grid", "⚔️", "bronze", "triad_pvp_wins", 1, 900, "Win your first Best-of-3 PvP Symm Triad duel."),
    ("triad_pvp_5", "triad", "Arena Contender", "🛡️", "silver", "triad_pvp_wins", 5, 1800, "Win 5 PvP Symm Triad duels."),
    ("triad_pvp_20", "triad", "Grandmaster Duelist", "🏆", "gold", "triad_pvp_wins", 20, 4200, "Win 20 PvP Symm Triad duels."),
    ("triad_pvp_50", "triad", "Sovereign of the 3×3", "👑", "diamond", "triad_pvp_wins", 50, 11500, "Win 50 PvP Symm Triad duels!"),
    ("triad_steal_1", "triad", "For Keeps!", "🫳", "silver", "triad_cards_stolen", 1, 1000, "Steal a rival's card for keeps in a PvP duel."),
    ("triad_steal_15", "triad", "Trophy Hunter", "🦅", "gold", "triad_cards_stolen", 15, 3600, "Steal 15 cards from rivals in PvP duels."),
    ("triad_story_1", "triad", "Storyteller's Opening", "📖", "bronze", "triad_story_stages_cleared", 1, 750, "Clear your first Symm Triad Story Campaign battle."),
    ("triad_story_ch1", "triad", "District 01 Liberator", "📐", "silver", "triad_story_chapters_cleared", 1, 1600, "Complete Chapter I of the Symm Triad Story Campaign."),
    ("triad_story_ch3", "triad", "Firehose Navigator", "🦋", "gold", "triad_story_chapters_cleared", 3, 3500, "Complete 3 Chapters of the Symm Triad Story Campaign."),
    ("triad_story_all", "triad", "Chronicles Conqueror", "🌌", "mythic", "triad_story_chapters_cleared", 6, 13000, "Conquer all 6 Chapters (24 battles) of the Story Campaign!"),
    ("triad_dex_25", "triad", "Binder Apprentice", "📒", "bronze", "triad_unique_cards", 25, 800, "Collect 25 unique Symm Triad cards."),
    ("triad_dex_75", "triad", "Curator of Symmetry", "📚", "silver", "triad_unique_cards", 75, 2200, "Collect 75 unique Symm Triad cards."),
    ("triad_dex_150", "triad", "Bluesky Archivist", "🗂️", "gold", "triad_unique_cards", 150, 4800, "Collect 150 unique Symm Triad cards across Season 1 & 2."),
    ("triad_dex_256", "triad", "Complete 256-Card Master", "۞", "mythic", "triad_unique_cards", 256, 25000, "Collect all 256 collectible Symm Triad cards!"),
    ("triad_packs_10", "triad", "Pack Ripper", "📦", "silver", "triad_packs_opened", 10, 1400, "Open 10 Symm Triad Card Packs."),
    ("triad_fuse_3", "triad", "Prismatic Alchemist", "✨", "gold", "triad_cards_fused", 3, 2000, "Symmetrize-Fuse duplicates 3 times into Prismatic Foils."),
    ("triad_cosmetic_1", "triad", "Styled Arena", "🎨", "silver", "triad_cosmetics_unlocked", 1, 1100, "Unlock a custom Symm Triad Board Skin or Deck Color."),

    # =====================================================================
    # 4. SYMM SLOTS (20)
    # =====================================================================
    ("slots_pull_1", "slots", "Insert Coin & Wager", "🎰", "bronze", "slots_pulls", 1, 150, "Take your first spin on Symm Slots."),
    ("slots_spins_25", "slots", "First Frenzy", "🎰", "bronze", "slots_spins_spent", 25, 150, "Spend 25 total spins on Symm Slots."),
    ("slots_spins_100", "slots", "Reel Enthusiast", "🍒", "bronze", "slots_spins_spent", 100, 350, "Spend 100 spins on Symm Slots."),
    ("slots_spins_150", "slots", "Reel Regular", "⚡", "bronze", "slots_spins_spent", 150, 400, "Spend 150 total spins on Symm Slots."),
    ("slots_spins_500", "slots", "Neon Floor Regular", "🔔", "silver", "slots_spins_spent", 500, 800, "Spend 500 spins on Symm Slots."),
    ("slots_spins_750", "slots", "Slot Machine Veteran", "🔥", "silver", "slots_spins_spent", 750, 1000, "Spend 750 total spins on Symm Slots."),
    ("slots_spins_2500", "slots", "High-Limit Legend", "🍀", "gold", "slots_spins_spent", 2500, 2200, "Spend 2,500 spins on Symm Slots."),
    ("slots_bet_1000", "slots", "High-Stakes Wager", "💸", "silver", "slots_biggest_bet", 1000, 500, "Place a single spin wager of 1,000+ CXP."),
    ("slots_bet_10000", "slots", "Whale Wager", "🐋", "gold", "slots_biggest_bet", 2500, 1500, "Place a max 2,500+ CXP spin wager!"),
    ("slots_multi_25", "slots", "10× Overdrive Pull", "⚡", "silver", "slots_max_multi", 10, 650, "Rip a 10× Multi-Spin pull on Symm Slots."),
    ("slots_jackpot_1", "slots", "Triple-Seven Club", "🚨", "gold", "slots_jackpots", 1, 1400, "Hit a 3-of-a-kind 777 Jackpot payline!"),
    ("slots_jackpot_5", "slots", "Seven-Heaven VIP", "💎", "diamond", "slots_jackpots", 5, 5200, "Hit 5 Triple-7 Jackpots in Symm Slots!"),
    ("slots_bigwin_2500", "slots", "High-Roller Hit", "💎", "silver", "slots_biggest_win", 2500, 450, "Win 2,500+ CXP in a single spin, Double-Up, or Vault Raid."),
    ("slots_fever_1", "slots", "Fever Overdrive", "🌈", "silver", "slots_fever_rounds", 1, 400, "Trigger your first 8–12 Spin Fever Overdrive Bonus Round."),
    ("slots_double_3", "slots", "Prism Gambler", "🪙", "silver", "slots_double_wins", 3, 500, "Win 3 Double-or-Dust prism flips."),
    ("slots_drop_1", "slots", "Chase Collector", "✨", "gold", "slots_rare_drops", 1, 600, "Pull an ultra-rare non-CXP Chase Drop off the reels."),
    ("slots_raid_1", "slots", "Piggy Breaker", "🐷", "bronze", "slots_raids", 1, 200, "Trigger your first 3-Hammer Piggy Vault Raid."),
    ("slots_raid_5", "slots", "Piggy Safecracker", "🐷", "silver", "slots_raids", 5, 700, "Trigger 5 Piggy Vault Smash Raids."),
    ("slots_raid_15", "slots", "Master Safecracker", "🔨", "gold", "slots_raids", 15, 900, "Trigger 15 Piggy Vault Raids."),
    ("slots_skin_1", "slots", "Custom Marquee", "🏙️", "silver", "slots_skins_unlocked", 2, 450, "Unlock a custom Symm Slots cabinet skin."),

    # =====================================================================
    # 5. CXP CLICKER (10)
    # =====================================================================
    ("click_100", "clicker", "Thumb Warmup", "👆", "bronze", "clicker_taps", 100, 150, "Press the Big Dumb Button 100 times."),
    ("click_2500", "clicker", "Button Masher", "🔘", "silver", "clicker_taps", 2500, 450, "Press the Big Dumb Button 2,500 times."),
    ("click_25000", "clicker", "Carpal Tunnel Champion", "🔥", "gold", "clicker_taps", 25000, 1400, "Press the Big Dumb Button 25,000 times."),
    ("click_100000", "clicker", "One Hundred Thousand Taps", "👑", "diamond", "clicker_taps", 100000, 5500, "Press the Big Dumb Button 100,000 times!"),
    ("click_crits_50", "clicker", "Glitter Explosion", "✨", "silver", "clicker_crits", 50, 400, "Land 50 3× Critical Glitter Taps."),
    ("click_orb_1", "clicker", "Disco Catcher", "🪩", "bronze", "clicker_orbs", 1, 200, "Pop your first floating Disco Orb in CXP Clicker."),
    ("click_orb_25", "clicker", "Studio 54 Reflexes", "🕺", "gold", "clicker_orbs", 25, 1100, "Pop 25 floating Disco Orbs."),
    ("click_bank_2000", "clicker", "Auto-Clicker Harvest", "🏦", "silver", "clicker_bank_cxp", 2000, 500, "Collect 2,000+ cumulative CXP from your Auto-Clicker Piggy Bank."),
    ("click_max_track", "clicker", "Maxed Hardware", "🔋", "gold", "clicker_maxed_tracks", 1, 1500, "Max out any upgrade track in CXP Clicker."),
    ("click_colors_3", "clicker", "Chromatic Button", "🌈", "silver", "clicker_colorways", 3, 450, "Own 3 or more Button Colorways in CXP Clicker."),

    # =====================================================================
    # 6. STEALING, SHIELDS & TRAPS (11)
    # =====================================================================
    ("steal_win_1", "steal", "Sticky Fingers", "🥷", "bronze", "steals_succeeded", 1, 150, "Pull off your first successful CXP heist."),
    ("steal_win_10", "steal", "Cat Burglar", "🐾", "silver", "steals_succeeded", 10, 500, "Succeed on 10 CXP heists."),
    ("steal_win_50", "steal", "Phantom of symm.city", "🎭", "gold", "steals_succeeded", 50, 1800, "Succeed on 50 CXP heists."),
    ("steal_cxp_2500", "steal", "Grand Larceny", "💼", "gold", "total_stolen_cxp", 2500, 1200, "Steal 2,500+ cumulative CXP across your heists."),
    ("steal_target_1", "steal", "Nothing Personal", "🎯", "bronze", "targeted_steals", 1, 200, "Execute a Targeted Heist against a specific member."),
    ("steal_target_10", "steal", "Bounty Raider", "🏹", "silver", "targeted_steals", 10, 750, "Execute 10 Targeted Heists."),
    ("steal_shield_1", "steal", "Not Today!", "🛡️", "silver", "shields_triggered", 1, 400, "Block a thief cold with an Aegis Single-Use Shield."),
    ("steal_half_1", "steal", "Forcefield Active", "🔰", "bronze", "half_shield_owned_or_used", 1, 250, "Activate or trigger a Timed 50% Dampener Field."),
    ("steal_trap_1", "steal", "Call an Ambulance… But Not For Me!", "🪤", "gold", "traps_triggered", 1, 800, "Catch a would-be thief in an Uno-Reverse Vault Trap!"),
    ("steal_trap_cxp_1000", "steal", "Master Trapper", "⚡", "diamond", "trap_reversed_cxp", 1000, 3200, "Uno-reverse 1,000+ cumulative CXP from thieves using Traps!"),
    ("steal_max_upgrade", "steal", "Mastermind Syndicate", "🗝️", "gold", "steal_maxed_tracks", 1, 1500, "Max out any permanent Stealing upgrade track (850 Max, 250 Floor, or 30m Cooldown)."),

    # =====================================================================
    # 7. QUIZ SHOW (8)
    # =====================================================================
    ("trivia_ask_1", "trivia", "Quizmaster Debut", "🎙️", "bronze", "trivia_hosted", 1, 200, "Host your first CXP Quiz Show question in the Mini App or via /question."),
    ("trivia_ask_5", "trivia", "Riddle Architect", "🧩", "silver", "trivia_hosted", 5, 600, "Host 5 Quiz Show questions."),
    ("trivia_ask_20", "trivia", "Grand Inquisitor", "🎙️", "gold", "trivia_hosted", 20, 1800, "Host 20 Quiz Show questions."),
    ("trivia_win_1", "trivia", "Quick on the Draw", "💡", "bronze", "trivia_won", 1, 200, "Solve an active Quiz Show question in the Mini App or with /answer."),
    ("trivia_win_5", "trivia", "Sharp Mind", "🧠", "silver", "trivia_won", 5, 650, "Win 5 Quiz Show questions."),
    ("trivia_win_25", "trivia", "Walking Encyclopedia", "🏛️", "gold", "trivia_won", 25, 2200, "Win 25 Quiz Show questions."),
    ("trivia_big_prize", "trivia", "Big-Ticket Answer", "🏆", "gold", "trivia_max_prize_won", 2500, 1000, "Win a single Quiz Show question worth 2,500+ CXP."),
    ("trivia_fees_1000", "trivia", "Stumper Tollbooth", "🎟️", "silver", "trivia_fees_collected", 1000, 750, "Collect 1,000+ CXP in wrong-answer fees on Quiz Show questions you hosted."),

    # =====================================================================
    # 8. SOCIAL, GIVING & CURIO GIFT SHOP (12)
    # =====================================================================
    ("give_1", "social", "Pay It Forward", "🤝", "bronze", "give_sent_count", 1, 150, "Send CXP to another member with /give."),
    ("give_10", "social", "Community Patron", "💸", "silver", "give_sent_count", 10, 500, "Send CXP to members 10 times with /give."),
    ("give_cxp_10000", "social", "Philanthropist of symm.city", "🕊️", "gold", "give_sent_cxp", 10000, 1500, "Gift 10,000+ total CXP to fellow members via /give."),
    ("curio_own_1", "social", "First Curio on the Shelf", "🏺", "bronze", "curios_owned_total", 1, 200, "Acquire your first Curio for your Profile Cabinet."),
    ("curio_unique_8", "social", "Cabinet of Curiosities", "🪟", "silver", "curios_unique_keys", 8, 700, "Own 8 distinct Curio objects simultaneously."),
    ("curio_unique_24", "social", "Grand Museum Curator", "🏛️", "gold", "curios_unique_keys", 24, 2200, "Own 24 distinct Curio objects in your Cabinet."),
    ("curio_unique_64", "social", "64-Curio Pantheon", "👑", "mythic", "curios_unique_keys", 64, 20000, "Own 64 distinct Curios in your Profile Cabinet!"),
    ("curio_colors_8", "social", "Full Spectrum Shelf", "🌈", "gold", "curios_unique_colors", 8, 1600, "Own Curios in all 8 Color Variants!"),
    ("curio_gift_1", "social", "Thoughtful Gifter", "🎁", "bronze", "curios_gifted_sent", 1, 250, "Buy or re-gift a Curio from the Gift Shop to another member."),
    ("curio_gift_5", "social", "Secret Santa", "💝", "silver", "curios_gifted_sent", 5, 850, "Gift 5 Curios to community members."),
    ("curio_gift_20", "social", "Patron Saint of Trinkets", "🌟", "diamond", "curios_gifted_sent", 20, 4200, "Gift 20 Curios to community members!"),
    ("curio_mythic_1", "social", "Mythic Wonder Holder", "۞", "diamond", "curios_mythic_owned", 1, 5500, "Hold a Tier-6 Mythic Wonder Curio in your Cabinet!"),

    # =====================================================================
    # 9. AI CHATBOT & IMAGE STUDIO (8)
    # =====================================================================
    ("ai_ask_1", "ai", "Hey @symmcitybot!", "🤖", "bronze", "ai_asks", 1, 150, "Chat with the symm.city AI assistant using /ask, /?, or a reply."),
    ("ai_ask_10", "ai", "Prompt Conversationalist", "💬", "silver", "ai_asks", 10, 450, "Have 10 conversations with the AI assistant."),
    ("ai_ask_50", "ai", "Neural Bestie", "🧠", "gold", "ai_asks", 50, 1400, "Have 50 conversations with the AI assistant."),
    ("ai_ask_200", "ai", "Ghost in the Machine", "🌌", "diamond", "ai_asks", 200, 4800, "Have 200 conversations with the AI assistant!"),
    ("ai_vision_1", "ai", "Multimodal Lens", "👁️", "silver", "ai_vision_queries", 1, 350, "Have the AI assistant inspect an attached or replied-to image."),
    ("ai_img_1", "ai", "Nano Banana Artist", "🎨", "silver", "ai_images_generated", 1, 450, "Generate or edit an image with the AI Image Studio."),
    ("ai_img_10", "ai", "Visionary Director", "🖼️", "gold", "ai_images_generated", 10, 1500, "Generate or edit 10 images with the AI Image Studio."),
    ("ai_mem_1", "ai", "Etched in Memory", "🧬", "silver", "ai_memories_stored", 1, 500, "Have the AI commit a lasting fact about you to its memory index."),

    # =====================================================================
    # 10. BOT COMMANDS & UTILITIES (9)
    # =====================================================================
    ("cmd_settime_1", "commands", "On the Map", "🗺️", "bronze", "has_timezone_set", 1, 150, "Save your local timezone with /settime."),
    ("cmd_time_5", "commands", "World Clock Watcher", "🕰️", "bronze", "cmd_time", 5, 250, "Check global or member local times 5 times with /time."),
    ("cmd_translate_1", "commands", "Lost & Found in Translation", "🌐", "bronze", "cmd_translate", 1, 150, "Translate a message using a language command (/en, /es, /translate, etc.)."),
    ("cmd_translate_15", "commands", "UN Simultaneous Interpreter", "🗣️", "silver", "cmd_translate", 15, 650, "Translate 15 messages across languages."),
    ("cmd_history_1", "commands", "Quant Analyst", "📈", "bronze", "cmd_history", 1, 150, "Inspect a CXP trajectory chart with /history (or Mini App Graphs)."),
    ("cmd_lb_3", "commands", "Podium Scout", "🥇", "bronze", "cmd_leaderboard", 3, 200, "Check the /leaderboard podium 3 times."),
    ("cmd_level_3", "commands", "Status Check", "📊", "bronze", "cmd_level", 3, 150, "Check /level stats 3 times."),
    ("cmd_civic_1", "commands", "Read the Manual", "📜", "bronze", "cmd_civic", 1, 150, "Run /help, /commands, or /rules."),
    ("cmd_ping_1", "commands", "Pong!", "🏓", "bronze", "cmd_ping", 1, 100, "Test the bot's reflexes with /ping."),

    # =====================================================================
    # 11. DISTRICTS — NEON DISTRICT RTS, GOVERNANCE & CITY-BUILDER (10)
    # =====================================================================
    ("build_buildings_8", "build", "District Founder", "🏙️", "bronze", "build_buildings", 8, 250, "Construct 8 structures on your 6×6 Districts grid."),
    ("build_buildings_20", "build", "Skyline Architect", "🌆", "silver", "build_buildings", 20, 750, "Construct 20 structures across your district."),
    ("build_buildings_36", "build", "Full Megacity", "👑", "diamond", "build_buildings", 36, 5000, "Fill all 36 tiles of your Districts grid!"),
    ("build_sym_100", "build", "Bilateral Perfection", "⚖️", "silver", "build_sym_100", 1, 600, "Achieve 100% Axis Symmetry with at least 8 structures."),
    ("build_harvest_1k", "build", "City Treasurer", "💰", "bronze", "build_harvested", 1000, 300, "Harvest 1,000 total passive CXP from your District Vault."),
    ("build_harvest_25k", "build", "Metropolis Magnate", "💎", "gold", "build_harvested", 25000, 2000, "Harvest 25,000 total passive CXP from your District Vault."),
    ("build_raid_1", "build", "Drone Commander", "🚀", "bronze", "build_raid_wins", 1, 350, "Win your first tactical Drone Raid in Districts."),
    ("build_raid_10", "build", "Swarm Warlord", "⚔️", "gold", "build_raid_wins", 10, 1800, "Win 10 tactical Drone Raids in Districts."),
    ("build_def_3", "build", "Aegis Bastion", "🛡️", "silver", "build_defenses_won", 3, 900, "Repel 3 hostile Drone Raids against your district."),
    ("build_style_3", "build", "Neon Urbanist", "🎨", "silver", "build_cosmetics", 3, 700, "Unlock 3 Grid Biomes or Nexus Core Skins in Districts."),
]

ACHIEVEMENTS_CATALOG: list[dict[str, Any]] = [
    {
        "key": key,
        "category": cat,
        "name": name.strip(),
        "icon": icon,
        "tier": tier,
        "metric_key": m_key,
        "target": int(target),
        "reward_cxp": int(reward),
        "desc": desc.strip(),
    }
    for (key, cat, name, icon, tier, m_key, target, reward, desc) in _RAW_ACHIEVEMENTS
]

ACHIEVEMENT_BY_KEY: dict[str, dict[str, Any]] = {
    a["key"]: a for a in ACHIEVEMENTS_CATALOG
}


async def collect_user_achievement_metrics(conn, user_id: int) -> dict[str, int]:
    """Gather all derived & counter-backed achievement metrics for `user_id` in fast indexed queries."""
    u_row = await conn.fetchrow(
        "SELECT cxp, location FROM users WHERE user_id = $1", user_id
    )
    cur_cxp = max(0, int((u_row["cxp"] or 0) if u_row else 0))
    has_tz = 1 if (u_row and u_row["location"]) else 0

    peak_cxp_row = await conn.fetchval(
        "SELECT COALESCE(MAX(balance_after), 0) FROM cxp_history WHERE user_id = $1",
        user_id,
    )
    peak_or_cur_cxp = max(cur_cxp, int(peak_cxp_row or 0))
    lvl = calculate_level(peak_or_cur_cxp)

    # Chat messages: take max of `messages` table count, `group_chat_messages` count, and counter
    msg_cnt_a = await conn.fetchval(
        "SELECT COUNT(*) FROM messages WHERE user_id = $1", user_id
    )
    msg_cnt_b = await conn.fetchval(
        "SELECT COUNT(*) FROM group_chat_messages WHERE user_id = $1 AND is_bot = FALSE",
        user_id,
    )

    # Reactions & /give from cxp_history
    hist_agg = await conn.fetchrow(
        """
        SELECT
            COUNT(*) FILTER (WHERE category = 'reaction' AND delta_cxp > 0) AS pos_recv,
            COUNT(*) FILTER (WHERE category = 'give' AND sub_type = 'sent') AS give_cnt,
            COALESCE(SUM(CASE WHEN category = 'give' AND sub_type = 'sent' THEN -delta_cxp ELSE 0 END), 0) AS give_cxp
        FROM cxp_history
        WHERE user_id = $1
        """,
        user_id,
    )
    pos_given = await conn.fetchval(
        """
        SELECT COUNT(*) FROM cxp_history
        WHERE counterparty_id = $1 AND category = 'reaction' AND delta_cxp > 0
        """,
        user_id,
    )

    # Symm Triad
    tr_st = await conn.fetchrow(
        "SELECT * FROM triad_user_stats WHERE user_id = $1", user_id
    )
    triad_unique = await conn.fetchval(
        """
        SELECT COUNT(DISTINCT uc.card_key)
        FROM triad_user_cards uc
        JOIN triad_cards_catalog cc ON cc.card_key = uc.card_key
        WHERE uc.owner_user_id = $1 AND cc.rarity >= 1
        """,
        user_id,
    )
    triad_stages_cleared = await conn.fetchval(
        "SELECT COUNT(*) FROM triad_story_progress WHERE user_id = $1 AND wins >= 1",
        user_id,
    )
    triad_chapters_cleared = await conn.fetchval(
        "SELECT COUNT(*) FROM triad_story_chapter_claims WHERE user_id = $1 AND clear_bonus_claimed = TRUE",
        user_id,
    )
    triad_cosmetics_cnt = 0
    if tr_st:
        b_skins = [k for k in (tr_st.get("unlocked_board_skins") or []) if k not in ("obsidian_nexus", "classic_emerald")]
        d_cols = [k for k in (tr_st.get("unlocked_deck_colors") or []) if k not in ("cyber_cyan", "default")]
        triad_cosmetics_cnt = len(set(b_skins)) + len(set(d_cols))

    # Symm Slots
    sl_st = await conn.fetchrow(
        "SELECT * FROM slots_user_state WHERE user_id = $1", user_id
    )

    # CXP Clicker
    cl_st = await conn.fetchrow(
        "SELECT * FROM clicker_user_state WHERE user_id = $1", user_id
    )
    clicker_maxed = 0
    if cl_st:
        max_targets = [("click_level", 5), ("auto_level", 6), ("bank_level", 6), ("luck_level", 5), ("capacitor_level", 5)]
        clicker_maxed = sum(1 for col, mx in max_targets if int(cl_st.get(col) or 0) >= mx)

    # Steal
    st_st = await conn.fetchrow(
        "SELECT * FROM steal_user_state WHERE user_id = $1", user_id
    )

    # Build (RTS / City-Builder)
    bd_st = await conn.fetchrow(
        "SELECT * FROM build_cities WHERE user_id = $1", user_id
    )
    bd_buildings = 0
    bd_sym_100 = 0
    bd_cosmetics = 0
    if bd_st:
        import json as _json
        g_raw = bd_st.get("grid_json")
        g_list = g_raw if isinstance(g_raw, list) else (_json.loads(g_raw) if isinstance(g_raw, str) else [])
        bd_buildings = len(g_list)
        if bd_buildings >= 8 and int(bd_st.get("symmetry_pct") or 0) >= 100:
            bd_sym_100 = 1
        b_un = [k for k in (bd_st.get("unlocked_biomes") or []) if k != "neon_asphalt"]
        c_un = [k for k in (bd_st.get("unlocked_cores") or []) if k != "emerald_crystal"]
        bd_cosmetics = len(set(b_un)) + len(set(c_un))
    steal_maxed = 0
    half_owned_or_used = 0
    if st_st:
        if int(st_st.get("max_steal_level") or 0) >= 10:
            steal_maxed += 1
        if int(st_st.get("min_steal_level") or 0) >= 5:
            steal_maxed += 1
        if int(st_st.get("cooldown_level") or 0) >= 6:
            steal_maxed += 1
        hu = st_st.get("half_shield_until")
        if hu is not None and hu.tzinfo is None:
            hu = hu.replace(tzinfo=timezone.utc)
        if int(st_st.get("half_shields_triggered") or 0) > 0 or (hu and hu > datetime.now(timezone.utc)):
            half_owned_or_used = 1

    # Trivia (`questions` table)
    triv_row = await conn.fetchrow(
        """
        SELECT
            COUNT(*) FILTER (WHERE asker_id = $1) AS hosted,
            COUNT(*) FILTER (WHERE winner_id = $1 AND status = 'answered') AS won,
            COALESCE(MAX(prize_cxp) FILTER (WHERE winner_id = $1 AND status = 'answered'), 0) AS max_prize,
            COALESCE(SUM(collected_cxp) FILTER (WHERE asker_id = $1), 0) AS fees_collected
        FROM questions
        WHERE asker_id = $1 OR winner_id = $1
        """,
        user_id,
    )

    # Curios (`user_curios` table)
    curio_rows = await conn.fetch(
        "SELECT curio_key, color_variant FROM user_curios WHERE owner_user_id = $1",
        user_id,
    )
    curios_gifted_sent = await conn.fetchval(
        "SELECT COUNT(*) FROM user_curios WHERE gifted_by_user_id = $1 AND owner_user_id != $1",
        user_id,
    )
    curio_keys_owned = {r["curio_key"] for r in curio_rows}
    curio_colors_owned = {r["color_variant"] for r in curio_rows}
    curios_mythic = sum(
        1
        for r in curio_rows
        if (CURIO_BY_KEY.get(r["curio_key"]) or {}).get("tier") == "mythic"
    )

    # Activity Counters (`user_activity_counters` + `group_chat_messages` AI count fallback)
    cnt_rows = await conn.fetch(
        "SELECT counter_key, val FROM user_activity_counters WHERE user_id = $1",
        user_id,
    )
    cnt_map = {r["counter_key"]: int(r["val"] or 0) for r in cnt_rows}

    ai_hist_cnt = await conn.fetchval(
        """
        SELECT COUNT(*) FROM group_chat_messages
        WHERE user_id = $1 AND is_bot = FALSE
          AND (content LIKE '/ask%' OR content LIKE '/?%' OR content LIKE '/ai%' OR content LIKE '%@symmcitybot%')
        """,
        user_id,
    )

    return {
        "peak_or_cur_cxp": peak_or_cur_cxp,
        "user_level": lvl,
        "chat_messages": max(int(msg_cnt_a or 0), int(msg_cnt_b or 0), cnt_map.get("chat_messages", 0)),
        "pos_reactions_recv": int((hist_agg["pos_recv"] or 0) if hist_agg else 0),
        "pos_reactions_given": max(int(pos_given or 0), cnt_map.get("pos_reactions_given", 0)),
        # Triad
        "triad_initialized": 1 if (tr_st and tr_st.get("starter_claimed")) else 0,
        "triad_pvp_wins": int((tr_st["pvp_wins"] or 0) if tr_st else 0),
        "triad_cards_stolen": int((tr_st["cards_stolen"] or 0) if tr_st else 0),
        "triad_story_stages_cleared": int(triad_stages_cleared or 0),
        "triad_story_chapters_cleared": int(triad_chapters_cleared or 0),
        "triad_unique_cards": int(triad_unique or 0),
        "triad_packs_opened": int((tr_st["packs_opened"] or 0) if tr_st else 0),
        "triad_cards_fused": int((tr_st.get("cards_fused") or 0) if tr_st else 0),
        "triad_cosmetics_unlocked": triad_cosmetics_cnt,
        # Slots
        "slots_pulls": int((sl_st["total_pulls"] or 0) if sl_st else 0),
        "slots_spins_spent": int((sl_st["total_spins_spent"] or 0) if sl_st else 0),
        "slots_biggest_bet": int((sl_st.get("biggest_bet_cxp") or 0) if sl_st else 0),
        "slots_biggest_win": int((sl_st.get("biggest_win_cxp") or 0) if sl_st else 0),
        "slots_max_multi": int((sl_st.get("max_multi_used") or 1) if (sl_st and int(sl_st["total_pulls"] or 0) > 0) else 0),
        "slots_jackpots": int((sl_st["total_jackpots"] or 0) if sl_st else 0),
        "slots_raids": int((sl_st["total_raids"] or 0) if sl_st else 0),
        "slots_fever_rounds": int((sl_st.get("total_fever_rounds") or 0) if sl_st else 0),
        "slots_double_wins": int((sl_st.get("total_double_wins") or 0) if sl_st else 0),
        "slots_rare_drops": int((sl_st.get("total_rare_drops") or 0) if sl_st else 0),
        "slots_skins_unlocked": len(sl_st.get("unlocked_skins") or []) if sl_st else 0,
        # Clicker
        "clicker_taps": int((cl_st["total_taps"] or 0) if cl_st else 0),
        "clicker_crits": int((cl_st["total_crits"] or 0) if cl_st else 0),
        "clicker_orbs": int((cl_st["total_orbs"] or 0) if cl_st else 0),
        "clicker_bank_cxp": int((cl_st["total_bank_cxp"] or 0) if cl_st else 0),
        "clicker_maxed_tracks": clicker_maxed,
        "clicker_colorways": len(cl_st.get("unlocked_colorways") or []) if cl_st else 0,
        # Steal
        "steals_succeeded": int((st_st["steals_succeeded"] or 0) if st_st else 0),
        "total_stolen_cxp": int((st_st["total_stolen_cxp"] or 0) if st_st else 0),
        "targeted_steals": int((st_st["targeted_steals"] or 0) if st_st else 0),
        "shields_triggered": int((st_st["shields_triggered"] or 0) if st_st else 0),
        "half_shield_owned_or_used": half_owned_or_used,
        "traps_triggered": int((st_st["traps_triggered"] or 0) if st_st else 0),
        "trap_reversed_cxp": int((st_st["trap_reversed_cxp"] or 0) if st_st else 0),
        "steal_maxed_tracks": steal_maxed,
        # Trivia
        "trivia_hosted": int((triv_row["hosted"] or 0) if triv_row else 0),
        "trivia_won": int((triv_row["won"] or 0) if triv_row else 0),
        "trivia_max_prize_won": int((triv_row["max_prize"] or 0) if triv_row else 0),
        "trivia_fees_collected": int((triv_row["fees_collected"] or 0) if triv_row else 0),
        # Social & Curios
        "give_sent_count": int((hist_agg["give_cnt"] or 0) if hist_agg else 0),
        "give_sent_cxp": int((hist_agg["give_cxp"] or 0) if hist_agg else 0),
        "curios_owned_total": len(curio_rows),
        "curios_unique_keys": len(curio_keys_owned),
        "curios_unique_colors": len(curio_colors_owned),
        "curios_gifted_sent": max(int(curios_gifted_sent or 0), cnt_map.get("curios_gifted_sent", 0)),
        "curios_mythic_owned": curios_mythic,
        # AI
        "ai_asks": max(cnt_map.get("ai_asks", 0), int(ai_hist_cnt or 0)),
        "ai_vision_queries": cnt_map.get("ai_vision_queries", 0),
        "ai_images_generated": cnt_map.get("ai_images_generated", 0),
        "ai_memories_stored": cnt_map.get("ai_memories_stored", 0),
        # Bot Commands
        "has_timezone_set": max(has_tz, 1 if cnt_map.get("cmd_settime", 0) > 0 else 0),
        "cmd_time": cnt_map.get("cmd_time", 0),
        "cmd_translate": cnt_map.get("cmd_translate", 0),
        "cmd_history": cnt_map.get("cmd_history", 0),
        "cmd_leaderboard": cnt_map.get("cmd_leaderboard", 0),
        "cmd_level": cnt_map.get("cmd_level", 0),
        "cmd_civic": cnt_map.get("cmd_civic", 0),
        "cmd_ping": cnt_map.get("cmd_ping", 0),
        # Build
        "build_buildings": bd_buildings,
        "build_sym_100": bd_sym_100,
        "build_harvested": int(bd_st["total_cxp_harvested"]) if bd_st else 0,
        "build_raid_wins": int(bd_st["raid_wins"]) if bd_st else 0,
        "build_defenses_won": int(bd_st["defenses_won"]) if bd_st else 0,
        "build_cosmetics": bd_cosmetics,
    }


async def evaluate_and_unlock_achievements(
    user_id: int,
    *,
    display_name: str | None = None,
    announce: bool = True,
) -> dict[str, Any]:
    """
    Evaluate all 109 achievements for `user_id`, atomically unlock any newly completed ones,
    credit bonus CXP, log to `mini_app_activity_log`, and fire a bundled group-chat announcement!
    """
    if not db.pool or not user_id or user_id <= 0:
        return {"unlocked": [], "total_bonus_cxp": 0, "metrics": {}}

    utc_date = datetime.now(timezone.utc).date()
    newly_unlocked: list[dict[str, Any]] = []
    total_bonus_cxp = 0
    resolved_name = display_name

    async with db.pool.acquire() as conn:
        u_exists = await conn.fetchrow(
            "SELECT display_name, username FROM users WHERE user_id = $1", user_id
        )
        if not u_exists:
            return {"unlocked": [], "total_bonus_cxp": 0, "metrics": {}}
        if not resolved_name:
            dn = (u_exists["display_name"] or "").strip()
            un = (u_exists["username"] or "").strip().lstrip("@")
            resolved_name = dn or (f"@{un}" if un else f"User {user_id}")

        existing_rows = await conn.fetch(
            "SELECT achievement_key FROM user_achievements WHERE user_id = $1",
            user_id,
        )
        already_set = {r["achievement_key"] for r in existing_rows}
        metrics = await collect_user_achievement_metrics(conn, user_id)

        candidates = [
            ach
            for ach in ACHIEVEMENTS_CATALOG
            if ach["key"] not in already_set
            and int(metrics.get(ach["metric_key"], 0)) >= int(ach["target"])
        ]

        if candidates:
            async with conn.transaction():
                await conn.fetchrow(
                    "SELECT cxp FROM users WHERE user_id = $1 FOR UPDATE", user_id
                )
                for ach in candidates:
                    inserted_key = await conn.fetchval(
                        """
                        INSERT INTO user_achievements (user_id, achievement_key, reward_cxp)
                        VALUES ($1, $2, $3)
                        ON CONFLICT (user_id, achievement_key) DO NOTHING
                        RETURNING achievement_key
                        """,
                        user_id,
                        ach["key"],
                        int(ach["reward_cxp"]),
                    )
                    if inserted_key:
                        newly_unlocked.append(ach)
                        total_bonus_cxp += int(ach["reward_cxp"])

                if total_bonus_cxp > 0:
                    await db._adjust_cxp_in_tx(
                        conn,
                        user_id,
                        total_bonus_cxp,
                        utc_date,
                        category="achievement",
                        sub_type="unlock",
                        metadata={
                            "count": len(newly_unlocked),
                            "keys": [a["key"] for a in newly_unlocked[:15]],
                        },
                    )

    if newly_unlocked:
        names_preview = ", ".join(a["name"] for a in newly_unlocked[:4])
        if len(newly_unlocked) > 4:
            names_preview += f" (+{len(newly_unlocked) - 4} more)"
        has_high_tier = any(a["tier"] in ("gold", "diamond", "mythic") for a in newly_unlocked)
        await db.log_mini_app_activity(
            domain="achievement",
            user_id=user_id,
            actor_name=resolved_name,
            event_type="achievement_unlock",
            summary=f"{resolved_name} unlocked {len(newly_unlocked)} achievement(s): {names_preview} (+{total_bonus_cxp:,} CXP)!",
            metadata={
                "keys": [a["key"] for a in newly_unlocked],
                "bonus_cxp": total_bonus_cxp,
            },
            importance=4 if (has_high_tier or len(newly_unlocked) >= 3) else 3,
        )
        if announce:
            schedule_group_announcement(
                announce_achievements_unlocked(
                    user_id,
                    resolved_name or f"User {user_id}",
                    newly_unlocked,
                    total_bonus_cxp,
                )
            )

    return {
        "unlocked": newly_unlocked,
        "total_bonus_cxp": total_bonus_cxp,
        "metrics": metrics,
    }


def schedule_achievement_check(
    user_id: int | None, display_name: str | None = None
) -> None:
    if not user_id or user_id <= 0:
        return

    async def _runner() -> None:
        try:
            await evaluate_and_unlock_achievements(
                int(user_id), display_name=display_name, announce=True
            )
        except Exception as exc:
            logger.debug("Background achievement check skipped for %s: %s", user_id, exc)

    try:
        asyncio.get_running_loop().create_task(_runner())
    except RuntimeError:
        pass


def schedule_counter_and_achievement_check(
    user_id: int | None,
    counter_key: str,
    *,
    delta: int = 1,
    display_name: str | None = None,
) -> None:
    """Increment `user_activity_counters` and evaluate achievements asynchronously off the hot path."""
    if not user_id or user_id <= 0:
        return

    async def _runner() -> None:
        try:
            await db.increment_activity_counter(int(user_id), counter_key, delta)
            await evaluate_and_unlock_achievements(
                int(user_id), display_name=display_name, announce=True
            )
        except Exception as exc:
            logger.debug(
                "Counter/achievement update skipped (%s, %s): %s",
                user_id,
                counter_key,
                exc,
            )

    try:
        asyncio.get_running_loop().create_task(_runner())
    except RuntimeError:
        pass


async def build_user_achievements_payload(user_id: int, display_name: str | None = None) -> dict[str, Any]:
    """Evaluate retroactive unlocks and return full 109-achievement status + category breakdown + leaderboard."""
    eval_res = await evaluate_and_unlock_achievements(
        user_id, display_name=display_name, announce=True
    )
    metrics = eval_res["metrics"]

    unlocked_map: dict[str, str] = {}
    leaderboard: list[dict[str, Any]] = []
    user_cxp = 0

    if db.pool:
        async with db.pool.acquire() as conn:
            u_cxp_val = await conn.fetchval("SELECT cxp FROM users WHERE user_id = $1", user_id)
            user_cxp = int(u_cxp_val or 0)
            if not metrics:
                metrics = await collect_user_achievement_metrics(conn, user_id)
            rows = await conn.fetch(
                "SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = $1",
                user_id,
            )
            for r in rows:
                unlocked_map[r["achievement_key"]] = (
                    r["unlocked_at"].isoformat() if r["unlocked_at"] else ""
                )

            lb_rows = await conn.fetch(
                """
                SELECT ua.user_id,
                       COUNT(*) AS unlocked_count,
                       COALESCE(SUM(ua.reward_cxp), 0) AS bonus_cxp_earned,
                       MAX(ua.unlocked_at) AS latest_unlock,
                       u.display_name,
                       u.username,
                       u.cxp
                FROM user_achievements ua
                JOIN users u ON u.user_id = ua.user_id
                GROUP BY ua.user_id, u.display_name, u.username, u.cxp
                ORDER BY unlocked_count DESC, bonus_cxp_earned DESC, latest_unlock ASC
                LIMIT 30
                """
            )
            for idx, r in enumerate(lb_rows):
                dn = (r["display_name"] or "").strip()
                un = (r["username"] or "").strip().lstrip("@")
                cxp_v = int(r["cxp"] or 0)
                leaderboard.append(
                    {
                        "rank": idx + 1,
                        "user_id": int(r["user_id"]),
                        "display_name": dn or (f"@{un}" if un else f"User {r['user_id']}"),
                        "username": un or None,
                        "level": calculate_level(max(0, cxp_v)),
                        "unlocked_count": int(r["unlocked_count"] or 0),
                        "total_achievements": len(ACHIEVEMENTS_CATALOG),
                        "bonus_cxp_earned": int(r["bonus_cxp_earned"] or 0),
                    }
                )

    items_out: list[dict[str, Any]] = []
    cat_stats: dict[str, dict[str, int]] = {
        c["key"]: {"unlocked": 0, "total": 0, "earned_cxp": 0, "possible_cxp": 0}
        for c in ACHIEVEMENT_CATEGORIES
    }
    total_unlocked = 0
    total_earned_cxp = 0
    total_possible_cxp = 0

    for ach in ACHIEVEMENTS_CATALOG:
        is_un = ach["key"] in unlocked_map
        cur_val = int(metrics.get(ach["metric_key"], 0))
        tgt_val = int(ach["target"])
        rew = int(ach["reward_cxp"])
        total_possible_cxp += rew
        cs = cat_stats[ach["category"]]
        cs["total"] += 1
        cs["possible_cxp"] += rew
        if is_un:
            total_unlocked += 1
            total_earned_cxp += rew
            cs["unlocked"] += 1
            cs["earned_cxp"] += rew

        items_out.append(
            {
                "key": ach["key"],
                "category": ach["category"],
                "name": ach["name"],
                "icon": ach["icon"],
                "tier": ach["tier"],
                "target": tgt_val,
                "current": max(tgt_val, cur_val) if is_un else cur_val,
                "progress_pct": 100 if is_un else min(99, int((cur_val / max(1, tgt_val)) * 100)),
                "reward_cxp": rew,
                "desc": ach["desc"],
                "unlocked": is_un,
                "unlocked_at": unlocked_map.get(ach["key"]),
            }
        )

    categories_out = [
        {
            **c,
            **cat_stats[c["key"]],
        }
        for c in ACHIEVEMENT_CATEGORIES
    ]

    return {
        "ok": True,
        "cxp": user_cxp,
        "newly_unlocked": eval_res["unlocked"],
        "summary": {
            "unlocked_count": total_unlocked,
            "total_count": len(ACHIEVEMENTS_CATALOG),
            "completion_pct": round((total_unlocked / max(1, len(ACHIEVEMENTS_CATALOG))) * 100, 1),
            "earned_cxp": total_earned_cxp,
            "possible_cxp": total_possible_cxp,
        },
        "categories": categories_out,
        "achievements": items_out,
        "leaderboard": leaderboard,
    }
