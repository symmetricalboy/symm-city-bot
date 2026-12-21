"""
AI Knowledge Library and Bluesky Post History Search for symm.city Bot.
Integrates symmetricalboy's full Bluesky post archive with BM25 search and core community knowledge.
"""

import json
import logging
import math
import os
import re
from pathlib import Path

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Core Knowledge Profile (Drift-Proof Dynamic Image Studio Bullet)
# ---------------------------------------------------------------------------
_AI_FEATURE_BULLET_WITH_IMAGES = (
    "- **AI Assistant & Image Studio (/ask, /?, /ai, /chat, /symm, /bot — mention @symmcitybot or reply directly to the bot)**: "
    "Powered by `gemini-helium` (Gemini Helium, medium thinking) + `gemini-3.5-flash-lite` (fast URL-explorer subagents) + "
    "`gemini-nano-banana-3` (Nano Banana 3) + `gemini-embedding-2` with live Google Search web grounding, direct URL webpage reading "
    "(`url_context`) plus chained multi-hop URL-explorer subagents (`explore_web_links` — follows nested sub-URLs, docs pages, and "
    "GitHub repo trees/commits/diffs/files automatically), local & multimodal reading of files sent in chat (`.txt`, `.json`, `.csv`, "
    "`.md`, code, `.zip`, `.pdf`, Word/Excel/PowerPoint, `.svg`, and audio), a 40-message floating group chat context window, full chat "
    "archive search, continuous long-term member & community memories, image understanding, and search-grounded static image generation "
    "& conversational image editing (note: video creation is not supported)."
)

_AI_FEATURE_BULLET_TEXT_ONLY = (
    "- **AI Assistant & Community Memory (/ask, /?, /ai, /chat, /symm, /bot — mention @symmcitybot or reply directly to the bot)**: "
    "Powered by `gemini-helium` (Gemini Helium, medium thinking) + `gemini-3.5-flash-lite` (fast URL-explorer subagents) + "
    "`gemini-embedding-2` with live Google Search web grounding, direct URL webpage reading (`url_context`) plus chained multi-hop "
    "URL-explorer subagents (`explore_web_links`), local & multimodal reading of files sent in chat (`.txt`, `.json`, `.csv`, `.md`, "
    "code, `.zip`, `.pdf`, Word/Excel/PowerPoint, `.svg`, and audio), a 40-message floating group chat context window, full chat archive "
    "search, continuous long-term member & community memories, and image understanding (note: image, GIF, and video creation are "
    "currently disabled by the bot owner)."
)

