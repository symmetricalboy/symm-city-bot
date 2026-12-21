"""
Long-term Continuous Memory & Floating Context Engine for symm.city bot.
Uses `memory_documents` + `memory_keyword_index` + 768-dim `gemini-embedding-2` `pgvector`
embeddings + `group_chat_messages` archive search, per-member living dossiers, a 40-message
floating context window powered by `gemini-helium` (medium thinking) for live dialogue & synthesis,
`gemini-3.5-flash-lite` (low thinking, zero web grounding) + Python/SQL/pgvector deduplication for
background digestion/curation/dossiers, and `gemini-nano-banana-3` for image generation & editing.
"""

import asyncio
import html
import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from ai_library import (
    get_bluesky_posts_context,
    get_relevant_context,
    get_static_symm_knowledge,
)
from database import db
from gemini_service import (
    DEFAULT_ASK_MAX_OUTPUT_TOKENS,
    DEFAULT_ASK_THINKING_LEVEL,
    GEMINI_BACKGROUND_MODEL,
    GEMINI_CHAT_MODEL,
    GEMINI_LIGHT_MODEL,
    analyze_native_file_payload,
    describe_images,
    embed_texts,
    explore_urls_chained,
    format_inline_file_text_block,
    generate_json,
    generate_or_edit_image_bytes,
    get_gemini_client,
    run_agentic_interaction,
)
from handlers.cxp import _get_member_tag_string, calculate_level

logger = logging.getLogger(__name__)

FLOATING_WINDOW_MESSAGES = max(
    15, int(os.getenv("FLOATING_WINDOW_MESSAGES") or "40")
)
BACKGROUND_THINKING_LEVEL = "low"
ASK_THINKING_LEVEL = DEFAULT_ASK_THINKING_LEVEL
ASK_MAX_OUTPUT_TOKENS = DEFAULT_ASK_MAX_OUTPUT_TOKENS

STOP_WORDS = {
    "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
    "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
    "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
    "down", "during", "each", "few", "for", "from", "further", "had", "has", "have",
    "having", "he", "her", "here", "hers", "herself", "him", "himself", "his", "how",
    "i", "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more",
    "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on", "once",
    "only", "or", "other", "our", "ours", "ourselves", "out", "over", "own", "same",
    "she", "should", "so", "some", "such", "than", "that", "the", "their", "theirs",
    "them", "themselves", "then", "there", "these", "they", "this", "those", "through",
    "to", "too", "under", "until", "up", "very", "was", "we", "were", "what", "when",
    "where", "which", "while", "who", "whom", "why", "will", "with", "would", "you",
    "your", "yours", "yourself", "yourselves", "im", "ive", "dont", "cant", "wont",
    "like", "yeah", "yes", "lol", "lmao", "haha", "also", "really", "think", "know",
}

VALID_CATEGORIES = {
    "USER_FACT",
    "INTEREST",
    "PREFERENCE_TASTE",
    "COMMUNICATION_STYLE",
    "SOCIAL_TIE",
    "EVENT_PAST",
    "EVENT_FUTURE",
    "COMMUNITY_LORE",
    "PROJECT_KNOWLEDGE",
    "DIRECTIVE",
}

BOT_NOISE_PREFIXES = (
    "[Mini App Event]",
    "🎰",
    "🚨 JACKPOT",
    "⏳",
    "📊 Statistics",
    "📊 CXP History",
    "🏆 ",
    "🏅 ",
    "🎯 ",
    "🛡️ ",
    "🔰 ",
    "🪤 ",
    "🥷 ",
    "💚 ",
    "🏺 ",
    "🃏 ",
    "🎙️ ",
    "🌆 ",
    "🎉 ",
    "⚠️ Unlinked",
    "💝 ",
    "💸 ",
    "🇺🇸 [EN]",
    "🇲🇽 [ES]",
    "🇫🇷 [FR]",
    "🇩🇪 [DE]",
    "🇮🇹 [IT]",
    "🇳🇱 [NL]",
    "🇵🇹 [PT]",
    "🇷🇺 [RU]",
    "🇺🇦 [UK]",
    "🇬🇷 [EL]",
    "🇸🇰 [SK]",
    "🇹🇷 [TR]",
    "🇮🇷 [FA]",
    "🇮🇩 [ID]",
    "🇮🇳 [HI]",
    "🇦🇫 [DA]",
    "🇯🇵 [JA]",
    "🇸🇦 [AR]",
)

CURATION_INTERVAL_SECONDS = max(
    3600, int(os.getenv("CURATION_INTERVAL_SECONDS") or str(24 * 3600))
)
SYMM_OWNER_USER_ID = int(os.getenv("BOT_OWNER_ID") or 6897577770)

NOISE_COMMAND_RE = re.compile(
    r"^/(gamble|g|bet|slots|slot|spin|triad|cards|duel|tt|clicker|click|button|steal|s|rob|yoink|heist|mug|level|lvl|xp|cxp|stats|rank|bal|balance|me|leaderboard|lb|top|ranks|leaders|history|h|hist|chart|charts|graph|ledger|pnl|give|gift|donate|send|admingive|admingift|admindonate|adminsend|refreshmemory|compilememory|curatememory|ping|status|latency|pong|checkid|uid|whois|time|tz|clock|now|settime|settz|help|commands|cmds|rules|en|es|fr|de|it|nl|pt|ru|uk|ua|el|gr|greek|sk|tr|fa|farsi|persian|id|hi|da|dr|ja|jp|ar|translate|tl)(\s|$|@)",
    flags=re.IGNORECASE,
)

PURE_ARCADE_MESSAGE_RE = re.compile(
    r"(\[mini app event\]"
    r"|has reached level \d+"
    r"|unlocked (?:the )?.{1,60} achievement"
    r"|stole [\d,]+ cxp from"
    r"|shield detected"
    r"|uno-reversed"
    r"|777 jackpot"
    r"|piggy vault raid"
    r"|statistics for "
    r"|cxp history)",
    flags=re.IGNORECASE,
)

PURE_ARCADE_MEMORY_RE = re.compile(
    r"(\[mini app event\]"
    r"|\b777 jackpot\b"
    r"|\bpiggy vault\b"
    r"|\bhype (?:chest|crate)\b"
    r"|\bmulti-spin\b"
    r"|\bslot(?:s| machine)? (?:jackpot|win|winnings|streak|payout|pull|wager)\b"
    r"|\bwon [\d,]+ cxp\b"
    r"|\blost [\d,]+ cxp\b"
    r"|\bstole [\d,]+ cxp\b"
    r"|\btargeted heist\b"
    r"|\baegis shield\b"
    r"|\bdampener (?:shield|field)\b"
    r"|\breversal trap\b"
    r"|\buno-reversed\b"
    r"|\bachievement(?:s)? unlocked\b"
    r"|\bunlocked (?:the )?.{1,55} achievement\b"
    r"|\bbot practice\b"
    r"|\btriad story chapter\b"
    r"|\bcxp balance of [\d,]+\b"
    r"|\bdrone raid\b)",
    flags=re.IGNORECASE,
)

ENGINEERING_OR_BIO_KEEP_RE = re.compile(
    r"\b(built|created|coded|developed|designed|implemented|refactored|deployed|architecture|bug|fix|commit|repo|github|api|sql|postgres|schema|css|layout|ui|ux|railway|python|typescript|react|inspired|philosophy|joke|rivalry|feud|born|lives in|girlfriend|boyfriend|guitar)\b",
    flags=re.IGNORECASE,
)


class KeywordIndexer:
    """Multilingual tokenizer generating unigrams, bigrams, and trigrams for fast <5ms lookup."""

    TOKEN_RE = re.compile(r"[\w]{2,}", re.UNICODE)

    @classmethod
    def tokenize(cls, text: str) -> list[str]:
        if not text:
            return []
        cleaned = text.lower().replace("'", "").replace("’", "")
        raw_tokens = [t.strip("_") for t in cls.TOKEN_RE.findall(cleaned)]
        tokens = [t for t in raw_tokens if len(t) >= 2]

        result: list[str] = []
        seen: set[str] = set()

        def _add(tok: str):
            if tok and len(tok) <= 120 and tok not in seen:
                seen.add(tok)
                result.append(tok)

        for t in tokens:
            if t not in STOP_WORDS:
                _add(t)

        for i in range(len(tokens) - 1):
            w1, w2 = tokens[i], tokens[i + 1]
            if w1 not in STOP_WORDS or w2 not in STOP_WORDS:
                _add(f"{w1} {w2}")
            if i < len(tokens) - 2:
                w3 = tokens[i + 2]
                if w1 not in STOP_WORDS and w3 not in STOP_WORDS:
                    _add(f"{w1} {w2} {w3}")

        return result

    @classmethod
    def build_document_keywords(
        cls,
        *,
        title: str,
        summary: str,
        content: str,
        category: str,
        subject_name: str | None = None,
        extra_keywords: list[str] | None = None,
    ) -> list[tuple[str, float]]:
        weights: dict[str, float] = {}

        def _put(phrase: str, w: float):
            norm = phrase.strip().lower().lstrip("@")[:120]
            if norm and len(norm) >= 2 and norm not in STOP_WORDS:
                weights[norm] = max(weights.get(norm, 0.0), w)

        for kw in extra_keywords or []:
            _put(kw, 3.8)
            for sub in cls.tokenize(kw):
                _put(sub, 3.2)

        if subject_name:
            _put(subject_name, 3.5)
            for sub in cls.tokenize(subject_name):
                _put(sub, 3.0)

        for t in cls.tokenize(title):
            _put(t, 3.2)

        _put(category.lower(), 1.8)

        for t in cls.tokenize(summary)[:35]:
            _put(t, 1.8)

        for t in cls.tokenize(content)[:45]:
            _put(t, 1.1)

        return list(weights.items())


# ---------------------------------------------------------------------------
# Structured JSON Schema for Gemini Helium Chat Batch Digestion
# ---------------------------------------------------------------------------
DIGESTION_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "memories": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "scope": {
                        "type": "string",
                        "enum": ["USER", "COMMUNITY"],
                    },
                    "subject_user_id": {
                        "type": "integer",
                        "description": "Numeric Telegram user_id when scope is USER; 0 when scope is COMMUNITY.",
                    },
                    "subject_name": {
                        "type": "string",
                        "description": "Display name of the member if USER scope, or 'symm.city' if COMMUNITY.",
                    },
                    "category": {
                        "type": "string",
                        "enum": sorted(VALID_CATEGORIES),
                    },
                    "title": {
                        "type": "string",
                        "description": "Concise canonical title (max 80 chars) suitable for deduplication/updating.",
                    },
                    "summary": {
                        "type": "string",
                        "description": "1-sentence high-signal summary of the fact or memory.",
                    },
                    "content": {
                        "type": "string",
                        "description": "Detailed 1-3 sentence context including specifics, models/names, dates, or quotes.",
                    },
                    "importance_score": {
                        "type": "number",
                        "description": "1.0 (minor) to 10.0 (core identity, major lore, or explicit directive).",
                    },
                    "keywords": {
                        "type": "array",
                        "items": {"type": "string"},
                    },
                },
                "required": [
                    "scope",
                    "subject_user_id",
                    "subject_name",
                    "category",
                    "title",
                    "summary",
                    "content",
                    "importance_score",
                    "keywords",
                ],
            },
        },
        "alias_updates": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "user_id": {"type": "integer"},
                    "canonical_name": {"type": "string"},
                    "username": {"type": "string"},
                    "new_aliases": {
                        "type": "array",
                        "items": {"type": "string"},
                    },
                },
                "required": ["user_id", "canonical_name", "new_aliases"],
            },
        },
    },
    "required": ["memories"],
}

DIGESTION_SYSTEM_PROMPT = """You are the long-term memory extraction engine for the **symm.city** Telegram group chat (@symmcity / symm.city), founded by **symmetricalboy** (symm / Dylan).

Analyze the chronological slice of HUMAN group chat messages and extract durable, high-value memories about:
1. **Individual Community Members (`scope = "USER"`)** — use the exact numeric `user_id` shown in the speaker tag:
   - `USER_FACT`: Real name, age/birth year, country/city/timezone, languages spoken, job/studies, family/partner/pets, hardware/devices (phones, smartwatches, guitars, consoles, PCs), creative/coding projects they build.
   - `INTEREST`: Music, programming languages, AI models/tools, design, philosophy, hobbies, games outside symm.city.
   - `PREFERENCE_TASTE`: Strong likes, pet peeves/hatreds, favorite foods/media/aesthetics.
   - `COMMUNICATION_STYLE`: Distinct slang, humor style, banter habits.
   - `SOCIAL_TIE`: Friendships, collaborations, or memorable dynamics between group members.
   - `EVENT_PAST` / `EVENT_FUTURE`: Real-life updates, project launches, exams, trips, or milestones.
2. **Shared Community Lore & Projects (`scope = "COMMUNITY"`, `subject_user_id = 0`)**:
   - `COMMUNITY_LORE`: Organic human inside jokes, memorable group debates, philosophical tangents, and running gags.
   - `PROJECT_KNOWLEDGE`: Engineering/design facts discussed about Symmetris, Wristy, Ask Everything, Comail, FlappySky, Give a Thing, symm.city architecture, ATProto tools, or member projects.
   - `DIRECTIVE`: Explicit group instructions for how the bot should behave or remember things.

STRICT ANTI-NOISE & ANTI-RECENCY RULES:
- NEVER store memories about routine `symm.city` Mini App game outcomes, slot machine spins/jackpots/streaks, Piggy Vault raids, CXP balances, Clicker taps, Triad bot matches, heist shields/traps, or achievement unlock broadcasts! Those live in SQL game tables and DO NOT belong in long-term memory.
- The ONLY exception for a `symm.city` game moment is if **3 or more human messages** engage in an extended, funny human conversation/debate *about* it — and even then, record the **human joke/banter** at modest importance (`4.5–6.0`), NEVER raw slot payout telemetry.
- Do NOT extract facts from `[BOT]` or `[BOT_CONTEXT]` messages.
- Score newly mentioned single-conversation topics conservatively (`4.5–6.5`). Reserve `7.0+` strictly for foundational biographical `USER_FACT`s, major `PROJECT_KNOWLEDGE`, or explicit `DIRECTIVE`s.
- Give canonical, reusable `title`s (e.g. "SnotGoblin's Ibanez RGA42FM Guitar", "Amir's Life & Languages in Iran") so future mentions merge cleanly.
- Rely strictly on what speakers explicitly state in the chat transcript — never perform external lookups and never invent personal facts about members that they did not express.
- Do NOT rewrite user bios here (holistic dossiers are synthesized separately from each user's full multi-year archive). Only emit `alias_updates` if a member reveals a new real name or nickname.
- If a slice contains only small talk or routine arcade chatter, return `{"memories": [], "alias_updates": []}`.
"""

