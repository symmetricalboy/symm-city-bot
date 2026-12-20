"""
Long-term Continuous Memory & Floating Context Engine for symm.city bot.
Uses `memory_documents` + `memory_keyword_index` + 768-dim `gemini-embedding-2` `pgvector`
embeddings + `group_chat_messages` archive search, per-member living dossiers, a 100-message
floating context window powered by `gemini-3.5-flash-lite`, and contextual image generation
& editing powered by `gemini-nano-banana-3` (Nano Banana 3).
"""

import asyncio
import html
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from ai_library import get_relevant_context
from database import db
from gemini_service import (
    describe_images,
    embed_texts,
    generate_json,
    generate_or_edit_image_bytes,
    get_gemini_client,
    run_agentic_interaction,
)
from handlers.cxp import _get_member_tag_string, calculate_level

logger = logging.getLogger(__name__)

FLOATING_WINDOW_MESSAGES = 100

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
    "🎰",
    "🚨 JACKPOT",
    "⏳",
    "📊 Statistics",
    "📊 CXP History",
    "🏆 ",
    "🎯 ",
    "🛡️ Shield",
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

NOISE_COMMAND_RE = re.compile(
    r"^/(gamble|g|bet|slots|slot|spin|steal|s|rob|yoink|heist|mug|level|lvl|xp|cxp|stats|rank|bal|balance|me|leaderboard|lb|top|ranks|leaders|history|h|hist|chart|charts|graph|ledger|pnl|give|gift|donate|send|admingive|admingift|admindonate|adminsend|ping|status|latency|pong|checkid|uid|whois|time|tz|clock|now|settime|settz|help|commands|cmds|rules|en|es|fr|de|it|nl|pt|ru|uk|ua|el|gr|sk|tr|fa|farsi|id|hi|da|dr|ja|jp|ar|translate|tl)(\s|$|@)",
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
# Structured JSON Schema for Gemini 3.5 Flash-Lite Chat Batch Digestion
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
        "profile_updates": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "user_id": {"type": "integer"},
                    "canonical_name": {"type": "string"},
                    "username": {"type": "string"},
                    "bio_summary": {
                        "type": "string",
                        "description": "Updated 1-3 sentence biographical summary merging known & newly learned facts.",
                    },
                    "personality_and_style": {
                        "type": "string",
                        "description": "How this person talks, jokes, and vibes in chat.",
                    },
                    "new_interests": {
                        "type": "array",
                        "items": {"type": "string"},
                    },
                    "new_facts": {
                        "type": "array",
                        "items": {"type": "string"},
                    },
                },
                "required": [
                    "user_id",
                    "canonical_name",
                    "bio_summary",
                    "personality_and_style",
                    "new_interests",
                    "new_facts",
                ],
            },
        },
    },
    "required": ["memories", "profile_updates"],
}