SYMM_CITY_KNOWLEDGE = f"""
**About symm & symm.city:**
- **Creator / Host**: symm (also known as symmetricalboy or Dylan).
- **Official Website**: https://symmetricalboy.com/
- **Community Chat**: symm.city (points to https://symm.city on Telegram).
- **Bluesky Profile**: @symmetricalboy.com
- **YouTube / Music**: symmetricalboy on YouTube, Spotify, and other streaming platforms. Produces electronic, ambient, chiptune, synth, and cyberpunk music, as well as original soundtracks.
- **Game Development (Symmetris)**:
  - Developer of **Symmetris**, a fast-paced multiplayer block-stacking / Tetris-style arcade game.
  - Built for Android (phone, tablet, Play Games for Windows, Chromebook, Android TV) with custom Bluetooth controller mapping (e.g. Taiko drums, DDR mats, gamepads).
  - Features real-time multiplayer versus modes, ranking systems, leaderboards, stats, sound effects & original music, offline AI bots, and Wi-Fi Direct local multiplayer.
- **Tech, AI & Software Interests**:
  - Passionate developer experimenting with AI (Gemini, Claude, Antigravity, local models, Live API, wearable companions like Wristy).
  - Creates tools for Bluesky (Lexicons, Alty alt-text bot, Ask Everything, FlappySky, Give a Thing, AT Protocol tools), Wear OS apps & watchfaces, Telegram bots, and web applications (Comail, symmetricalboy.com).
  - Enjoys creative coding, robotics/automation, Android ecosystem, and UI/UX design.

**symm.city Community Rules:**
1. Be kind.
2. Assume good intent.
3. Be symmetrical.
4. Be patient.
5. Be *very* symmetrical.

**symm.city Bot Features:**
{_AI_FEATURE_BULLET_WITH_IMAGES}
- **CXP System (Community XP)**: Earn 50 CXP per chat message (1 min cooldown). Positive emoji reactions give +50 CXP; negative emoji reactions give -50 CXP. Higher-level members have higher reaction multipliers!
- **Level Titles**: Budding Symmetry (1-4), Bilateral Balance (5-9), Rotational Harmony (10-19), Crystalline Order (20-29), Exquisitely Symmetrical (30-39), Supersymmetric (40-49), Very Symmetrical (50-59), Pure Symmetry (60+).
- **CXP Commands & Shorthand Aliases**: `/level` (`/lvl`, `/xp`, `/cxp`, `/stats`, `/rank`, `/bal`, `/me`), `/give <amount|all> [@user]` (`/gift`, `/donate`, `/send` — transfer CXP from your own balance to another player), `/history` (`/h`, `/hist`, `/chart`, `/charts`, `/graph`, `/ledger`, `/pnl` — tracks messages, reactions, Symm Slots, Symm Triad, CXP Clicker, stealing, trivia, Curio Gift Shop, achievements, player gives/gifts, and admin gives), `/leaderboard` (`/lb`, `/top`, `/ranks`, `/leaders`), `/contest` (`/event`, `/tourney`), `/triad` (`/cards`, `/duel`, `/tt` — opens the Symm Triad Best-of-3 3×3 tactical card game featuring 256 collectible symm.city cards across Season 1 & Season 2 Bluesky Chronicles, mandatory 5-card selection every match, 12 selectable Rule Modifiers, a 6-Chapter / 24-battle Story Campaign awarding bonus cards, purchasable Board Skins & Deck Color cosmetics, CXP card packs, Prismatic Foil fusion, permanent winner-steals-1-card PvP stakes, and boosted 2,650–5,400 CXP PvP win rewards + 950 CXP runner-up rewards), `/slots` (`/gamble`, `/g`, `/bet`, `/slot`, `/spin` — opens the Symm Slots Mini App arcade casino featuring 3 identical-EV ~102% max-level volatility cabinets [Steady, Arcade, and Pure Symmetry Degen 65×–650× nukes] at a locked 250 CXP/spin with 1×–10× Multi-Spin, a visible 0–100% Dry-Streak Pity Bar guaranteeing Vault Raids / Fever Spins / Stacked Prism Wilds, near-miss sticky Reel-3 respins, 8–12 spin Fever Overdrive mode-shift rounds stepping 2×→3×→5×→10×, voluntary Double-or-Dust CSPRNG prism flips, a live 1.5%-skimmed Progressive Community Jackpot Pot, 15-minute group-wide Hot Hours triggered on Mega Vault cracks, ultra-rare reel-only Cabinet Skins / Glitch-Foil Symm Triad cards / Prismatic Curio variants, a cheeky 10% Smug Confetti 1-CXP jackpot tax to symm, and 5 upgrade tracks), `/clicker` (`/click`, `/button` — opens the CXP Clicker Big Dumb Button Mini App), `/steal [@user]` (`/s`, `/rob`, `/yoink`, `/heist`, `/mug` — free random heist or 50-CXP Targeted Heist against a specific member/reply, backed by the Mini App Stealing & Defenses menu with permanent Max Steal 100→200, Floor 25→50, and Cooldown 60m→30m upgrades, Single-Use Aegis Shields, Timed 50% Dampener Shields, and Uno-Reverse Vault Traps), `/question` (`/trivia`, `/quiz`, `/q`) & `/answer <guess>` (`/ans`, `/guess`, `/solve`, `/a`), `/cancel` (`/abort`). Admin CXP minting/deducting: `/admingive` (`/admingift`, `/admindonate`, `/adminsend`).
- **Mini App Social Hub, Curio Gift Shop, Achievements & Profiles**:
  - **Curio Gift Shop**: 64 distinct collectible Curios across 6 price tiers (75 CXP Pocket Trinkets up to 250,000 CXP Mythic Wonders), each available in 8 Color Variants (512 variants total) to collect or gift/re-gift to any member with a personal note.
  - **Achievements Hub**: 109 achievements across 10 categories (CXP/Levels, Chat/Reactions, Symm Triad, Symm Slots, CXP Clicker, Steal & Traps, Trivia, Gifts & Curios, AI & Image Studio, and Bot Commands) that award bonus CXP and announce unlocks in chat.
  - **Member Profiles, AI Memory Library & All-Games Leaderboards**: View any member's level, rank, bio, unlocked achievements, Curio Cabinet (with gifter notes), cross-game stats, recent activity, dedicated leaderboards for every game, 12 purchasable cyberpunk app themes, and the searchable **AI Memory Library** exploring the chatbot's long-term memories & citizen dossiers.
- **Translation Commands**: Powered by `gemini-3.5-flash-lite` with translation caching. Quick translation with `/en`, `/es`, `/fr`, `/de`, `/it`, `/nl`, `/pt`, `/ru`, `/uk` (`/ua`), `/el` (`/gr`), `/sk`, `/tr`, `/fa` (`/farsi`), `/id`, `/hi`, `/da` (`/dr`), `/ja` (`/jp`), `/ar`, or `/translate` (`/tl`) for an interactive menu.
- **Time Zone & Utility Commands**: `/settime <location>` (`/settz`, `/timezone`, `/setloc`), `/time [location | @username]` (`/tz`, `/clock`, `/now`), `/help` (`/info`, `/about`), `/commands` (`/cmds`, `/cmd`, `/aliases`), `/rules` (`/rule`, `/guidelines`), `/ping` (`/status`, `/latency`, `/pong`), `/setchannel` (`/linkchannel`).
- **Moderation & Alerts**: Mention `@admin` in the group to ping all administrators. Moderation & admin tools include `/mute`, `/unmute`, `/kick`, `/ban`, and `/refreshmemory` (on-demand full memory compiler & exhaustive citizen dossier rebuild).
- **Channel Post Drafting**: Authorized channel admins can use `/draft` in DM to format and preview posts with custom URL buttons.
"""