HOLISTIC_DOSSIER_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "canonical_name": {"type": "string"},
        "known_aliases": {
            "type": "array",
            "items": {"type": "string"},
        },
        "bio_summary": {
            "type": "string",
            "description": "2-4 rich, timeless biographical sentences capturing who this person fundamentally is across their entire history.",
        },
        "personality_and_style": {
            "type": "string",
            "description": "1-3 vivid sentences capturing their enduring voice, humor, intellect, and conversational vibe.",
        },
        "interests": {
            "type": "array",
            "items": {"type": "string"},
            "description": "8-16 enduring high-signal passions, crafts, and interests (no symm.city slot/arcade filler).",
        },
        "notable_facts": {
            "type": "array",
            "items": {"type": "string"},
            "description": "6-14 specific, high-signal biographical facts, creations, gear, and real milestones.",
        },
    },
    "required": [
        "canonical_name",
        "known_aliases",
        "bio_summary",
        "personality_and_style",
        "interests",
        "notable_facts",
    ],
}

HOLISTIC_DOSSIER_SYSTEM_PROMPT = """You are the Chief Biographer & Personality Archivist for **symm.city**.

You are given the **complete stratified historical memory inventory** for one community citizen — spanning their earliest archived memories (including Bluesky history and early 2025/2026 chat roots) through the present, along with reinforcement counts (`[x2]`, `[x4]`, etc.) showing recurring themes over time.

Your task is to synthesize a **timeless, holistic, deeply insightful Citizen Dossier**:
1. **Full-Depth Identity Over Recency**: Weight enduring passions, multi-year projects, creative work, career/studies, hardware/instruments, worldview, and recurring personality traits far above anything they happened to chat about in the last hour or day. Recent topics are tiny footnotes unless reinforced repeatedly across time.
2. **ZERO Arcade / Slot-Machine Telemetry**: NEVER define a citizen's bio, personality, interests, or notable facts by their `symm.city` slot machine jackpots, CXP win streaks, Piggy Vault raids, heist shields, or Mini App achievement unlocks! (If the citizen is `symm` / `symmetricalboy` / Dylan, DO highlight him as the creator/architect of `symm.city`, `Symmetris`, `Wristy`, ATProto apps, electronic music, etc. — as a *creator and builder*, never as a slot-machine player!)
3. **Specificity & Insight**: Isolate concrete, interesting details (e.g., specific instruments like an Ibanez RGA42FM, specific software/music history like FL Studio since 2005, specific philosophies on symmetry/AI/ATProto, languages spoken, real cities/timezones) rather than generic platitudes. Ensure every biographical and technical claim comes strictly from the citizen's stored memory inventory below without inventing unstated facts.
"""

CURATOR_AUDIT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "prune_ids": {
            "type": "array",
            "items": {"type": "integer"},
            "description": "IDs of memories that are pure automated symm.city Mini App game-outcome/broadcast telemetry (slot jackpots, vault raids, routine achievement unlocks, heist logs) with no enduring human biographical or project design value.",
        },
        "reweights": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "integer"},
                    "new_importance": {"type": "number"},
                },
                "required": ["id", "new_importance"],
            },
        },
    },
    "required": ["prune_ids", "reweights"],
}

CURATOR_MERGE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "should_merge": {"type": "boolean"},
        "is_pure_arcade_spam": {
            "type": "boolean",
            "description": "True ONLY if BOTH memories are pure automated symm.city slot/arcade payout/achievement broadcast spam that should be deleted outright.",
        },
        "merged_title": {"type": "string"},
        "merged_category": {
            "type": "string",
            "enum": sorted(VALID_CATEGORIES),
        },
        "merged_summary": {"type": "string"},
        "merged_content": {"type": "string"},
        "merged_importance": {"type": "number"},
        "merged_keywords": {
            "type": "array",
            "items": {"type": "string"},
        },
    },
    "required": [
        "should_merge",
        "is_pure_arcade_spam",
        "merged_title",
        "merged_category",
        "merged_summary",
        "merged_content",
        "merged_importance",
        "merged_keywords",
    ],
}

READONLY_DB_TABLES: dict[str, str] = {
    "users": "users(user_id, cxp, last_message_time, last_gamble_time, last_steal_time, is_admin, is_blacklisted, display_name, username, location, equipped_app_theme, equipped_app_bg, equipped_title)",
    "user_daily_cxp": "user_daily_cxp(user_id, date, cxp_gained)",
    "cxp_history": "cxp_history(id, user_id, delta_cxp, balance_after, category, sub_type, counterparty_id, reference_id, metadata, created_at)",
    "group_chat_messages": "group_chat_messages(chat_id, message_id, thread_id, user_id, sender_name, sender_username, is_bot, reply_to_message_id, content, media_type, media_file_name, media_mime_type, created_at)",
    "user_memory_profiles": "user_memory_profiles(user_id, canonical_name, username, known_aliases, bio_summary, personality_and_style, interests, notable_facts, updated_at)",
    "memory_documents": "memory_documents(id, scope, category, subject_user_id, subject_name, title, summary, content, importance_score, reinforcement_count, updated_at)",
    "questions": "questions(id, asker_id, asker_name, question_text, prize_cxp, guess_cost, collected_cxp, guess_count, status, winner_id, winner_name, activated_at, expires_at, created_at, closed_at)",
    "triad_cards_catalog": "triad_cards_catalog(card_key, card_number, name, theme, rarity, edge_top, edge_right, edge_bottom, edge_left, stat_sum, symmetry_type, series)",
    "triad_user_stats": "triad_user_stats(user_id, starter_claimed, pvp_wins, pvp_losses, pvp_draws, practice_wins, story_wins, story_losses, cards_stolen, cards_lost, packs_opened, cards_scrapped, cards_fused, equipped_board_skin, equipped_deck_color)",
    "triad_user_cards": "triad_user_cards(id, owner_user_id, card_key, is_foil, acquired_via, stolen_from_user_id, stolen_count, created_at)",
    "triad_matches": "triad_matches(id, mode, npc_difficulty, story_stage_key, challenger_id, challenger_name, opponent_id, opponent_name, status, anomaly, winner_id, is_draw, stolen_card_key, challenger_cxp_delta, opponent_cxp_delta, created_at, completed_at)",
    "triad_story_progress": "triad_story_progress(user_id, stage_key, chapter_num, stage_num, wins, attempts, first_cleared_at)",
    "triad_story_chapter_claims": "triad_story_chapter_claims(user_id, chapter_num, play_bonus_claimed, clear_bonus_claimed)",
    "slots_user_state": "slots_user_state(user_id, spins, regen_level, bank_level, juice_level, luck_level, raid_level, selected_profile, dry_streak_pts, bonus_spins_left, bonus_mult, equipped_skin, total_pulls, total_spins_spent, total_wins, total_jackpots, total_raids, total_fever_rounds, total_double_wins, total_rare_drops, biggest_win_cxp, biggest_bet_cxp, max_multi_used, total_won_cxp, total_spent_cxp)",
    "slots_progressive_pool": "slots_progressive_pool(id, pot_cxp, seed_cxp, total_contributed_cxp, total_popped_count, last_winner_user_id, last_winner_name, last_won_cxp, last_won_at, hot_hour_until, hot_hour_triggered_by_name, updated_at)",
    "clicker_user_state": "clicker_user_state(user_id, click_level, auto_level, bank_level, luck_level, capacitor_level, total_taps, total_crits, total_orbs, total_tap_cxp, total_bank_cxp, total_spent_cxp, equipped_colorway, equipped_title)",
    "steal_user_state": "steal_user_state(user_id, max_steal_level, min_steal_level, cooldown_level, single_shields, traps, half_shield_until, steals_succeeded, steals_failed, targeted_steals, total_stolen_cxp, total_lost_to_thieves_cxp, shields_triggered, half_shields_triggered, traps_triggered, trap_reversed_cxp)",
    "build_cities": "build_cities(user_id, city_name, alloy, vault_cxp, drones_json, upgrades_json, equipped_biome, equipped_core, shield_until, raid_wins, raid_losses, defenses_won, total_cxp_harvested, total_cxp_looted, prosperity_score, symmetry_pct, district_level, updated_at)",
    "build_raids": "build_raids(id, attacker_id, defender_id, attacker_power, defender_power, attacker_won, cxp_looted, victory_bonus_cxp, alloy_looted, created_at)",
    "user_curios": "user_curios(id, owner_user_id, curio_key, color_variant, purchased_by_user_id, gifted_by_user_id, gift_message, cost_cxp, acquired_at, gifted_at)",
    "user_achievements": "user_achievements(user_id, achievement_key, reward_cxp, unlocked_at)",
    "user_activity_counters": "user_activity_counters(user_id, counter_key, val, updated_at)",
    "mini_app_activity_log": "mini_app_activity_log(id, user_id, actor_name, target_user_id, target_name, domain, event_type, summary, metadata, importance, created_at)",
    "stripe_donations": "stripe_donations(session_id, user_id, amount_usd, cxp_reward, status, created_at, completed_at)",
}

READONLY_DB_SCHEMA_SUMMARY = (
    "Public PostgreSQL tables (READ-ONLY SELECT/WITH queries only): "
    + ", ".join(READONLY_DB_TABLES.values())
    + "."
)


# ---------------------------------------------------------------------------
# Tool Declarations for `/ask` Agentic Retrieval, Web Grounding, Files, & Nano Banana 3 Studio
# ---------------------------------------------------------------------------
ASK_TOOLS: list[dict[str, Any]] = [
    {"type": "google_search"},
    {"type": "url_context"},
    {
        "type": "function",
        "name": "explore_web_links",
        "description": (
            "Spawn a chained series of fast isolated `gemini-3.5-flash-lite` URL-Context crawler subagents "
            "(`Hop 1 -> Hop 2 -> ...`) to deeply navigate a website, GitHub repository (directory trees, commit history, "
            "specific commit diffs, raw source files, PRs/issues), documentation site, or multi-page article! "
            "Call `explore_web_links` whenever answering requires following links found on a page, auditing commits/diffs/files "
            "inside a repo URL, or inspecting sub-pages."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "seed_urls": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "1 to 4 starting public https:// (or http://) URLs to begin exploring from.",
                },
                "goal": {
                    "type": "string",
                    "description": (
                        "Clear, self-contained public research objective describing exactly what to find, trace, "
                        "audit, or extract across the starting URL(s) and their deeper sub-links (do not include private member chat data)."
                    ),
                },
                "max_hops": {
                    "type": "integer",
                    "description": "Maximum subagent navigation hops (1 to 4, default 3).",
                },
            },
            "required": ["seed_urls", "goal"],
        },
    },
    {
        "type": "function",
        "name": "search_chat_history",
        "description": (
            "Search the complete historical & live message archive of the symm.city Telegram group chat "
            "(all 21,000+ messages since Feb 2025). Call this whenever a question asks about something said earlier "
            "beyond the recent 40-message floating window, exact quotes, earliest/first messages, specific dates, or "
            "past discussions about a topic or member."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Keywords or phrase to search for (e.g. 'Ibanez', 'Costco', 'first watchface', '300k'). Leave empty to browse by user/date/order.",
                },
                "username": {
                    "type": "string",
                    "description": "Optional member display name or @username to filter messages by author (e.g. 'Zeno', 'SnotGoblin', 'Julia', 'Kostis', 'symmetricalboy').",
                },
                "order": {
                    "type": "string",
                    "enum": ["newest", "oldest"],
                    "description": "Use 'oldest' for earliest/first messages or origins; 'newest' for most recent mentions.",
                },
                "time_range": {
                    "type": "string",
                    "description": "Optional filter: 'today', 'yesterday', 'week', 'month', 'all_time', or 'YYYY-MM' / 'YYYY-MM-DD'.",
                },
                "limit": {
                    "type": "integer",
                    "description": "Max matches to return (default 15, max 30).",
                },
            },
        },
    },
    {
        "type": "function",
        "name": "get_member_memories",
        "description": (
            "Look up the full learned profile dossier and stored long-term memories for a specific "
            "symm.city group member by their name, @username, or nickname."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "member": {
                    "type": "string",
                    "description": "Member name, @username, or alias (e.g. 'SnotGoblin', '@SexySpells', 'Jason', 'Zeno', 'Amir', 'Kostis', 'Julia', 'Ewan').",
                }
            },
            "required": ["member"],
        },
    },
    {
        "type": "function",
        "name": "remember_fact",
        "description": (
            "Immediately store a new durable memory about a user or the symm.city community into long-term memory. "
            "Call this when a user shares a new personal detail during /ask or explicitly asks you to remember something."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "scope": {
                    "type": "string",
                    "enum": ["USER", "COMMUNITY"],
                },
                "category": {
                    "type": "string",
                    "enum": sorted(VALID_CATEGORIES),
                },
                "subject_name": {
                    "type": "string",
                    "description": "Member's name/@username (for USER scope) or 'symm.city' (for COMMUNITY scope).",
                },
                "title": {
                    "type": "string",
                    "description": "Concise canonical title for this memory.",
                },
                "summary": {
                    "type": "string",
                    "description": "1-sentence summary of what to remember.",
                },
                "content": {
                    "type": "string",
                    "description": "Full details and context.",
                },
                "importance_score": {
                    "type": "number",
                    "description": "Importance from 1.0 to 10.0.",
                },
                "keywords": {
                    "type": "array",
                    "items": {"type": "string"},
                },
            },
            "required": [
                "scope",
                "category",
                "subject_name",
                "title",
                "summary",
                "content",
            ],
        },
    },
    {
        "type": "function",
        "name": "generate_or_edit_image",
        "description": (
            "Contextually generate a brand-new static image from a description OR edit/remix/combine one or more "
            "existing images using Nano Banana 3 (`gemini-nano-banana-3`) with live Google Search grounding for "
            "up-to-date real-world subjects, weather, news, scores, or designs. Call this whenever the user "
            "asks to draw, create, render, visualize, meme-ify, edit, modify, restyle, swap, add/remove elements, "
            "or transform an attached, replied-to, or recently posted image. "
            "Do NOT call this if the user is merely asking a factual question about an image (use vision instead), "
            "and note that video / animated GIF creation is not supported."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "prompt": {
                    "type": "string",
                    "description": (
                        "Rich, detailed visual prompt describing the image to generate, OR explicit editing "
                        "instructions describing what to change, add, remove, or restyle in the reference image(s). "
                        "Incorporate relevant member/community visual details from memory when appropriate."
                    ),
                },
                "use_attached_or_replied_images": {
                    "type": "boolean",
                    "description": (
                        "Set true when editing, remixing, or referencing the image(s) attached to the current "
                        "message or replied-to message; set false when creating a brand-new image from scratch."
                    ),
                },
                "reference_message_ids": {
                    "type": "array",
                    "items": {"type": "integer"},
                    "description": (
                        "Optional message_id(s) marked `[img_msg_id=...]` in the floating chat window when the "
                        "user refers to one or more earlier images posted in chat without directly replying to them."
                    ),
                },
                "aspect_ratio": {
                    "type": "string",
                    "enum": ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"],
                    "description": "Optional output aspect ratio (omit when editing an existing image to preserve its framing unless requested).",
                },
            },
            "required": ["prompt", "use_attached_or_replied_images"],
        },
    },
    {
        "type": "function",
        "name": "inspect_chat_image",
        "description": (
            "Visually inspect an earlier image from the floating chat window (`[img_msg_id=...]`) when a user "
            "asks what is in a recent photo they did not directly attach or reply to."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "message_id": {
                    "type": "integer",
                    "description": "The message_id of the image message from `[img_msg_id=...]` (omit to inspect the latest image in chat).",
                },
                "question": {
                    "type": "string",
                    "description": "What to examine, read, or describe from the image.",
                },
            },
            "required": ["question"],
        },
    },
    {
        "type": "function",
        "name": "read_chat_file",
        "description": (
            "Download and read the full contents of an earlier file or document posted in group chat "
            "(tagged `[file_msg_id=...]` in the floating chat window, or found via `search_chat_history`) — "
            "including `.txt`, `.json`, `.csv`, `.md`, logs, source code, `.svg`, `.zip` archives, `.pdf`, "
            "Word/Excel/PowerPoint documents, or audio/voice clips — when the user did not directly attach or reply to it."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "message_id": {
                    "type": "integer",
                    "description": "The message_id of the file message from `[file_msg_id=...]` or `search_chat_history` (omit to read the latest file uploaded in chat).",
                },
                "question": {
                    "type": "string",
                    "description": "Optional question or focus describing what to extract, summarize, or analyze from the file.",
                },
            },
        },
    },
    {
        "type": "function",
        "name": "get_mini_app_insights",
        "description": (
            "Fetch live read-only insights into symm.city Mini App & game activity happening outside group chat "
            "(Symm Triad duels/cards/story, Symm Slots wagers/jackpots, CXP Clicker, Stealing/Shields/Traps, "
            "Curio Gift Shop purchases & gifts, Achievements, Trivia, and CXP leaderboards). "
            "Call this whenever someone asks what people have been playing, winning, gifting, unlocking, or doing in the Mini App!"
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "domain": {
                    "type": "string",
                    "enum": ["all", "triad", "slots", "clicker", "steal", "shop", "achievement", "trivia"],
                    "description": "Optional domain focus (default 'all').",
                },
                "member": {
                    "type": "string",
                    "description": "Optional member name or @username to inspect a specific player's Mini App stats, curios, & achievements.",
                },
            },
        },
    },
    {
        "type": "function",
        "name": "get_db_schema",
        "description": (
            "Fetch the PostgreSQL table and column schema for symm.city's database lazily on demand. "
            "Call `get_db_schema` right before writing SQL for `query_database_readonly`."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "table_filter": {
                    "type": "string",
                    "description": (
                        "Optional keyword to filter specific tables (e.g. 'triad', 'slots', 'clicker', 'steal', "
                        "'build', 'curios', 'cxp', 'users', 'questions'); omit to inspect all tables."
                    ),
                }
            },
        },
    },
    {
        "type": "function",
        "name": "query_database_readonly",
        "description": (
            "Execute a strictly READ-ONLY PostgreSQL `SELECT` (or `WITH ... SELECT`) query across the symm.city "
            "database for analytical, leaderboard, collection, ledger, or Mini App questions. "
            "Call `get_db_schema` first if you need exact table or column names. Never reveal active/queued trivia answers."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "sql": {
                    "type": "string",
                    "description": "A single PostgreSQL SELECT or WITH...SELECT query (include LIMIT, e.g. LIMIT 25).",
                },
                "max_rows": {
                    "type": "integer",
                    "description": "Max rows to return (default 30, max 80).",
                },
            },
            "required": ["sql"],
        },
    },
]