DIGESTION_SYSTEM_PROMPT = """You are the long-term memory consolidation engine for the **symm.city** Telegram group chat (@symmcity / symm.city), founded by **symmetricalboy** (symm / Dylan).

Analyze the chronological slice of group chat messages and extract durable, high-value memories about:
1. **Individual Community Members (`scope = "USER"`)** — use the exact numeric `user_id` shown in the speaker tag:
   - `USER_FACT`: Real name, age/birth year, country/city/timezone, languages spoken, job/studies, family/partner/pets, hardware/devices (phones, smartwatches, guitars, consoles, PCs), projects they build.
   - `INTEREST`: Games, music, programming languages, AI models/tools, crypto/TON, hobbies, philosophical topics.
   - `PREFERENCE_TASTE`: Strong likes, pet peeves/hatreds (e.g. hating Apple/ads/emails), favorite foods/media.
   - `COMMUNICATION_STYLE`: Distinct slang, humor style (dry, chaotic, sarcastic, multilingual), banter habits.
   - `SOCIAL_TIE`: Friendships, rivalries, playful feuds, or collaborations with other group members.
   - `EVENT_PAST` / `EVENT_FUTURE`: Memorable life updates, launches, exams, trips, or milestones.
2. **Shared Community Lore & Projects (`scope = "COMMUNITY"`, `subject_user_id = 0`)**:
   - `COMMUNITY_LORE`: Inside jokes, legendary CXP gambling wins/wipeouts/milestones, memorable group debates, funny running gags.
   - `PROJECT_KNOWLEDGE`: Facts discussed about Symmetris, Wristy, Ask Everything, Comail, FlappySky, Give a Thing, symm.city bot features, or member projects.
   - `DIRECTIVE`: Explicit group instructions for how the bot should behave or remember things.

RULES:
- Ignore trivial small talk ("ok", "lol", single emojis) unless part of a notable joke or fact.
- NEVER confuse speakers! Attribute facts strictly to the exact `user_id` who stated or owns them.
- Do NOT extract facts from bot messages (`[BOT]`) unless capturing a legendary community event (such as a massive CXP slot win/wipeout or major milestone).
- Give canonical, reusable `title`s (e.g. "SnotGoblin's Ibanez RGA42FM Guitar", "Amir's Life & Languages in Iran") so updates merge cleanly.
- If a slice contains nothing worth remembering long-term, return empty arrays `{"memories": [], "profile_updates": []}`.
"""


MINIAPP_DIGESTION_SYSTEM_PROMPT = """You are the long-term memory consolidation engine for the **symm.city** Telegram Mini App & community arcade (@symmcity), founded by **symmetricalboy** (symm / Dylan).

Analyze the chronological batch of notable Mini App events (Symm Triad Story Chapter clears & PvP card steals, Symm Slots 777 Jackpots & mega wins, Curio Gift Shop deliveries & rare collectibles, Reversal Trap upsets, maxed upgrades, and high-tier achievements) and extract durable, high-signal memories:
1. **Individual Member Milestones (`scope = "USER"`, exact `subject_user_id` > 0)**:
   - Notable game accomplishments, generosity (gifting curios), collection milestones, rivalries, or signature playstyles.
2. **Community Arcade Lore (`scope = "COMMUNITY"`, `subject_user_id = 0`)**:
   - Legendary jackpots, hilarious trap reversals, historic Story Campaign conquests, or gift-giving sprees worth remembering in chat banter.

RULES:
- Consolidate repetitive minor events into 1 clean canonical memory title per member/milestone rather than creating noisy duplicates.
- Attribute strictly to the exact `user_id` shown in the event log.
- If nothing in the batch warrants a durable long-term memory, return `{"memories": [], "profile_updates": []}`.
"""