# ---------------------------------------------------------------------------
# In-Memory Bluesky Post History BM25 Search Engine
# ---------------------------------------------------------------------------
class BlueskyPostArchive:
    """In-memory search engine using BM25 ranking over symmetricalboy's Bluesky export."""

    def __init__(self):
        self.posts = []
        self.doc_lengths = []
        self.avg_doc_len = 0
        self.doc_count = 0
        self.inverted_index = {}  # term -> list of (doc_index, term_freq)
        self.idf = {}  # term -> idf score
        self.is_loaded = False
        self._load_posts()

    def _tokenize(self, text: str) -> list[str]:
        if not text:
            return []
        return re.findall(r"\w+", text.lower())

    def _find_json_path(self) -> Path | None:
        """Locate Bluesky posts JSON export via BLUESKY_POSTS_JSON or auto-discovery in repo root / backend."""
        custom_path = os.getenv("BLUESKY_POSTS_JSON")
        if custom_path and Path(custom_path).exists():
            return Path(custom_path)

        here = Path(__file__).resolve().parent
        repo_root = here.parent
        for search_dir in (repo_root, here):
            matches = sorted(
                search_dir.glob("symmetricalboy.com_posts_*.json"),
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            if matches:
                return matches[0]
        return None

    def _load_posts(self):
        json_path = self._find_json_path()
        if not json_path:
            return

        try:
            with open(json_path, "r", encoding="utf-8") as f:
                raw_posts = json.load(f)

            self.posts = []
            for item in raw_posts:
                text = item.get("text", "")
                alt_texts = [
                    img.get("alt_text", "")
                    for img in item.get("images", [])
                    if img.get("alt_text")
                ]
                full_text = text
                if alt_texts:
                    full_text += " [Image Alt: " + " | ".join(alt_texts) + "]"

                self.posts.append(
                    {
                        "created_at": item.get("created_at", ""),
                        "text": text,
                        "full_text": full_text,
                    }
                )

            self.doc_count = len(self.posts)
            if self.doc_count == 0:
                return

            total_len = 0
            doc_term_freqs = []
            doc_freq = {}

            for _doc_idx, p in enumerate(self.posts):
                tokens = self._tokenize(p["full_text"])
                doc_len = len(tokens)
                self.doc_lengths.append(doc_len)
                total_len += doc_len

                tf_map = {}
                for t in tokens:
                    tf_map[t] = tf_map.get(t, 0) + 1
                doc_term_freqs.append(tf_map)

                for t in tf_map.keys():
                    doc_freq[t] = doc_freq.get(t, 0) + 1

            self.avg_doc_len = total_len / self.doc_count if self.doc_count else 1

            for term, df in doc_freq.items():
                self.idf[term] = math.log(1 + (self.doc_count - df + 0.5) / (df + 0.5))

            for doc_idx, tf_map in enumerate(doc_term_freqs):
                for term, tf in tf_map.items():
                    if term not in self.inverted_index:
                        self.inverted_index[term] = []
                    self.inverted_index[term].append((doc_idx, tf))

            self.is_loaded = True
            logger.info("Successfully loaded and indexed %d Bluesky posts.", self.doc_count)

        except Exception as e:
            logger.error("Failed to load Bluesky posts archive: %s", e)

    def search(self, query: str, top_k: int = 15) -> list[dict]:
        """Search the post history using BM25 scoring."""
        if not self.is_loaded or not query:
            return []

        q_tokens = self._tokenize(query)
        if not q_tokens:
            return []

        k1 = 1.5
        b = 0.75
        scores = {}
        clean_query = query.strip().lower()

        for term in q_tokens:
            if term not in self.inverted_index:
                continue
            term_idf = self.idf.get(term, 0)
            postings = self.inverted_index[term]

            for doc_idx, tf in postings:
                doc_len = self.doc_lengths[doc_idx]
                numerator = tf * (k1 + 1)
                denominator = tf + k1 * (1 - b + b * (doc_len / self.avg_doc_len))
                score = term_idf * (numerator / denominator)
                scores[doc_idx] = scores.get(doc_idx, 0.0) + score

        if len(q_tokens) > 1:
            for doc_idx in list(scores.keys()):
                if clean_query in self.posts[doc_idx]["text"].lower():
                    scores[doc_idx] += 8.0

        if not scores:
            return []

        sorted_indices = sorted(scores.items(), key=lambda x: x[1], reverse=True)[:top_k]

        results = []
        for doc_idx, score in sorted_indices:
            p = self.posts[doc_idx]
            results.append(
                {
                    "created_at": p["created_at"],
                    "text": p["text"],
                    "score": round(score, 2),
                }
            )
        return results

    def get_recent(self, limit: int = 10) -> list[dict]:
        """Get the most recent posts."""
        if not self.is_loaded:
            return []
        return [
            {"created_at": p["created_at"], "text": p["text"]}
            for p in self.posts[:limit]
        ]


archive = BlueskyPostArchive()

_BM25_STOP_WORDS = {
    "a", "about", "above", "after", "again", "against", "all", "also", "am",
    "an", "and", "any", "anyone", "anything", "are", "as", "at", "be", "because",
    "been", "before", "being", "below", "between", "both", "but", "by", "can",
    "cant", "could", "day", "did", "do", "does", "doing", "dont", "down",
    "during", "each", "even", "everyone", "feel", "feeling", "few", "for",
    "from", "further", "get", "getting", "go", "going", "good", "got", "great",
    "guys", "had", "haha", "has", "have", "having", "he", "hello", "her", "here",
    "hers", "herself", "hey", "hi", "him", "himself", "his", "how", "i", "if",
    "im", "in", "into", "is", "it", "its", "itself", "ive", "just", "know",
    "let", "like", "lmao", "lol", "look", "looking", "made", "make", "making",
    "many", "me", "mean", "more", "most", "much", "my", "myself", "need", "no",
    "nor", "not", "now", "of", "off", "ok", "okay", "on", "once", "only", "or",
    "other", "our", "ours", "ourselves", "out", "over", "own", "people",
    "please", "really", "right", "said", "same", "say", "see", "she", "should",
    "so", "some", "someone", "something", "still", "such", "sup", "sure",
    "take", "talk", "talking", "tell", "than", "thank", "thanks", "that", "the",
    "their", "theirs", "them", "themselves", "then", "there", "these", "they",
    "thing", "things", "think", "thinking", "this", "those", "through", "time",
    "to", "today", "too", "under", "until", "up", "us", "very", "want", "was",
    "way", "we", "well", "were", "what", "whats", "when", "where", "which",
    "while", "who", "whom", "why", "will", "with", "wont", "would", "yall",
    "yeah", "yes", "yo", "you", "your", "yours", "yourself", "yourselves",
}

_BLUESKY_RECENT_TRIGGERS_RE = re.compile(
    r"\b(symm|symmetricalboy|dylan|bluesky|bsky|skeet|skeets|posted|posts|atproto)\b",
    flags=re.IGNORECASE,
)


def get_static_symm_knowledge(*, image_gen_enabled: bool = True) -> str:
    """Return the static `SYMM_CITY_KNOWLEDGE` block (ideal for top-of-prompt implicit caching)."""
    knowledge = SYMM_CITY_KNOWLEDGE
    if not image_gen_enabled:
        knowledge = knowledge.replace(
            _AI_FEATURE_BULLET_WITH_IMAGES,
            _AI_FEATURE_BULLET_TEXT_ONLY,
        )
    return knowledge.strip()


def get_bluesky_posts_context(
    question: str, *, top_k: int = 6, min_score: float = 4.0
) -> str:
    """
    Retrieve high-signal matching Bluesky posts via local pure-Python BM25 search,
    stripping stop-word noise so unrelated casual chat turns aren't bloated with 15 posts.
    """
    raw_tokens = re.findall(r"\w+", (question or "").lower())
    meaningful_tokens = [
        t for t in raw_tokens if len(t) >= 2 and t not in _BM25_STOP_WORDS
    ]
    filtered_query = " ".join(meaningful_tokens)
    eff_min_score = (
        max(min_score, 5.5) if len(meaningful_tokens) == 1 else min_score
    )
    results = (
        [
            r
            for r in archive.search(filtered_query, top_k=top_k)
            if float(r.get("score") or 0.0) >= eff_min_score
        ]
        if filtered_query
        else []
    )

    if results:
        formatted_posts = []
        for r in results:
            date_str = r["created_at"][:10] if r.get("created_at") else "Recent"
            formatted_posts.append(f"- [{date_str}] {r['text']}")
        return (
            "### Relevant Posts & Statements by symm (@symmetricalboy.com):\n"
            + "\n".join(formatted_posts)
        )

    if _BLUESKY_RECENT_TRIGGERS_RE.search(question or ""):
        recent = archive.get_recent(limit=3)
        if recent:
            formatted_posts = [
                f"- [{r['created_at'][:10]}] {r['text']}" for r in recent
            ]
            return (
                "### Recent Posts by symm (@symmetricalboy.com):\n"
                + "\n".join(formatted_posts)
            )
    return ""


def get_relevant_context(question: str, *, image_gen_enabled: bool = True) -> str:
    """Retrieve grounded context combining core knowledge and matching Bluesky posts."""
    knowledge = get_static_symm_knowledge(image_gen_enabled=image_gen_enabled)
    posts_section = get_bluesky_posts_context(question, top_k=6)
    if posts_section:
        return f"{knowledge}\n\n{posts_section}".strip()
    return knowledge