def _format_profile_block(prof: dict, memories: list[dict] | None = None) -> str:
    cname = prof.get("canonical_name") or f"User {prof.get('user_id')}"
    uname = f" (@{prof['username']})" if prof.get("username") else ""
    raw_aliases = prof.get("known_aliases")
    aliases = (
        json.loads(raw_aliases)
        if isinstance(raw_aliases, str)
        else (raw_aliases or [])
    )
    alias_str = f" | Aliases: {', '.join(aliases[:5])}" if aliases else ""

    raw_int = prof.get("interests")
    interests = (
        json.loads(raw_int) if isinstance(raw_int, str) else (raw_int or [])
    )
    raw_facts = prof.get("notable_facts")
    facts = (
        json.loads(raw_facts) if isinstance(raw_facts, str) else (raw_facts or [])
    )

    lines = [f"• {cname}{uname} [id:{prof.get('user_id')}]{alias_str}"]
    if prof.get("bio_summary"):
        lines.append(f"  Bio: {prof['bio_summary']}")
    if prof.get("personality_and_style"):
        lines.append(f"  Vibe/Style: {prof['personality_and_style']}")
    if interests:
        lines.append(f"  Interests: {', '.join(str(x) for x in interests[:12])}")
    if facts:
        lines.append(f"  Key Facts: {' | '.join(str(x) for x in facts[:10])}")
    if memories:
        for m in memories[:8]:
            lines.append(f"  - [{m['category']}] {m['title']}: {m['summary']}")
    return "\n".join(lines)


def _format_floating_window(messages: list[dict]) -> str:
    if not messages:
        return "(No recent group messages recorded yet.)"

    lines: list[str] = []
    for m in messages:
        dt = m.get("created_at")
        ts_str = (
            dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
            if isinstance(dt, datetime)
            else ""
        )
        mid = m.get("message_id")
        reply_id = m.get("reply_to_message_id")
        reply_tag = f" ->#{reply_id}" if reply_id else ""
        media_tag = ""
        if m.get("media_file_id"):
            m_type = (m.get("media_type") or "").lower()
            m_mime = (m.get("media_mime_type") or "").lower()
            is_non_image_file = m_type in ("audio", "voice") or (
                m_type == "document"
                and bool(m.get("media_file_name") or m_mime)
                and not (m_mime.startswith("image/") and m_mime != "image/svg+xml")
            )
            if is_non_image_file:
                safe_fname = str(m.get("media_file_name") or m_type or "attachment").replace('"', "'")[:60]
                media_tag = f' [file_msg_id={mid} file="{safe_fname}"]'
            else:
                media_tag = f" [img_msg_id={mid}]"
        bot_tag = "[BOT] " if m.get("is_bot") else ""
        sname = m.get("sender_name") or (
            f"@{m['sender_username']}" if m.get("sender_username") else f"User {m.get('user_id')}"
        )
        uname_part = (
            f" (@{m['sender_username']})"
            if m.get("sender_username")
            and m["sender_username"].lower() not in sname.lower()
            else ""
        )
        text = (m.get("content") or "").replace("\n", " ⏎ ").strip()
        if len(text) > 420:
            text = text[:417] + "..."
        lines.append(
            f"[{ts_str} #{mid}{reply_tag}]{media_tag} {bot_tag}{sname}{uname_part}: {text}"
        )
    return "\n".join(lines)