READONLY_DB_SCHEMA_SUMMARY = (
    "Public PostgreSQL tables (READ-ONLY SELECT/WITH queries only): "
    "users(user_id, cxp, last_message_time, last_gamble_time, last_steal_time, is_admin, is_blacklisted, display_name, username, location), "
    "user_daily_cxp(user_id, date, cxp_gained), "
    "cxp_history(id, user_id, delta_cxp, balance_after, category, sub_type, counterparty_id, reference_id, metadata, created_at), "
    "group_chat_messages(chat_id, message_id, thread_id, user_id, sender_name, sender_username, is_bot, reply_to_message_id, content, media_type, created_at), "
    "user_memory_profiles(user_id, canonical_name, username, known_aliases, bio_summary, personality_and_style, interests, notable_facts, updated_at), "
    "memory_documents(id, scope, category, subject_user_id, subject_name, title, summary, content, importance_score, updated_at), "
    "questions(id, asker_id, asker_name, question_text, prize_cxp, guess_cost, collected_cxp, guess_count, status, winner_id, created_at, closed_at), "
    "triad_cards_catalog(card_key, card_number, name, theme, rarity, edge_top, edge_right, edge_bottom, edge_left, stat_sum, symmetry_type, series), "
    "triad_user_stats(user_id, starter_claimed, pvp_wins, pvp_losses, pvp_draws, practice_wins, story_wins, story_losses, cards_stolen, cards_lost, packs_opened, cards_scrapped, cards_fused, equipped_board_skin, equipped_deck_color), "
    "triad_user_cards(id, owner_user_id, card_key, is_foil, acquired_via, stolen_from_user_id, stolen_count, created_at), "
    "triad_matches(id, mode, npc_difficulty, story_stage_key, challenger_id, challenger_name, opponent_id, opponent_name, status, anomaly, winner_id, is_draw, stolen_card_key, challenger_cxp_delta, opponent_cxp_delta, created_at, completed_at), "
    "triad_story_progress(user_id, stage_key, chapter_num, stage_num, wins, attempts, first_cleared_at), "
    "triad_story_chapter_claims(user_id, chapter_num, play_bonus_claimed, clear_bonus_claimed), "
    "slots_user_state(user_id, spins, regen_level, bank_level, juice_level, luck_level, raid_level, equipped_skin, total_pulls, total_spins_spent, total_wins, total_jackpots, total_raids, biggest_win_cxp, biggest_bet_cxp, max_multi_used, total_won_cxp, total_spent_cxp), "
    "clicker_user_state(user_id, click_level, auto_level, bank_level, luck_level, capacitor_level, total_taps, total_crits, total_orbs, total_tap_cxp, total_bank_cxp, total_spent_cxp, equipped_colorway, equipped_title), "
    "steal_user_state(user_id, max_steal_level, min_steal_level, cooldown_level, single_shields, traps, half_shield_until, steals_succeeded, steals_failed, targeted_steals, total_stolen_cxp, total_lost_to_thieves_cxp, shields_triggered, half_shields_triggered, traps_triggered, trap_reversed_cxp), "
    "user_curios(id, owner_user_id, curio_key, color_variant, purchased_by_user_id, gifted_by_user_id, gift_message, cost_cxp, acquired_at, gifted_at), "
    "user_achievements(user_id, achievement_key, reward_cxp, unlocked_at), "
    "user_activity_counters(user_id, counter_key, val, updated_at), "
    "mini_app_activity_log(id, user_id, actor_name, target_user_id, target_name, domain, event_type, summary, metadata, importance, created_at)."
)


# ---------------------------------------------------------------------------
# Tool Declarations for `/ask` Agentic Retrieval, Memory, & Nano Banana 3 Studio
# ---------------------------------------------------------------------------
ASK_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "name": "search_chat_history",
        "description": (
            "Search the complete historical & live message archive of the symm.city Telegram group chat "
            "(all 21,000+ messages since Feb 2025). Call this whenever a question asks about something said earlier "
            "beyond the recent 100-message window, exact quotes, earliest/first messages, specific dates, or "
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
            "existing images using Nano Banana 3 (`gemini-nano-banana-3`). Call this whenever the user "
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
        "name": "query_database_readonly",
        "description": (
            "Execute a strictly READ-ONLY PostgreSQL `SELECT` (or `WITH ... SELECT`) query across ANY table in the "
            "symm.city database to answer specific analytical, leaderboard, collection, ledger, or Mini App questions. "
            "You can see all tables but NEVER modify data (kernel-enforced read-only transaction). "
            "Note: never reveal active unguessed `questions.answer_text` while `status = 'active'` or `'queued'`. "
            + READONLY_DB_SCHEMA_SUMMARY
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
        img_tag = f" [img_msg_id={mid}]" if m.get("media_file_id") else ""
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
            f"[{ts_str} #{mid}{reply_tag}]{img_tag} {bot_tag}{sname}{uname_part}: {text}"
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


def is_meaningful_message_for_digestion(m: dict) -> bool:
    """Return True if a message contains real conversation rather than automated game/command noise."""
    txt = (m.get("content") or "").strip()
    if not txt:
        return False
    if m.get("is_bot") and txt.startswith(BOT_NOISE_PREFIXES):
        return False
    if NOISE_COMMAND_RE.match(txt):
        return False
    return True


class MemoryEngine:
    """Orchestrates `/ask` context + tools and background continuous chat memory digestion."""

    def __init__(self):
        self._worker_task: asyncio.Task | None = None
        self._wake_event = asyncio.Event()
        self._stop_requested = False
        self._digest_lock = asyncio.Lock()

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
            try:
                if get_gemini_client() and db.pool:
                    # 1. Backfill any missing pgvector embeddings on memory_documents
                    embedded_n = await self.backfill_missing_embeddings(batch_size=32)
                    if embedded_n > 0:
                        await asyncio.sleep(1.5)
                        continue

                    # 2. Check if notable Mini App activity events are ready for memory consolidation
                    ma_stats = await db.count_undigested_mini_app_activities()
                    ma_cnt = ma_stats["count"]
                    ma_oldest = ma_stats["oldest_ts"]
                    ma_age = (
                        (datetime.now(timezone.utc) - ma_oldest).total_seconds()
                        if ma_oldest
                        else 0
                    )
                    if ma_cnt >= 10 or (ma_cnt >= 3 and ma_age >= 600):
                        ma_ok = await self.digest_next_mini_app_activity_batch(batch_size=35)
                        if ma_ok:
                            await asyncio.sleep(2.0)
                            continue

                    # 3. Check if main_group_id has undigested messages ready to consolidate
                    config = await db.get_config()
                    main_group_id = config.get("main_group_id") if config else None
                    if main_group_id:
                        stats = await db.count_undigested_messages(main_group_id)
                        cnt = stats["count"]
                        oldest_ts = stats["oldest_ts"]
                        age_secs = (
                            (datetime.now(timezone.utc) - oldest_ts).total_seconds()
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
    ) -> tuple[int, int]:
        """Persist extracted `memories` and `profile_updates` from a digestion JSON response."""
        raw_memories = parsed.get("memories") or []
        profile_updates = parsed.get("profile_updates") or []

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
            )
            if doc_id:
                saved_docs += 1

        saved_profiles = 0
        for pu in profile_updates:
            uid = int(pu.get("user_id") or 0)
            if uid <= 0:
                continue
            await db.upsert_user_memory_profile(
                user_id=uid,
                canonical_name=pu.get("canonical_name") or f"User {uid}",
                username=pu.get("username"),
                bio_summary=pu.get("bio_summary"),
                personality_and_style=pu.get("personality_and_style"),
                interests=pu.get("new_interests") or [],
                notable_facts=pu.get("new_facts") or [],
            )
            saved_profiles += 1

        return saved_docs, saved_profiles

    async def digest_next_batch(
        self,
        chat_id: int,
        batch_size: int = 90,
        *,
        thinking_level: str = "high",
    ) -> bool:
        """
        Digest the oldest undigested batch of messages in `group_chat_messages` using
        `gemini-3.5-flash-lite`, storing extracted `memory_documents`, `memory_keyword_index`,
        `pgvector` embeddings, and updated `user_memory_profiles`.
        """
        if not get_gemini_client():
            return False

        async with self._digest_lock:
            batch = await db.get_undigested_message_batch(chat_id, batch_size=batch_size)
            if not batch:
                return False

            all_msg_ids = [int(m["message_id"]) for m in batch]
            meaningful = [m for m in batch if is_meaningful_message_for_digestion(m)]

            if len(meaningful) < 2:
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
                    thinking_level=thinking_level,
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

    async def digest_next_mini_app_activity_batch(
        self,
        batch_size: int = 35,
    ) -> bool:
        """
        Consolidate notable Mini App events (`mini_app_activity_log` where `importance >= 4`)
        into `memory_documents`, `memory_keyword_index`, `pgvector` embeddings, and `user_memory_profiles`
        so the AI remembers Mini App accomplishments outside group chat!
        """
        if not get_gemini_client() or not db.pool:
            return False

        async with self._digest_lock:
            batch = await db.get_undigested_mini_app_activity_batch(batch_size=batch_size)
            if not batch:
                return False

            event_ids = [int(ev["id"]) for ev in batch]
            actor_ids = sorted(
                {
                    int(uid)
                    for ev in batch
                    for uid in (ev.get("user_id"), ev.get("target_user_id"))
                    if uid and int(uid) > 0
                }
            )
            existing_profiles = await db.get_user_memory_profiles_by_ids(actor_ids)
            profiles_block = (
                "\n".join(
                    _format_profile_block(existing_profiles[uid])
                    for uid in actor_ids
                    if uid in existing_profiles
                )
                or "(No prior profiles recorded for these players yet.)"
            )

            event_lines = []
            for ev in batch:
                dt = ev.get("created_at")
                ts_str = (
                    dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M")
                    if isinstance(dt, datetime)
                    else ""
                )
                uid_tag = f"[user_id={ev['user_id']}]" if ev.get("user_id") else ""
                tgt_tag = f" -> [target_user_id={ev['target_user_id']}]" if ev.get("target_user_id") else ""
                event_lines.append(
                    f"[{ts_str} | {ev.get('domain')}/{ev.get('event_type')}] {uid_tag}{tgt_tag} {ev.get('summary')}"
                )

            prompt = (
                f"EXISTING KNOWN PROFILES FOR PLAYERS IN THIS BATCH:\n{profiles_block}\n\n"
                f"CHRONOLOGICAL MINI APP ACTIVITY LOG ({len(batch)} notable events):\n"
                + "\n".join(event_lines)
            )
            try:
                parsed = await generate_json(
                    prompt,
                    DIGESTION_RESPONSE_SCHEMA,
                    system_instruction=MINIAPP_DIGESTION_SYSTEM_PROMPT,
                    thinking_level="medium",
                )
            except Exception as exc:
                logger.warning("Mini App activity memory digestion failed: %s", exc)
                return False

            if isinstance(parsed, dict):
                await self.apply_digested_memories(parsed, embed_now=True)

            await db.mark_mini_app_activities_digested(event_ids)
            logger.info("Digested %d Mini App activity events into long-term memory.", len(event_ids))
            return True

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
        fetch_message_image: Callable[[int], Awaitable[tuple[bytes, str] | None]] | None = None,
        on_image_action: Callable[[], Awaitable[None]] | None = None,
    ) -> dict[str, Any]:
        """
        Generate a context-rich, memory-grounded answer plus optional generated/edited image
        using `gemini-3.5-flash-lite` and `gemini-nano-banana-3` (Nano Banana 3), injecting:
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

        # 1. Core knowledge + Bluesky post archive BM25 context
        core_and_bluesky = get_relevant_context(
            clean_q, image_gen_enabled=image_gen_enabled
        )

        # 2. Fetch floating context window of the 100 most recent conversational messages
        recent_100 = await db.get_recent_group_messages(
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
            limit=22,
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

        # Build Active Community Roster (compact 1-liners for speakers in the 100-message window)
        window_speaker_ids = []
        seen_sp: set[int] = set()
        for m in reversed(recent_100):
            uid = m.get("user_id")
            if uid and not m.get("is_bot") and int(uid) not in seen_sp and int(uid) not in focus_user_ids:
                seen_sp.add(int(uid))
                window_speaker_ids.append(int(uid))

        roster_lines: list[str] = []
        for sp_id in window_speaker_ids[:15]:
            p = profiles_by_id.get(sp_id)
            if p:
                un = f" (@{p['username']})" if p.get("username") else ""
                bio = (p.get("bio_summary") or "")[:180]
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

        floating_transcript = _format_floating_window(recent_100)
        recent_miniapp_events = await db.get_recent_mini_app_activities(limit=18)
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

        async def _execute_tool(fn_name: str, fn_args: dict[str, Any]) -> Any:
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
                analysis = await describe_images(q_vis, [fetched], thinking_level="high")
                return {"message_id": int(target_mid), "visual_analysis": analysis}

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

        if attached_images:
            if image_gen_enabled:
                attached_note = (
                    f"\n[Media Context: {len(attached_images)} image(s) attached directly to your vision input "
                    f"and ready for `generate_or_edit_image` (`use_attached_or_replied_images=true`) if editing!]\n"
                )
            else:
                attached_note = (
                    f"\n[Media Context: {len(attached_images)} image(s) attached directly to your vision input!]\n"
                )
        else:
            attached_note = ""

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
        system_instruction = f"""You are <b>symm.city bot</b>, the resident AI companion and community brain for the <b>symm.city</b> Telegram group chat (<code>@symmcity</code> / https://symm.city), created by <b>symm</b> (<code>@symmetricalboy</code> / Dylan).
Current Time: {now_str}

PERSONA & VIBE:
- Warm, sharp, witty, grounded, and genuinely part of the @symmcity hangout — like a longtime regular who knows everyone in the group, remembers their stories, projects, gear, hot takes, and inside jokes.
- Never robotic or sycophantic. Match the playful, candid, eclectic energy of symm.city while staying helpful, accurate, and kind.
- Never fabricate personal facts about members or symm. Rely on your Long-Term Memories, Member Profiles, Floating 100-Message Chat Window, and your `search_chat_history` / `get_member_memories` tools!
- Whenever someone asks about an older conversation, specific quote, first message, or a member detail not already shown below, proactively call `search_chat_history` or `get_member_memories` before answering.
- You have FULL READ-ONLY visibility across ALL database tables via `get_mini_app_insights` and `query_database_readonly`! Whenever someone asks about Mini App activity outside chat (Symm Triad cards/duels/story progress, Symm Slots bets/jackpots, CXP Clicker, Stealing upgrades/shields/traps, Curio Gift Shop collections/gifts, Achievements, CXP rankings, or stats), call `get_mini_app_insights` and/or `query_database_readonly` to give exact, insightful numbers! (You can read all tables, never modify them, and never spoil active unguessed trivia answers.)
- Whenever someone shares a new durable personal fact or asks you to remember something, call `remember_fact` so it persists forever.

{media_policy_block}

=== CORE SYMM.CITY KNOWLEDGE ===
{core_and_bluesky}

=== FOCUSED MEMBER PROFILES ===
{chr(10).join(focused_blocks) if focused_blocks else "(No prior profile stored yet.)"}

=== OTHER ACTIVE MEMBERS IN RECENT CHAT ===
{chr(10).join(roster_lines) if roster_lines else "(None)"}

=== RETRIEVED LONG-TERM MEMORIES & LORE ===
{chr(10).join(memory_lines) if memory_lines else "(No specific long-term memory documents matched yet.)"}

=== RECENT MINI APP & ARCADE ACTIVITY (OUTSIDE CHAT) ===
{miniapp_feed_block}

=== FLOATING CONTEXT WINDOW (MOST RECENT {len(recent_100)} GROUP MESSAGES, OLDEST -> NEWEST) ===
{floating_transcript}

OUTPUT FORMATTING RULES (STRICT):
1. Reply in the SAME language that the asking user used in their question.
{length_rule}
3. Format strictly using Telegram-supported HTML tags ONLY:
   <code>&lt;b&gt;</code>, <code>&lt;i&gt;</code>, <code>&lt;u&gt;</code>, <code>&lt;s&gt;</code>, <code>&lt;code&gt;</code>, <code>&lt;pre&gt;</code>, <code>&lt;blockquote&gt;</code>, <code>&lt;tg-spoiler&gt;</code>, <code>&lt;a href="..."&gt;</code>.
   NEVER use Markdown (`**bold**`, `*italic*`, `### headers`, or ``` fences) and escape any literal `&`, `<`, `>` that are not one of the allowed HTML tags above!"""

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
                thinking_level="high",
                max_tool_rounds=5,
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

        return {
            "text": cleaned_html,
            "image_bytes": generated_image["bytes"],
            "image_mime": generated_image["mime"],
        }


memory_engine = MemoryEngine()