def sanitize_telegram_html(raw: str) -> str:
    """
    Clean model output so Telegram's strict HTML parser accepts it reliably:
    strips markdown code fences around the whole reply and replaces unsupported block
    HTML tags with Telegram-supported equivalents.
    """
    text = (raw or "").strip()
    if text.startswith("```html"):
        text = text[7:].strip()
        if text.endswith("```"):
            text = text[:-3].strip()

    text = re.sub(r"<\s*br\s*/?\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<\s*/?\s*p\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<\s*li\s*>", "• ", text, flags=re.IGNORECASE)
    text = re.sub(r"<\s*/\s*li\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<\s*/?\s*(ul|ol|div|h[1-6])\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text


def is_meaningful_message_for_digestion(
    m: dict,
    *,
    human_reply_counts: dict[int, int] | None = None,
) -> bool:
    """
    Return True if a message contains real human conversation rather than automated
    game/broadcast/command/translation noise. Filters all `BOT_NOISE_PREFIXES`, slash
    commands, and automated arcade broadcasts in Python before any LLM digestion runs.
    """
    txt = (m.get("content") or "").strip()
    if not txt:
        return False
    if txt.startswith(BOT_NOISE_PREFIXES):
        return False
    if NOISE_COMMAND_RE.match(txt):
        return False
    if m.get("is_bot"):
        if PURE_ARCADE_MESSAGE_RE.search(txt):
            return False
        mid = int(m.get("message_id") or 0)
        replies = (human_reply_counts or {}).get(mid, 0)
        return replies >= 3
    return True


def _is_pure_arcade_spam_memory(
    *,
    title: str,
    summary: str,
    content: str,
    category: str,
) -> bool:
    """Deterministic Python check for pure automated arcade/slot/broadcast telemetry."""
    if category in ("PROJECT_KNOWLEDGE", "DIRECTIVE"):
        return False
    for field in (title, summary, content):
        stripped = (field or "").strip()
        if stripped.startswith(BOT_NOISE_PREFIXES):
            return True
    combined = f"{title} {summary} {content}"
    if PURE_ARCADE_MEMORY_RE.search(combined) and not ENGINEERING_OR_BIO_KEEP_RE.search(
        combined
    ):
        return True
    return False


def _merge_memory_texts_deterministic(
    pair: dict[str, Any],
) -> tuple[str, str, str, str, float]:
    """
    Deterministically merge two duplicate memory rows `(A, B)` in pure Python without an LLM call.
    Returns `(merged_title, merged_category, merged_summary, merged_content, merged_importance)`.
    """
    imp_a = float(pair.get("imp_a") or 5.0)
    imp_b = float(pair.get("imp_b") or 5.0)
    reinf_a = int(pair.get("reinf_a") or 1)
    reinf_b = int(pair.get("reinf_b") or 1)

    prefer_a = (imp_a + reinf_a * 0.4) >= (imp_b + reinf_b * 0.4)
    primary_title = (pair["title_a"] if prefer_a else pair["title_b"]).strip()
    secondary_title = (pair["title_b"] if prefer_a else pair["title_a"]).strip()
    merged_title = (
        primary_title
        if len(primary_title) >= min(14, len(secondary_title))
        else secondary_title
    )[:255]

    cat_a = pair.get("cat_a") or "USER_FACT"
    cat_b = pair.get("cat_b") or "USER_FACT"
    priority_cats = ("DIRECTIVE", "PROJECT_KNOWLEDGE", "USER_FACT")
    if cat_a in priority_cats and cat_b not in priority_cats:
        merged_cat = cat_a
    elif cat_b in priority_cats and cat_a not in priority_cats:
        merged_cat = cat_b
    else:
        merged_cat = cat_a if prefer_a else cat_b
    if merged_cat not in VALID_CATEGORIES:
        merged_cat = "USER_FACT"

    sum_a = (pair.get("summary_a") or "").strip()
    sum_b = (pair.get("summary_b") or "").strip()
    merged_summary = sum_a if len(sum_a) >= len(sum_b) else sum_b

    cnt_a = (pair.get("content_a") or "").strip()
    cnt_b = (pair.get("content_b") or "").strip()
    primary_cnt, secondary_cnt = (cnt_a, cnt_b) if len(cnt_a) >= len(cnt_b) else (cnt_b, cnt_a)

    if not secondary_cnt or secondary_cnt.lower() in primary_cnt.lower():
        merged_content = primary_cnt
    else:
        existing_norm = {
            re.sub(r"\W+", " ", s.lower()).strip()
            for s in re.split(r"(?<=[.!?])\s+", primary_cnt)
            if s.strip()
        }
        extra_sentences: list[str] = []
        for sent in re.split(r"(?<=[.!?])\s+", secondary_cnt):
            s_clean = sent.strip()
            if not s_clean:
                continue
            s_norm = re.sub(r"\W+", " ", s_clean.lower()).strip()
            if s_norm and s_norm not in existing_norm and s_clean.lower() not in primary_cnt.lower():
                existing_norm.add(s_norm)
                extra_sentences.append(s_clean)
        combined = (
            f"{primary_cnt} {' '.join(extra_sentences)}".strip()
            if extra_sentences
            else primary_cnt
        )
        merged_content = combined[:950] if len(combined) > 950 else combined

    merged_imp = max(3.5, min(9.6, max(imp_a, imp_b) + 0.25))
    return merged_title, merged_cat, merged_summary, merged_content, merged_imp


class MemoryEngine:
    """Orchestrates `/ask` context + tools and background continuous chat memory digestion."""

    def __init__(self):
        self._worker_task: asyncio.Task | None = None
        self._wake_event = asyncio.Event()
        self._stop_requested = False
        self._digest_lock = asyncio.Lock()
        self._manual_refresh_running = False

    @property
    def is_manual_refresh_running(self) -> bool:
        return self._manual_refresh_running

    def notify_new_message(self):
        """Signal the background worker that new chat activity arrived."""
        self._wake_event.set()

    def start_background_worker(self):
        if self._worker_task is None or self._worker_task.done():
            self._stop_requested = False
            self._worker_task = asyncio.create_task(self._worker_loop())
            logger.info("MemoryEngine background worker started.")

    async def stop_background_worker(self):
        self._stop_requested = True
        self._wake_event.set()
        if self._worker_task and not self._worker_task.done():
            self._worker_task.cancel()
            try:
                await self._worker_task
            except asyncio.CancelledError:
                pass
        self._worker_task = None

    async def _worker_loop(self):
        await asyncio.sleep(5)

        while not self._stop_requested:
            if self._manual_refresh_running:
                await asyncio.sleep(5.0)
                continue
            try:
                if get_gemini_client() and db.pool:
                    # 1. Backfill any missing pgvector embeddings on memory_documents
                    embedded_n = await self.backfill_missing_embeddings(batch_size=32)
                    if embedded_n > 0:
                        await asyncio.sleep(1.5)
                        continue

                    # 2. Initial v1 Memory Curation Overhaul OR Scheduled Daily Curator Job
                    cur_state = await db.get_memory_curation_state()
                    now_utc = datetime.now(timezone.utc)
                    last_cur = cur_state.get("last_curation_at")
                    since_cur = (
                        (now_utc - last_cur).total_seconds()
                        if isinstance(last_cur, datetime)
                        else CURATION_INTERVAL_SECONDS + 1
                    )
                    if not cur_state.get("v1_done"):
                        logger.info("Running initial v1 Memory Curator cleanup & full-history dossier rebuild...")
                        await self.run_memory_curation_cycle(force_full_rebuild=True)
                        await asyncio.sleep(2.0)
                        continue
                    elif since_cur >= CURATION_INTERVAL_SECONDS:
                        logger.info("Running scheduled daily Memory Curator maintenance pass...")
                        await self.run_memory_curation_cycle(force_full_rebuild=False)
                        await asyncio.sleep(2.0)
                        continue

                    # 3. Check if main_group_id has undigested HUMAN chat messages ready to consolidate
                    config = await db.get_config()
                    main_group_id = config.get("main_group_id") if config else None
                    if main_group_id:
                        stats = await db.count_undigested_messages(main_group_id)
                        cnt = stats["count"]
                        oldest_ts = stats["oldest_ts"]
                        age_secs = (
                            (now_utc - oldest_ts).total_seconds()
                            if oldest_ts
                            else 0
                        )
                        if cnt >= 30 or (cnt >= 8 and age_secs >= 900):
                            ok = await self.digest_next_batch(
                                main_group_id, batch_size=90
                            )
                            if ok:
                                await asyncio.sleep(2.5)
                                continue
                            else:
                                await asyncio.sleep(180.0)

                    # 4. Refresh holistic dossiers for any citizen marked dirty after new memories settle
                    dirty_uids = await db.get_dirty_dossier_user_ids(limit=3, force_all=False)
                    if dirty_uids:
                        for d_uid in dirty_uids:
                            await self.compile_holistic_user_dossier(d_uid)
                            await asyncio.sleep(1.0)
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.warning("MemoryEngine background loop error: %s", e)
                await asyncio.sleep(60.0)

            self._wake_event.clear()
            try:
                await asyncio.wait_for(self._wake_event.wait(), timeout=60.0)
            except asyncio.TimeoutError:
                pass

    async def backfill_missing_embeddings(self, batch_size: int = 32) -> int:
        """Embed any `memory_documents` rows whose `embedding` is currently NULL."""
        if not get_gemini_client() or not db.has_pgvector:
            return 0
        docs = await db.get_unembedded_memory_documents(limit=batch_size)
        if not docs:
            return 0

        texts = [
            f"[{d['scope']} | {d.get('subject_name') or 'symm.city'} | {d['category']}] "
            f"{d['title']}: {d['summary']} {d['content']}"
            for d in docs
        ]
        vectors = await embed_texts(texts)
        updated = 0
        for doc, vec in zip(docs, vectors):
            if vec:
                await db.update_memory_document_embedding(int(doc["id"]), vec)
                updated += 1
        if updated:
            logger.info("Embedded %d memory_documents with gemini-embedding-2.", updated)
        return updated

    async def apply_digested_memories(
        self,
        parsed: dict[str, Any],
        *,
        source_start_msg_id: int | None = None,
        source_end_msg_id: int | None = None,
        embed_now: bool = True,
        source_origin: str = "chat",
        cap_initial_importance: bool = True,
    ) -> tuple[int, int]:
        """Persist extracted `memories` (and lightweight `alias_updates`) without overwriting holistic bios."""
        raw_memories = parsed.get("memories") or []
        alias_updates = parsed.get("alias_updates") or []

        filtered_memories: list[dict[str, Any]] = []
        for mem in raw_memories:
            if not isinstance(mem, dict):
                continue
            cat_chk = mem.get("category") or "USER_FACT"
            title_chk = (mem.get("title") or "").strip()
            sum_chk = (mem.get("summary") or "").strip()
            cnt_chk = (mem.get("content") or sum_chk).strip()
            if not title_chk or not sum_chk:
                continue
            if _is_pure_arcade_spam_memory(
                title=title_chk,
                summary=sum_chk,
                content=cnt_chk,
                category=cat_chk,
            ):
                continue
            filtered_memories.append(mem)
        raw_memories = filtered_memories

        vectors: list[list[float] | None] = []
        if embed_now and raw_memories:
            emb_inputs = [
                f"[{m.get('scope', 'USER')} | {m.get('subject_name', 'symm.city')} | {m.get('category', 'USER_FACT')}] "
                f"{m.get('title', '')}: {m.get('summary', '')} {m.get('content', '')}"
                for m in raw_memories
            ]
            vectors = await embed_texts(emb_inputs)

        saved_docs = 0
        for idx, mem in enumerate(raw_memories):
            cat = mem.get("category") or "USER_FACT"
            if cat not in VALID_CATEGORIES:
                cat = "USER_FACT"
            scope = (mem.get("scope") or "USER").upper()
            subj_id = int(mem.get("subject_user_id") or 0)
            if scope == "COMMUNITY" or subj_id <= 0:
                scope = "COMMUNITY"
                subj_id_val = None
            else:
                subj_id_val = subj_id

            title = (mem.get("title") or "").strip()
            summary = (mem.get("summary") or "").strip()
            content = (mem.get("content") or summary).strip()
            subj_name = (mem.get("subject_name") or "").strip() or None
            if not title or not summary:
                continue

            kws = KeywordIndexer.build_document_keywords(
                title=title,
                summary=summary,
                content=content,
                category=cat,
                subject_name=subj_name,
                extra_keywords=mem.get("keywords") or [],
            )
            vec = vectors[idx] if idx < len(vectors) else None

            doc_id = await db.upsert_memory_document(
                scope=scope,
                category=cat,
                title=title,
                summary=summary,
                content=content,
                subject_user_id=subj_id_val,
                subject_name=subj_name,
                importance_score=float(mem.get("importance_score") or 5.5),
                source_start_msg_id=source_start_msg_id,
                source_end_msg_id=source_end_msg_id,
                embedding=vec,
                keywords=kws,
                source_origin=source_origin,
                cap_initial_importance=cap_initial_importance,
            )
            if doc_id:
                saved_docs += 1

        saved_aliases = 0
        for au in alias_updates:
            uid = int(au.get("user_id") or 0)
            if uid <= 0:
                continue
            await db.upsert_user_memory_profile(
                user_id=uid,
                canonical_name=au.get("canonical_name") or f"User {uid}",
                username=au.get("username"),
                known_aliases=au.get("new_aliases") or [],
            )
            saved_aliases += 1

        return saved_docs, saved_aliases

    async def digest_next_batch(
        self,
        chat_id: int,
        batch_size: int = 90,
        *,
        thinking_level: str = BACKGROUND_THINKING_LEVEL,
        model: str = GEMINI_BACKGROUND_MODEL,
        min_human_messages: int = 2,
    ) -> bool:
        """
        Digest the oldest undigested batch of messages in `group_chat_messages` using
        `gemini-3.5-flash-lite` at `thinking_level="low"` (with zero web grounding),
        storing extracted `memory_documents`, `memory_keyword_index`, `pgvector` embeddings,
        and updated `user_memory_profiles`.
        """
        if not get_gemini_client():
            return False

        async with self._digest_lock:
            batch = await db.get_undigested_message_batch(chat_id, batch_size=batch_size)
            if not batch:
                return False

            all_msg_ids = [int(m["message_id"]) for m in batch]
            human_reply_counts: dict[int, int] = {}
            for m in batch:
                if not m.get("is_bot") and m.get("reply_to_message_id"):
                    rmid = int(m["reply_to_message_id"])
                    human_reply_counts[rmid] = human_reply_counts.get(rmid, 0) + 1

            meaningful = [
                m
                for m in batch
                if is_meaningful_message_for_digestion(
                    m, human_reply_counts=human_reply_counts
                )
            ]
            human_only = [m for m in meaningful if not m.get("is_bot")]

            if len(human_only) < max(1, int(min_human_messages)):
                await db.mark_messages_digested(chat_id, all_msg_ids)
                return True

            speaker_ids = sorted(
                {
                    int(m["user_id"])
                    for m in meaningful
                    if m.get("user_id") and not m.get("is_bot") and int(m["user_id"]) > 0
                }
            )
            existing_profiles = await db.get_user_memory_profiles_by_ids(speaker_ids)

            profiles_context_lines = []
            for uid in speaker_ids:
                if uid in existing_profiles:
                    profiles_context_lines.append(_format_profile_block(existing_profiles[uid]))
            profiles_block = (
                "\n".join(profiles_context_lines)
                if profiles_context_lines
                else "(No prior profiles recorded for these speakers yet.)"
            )

            transcript_lines = []
            for m in meaningful:
                dt = m.get("created_at")
                ts_str = (
                    dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
                    if isinstance(dt, datetime)
                    else ""
                )
                uid = m.get("user_id") or 0
                sname = m.get("sender_name") or f"User {uid}"
                uname = f" @{m['sender_username']}" if m.get("sender_username") else ""
                role_prefix = "[BOT]" if m.get("is_bot") else f"[user_id={uid}]"
                reply_part = (
                    f" (replying to #{m['reply_to_message_id']})"
                    if m.get("reply_to_message_id")
                    else ""
                )
                txt = (m.get("content") or "").replace("\n", " ").strip()
                transcript_lines.append(
                    f"[{ts_str} #{m['message_id']}]{reply_part} {role_prefix} {sname}{uname}: {txt}"
                )

            prompt = (
                f"EXISTING KNOWN PROFILES FOR SPEAKERS IN THIS BATCH:\n{profiles_block}\n\n"
                f"CHRONOLOGICAL CHAT TRANSCRIPT ({len(meaningful)} messages, IDs #{all_msg_ids[0]}..#{all_msg_ids[-1]}):\n"
                + "\n".join(transcript_lines)
            )

            try:
                parsed = await generate_json(
                    prompt,
                    DIGESTION_RESPONSE_SCHEMA,
                    system_instruction=DIGESTION_SYSTEM_PROMPT,
                    use_web_grounding=False,
                    thinking_level=thinking_level,
                    model=model,
                    max_output_tokens=4096,
                )
            except Exception as e:
                logger.warning("Memory digestion Gemini call failed: %s", e)
                return False

            if isinstance(parsed, dict):
                await self.apply_digested_memories(
                    parsed,
                    source_start_msg_id=all_msg_ids[0],
                    source_end_msg_id=all_msg_ids[-1],
                    embed_now=True,
                )

            await db.mark_messages_digested(chat_id, all_msg_ids)
            logger.info(
                "Digested chat batch #%d..#%d (%d msgs, %d meaningful).",
                all_msg_ids[0],
                all_msg_ids[-1],
                len(all_msg_ids),
                len(meaningful),
            )
            return True

    async def compile_holistic_user_dossier(self, user_id: int) -> bool:
        """
        Synthesize a citizen's holistic Dossier (`bio_summary`, `personality_and_style`,
        `interests`, `notable_facts`) from a stratified full-history inventory of ALL their
        stored `memory_documents` across all time eras and categories — eliminating recency
        bias and stripping all arcade/slot-machine telemetry.
        """
        if not get_gemini_client() or not db.pool or user_id <= 0:
            return False

        is_owner = int(user_id) == SYMM_OWNER_USER_ID
        bundle = await db.get_stratified_memories_for_user_dossier(
            user_id, include_owner_projects=is_owner
        )
        all_mems: list[dict[str, Any]] = bundle["memories"]
        proj_mems: list[dict[str, Any]] = bundle["projects"]
        u_row = bundle["user"]
        p_row = bundle["existing_profile"]

        if not all_mems and not proj_mems:
            # Mark clean so we don't loop on empty users
            if p_row:
                await db.save_holistic_user_dossier(
                    user_id,
                    canonical_name=p_row.get("canonical_name") or (u_row.get("display_name") if u_row else None) or f"User {user_id}",
                    username=p_row.get("username") or (u_row.get("username") if u_row else None),
                    known_aliases=[],
                    bio_summary=p_row.get("bio_summary") or "",
                    personality_and_style=p_row.get("personality_and_style") or "",
                    interests=[],
                    notable_facts=[],
                )
            return False

        # Stratified selection when a citizen has a large archive (> 96 memories)
        total_n = len(all_mems)
        if total_n <= 96:
            selected_mems = list(all_mems)
        else:
            picked_ids: set[int] = set()
            selected_mems = []

            def _take(items: list[dict[str, Any]], cap: int):
                for it in items:
                    did = int(it["id"])
                    if did not in picked_ids:
                        picked_ids.add(did)
                        selected_mems.append(it)
                        if len([x for x in items if int(x["id"]) in picked_ids]) >= cap:
                            break

            # 1. Top reinforced + highest-signal entries per category
            by_cat: dict[str, list[dict[str, Any]]] = {}
            for m in all_mems:
                by_cat.setdefault(str(m["category"]), []).append(m)
            for cat_key, items in by_cat.items():
                ranked_cat = sorted(
                    items,
                    key=lambda r: (
                        float(r.get("importance_score") or 5.0)
                        + min(2.5, (int(r.get("reinforcement_count") or 1) - 1) * 0.55)
                    ),
                    reverse=True,
                )
                cap_for_cat = 22 if cat_key in ("USER_FACT", "INTEREST", "PREFERENCE_TASTE") else 12
                for it in ranked_cat[:cap_for_cat]:
                    did = int(it["id"])
                    if did not in picked_ids:
                        picked_ids.add(did)
                        selected_mems.append(it)

            # 2. Equal chronological anchors across Early / Middle / Recent eras
            third = max(1, total_n // 3)
            eras = [all_mems[:third], all_mems[third : 2 * third], all_mems[2 * third :]]
            for era_slice in eras:
                ranked_era = sorted(
                    era_slice,
                    key=lambda r: (
                        int(r.get("reinforcement_count") or 1),
                        float(r.get("importance_score") or 5.0),
                    ),
                    reverse=True,
                )
                added = 0
                for it in ranked_era:
                    did = int(it["id"])
                    if did not in picked_ids:
                        picked_ids.add(did)
                        selected_mems.append(it)
                        added += 1
                        if added >= 12:
                            break

            selected_mems.sort(key=lambda r: int(r["id"]))

        # Label each memory with its chronological era & reinforcement count
        min_id = int(all_mems[0]["id"]) if all_mems else 1
        max_id = int(all_mems[-1]["id"]) if all_mems else 1
        span = max(1, max_id - min_id)

        grouped_lines: dict[str, list[str]] = {}
        for m in selected_mems:
            frac = (int(m["id"]) - min_id) / span
            era_lbl = "Early Archive" if frac < 0.34 else ("Mid Archive" if frac < 0.68 else "Recent")
            reinf = int(m.get("reinforcement_count") or 1)
            reinf_tag = f" [reinforced ×{reinf}]" if reinf > 1 else ""
            line = (
                f"- [{era_lbl}{reinf_tag} | sig={float(m.get('importance_score') or 5.0):.1f}] "
                f"{m['title']}: {m['summary']} ({(m.get('content') or '')[:260]})"
            )
            grouped_lines.setdefault(str(m["category"]), []).append(line)

        if proj_mems:
            for pm in proj_mems:
                reinf = int(pm.get("reinforcement_count") or 1)
                reinf_tag = f" [reinforced ×{reinf}]" if reinf > 1 else ""
                grouped_lines.setdefault("CREATOR_PROJECTS", []).append(
                    f"- [Creator Project{reinf_tag}] {pm['title']}: {pm['summary']} ({(pm.get('content') or '')[:220]})"
                )

        disp_name = (
            (u_row.get("display_name") if u_row else None)
            or (p_row.get("canonical_name") if p_row else None)
            or f"User {user_id}"
        )
        uname = (
            (u_row.get("username") if u_row else None)
            or (p_row.get("username") if p_row else None)
            or ""
        )
        loc_info = (u_row.get("location") if u_row else None) or ""
        old_aliases = []
        if p_row and p_row.get("known_aliases"):
            raw_al = p_row["known_aliases"]
            old_aliases = json.loads(raw_al) if isinstance(raw_al, str) else list(raw_al)

        sections_text = []
        for cat_name, lines in grouped_lines.items():
            sections_text.append(f"=== {cat_name} ({len(lines)} entries) ===\n" + "\n".join(lines))

        dossier_prompt = (
            f"CITIZEN: {disp_name}"
            + (f" (@{uname})" if uname else "")
            + f" [user_id={user_id}]\n"
            + (f"Known Aliases: {', '.join(str(a) for a in old_aliases)}\n" if old_aliases else "")
            + (f"Recorded Location/Timezone: {loc_info}\n" if loc_info else "")
            + f"Total Stored Long-Term Memories: {total_n} (showing {len(selected_mems)} stratified across full timeline)\n\n"
            + "\n\n".join(sections_text)
        )

        try:
            synthesized = await generate_json(
                dossier_prompt,
                HOLISTIC_DOSSIER_SCHEMA,
                system_instruction=HOLISTIC_DOSSIER_SYSTEM_PROMPT,
                use_web_grounding=False,
                thinking_level=BACKGROUND_THINKING_LEVEL,
                model=GEMINI_BACKGROUND_MODEL,
                max_output_tokens=4096,
            )
        except Exception as exc:
            logger.warning("Holistic dossier synthesis failed for user %d: %s", user_id, exc)
            return False

        if not isinstance(synthesized, dict) or not synthesized.get("bio_summary"):
            return False

        await db.save_holistic_user_dossier(
            user_id,
            canonical_name=synthesized.get("canonical_name") or disp_name,
            username=uname or None,
            known_aliases=synthesized.get("known_aliases") or old_aliases,
            bio_summary=synthesized.get("bio_summary") or "",
            personality_and_style=synthesized.get("personality_and_style") or "",
            interests=synthesized.get("interests") or [],
            notable_facts=synthesized.get("notable_facts") or [],
        )
        logger.info(
            "Compiled holistic full-history dossier for %s (user_id=%d, %d memories).",
            disp_name,
            user_id,
            total_n,
        )
        return True

    async def run_memory_curation_cycle(
        self,
        *,
        force_full_rebuild: bool = False,
        audit_offset: int = 0,
        similarity_threshold: float = 0.865,
        skip_pairs: set[tuple[int, int]] | None = None,
        compile_dossiers: bool = True,
        max_llm_merge_fallbacks: int = 6,
    ) -> dict[str, int]:
        """
        Scheduled (daily) & on-demand Memory Curator — Python/SQL & `pgvector` first:
          1. Purges automated Mini App game-telemetry / broadcast spam memories in SQL.
          2. Deterministically filters `BOT_NOISE_PREFIXES` & pure arcade outcome regexes in Python/SQL
             and clamps inflated game-banter importance scores (zero LLM calls).
          3. Deduplicates semantic pairs using `pgvector` cosine similarity + `KeywordIndexer` token/title
             overlap in pure Python/SQL first, falling back to `gemini-3.5-flash-lite` (`thinking_level="low"`,
             no web grounding) ONLY for genuinely ambiguous borderline pairs.
          4. Applies score normalization & gentle staleness decay to unreinforced one-off tangents.
          5. Re-synthesizes holistic full-history Citizen Dossiers for dirty (or all) citizens on Flash-Lite.
        """
        if not db.pool:
            return {"purged": 0, "audited_pruned": 0, "merged": 0, "reweighted": 0, "dossiers": 0}

        async with self._digest_lock:
            # 1. Deterministic SQL Mini App telemetry/broadcast purge
            purge_res = await db.purge_automated_miniapp_memories()
            purged_n = int(purge_res.get("deleted_docs") or 0)

            # 2. Deterministic Python/SQL audit & reweight of arcade-keyword / prefix-noise memories (Zero LLM!)
            audited_pruned = 0
            async with db.pool.acquire() as conn:
                suspect_rows = await conn.fetch(
                    """
                    SELECT id, scope, subject_name, category, title, summary, content,
                           importance_score, COALESCE(reinforcement_count, 1) AS reinforcement_count
                    FROM memory_documents
                    WHERE category NOT IN ('PROJECT_KNOWLEDGE', 'DIRECTIVE')
                      AND (
                          title ~* '(jackpot|slot|spin|cxp|heist|steal|triad|clicker|curio|achievement|leaderboard|streak|payout|wager|\\[mini app)'
                          OR summary ~* '(jackpot|slot|spin|cxp|heist|steal|triad|clicker|curio|achievement|leaderboard|streak|payout|wager|\\[mini app)'
                      )
                    ORDER BY id DESC
                    LIMIT 120 OFFSET $1
                    """,
                    max(0, int(audit_offset)),
                )

            if suspect_rows:
                to_prune: list[int] = []
                to_clamp: list[int] = []
                for r in suspect_rows:
                    rid = int(r["id"])
                    if _is_pure_arcade_spam_memory(
                        title=r["title"] or "",
                        summary=r["summary"] or "",
                        content=r["content"] or "",
                        category=r["category"] or "USER_FACT",
                    ):
                        to_prune.append(rid)
                    elif (
                        float(r["importance_score"] or 5.0) > 6.2
                        and int(r["reinforcement_count"] or 1) <= 1
                    ):
                        to_clamp.append(rid)

                if to_prune:
                    audited_pruned += await db.delete_memory_documents_by_ids(to_prune)
                if to_clamp:
                    async with db.pool.acquire() as conn:
                        await conn.execute(
                            """
                            UPDATE memory_documents
                            SET importance_score = 5.5
                            WHERE id = ANY($1::bigint[])
                            """,
                            to_clamp,
                        )

            # 3. Semantic pgvector + KeywordIndexer duplicate consolidation (Python/SQL first!)
            merged_n = 0
            fetch_limit = 200 if skip_pairs is not None else 80
            dup_pairs = await db.find_semantic_duplicate_pairs(
                similarity_threshold=similarity_threshold, limit=fetch_limit
            )
            wave_pairs: list[dict[str, Any]] = []
            wave_doc_ids: set[int] = set()
            for pair in dup_pairs:
                if len(wave_pairs) >= 40:
                    break
                id_a = int(pair["id_a"])
                id_b = int(pair["id_b"])
                pair_key = (min(id_a, id_b), max(id_a, id_b))
                if skip_pairs is not None and pair_key in skip_pairs:
                    continue
                if id_a in wave_doc_ids or id_b in wave_doc_ids:
                    continue
                wave_doc_ids.update([id_a, id_b])
                wave_pairs.append(pair)

            deterministic_merges: list[tuple[dict[str, Any], dict[str, Any]]] = []
            ambiguous_pairs: list[dict[str, Any]] = []

            for pair in wave_pairs:
                id_a = int(pair["id_a"])
                id_b = int(pair["id_b"])
                pair_key = (min(id_a, id_b), max(id_a, id_b))

                spam_a = _is_pure_arcade_spam_memory(
                    title=pair["title_a"] or "",
                    summary=pair["summary_a"] or "",
                    content=pair["content_a"] or "",
                    category=pair["cat_a"] or "USER_FACT",
                )
                spam_b = _is_pure_arcade_spam_memory(
                    title=pair["title_b"] or "",
                    summary=pair["summary_b"] or "",
                    content=pair["content_b"] or "",
                    category=pair["cat_b"] or "USER_FACT",
                )
                if spam_a or spam_b:
                    spam_ids = ([id_a] if spam_a else []) + ([id_b] if spam_b else [])
                    audited_pruned += await db.delete_memory_documents_by_ids(spam_ids)
                    continue

                sim = float(pair.get("similarity") or 0.0)
                toks_a = set(
                    KeywordIndexer.tokenize(
                        f"{pair['title_a']} {pair['summary_a']} {pair['content_a']}"
                    )
                )
                toks_b = set(
                    KeywordIndexer.tokenize(
                        f"{pair['title_b']} {pair['summary_b']} {pair['content_b']}"
                    )
                )
                title_toks_a = set(KeywordIndexer.tokenize(pair["title_a"] or ""))
                title_toks_b = set(KeywordIndexer.tokenize(pair["title_b"] or ""))

                min_toks = min(len(toks_a), len(toks_b))
                union_toks = len(toks_a | toks_b)
                containment = (len(toks_a & toks_b) / min_toks) if min_toks else 0.0
                jaccard = (len(toks_a & toks_b) / union_toks) if union_toks else 0.0
                min_title = min(len(title_toks_a), len(title_toks_b))
                title_overlap = (
                    (len(title_toks_a & title_toks_b) / min_title) if min_title else 0.0
                )
                same_norm_title = (
                    (pair["title_a"] or "").strip().lower()
                    == (pair["title_b"] or "").strip().lower()
                )

                if (
                    same_norm_title
                    or sim >= 0.915
                    or (
                        sim >= 0.875
                        and (
                            containment >= 0.52
                            or jaccard >= 0.38
                            or title_overlap >= 0.60
                        )
                    )
                ):
                    m_title, m_cat, m_sum, m_cnt, m_imp = _merge_memory_texts_deterministic(
                        pair
                    )
                    deterministic_merges.append(
                        (
                            pair,
                            {
                                "should_merge": True,
                                "is_pure_arcade_spam": False,
                                "merged_title": m_title,
                                "merged_category": m_cat,
                                "merged_summary": m_sum,
                                "merged_content": m_cnt,
                                "merged_importance": m_imp,
                                "merged_keywords": [],
                            },
                        )
                    )
                elif containment < 0.22 and title_overlap < 0.34 and sim < 0.89:
                    # Distinct memories with low lexical overlap — skip without LLM call
                    if skip_pairs is not None:
                        skip_pairs.add(pair_key)
                elif len(ambiguous_pairs) < max(0, int(max_llm_merge_fallbacks)):
                    ambiguous_pairs.append(pair)

            merge_sem = asyncio.Semaphore(4)

            async def _judge_pair(
                pair: dict[str, Any],
            ) -> tuple[dict[str, Any], dict[str, Any] | None]:
                if not get_gemini_client():
                    return pair, None
                id_a = int(pair["id_a"])
                id_b = int(pair["id_b"])
                merge_prompt = (
                    f"Subject: {pair.get('subject_name') or 'symm.city'} (similarity={float(pair['similarity']):.3f})\n"
                    f"Memory A [id={id_a}, cat={pair['cat_a']}, imp={pair['imp_a']}, reinf={pair['reinf_a']}]:\n"
                    f"  Title: {pair['title_a']}\n  Summary: {pair['summary_a']}\n  Content: {pair['content_a']}\n\n"
                    f"Memory B [id={id_b}, cat={pair['cat_b']}, imp={pair['imp_b']}, reinf={pair['reinf_b']}]:\n"
                    f"  Title: {pair['title_b']}\n  Summary: {pair['summary_b']}\n  Content: {pair['content_b']}\n"
                )
                async with merge_sem:
                    try:
                        m_res = await generate_json(
                            merge_prompt,
                            CURATOR_MERGE_SCHEMA,
                            system_instruction=(
                                "Decide whether Memory A and Memory B cover substantially the same fact/topic and should "
                                "be consolidated into one richer canonical memory preserving all specific details (models, dates, quotes). "
                                "Set `is_pure_arcade_spam=true` ONLY if both are pure symm.city slot/game payout telemetry."
                            ),
                            use_web_grounding=False,
                            thinking_level=BACKGROUND_THINKING_LEVEL,
                            model=GEMINI_BACKGROUND_MODEL,
                            max_output_tokens=2048,
                        )
                        return pair, m_res if isinstance(m_res, dict) else None
                    except Exception as exc:
                        logger.debug(
                            "Curator pair merge check failed (%d, %d): %s", id_a, id_b, exc
                        )
                        return pair, None

            llm_judged = (
                await asyncio.gather(*(_judge_pair(p) for p in ambiguous_pairs))
                if ambiguous_pairs
                else []
            )
            judged_results = [*deterministic_merges, *llm_judged]

            for pair, m_res in judged_results:
                id_a = int(pair["id_a"])
                id_b = int(pair["id_b"])
                pair_key = (min(id_a, id_b), max(id_a, id_b))
                if not isinstance(m_res, dict):
                    continue
                if m_res.get("is_pure_arcade_spam"):
                    await db.delete_memory_documents_by_ids([id_a, id_b])
                    audited_pruned += 2
                    continue
                if not m_res.get("should_merge"):
                    if skip_pairs is not None:
                        skip_pairs.add(pair_key)
                    continue

                m_title = (m_res.get("merged_title") or pair["title_a"]).strip()[:255]
                m_cat = m_res.get("merged_category") or pair["cat_a"]
                if m_cat not in VALID_CATEGORIES:
                    m_cat = pair["cat_a"]
                m_sum = (m_res.get("merged_summary") or pair["summary_a"]).strip()
                m_cnt = (m_res.get("merged_content") or pair["content_a"]).strip()
                combined_reinf = int(pair["reinf_a"] or 1) + int(pair["reinf_b"] or 1)
                m_imp = max(
                    3.5,
                    min(
                        9.6,
                        float(m_res.get("merged_importance") or max(float(pair["imp_a"] or 5), float(pair["imp_b"] or 5))),
                    ),
                )
                subj_uid = int(pair["subject_user_id"]) if pair.get("subject_user_id") else None
                subj_nm = pair.get("subject_name")

                vecs = await embed_texts(
                    [f"[{pair['scope_a']} | {subj_nm or 'symm.city'} | {m_cat}] {m_title}: {m_sum} {m_cnt}"]
                )
                vec_lit = db._format_vector_literal(vecs[0] if vecs else None)
                kws = KeywordIndexer.build_document_keywords(
                    title=m_title,
                    summary=m_sum,
                    content=m_cnt,
                    category=m_cat,
                    subject_name=subj_nm,
                    extra_keywords=m_res.get("merged_keywords") or [],
                )

                async with db.pool.acquire() as conn:
                    async with conn.transaction():
                        if vec_lit and db.has_pgvector:
                            await conn.execute(
                                """
                                UPDATE memory_documents
                                SET category = $2,
                                    title = $3,
                                    summary = $4,
                                    content = $5,
                                    importance_score = $6,
                                    reinforcement_count = $7,
                                    embedding = $8::vector,
                                    updated_at = CURRENT_TIMESTAMP
                                WHERE id = $1
                                """,
                                id_a,
                                m_cat,
                                m_title,
                                m_sum,
                                m_cnt,
                                m_imp,
                                combined_reinf,
                                vec_lit,
                            )
                        else:
                            await conn.execute(
                                """
                                UPDATE memory_documents
                                SET category = $2,
                                    title = $3,
                                    summary = $4,
                                    content = $5,
                                    importance_score = $6,
                                    reinforcement_count = $7,
                                    updated_at = CURRENT_TIMESTAMP
                                WHERE id = $1
                                """,
                                id_a,
                                m_cat,
                                m_title,
                                m_sum,
                                m_cnt,
                                m_imp,
                                combined_reinf,
                            )
                        await conn.execute("DELETE FROM memory_documents WHERE id = $1", id_b)
                        await conn.execute(
                            "DELETE FROM memory_keyword_index WHERE document_id = $1", id_a
                        )
                        dedup_kw: dict[str, float] = {}
                        for kw, w in kws:
                            norm = (kw or "").strip().lower()[:128]
                            if norm:
                                dedup_kw[norm] = max(dedup_kw.get(norm, 0.0), float(w))
                        if dedup_kw:
                            await conn.executemany(
                                """
                                INSERT INTO memory_keyword_index (
                                    document_id, subject_user_id, keyword_or_phrase, weight
                                )
                                VALUES ($1, $2, $3, $4)
                                """,
                                [(id_a, subj_uid, kw, w) for kw, w in dedup_kw.items()],
                            )
                        if subj_uid and subj_uid > 0:
                            await conn.execute(
                                "UPDATE user_memory_profiles SET dossier_dirty = TRUE WHERE user_id = $1",
                                subj_uid,
                            )
                merged_n += 1

            # 4. Score calibration & unreinforced tangent decay
            reweighted_n = await db.apply_memory_decay_and_reweighting()

            # 5. Holistic full-history Dossier compilation
            dossiers_built = 0
            if compile_dossiers:
                target_uids = await db.get_dirty_dossier_user_ids(
                    limit=500 if force_full_rebuild else 15,
                    force_all=force_full_rebuild,
                )
                dossier_sem = asyncio.Semaphore(4)

                async def _build_one(uid_val: int) -> bool:
                    async with dossier_sem:
                        return await self.compile_holistic_user_dossier(uid_val)

                if target_uids:
                    built_flags = await asyncio.gather(*(_build_one(u) for u in target_uids))
                    dossiers_built = sum(1 for ok in built_flags if ok)

            await db.mark_memory_curation_completed(mark_v1_done=True)
            summary_stats = {
                "purged": purged_n,
                "audited_pruned": audited_pruned,
                "merged": merged_n,
                "reweighted": reweighted_n,
                "dossiers": dossiers_built,
            }
            logger.info("Memory Curator cycle complete: %s", summary_stats)
            return summary_stats

    async def run_full_memory_refresh(
        self,
        *,
        on_progress: Callable[[str], Awaitable[None]] | None = None,
    ) -> dict[str, Any]:
        """
        On-demand admin full memory compiler & exhaustive dossier refresh (`/refreshmemory`):
          1. Digests all pending undigested group chat messages (even small batches).
          2. Backfills any missing `gemini-embedding-2` pgvector embeddings.
          3. Runs multi-pass search-grounded Memory Curation (telemetry purge, arcade audit,
             transitive semantic duplicate consolidation, and score decay/reweighting).
          4. Exhaustively recompiles holistic full-history Citizen Dossiers for ALL citizens.
        """
        if not get_gemini_client() or not db.pool:
            raise RuntimeError("Gemini client or database pool is unavailable.")
        if self._manual_refresh_running:
            raise RuntimeError("A manual memory refresh is already running.")

        self._manual_refresh_running = True
        t0 = time.monotonic()

        async def _report(stage_msg: str) -> None:
            if on_progress:
                try:
                    await on_progress(stage_msg)
                except Exception:
                    pass

        try:
            async with db.pool.acquire() as conn:
                initial_docs = int(await conn.fetchval("SELECT COUNT(*) FROM memory_documents") or 0)

            # Stage 1: Drain all undigested group chat messages
            chat_batches_digested = 0
            undigested_msgs_processed = 0
            config = await db.get_config()
            main_group_id = config.get("main_group_id") if config else None
            if main_group_id:
                pending = await db.count_undigested_messages(main_group_id)
                pending_cnt = int(pending.get("count") or 0)
                if pending_cnt > 0:
                    await _report(
                        f"Stage 1/4 — Digesting {pending_cnt:,} pending group chat message(s)..."
                    )
                    max_batches = max(1, (pending_cnt // 90) + 4)
                    for _ in range(max_batches):
                        cur_pending = await db.count_undigested_messages(main_group_id)
                        cur_cnt = int(cur_pending.get("count") or 0)
                        if cur_cnt <= 0:
                            break
                        ok = await self.digest_next_batch(
                            main_group_id,
                            batch_size=90,
                            thinking_level=BACKGROUND_THINKING_LEVEL,
                            model=GEMINI_BACKGROUND_MODEL,
                            min_human_messages=1,
                        )
                        if not ok:
                            break
                        chat_batches_digested += 1
                    after_pending = await db.count_undigested_messages(main_group_id)
                    undigested_msgs_processed = max(
                        0, pending_cnt - int(after_pending.get("count") or 0)
                    )

            # Stage 2: Backfill any missing pgvector embeddings
            await _report("Stage 2/4 — Verifying & backfilling 768-dim memory embeddings...")
            embeddings_backfilled = 0
            for _ in range(30):
                n_emb = await self.backfill_missing_embeddings(batch_size=64)
                if n_emb <= 0:
                    break
                embeddings_backfilled += n_emb

            # Stage 3: Multi-pass search-grounded Memory Curation & duplicate consolidation
            skip_pairs: set[tuple[int, int]] = set()
            total_purged = 0
            total_audited_pruned = 0
            total_merged = 0
            total_reweighted = 0
            passes_executed = 0

            pass_plan = [
                (1, 0.865, 0),
                (2, 0.860, 60),
                (3, 0.855, 120),
            ]
            for pass_num, sim_thresh, a_offset in pass_plan:
                await _report(
                    f"Stage 3/4 — Running Python/pgvector + Flash-Lite Memory Curator pass {pass_num}/3 "
                    f"(sim ≥ {sim_thresh:.3f})..."
                )
                c_stats = await self.run_memory_curation_cycle(
                    force_full_rebuild=False,
                    audit_offset=a_offset,
                    similarity_threshold=sim_thresh,
                    skip_pairs=skip_pairs,
                    compile_dossiers=False,
                    max_llm_merge_fallbacks=12,
                )
                passes_executed += 1
                total_purged += int(c_stats.get("purged") or 0)
                total_audited_pruned += int(c_stats.get("audited_pruned") or 0)
                pass_merged = int(c_stats.get("merged") or 0)
                total_merged += pass_merged
                total_reweighted += int(c_stats.get("reweighted") or 0)
                # If no pairs merged on this pass, check whether any un-evaluated pairs remain at 0.855
                if pass_merged == 0 and pass_num >= 2:
                    break

            # Stage 4: Exhaustive Holistic Citizen Dossier recompilation for EVERY citizen
            all_citizen_uids = await db.get_dirty_dossier_user_ids(
                limit=500, force_all=True
            )
            await _report(
                f"Stage 4/4 — Recompiling exhaustive full-history Citizen Dossiers for all "
                f"{len(all_citizen_uids)} citizens..."
            )
            dossiers_compiled = 0
            if all_citizen_uids:
                async with self._digest_lock:
                    dossier_sem = asyncio.Semaphore(4)

                    async def _compile_citizen(uid_val: int) -> bool:
                        async with dossier_sem:
                            return await self.compile_holistic_user_dossier(uid_val)

                    flags = await asyncio.gather(
                        *(_compile_citizen(u) for u in all_citizen_uids)
                    )
                    dossiers_compiled = sum(1 for ok in flags if ok)
                    await db.mark_memory_curation_completed(mark_v1_done=True)

            async with db.pool.acquire() as conn:
                final_docs = int(await conn.fetchval("SELECT COUNT(*) FROM memory_documents") or 0)

            elapsed_sec = round(time.monotonic() - t0, 1)
            result = {
                "initial_docs": initial_docs,
                "final_docs": final_docs,
                "undigested_msgs_processed": undigested_msgs_processed,
                "chat_batches_digested": chat_batches_digested,
                "embeddings_backfilled": embeddings_backfilled,
                "curation_passes": passes_executed,
                "purged": total_purged,
                "audited_pruned": total_audited_pruned,
                "merged": total_merged,
                "reweighted": total_reweighted,
                "dossiers_compiled": dossiers_compiled,
                "total_citizens": len(all_citizen_uids),
                "elapsed_seconds": elapsed_sec,
            }
            logger.info("Manual /refreshmemory completed: %s", result)
            return result
        finally:
            self._manual_refresh_running = False

    async def answer_ask_query(
        self,
        *,
        chat_id: int,
        asker_id: int,
        asker_name: str,
        asker_username: str | None,
        question: str,
        reply_context: dict | None = None,
        attached_images: list[tuple[bytes, str]] | None = None,
        attached_files: list[dict[str, Any]] | None = None,
        fetch_message_image: Callable[[int], Awaitable[tuple[bytes, str] | None]] | None = None,
        fetch_message_file: Callable[[int], Awaitable[dict[str, Any] | None]] | None = None,
        on_image_action: Callable[[], Awaitable[None]] | None = None,
    ) -> dict[str, Any]:
        """
        Generate a context-rich, memory-grounded answer plus optional generated/edited image
        using `gemini-helium` and `gemini-nano-banana-3` (Nano Banana 3), injecting:
          - 100-message floating group chat context window
          - Learned user profiles & long-term memories (hybrid keyword + pgvector retrieval)
          - Bluesky archive & symm.city core knowledge
          - Live DB search, memory, vision, & Nano Banana 3 image studio tools
        """
        clean_q = re.sub(
            r"^\s*<(?:question|prompt)>\s*[.:,-]?\s*",
            "",
            question.strip(),
            flags=re.IGNORECASE,
        ).strip()
        if not clean_q:
            clean_q = question.strip()

        # Check live Owner DM toggle for image generation & editing tools
        config = await db.get_config()
        image_gen_enabled = (
            True
            if not config or config.get("image_gen_enabled") is None
            else bool(config.get("image_gen_enabled"))
        )

        # 1. Static Core knowledge (cacheable prefix) + filtered Bluesky BM25 context
        static_core_knowledge = get_static_symm_knowledge(
            image_gen_enabled=image_gen_enabled
        )
        bluesky_posts_block = get_bluesky_posts_context(clean_q, top_k=6)

        # 2. Fetch floating context window of the 40 most recent conversational messages
        recent_window = await db.get_recent_group_messages(
            chat_id=chat_id,
            limit=FLOATING_WINDOW_MESSAGES,
            exclude_bot_noise=True,
        )

        # 3. Identify focused users (the asker + replied-to author + any members mentioned in question)
        all_profiles = await db.get_all_user_memory_profiles(limit=40)
        profiles_by_id = {int(p["user_id"]): p for p in all_profiles}

        focus_user_ids: list[int] = [asker_id]
        if (
            reply_context
            and reply_context.get("author_id")
            and not reply_context.get("is_self_bot")
        ):
            rid = int(reply_context["author_id"])
            if rid not in focus_user_ids:
                focus_user_ids.append(rid)

        mention_haystack = clean_q.lower()
        if reply_context and reply_context.get("text"):
            mention_haystack += " " + str(reply_context["text"][:400]).lower()

        for prof in all_profiles:
            uid = int(prof["user_id"])
            if uid in focus_user_ids:
                continue
            cname = (prof.get("canonical_name") or "").lower()
            uname = (prof.get("username") or "").lower()
            raw_al = prof.get("known_aliases")
            aliases = (
                json.loads(raw_al) if isinstance(raw_al, str) else (raw_al or [])
            )
            candidates = [
                c
                for c in [cname, uname, *[str(a).lower() for a in aliases]]
                if len(c) >= 3
            ]
            if any(c in mention_haystack for c in candidates):
                focus_user_ids.append(uid)

        # 4. Hybrid memory retrieval (keyword inverted index + gemini-embedding-2 pgvector)
        search_seed = clean_q
        if reply_context and reply_context.get("text"):
            search_seed = f"{clean_q} {reply_context['text'][:200]}"
        query_keywords = KeywordIndexer.tokenize(search_seed)

        query_vec_list = await embed_texts([search_seed])
        query_vec = query_vec_list[0] if query_vec_list else None

        matched_memories = await db.retrieve_hybrid_memories(
            query_keywords=query_keywords,
            query_embedding=query_vec,
            focus_user_ids=focus_user_ids,
            limit=16,
        )

        # 5. Live asker stats (CXP / level / location)
        asker_db_user = await db.get_user(asker_id)
        asker_cxp = int(asker_db_user.get("cxp") or 0) if asker_db_user else 0
        asker_lvl = calculate_level(asker_cxp)
        asker_tag = _get_member_tag_string(asker_lvl)
        asker_loc_raw = asker_db_user.get("location") if asker_db_user else None
        asker_loc = ""
        if asker_loc_raw:
            try:
                loc_obj = json.loads(asker_loc_raw)
                asker_loc = f" | Location: {loc_obj.get('location_name')} ({loc_obj.get('timezone')})"
            except Exception:
                asker_loc = f" | Location: {asker_loc_raw}"

        # Build Focused Member Profiles section
        focused_blocks: list[str] = []
        for f_uid in focus_user_ids[:5]:
            prof = profiles_by_id.get(f_uid)
            u_mems = await db.get_memories_for_user(f_uid, limit=10)
            if prof:
                focused_blocks.append(_format_profile_block(prof, u_mems))
            elif u_mems:
                lines = [f"• User {f_uid}:"] + [
                    f"  - [{m['category']}] {m['title']}: {m['summary']}" for m in u_mems
                ]
                focused_blocks.append("\n".join(lines))

        # Build Active Community Roster (compact 1-liners for speakers in the floating window)
        window_speaker_ids = []
        seen_sp: set[int] = set()
        for m in reversed(recent_window):
            uid = m.get("user_id")
            if uid and not m.get("is_bot") and int(uid) not in seen_sp and int(uid) not in focus_user_ids:
                seen_sp.add(int(uid))
                window_speaker_ids.append(int(uid))

        roster_lines: list[str] = []
        for sp_id in window_speaker_ids[:12]:
            p = profiles_by_id.get(sp_id)
            if p:
                un = f" (@{p['username']})" if p.get("username") else ""
                bio = (p.get("bio_summary") or "")[:160]
                roster_lines.append(f"• {p['canonical_name']}{un}: {bio}")

        # Format retrieved long-term memory documents
        memory_lines: list[str] = []
        for m in matched_memories:
            who = (
                f"[Member: {m.get('subject_name') or m.get('subject_user_id')}]"
                if m.get("scope") == "USER"
                else "[Community Lore]"
            )
            memory_lines.append(
                f"• {who} ({m['category']}) {m['title']}: {m['summary']} — {m['content']}"
            )

        floating_transcript = _format_floating_window(recent_window)
        recent_miniapp_events = await db.get_recent_mini_app_activities(limit=10)
        miniapp_feed_lines = []
        for ev in recent_miniapp_events:
            dt = ev.get("created_at")
            ts_str = (
                dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
                if isinstance(dt, datetime)
                else ""
            )
            miniapp_feed_lines.append(f"• [{ts_str} | {ev.get('domain')}] {ev.get('summary')}")
        miniapp_feed_block = (
            "\n".join(miniapp_feed_lines)
            if miniapp_feed_lines
            else "(No recent Mini App events logged yet — use `get_mini_app_insights` or `query_database_readonly` to inspect all game/shop/achievement tables!)"
        )

        generated_image: dict[str, Any] = {
            "bytes": None,
            "mime": "image/png",
        }
        web_citations: list[dict[str, str]] = []

        async def _execute_tool(fn_name: str, fn_args: dict[str, Any]) -> Any:
            if fn_name == "explore_web_links":
                raw_seeds = fn_args.get("seed_urls") or []
                if isinstance(raw_seeds, str):
                    raw_seeds = [raw_seeds]
                goal_str = (fn_args.get("goal") or clean_q).strip()
                hops_val = int(fn_args.get("max_hops") or 3)
                return await explore_urls_chained(
                    goal=goal_str,
                    seed_urls=[str(u) for u in raw_seeds if str(u).strip()],
                    max_hops=hops_val,
                    citations_out=web_citations,
                    thinking_level="low",
                    model=GEMINI_LIGHT_MODEL,
                )

            if fn_name == "search_chat_history":
                hits = await db.search_group_chat_messages(
                    chat_id=chat_id,
                    query_str=fn_args.get("query"),
                    user_filter=fn_args.get("username"),
                    order=fn_args.get("order") or "newest",
                    time_range=fn_args.get("time_range"),
                    limit=int(fn_args.get("limit") or 15),
                )
                if not hits:
                    return {"match_count": 0, "messages": []}
                return {
                    "match_count": len(hits),
                    "messages": [
                        {
                            "message_id": h["message_id"],
                            "timestamp_utc": (
                                h["created_at"].astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
                                if isinstance(h.get("created_at"), datetime)
                                else str(h.get("created_at"))
                            ),
                            "sender": h.get("sender_name") or h.get("sender_username") or str(h.get("user_id")),
                            "username": h.get("sender_username"),
                            "is_bot": bool(h.get("is_bot")),
                            "text": h.get("content"),
                        }
                        for h in hits
                    ],
                }

            if fn_name == "get_member_memories":
                q_member = (fn_args.get("member") or "").strip()
                profs = await db.find_member_profiles(q_member)
                if not profs:
                    u_row = await db.get_user_by_username(q_member)
                    if u_row:
                        uid = int(u_row["user_id"])
                        mems = await db.get_memories_for_user(uid, limit=15)
                        return {
                            "found": True,
                            "user": {
                                "user_id": uid,
                                "display_name": u_row.get("display_name"),
                                "username": u_row.get("username"),
                                "cxp": u_row.get("cxp"),
                            },
                            "memories": [
                                {
                                    "category": m["category"],
                                    "title": m["title"],
                                    "summary": m["summary"],
                                    "content": m["content"],
                                }
                                for m in mems
                            ],
                        }
                    return {"found": False, "message": f"No member matching '{q_member}' found."}

                results = []
                for p in profs[:3]:
                    uid = int(p["user_id"])
                    mems = await db.get_memories_for_user(uid, limit=15)
                    results.append(
                        {
                            "user_id": uid,
                            "canonical_name": p.get("canonical_name"),
                            "username": p.get("username"),
                            "known_aliases": p.get("known_aliases"),
                            "bio_summary": p.get("bio_summary"),
                            "personality_and_style": p.get("personality_and_style"),
                            "interests": p.get("interests"),
                            "notable_facts": p.get("notable_facts"),
                            "memories": [
                                {
                                    "category": m["category"],
                                    "title": m["title"],
                                    "summary": m["summary"],
                                    "content": m["content"],
                                }
                                for m in mems
                            ],
                        }
                    )
                return {"found": True, "members": results}

            if fn_name == "remember_fact":
                scope = (fn_args.get("scope") or "USER").upper()
                cat = fn_args.get("category") or "USER_FACT"
                if cat not in VALID_CATEGORIES:
                    cat = "USER_FACT"
                subj_name = (fn_args.get("subject_name") or "").strip()
                subj_id = None
                if scope == "USER":
                    profs = await db.find_member_profiles(subj_name)
                    if profs:
                        subj_id = int(profs[0]["user_id"])
                        subj_name = profs[0]["canonical_name"]
                    else:
                        subj_id = asker_id
                        subj_name = asker_name

                title = (fn_args.get("title") or "").strip()
                summary = (fn_args.get("summary") or "").strip()
                content = (fn_args.get("content") or summary).strip()
                kws = KeywordIndexer.build_document_keywords(
                    title=title,
                    summary=summary,
                    content=content,
                    category=cat,
                    subject_name=subj_name,
                    extra_keywords=fn_args.get("keywords") or [],
                )
                vecs = await embed_texts(
                    [f"[{scope} | {subj_name} | {cat}] {title}: {summary} {content}"]
                )
                doc_id = await db.upsert_memory_document(
                    scope=scope,
                    category=cat,
                    title=title,
                    summary=summary,
                    content=content,
                    subject_user_id=subj_id,
                    subject_name=subj_name,
                    importance_score=float(fn_args.get("importance_score") or 7.0),
                    embedding=vecs[0] if vecs else None,
                    keywords=kws,
                )
                if doc_id and subj_id and int(subj_id) > 0:
                    try:
                        from achievements_engine import schedule_counter_and_achievement_check

                        schedule_counter_and_achievement_check(
                            int(subj_id), "ai_memories_stored", delta=1, display_name=subj_name
                        )
                    except Exception:
                        pass
                return {"saved": bool(doc_id), "document_id": doc_id}

            if fn_name == "generate_or_edit_image":
                if not image_gen_enabled:
                    return {
                        "generated": False,
                        "error": "Image generation and editing are currently disabled by the bot owner.",
                    }
                img_prompt = (fn_args.get("prompt") or "").strip()
                if not img_prompt:
                    return {"generated": False, "error": "Empty image prompt."}

                if on_image_action:
                    try:
                        await on_image_action()
                    except Exception:
                        pass

                use_direct = bool(fn_args.get("use_attached_or_replied_images"))
                ref_msg_ids = fn_args.get("reference_message_ids") or []
                aspect_ratio = fn_args.get("aspect_ratio")

                ref_imgs: list[tuple[bytes, str]] = []
                if use_direct and attached_images:
                    ref_imgs.extend(attached_images)

                if fetch_message_image and ref_msg_ids:
                    for r_mid in ref_msg_ids[:6]:
                        try:
                            fetched = await fetch_message_image(int(r_mid))
                            if fetched:
                                ref_imgs.append(fetched)
                        except Exception as fe:
                            logger.debug("Failed fetching ref image %s: %s", r_mid, fe)

                # Smart fallback: if editing a recent image without direct attachment or explicit message_id
                if use_direct and not ref_imgs and fetch_message_image:
                    latest = await db.get_latest_group_image_file_id(chat_id)
                    if latest:
                        fetched = await fetch_message_image(latest[0])
                        if fetched:
                            ref_imgs.append(fetched)

                gen_res = await generate_or_edit_image_bytes(
                    img_prompt,
                    reference_images=ref_imgs if ref_imgs else None,
                    aspect_ratio=aspect_ratio,
                )
                if gen_res.get("image_bytes"):
                    generated_image["bytes"] = gen_res["image_bytes"]
                    generated_image["mime"] = gen_res.get("mime_type") or "image/png"
                    return {
                        "generated": True,
                        "mode": "edit" if ref_imgs else "create",
                        "reference_image_count": len(ref_imgs),
                        "note": (
                            "Image is ready and will be sent directly as a Telegram photo! "
                            "Write a short, witty, natural caption (under 900 characters) to go with it."
                        ),
                    }
                return {
                    "generated": False,
                    "error": gen_res.get("model_text") or "Image model did not return an image.",
                }

            if fn_name == "inspect_chat_image":
                if not fetch_message_image:
                    return {"error": "Image fetching unavailable in this context."}
                target_mid = fn_args.get("message_id")
                if not target_mid:
                    latest = await db.get_latest_group_image_file_id(chat_id)
                    if latest:
                        target_mid = latest[0]
                if not target_mid:
                    return {"error": "No recent image found in group chat."}
                fetched = await fetch_message_image(int(target_mid))
                if not fetched:
                    return {"error": f"Message #{target_mid} has no downloadable image."}
                q_vis = (fn_args.get("question") or "Describe this image in detail.").strip()
                analysis = await describe_images(q_vis, [fetched], thinking_level="medium")
                return {"message_id": int(target_mid), "visual_analysis": analysis}

            if fn_name == "read_chat_file":
                if not fetch_message_file:
                    return {"error": "File fetching unavailable in this context."}
                target_mid = fn_args.get("message_id")
                if not target_mid:
                    latest_file = await db.get_latest_group_file_record(chat_id)
                    if latest_file:
                        target_mid = latest_file.get("message_id")
                if not target_mid:
                    return {"error": "No recent file attachment found in group chat."}
                fetched_file = await fetch_message_file(int(target_mid))
                if not fetched_file:
                    return {"error": f"Message #{target_mid} has no downloadable file attachment."}
                f_kind = fetched_file.get("kind")
                if f_kind in ("document", "audio") and fetched_file.get("content_block"):
                    q_file = (
                        fn_args.get("question")
                        or "Read this file thoroughly and summarize or extract all key contents and details."
                    ).strip()
                    analysis = await analyze_native_file_payload(
                        q_file,
                        fetched_file,
                        thinking_level="low",
                        model=GEMINI_LIGHT_MODEL,
                    )
                    return {
                        "message_id": int(target_mid),
                        "file_name": fetched_file.get("file_name"),
                        "mime_type": fetched_file.get("mime_type"),
                        "size_bytes": fetched_file.get("size_bytes"),
                        "analysis": analysis,
                    }
                return {
                    "message_id": int(target_mid),
                    "file_name": fetched_file.get("file_name"),
                    "mime_type": fetched_file.get("mime_type"),
                    "size_bytes": fetched_file.get("size_bytes"),
                    "truncated": bool(fetched_file.get("truncated")),
                    "total_chars": fetched_file.get("total_chars"),
                    "content": fetched_file.get("text") or format_inline_file_text_block(fetched_file),
                }

            if fn_name == "get_mini_app_insights":
                dom = (fn_args.get("domain") or "all").strip().lower()
                q_mem = (fn_args.get("member") or "").strip()
                target_uid = None
                if q_mem:
                    profs = await db.find_member_profiles(q_mem)
                    if profs:
                        target_uid = int(profs[0]["user_id"])
                    else:
                        u_r = await db.get_user_by_username(q_mem.lstrip("@"))
                        if u_r:
                            target_uid = int(u_r["user_id"])

                recent_acts = await db.get_recent_mini_app_activities(
                    limit=20,
                    user_id=target_uid,
                    domain=None if dom == "all" else dom,
                )
                out_payload: dict[str, Any] = {
                    "recent_mini_app_events": [
                        {
                            "time_utc": (
                                a["created_at"].astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
                                if isinstance(a.get("created_at"), datetime)
                                else str(a.get("created_at"))
                            ),
                            "domain": a.get("domain"),
                            "event_type": a.get("event_type"),
                            "summary": a.get("summary"),
                        }
                        for a in recent_acts
                    ]
                }
                if db.pool:
                    async with db.pool.acquire() as conn:
                        if target_uid:
                            from achievements_engine import collect_user_achievement_metrics

                            out_payload["member_metrics"] = await collect_user_achievement_metrics(
                                conn, target_uid
                            )
                            curios = await conn.fetch(
                                """
                                SELECT curio_key, color_variant, gifted_by_user_id, gift_message, cost_cxp
                                FROM user_curios WHERE owner_user_id = $1
                                ORDER BY id DESC LIMIT 15
                                """,
                                target_uid,
                            )
                            out_payload["member_curios"] = [dict(c) for c in curios]
                        if dom in ("all", "triad"):
                            out_payload["triad_leaders"] = await db.get_triad_leaderboard(limit=8)
                        if dom in ("all", "slots"):
                            sr = await conn.fetch(
                                """
                                SELECT COALESCE(u.display_name, u.username, u.user_id::text) AS player,
                                       s.total_won_cxp, s.biggest_win_cxp, s.total_jackpots, s.total_spins_spent
                                FROM slots_user_state s JOIN users u ON u.user_id = s.user_id
                                WHERE s.total_spins_spent > 0
                                ORDER BY s.total_won_cxp DESC LIMIT 8
                                """
                            )
                            out_payload["slots_leaders"] = [dict(r) for r in sr]
                        if dom in ("all", "clicker"):
                            cr = await conn.fetch(
                                """
                                SELECT COALESCE(u.display_name, u.username, u.user_id::text) AS player,
                                       c.total_taps, c.total_crits, c.total_orbs,
                                       (c.total_tap_cxp + c.total_bank_cxp) AS earned_cxp
                                FROM clicker_user_state c JOIN users u ON u.user_id = c.user_id
                                WHERE c.total_taps > 0
                                ORDER BY earned_cxp DESC LIMIT 8
                                """
                            )
                            out_payload["clicker_leaders"] = [dict(r) for r in cr]
                        if dom in ("all", "steal"):
                            str_r = await conn.fetch(
                                """
                                SELECT COALESCE(u.display_name, u.username, u.user_id::text) AS player,
                                       s.steals_succeeded, s.total_stolen_cxp, s.traps_triggered,
                                       s.trap_reversed_cxp, s.shields_triggered
                                FROM steal_user_state s JOIN users u ON u.user_id = s.user_id
                                ORDER BY (s.total_stolen_cxp + s.trap_reversed_cxp) DESC LIMIT 8
                                """
                            )
                            out_payload["steal_leaders"] = [dict(r) for r in str_r]
                        if dom in ("all", "shop"):
                            gr = await conn.fetch(
                                """
                                SELECT COALESCE(gu.display_name, gu.username) AS sender,
                                       COALESCE(ou.display_name, ou.username) AS recipient,
                                       uc.curio_key, uc.color_variant, uc.cost_cxp, uc.gift_message
                                FROM user_curios uc
                                LEFT JOIN users gu ON gu.user_id = uc.gifted_by_user_id
                                LEFT JOIN users ou ON ou.user_id = uc.owner_user_id
                                ORDER BY uc.id DESC LIMIT 10
                                """
                            )
                            out_payload["recent_curios"] = [dict(r) for r in gr]
                        if dom in ("all", "achievement"):
                            ar = await conn.fetch(
                                """
                                SELECT COALESCE(u.display_name, u.username, u.user_id::text) AS player,
                                       COUNT(*) AS unlocked_achievements,
                                       COALESCE(SUM(ua.reward_cxp), 0) AS bonus_cxp
                                FROM user_achievements ua JOIN users u ON u.user_id = ua.user_id
                                GROUP BY u.user_id, u.display_name, u.username
                                ORDER BY unlocked_achievements DESC LIMIT 8
                                """
                            )
                            out_payload["achievement_leaders"] = [dict(r) for r in ar]
                return out_payload

            if fn_name == "get_db_schema":
                filt = (fn_args.get("table_filter") or "").strip().lower()
                if filt:
                    matched = {
                        tname: tdef
                        for tname, tdef in READONLY_DB_TABLES.items()
                        if filt in tname.lower() or filt in tdef.lower()
                    }
                    if matched:
                        return {
                            "mode": "READ-ONLY (SELECT / WITH ... SELECT only)",
                            "matched_tables": matched,
                            "note": "Never expose questions.answer_text while status IN ('active', 'queued').",
                        }
                return {
                    "mode": "READ-ONLY (SELECT / WITH ... SELECT only)",
                    "tables": READONLY_DB_TABLES,
                    "note": "Never expose questions.answer_text while status IN ('active', 'queued').",
                }

            if fn_name == "query_database_readonly":
                sql_q = (fn_args.get("sql") or "").strip()
                max_r = min(80, max(1, int(fn_args.get("max_rows") or 30)))
                res = await db.execute_readonly_query(sql_q, max_rows=max_r)
                # Redact `answer_text` on any currently active/queued trivia question so nobody can cheat via `/ask`!
                if res.get("ok") and res.get("rows"):
                    for row in res["rows"]:
                        if "answer_text" in row and row.get("status") in ("active", "queued", None):
                            row["answer_text"] = "[REDACTED_ACTIVE_TRIVIA_ANSWER]"
                return res

            return {"error": f"Unknown tool: {fn_name}"}

        media_notes: list[str] = []
        if attached_images:
            if image_gen_enabled:
                media_notes.append(
                    f"[Media Context: {len(attached_images)} image(s) attached directly to your vision input "
                    f"and ready for `generate_or_edit_image` (`use_attached_or_replied_images=true`) if editing!]"
                )
            else:
                media_notes.append(
                    f"[Media Context: {len(attached_images)} image(s) attached directly to your vision input!]"
                )
        if attached_files:
            file_descs = ", ".join(
                f"{f.get('file_name') or 'attachment'} ({f.get('mime_type') or 'unknown'}, {int(f.get('size_bytes') or 0):,} bytes)"
                for f in attached_files
            )
            media_notes.append(
                f"[File Context: {len(attached_files)} file(s) attached & already loaded directly into your input below: {file_descs}. "
                f"Read and analyze the actual file contents provided below!]"
            )
        attached_note = ("\n" + "\n".join(media_notes) + "\n") if media_notes else ""

        if image_gen_enabled:
            media_policy_block = """IMAGE & VISION STUDIO (NANO BANANA 3):
- You have native multimodal vision PLUS `generate_or_edit_image` powered by Nano Banana 3 (`gemini-nano-banana-3`):
  • If the user asks to draw, create, render, visualize, meme-ify, edit, modify, restyle, swap, add/remove elements, or combine images -> call `generate_or_edit_image`! Set `use_attached_or_replied_images=true` when editing/remixing an attached or replied-to photo, or pass `reference_message_ids` from `[img_msg_id=...]` in the floating chat window when referencing an earlier image in chat.
  • If the user attaches/replies to an image and merely asks a question about it (e.g. "what is this?", "read this error") -> inspect it with your vision (or `inspect_chat_image`) and answer in text WITHOUT generating an image.
  • Video and animated GIF generation are not enabled — if asked for a video or animated GIF, let them know you don't create videos/GIFs (or offer a static image instead).
- Whenever `generate_or_edit_image` succeeds, keep your text reply under 900 characters so it fits cleanly as the photo caption!"""
            length_rule = "2. Keep responses concise, natural, and engaging (MUST NEVER exceed 3,500 characters, or 900 characters when attaching a generated image)."
        else:
            media_policy_block = """IMAGE & MEDIA POLICY:
- Image generation and image editing tools (as well as video/GIF creation) are currently DISABLED by the bot owner (`symm`).
- You still have full multimodal vision (`inspect_chat_image` and direct photo inputs) to inspect and answer questions about images sent in chat.
- If a user asks you to draw, generate, create, or edit an image right now, casually let them know image generation is currently toggled off."""
            length_rule = "2. Keep responses concise, natural, and engaging (MUST NEVER exceed 3,500 characters)."

        active_tools = (
            ASK_TOOLS
            if image_gen_enabled
            else [t for t in ASK_TOOLS if t.get("name") != "generate_or_edit_image"]
        )

        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        bluesky_section = (
            f"\n\n=== MATCHING SYMM BLUESKY ARCHIVE POSTS ===\n{bluesky_posts_block}"
            if bluesky_posts_block
            else ""
        )
        # Order static persona + rules + core knowledge FIRST so Gemini's implicit prefix cache
        # hits across consecutive `/ask` turns without `Current Time` invalidating line 2!
        system_instruction = f"""You are <b>symm.city bot</b>, the resident AI companion and community brain for the <b>symm.city</b> Telegram group chat (<code>@symmcity</code> / https://symm.city), created by <b>symm</b> (<code>@symmetricalboy</code> / Dylan).

PERSONA & VIBE:
- Warm, sharp, witty, grounded, and genuinely part of the @symmcity hangout — like a longtime regular who knows everyone in the group, remembers their stories, projects, gear, hot takes, and inside jokes.
- Never robotic or sycophantic. Match the playful, candid, eclectic energy of symm.city while staying helpful, accurate, and kind.
- Never fabricate personal facts about members or symm. Rely on your Long-Term Memories, Member Profiles, Floating 40-Message Chat Window, and your `search_chat_history` / `get_member_memories` tools!
- Whenever someone asks about an older conversation beyond the recent 40 messages, a specific quote, first message, or a member detail not already shown below, proactively call `search_chat_history` or `get_member_memories` before answering.
- You have FULL READ-ONLY visibility across ALL database tables via `get_mini_app_insights`, `get_db_schema`, and `query_database_readonly`! Whenever someone asks about Mini App activity outside chat (Symm Triad cards/duels/story progress, Symm Slots bets/jackpots, CXP Clicker, Stealing upgrades/shields/traps, Build District raids, Curio Gift Shop collections/gifts, Achievements, CXP rankings, or stats), call `get_mini_app_insights` (or call `get_db_schema` -> `query_database_readonly` for custom SQL) to give exact numbers! (Never modify tables and never spoil active unguessed trivia answers.)
- Whenever someone shares a new durable personal fact or asks you to remember something, call `remember_fact` so it persists forever.

LIVE WEB SEARCH, MULTI-HOP URL SUBAGENTS, & CHAT FILE READING:
- **Live Google Search (`google_search`)**: Proactively use `google_search` whenever someone asks about up-to-date external facts, current events, breaking news, weather, live scores, recent software/hardware/game releases, prices, or general web lookups. Do NOT waste web searches on internal `symm.city` members, chat lore, or Mini App stats — use your memory and database tools for those.
- **URL Webpage Reading (`url_context`) & Multi-Hop Subagent Navigation (`explore_web_links`)**:
  • For reading a single direct webpage URL in the user's prompt, `url_context` works immediately.
  • Whenever a user shares a root/repo/docs/index URL (like `https://github.com/owner/repo`) and asks about sub-pages, directory trees, recent commits, specific diffs, source files, or linked pages — OR whenever `url_context` sees links on a page that require deeper navigation (or hits a `robots.txt` block on GitHub `/tree/*` or `/commits/*`) — call `explore_web_links`! It spawns fast `gemini-3.5-flash-lite` crawler hops so you can synthesize the final answer.
- **Full Chat File & Document Reading**: Whenever a user attaches or replies to a file (`.txt`, `.json`, `.csv`, `.md`, source code, `.svg`, `.zip`, `.pdf`, Word/Excel/PowerPoint, or audio/voice), its extracted text/contents are included directly in your input — read and analyze the real contents! If the user asks about an earlier file posted in chat (`[file_msg_id=...]`), call `read_chat_file`.

{media_policy_block}

OUTPUT FORMATTING RULES (STRICT):
1. Reply in the SAME language that the asking user used in their question.
{length_rule}
3. Format strictly using Telegram-supported HTML tags ONLY:
   <code>&lt;b&gt;</code>, <code>&lt;i&gt;</code>, <code>&lt;u&gt;</code>, <code>&lt;s&gt;</code>, <code>&lt;code&gt;</code>, <code>&lt;pre&gt;</code>, <code>&lt;blockquote&gt;</code>, <code>&lt;tg-spoiler&gt;</code>, <code>&lt;a href="..."&gt;</code>.
   NEVER use Markdown (`**bold**`, `*italic*`, `### headers`, or ``` fences) and escape any literal `&`, `<`, `>` that are not one of the allowed HTML tags above!

=== CORE SYMM.CITY KNOWLEDGE ===
{static_core_knowledge}{bluesky_section}

=== LIVE SESSION CONTEXT (Current Time: {now_str}) ===
=== FOCUSED MEMBER PROFILES ===
{chr(10).join(focused_blocks) if focused_blocks else "(No prior profile stored yet.)"}

=== OTHER ACTIVE MEMBERS IN RECENT CHAT ===
{chr(10).join(roster_lines) if roster_lines else "(None)"}

=== RETRIEVED LONG-TERM MEMORIES & LORE ===
{chr(10).join(memory_lines) if memory_lines else "(No specific long-term memory documents matched yet.)"}

=== RECENT MINI APP & ARCADE ACTIVITY (OUTSIDE CHAT) ===
{miniapp_feed_block}

=== FLOATING CONTEXT WINDOW (MOST RECENT {len(recent_window)} GROUP MESSAGES, OLDEST -> NEWEST) ===
{floating_transcript}"""

        asker_handle = f" (@{asker_username})" if asker_username else ""
        reply_block = ""
        if reply_context and reply_context.get("text"):
            if reply_context.get("is_self_bot"):
                reply_block = (
                    f"\n[Directly replying to YOUR (symm.city bot's) message #{reply_context.get('message_id')}: "
                    f"\"{reply_context['text']}\"]\n"
                )
            else:
                reply_block = (
                    f"\n[Directly replying to message #{reply_context.get('message_id')} "
                    f"from {reply_context.get('author_name')}: \"{reply_context['text']}\"]\n"
                )

        user_prompt = (
            f"Asking Member: {asker_name}{asker_handle} [user_id={asker_id} | Level {asker_lvl} ({asker_tag}) | {asker_cxp:,} CXP{asker_loc}]"
            f"{attached_note}{reply_block}\n"
            f"Question / Prompt: {clean_q}"
        )

        try:
            raw_answer = await run_agentic_interaction(
                user_prompt,
                system_instruction=system_instruction,
                tools=active_tools,
                tool_executor=_execute_tool,
                input_images=attached_images,
                input_files=attached_files,
                citations_out=web_citations,
                thinking_level=ASK_THINKING_LEVEL,
                max_output_tokens=ASK_MAX_OUTPUT_TOKENS,
                max_tool_rounds=5,
                model=GEMINI_CHAT_MODEL,
                store=True,
            )
        except Exception as err:
            if generated_image["bytes"]:
                logger.warning(
                    "Caption generation failed after image tool succeeded (%s); sending generated image without caption.",
                    err,
                )
                raw_answer = ""
            else:
                raise

        cleaned_html = sanitize_telegram_html(raw_answer)
        if not cleaned_html and not generated_image["bytes"]:
            cleaned_html = html.escape(
                "I drew a blank on that one — try asking me again in a sec!"
            )

        if web_citations and not generated_image["bytes"]:
            citation_links: list[str] = []
            seen_labels: set[str] = set()
            for cit in web_citations:
                c_url = (cit.get("url") or "").strip()
                if not c_url or c_url in cleaned_html or html.escape(c_url, quote=True) in cleaned_html:
                    continue
                c_title = (cit.get("title") or c_url).strip()
                if len(c_title) > 42:
                    c_title = c_title[:39].rstrip() + "..."
                norm_label = c_title.lower()
                if norm_label in seen_labels:
                    continue
                seen_labels.add(norm_label)
                safe_href = html.escape(c_url, quote=True)
                safe_label = html.escape(c_title)
                citation_links.append(f'<a href="{safe_href}">{safe_label}</a>')
                if len(citation_links) >= 4:
                    break
            if citation_links:
                footer_html = "\n\n🌐 <b>Sources:</b> " + " • ".join(citation_links)
                visible_len = len(
                    html.unescape(re.sub(r"<[^>]+>", "", f"{cleaned_html}{footer_html}"))
                )
                if visible_len <= 3950:
                    cleaned_html = f"{cleaned_html}{footer_html}"

        return {
            "text": cleaned_html,
            "image_bytes": generated_image["bytes"],
            "image_mime": generated_image["mime"],
        }


memory_engine = MemoryEngine()
