"""
Ingest Dylan's (@symmetricalboy.com) Bluesky Post Archive into PostgreSQL Long-Term Memory:
  - `memory_documents` + `memory_keyword_index` + `768`-dim `gemini-embedding-2` `pgvector` embeddings
  - `user_memory_profiles` (`user_id = 6897577770`, `symm (Dylan)`)
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from pathlib import Path
import re
import sys

from dotenv import dotenv_values, load_dotenv

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
load_dotenv(HERE / ".env")

_active_db_url = os.getenv("DATABASE_URL") or ""
if ".railway.internal" in _active_db_url:
    _local_vals = dotenv_values(HERE / ".env")
    _fallback_db_url = (
        os.getenv("DATABASE_PUBLIC_URL") or _local_vals.get("DATABASE_URL") or ""
    )
    if _fallback_db_url and ".railway.internal" not in _fallback_db_url:
        os.environ["DATABASE_URL"] = _fallback_db_url

from ai_library import archive
from database import db
from gemini_service import generate_json, get_gemini_client
from memory_engine import (
    DIGESTION_RESPONSE_SCHEMA,
    _format_profile_block,
    memory_engine,
)

logging.basicConfig(
    format="%(asctime)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger("ingest_bluesky_memories")

SYMM_USER_ID = int(os.getenv("BOT_OWNER_ID") or 6897577770)

BLUESKY_DIGESTION_PROMPT = f"""You are the long-term memory consolidation engine for **symm.city**, indexing the complete Bluesky post history of **symm** (`@symmetricalboy.com` / Dylan, `user_id = {SYMM_USER_ID}`).

Analyze this chronological slice of symm's Bluesky posts (including image alt-texts) and extract durable, high-value, non-redundant memories:
1. **Personal Facts, Tastes, Music, Hardware, Stories & Opinions (`scope = "USER"`, `subject_user_id = {SYMM_USER_ID}`, `subject_name = "symm (Dylan)"`)**:
   - `USER_FACT`: Biographical details (Minneapolis MN life, boyfriend, family, birthday Feb 8 1991, pets, daily habits, hardware/devices like Pixel phones, Pixel Watch / Galaxy Watch, PS5, synthesizers, FL Studio history since ~2005).
   - `INTEREST` / `PREFERENCE_TASTE`: Strong opinions on AI, AT Protocol / Bluesky, game design, music production, copyright/dockets, browser extensions, UX/UI, geometry/symmetry, favorite or hated shapes/foods/tech.
   - `EVENT_PAST`: Specific launches, milestones, funny viral moments (e.g. blocklists, game jams, DistroKid royalties, Chrome Web Store reviews, PDS experiments).
2. **Projects & Creations (`scope = "COMMUNITY"`, `subject_user_id = 0`, `subject_name = "symm.city"`, `category = "PROJECT_KNOWLEDGE"`)**:
   - Concrete details about projects symm created or shared: Symmetris, Wristy, Ask Everything, Alty, Botsky / Bluesky bots, FlappySky, Give a Thing, Comail, Wear OS watchfaces, symmetricalboy music albums/tracks, Tangled/ATProto tools, etc.

RULES:
- Every post in this transcript was written by **symm (Dylan)** (`user_id = {SYMM_USER_ID}`).
- Consolidate related posts in the slice into 3 to 10 rich, specific, canonical memory documents with clear reusable `title`s (max 80 chars) rather than fragmented 1-line trivia.
- Include exact project names, dates, URLs/handles, numbers, and memorable quotes in `content`.
- Optionally emit at most 1 `profile_updates` entry for `user_id = {SYMM_USER_ID}` (`canonical_name = "symm (Dylan)"`, `username = "symmetricalboy"`) adding newly discovered `new_interests` and `new_facts`.
"""

_TRIVIAL_RE = re.compile(
    r"^(lol|lmao|lmfao|haha+|real|true|yep|yup|nope|nice|hell yeah|thank you!*|thanks!*|ty!*|omg|wtf|based|mood|same|100%|👀|😂|😭|❤️|🔥)+\s*$",
    re.IGNORECASE,
)


def load_substantive_bluesky_posts() -> list[dict]:
    json_path = archive._find_json_path()
    if not json_path or not json_path.exists():
        raise FileNotFoundError("Could not find symmetricalboy.com_posts_*.json")

    with open(json_path, "r", encoding="utf-8") as f:
        raw_posts = json.load(f)

    cleaned: list[dict] = []
    for item in raw_posts:
        txt = (item.get("text") or "").strip()
        alts = [
            (img.get("alt_text") or "").strip()
            for img in (item.get("images") or [])
            if (img.get("alt_text") or "").strip()
        ]
        if not txt and not alts:
            continue
        # Skip ultra-short trivial 1-2 word replies unless accompanied by descriptive alt text
        if not alts:
            if len(txt) < 28 or _TRIVIAL_RE.match(txt):
                continue
            # Skip bare single-URL posts with no text
            if re.fullmatch(r"https?://\S+", txt):
                continue

        line = txt.replace("\n", " ⏎ ")
        if alts:
            alt_joined = " | ".join(a.replace("\n", " ")[:240] for a in alts)
            line = f"{line} [Image Alt: {alt_joined}]".strip()

        cleaned.append(
            {
                "created_at": item.get("created_at") or "",
                "line": line[:650],
            }
        )

    cleaned.sort(key=lambda x: x["created_at"])
    return cleaned


async def main() -> None:
    if not get_gemini_client():
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    posts = load_substantive_bluesky_posts()
    logger.info("Loaded %d substantive Bluesky posts (out of %d total).", len(posts), archive.doc_count)

    await db.connect()
    try:
        async with db.pool.acquire() as conn:
            before_docs = await conn.fetchval("SELECT COUNT(*) FROM memory_documents")
            catalog_cnt = await conn.fetchval("SELECT COUNT(*) FROM triad_cards_catalog")
        logger.info(
            "Connected to PostgreSQL (existing memory_documents=%d, triad_cards_catalog=%d).",
            before_docs,
            catalog_cnt,
        )

        existing_profs = await db.get_user_memory_profiles_by_ids([SYMM_USER_ID])
        prof_block = (
            _format_profile_block(existing_profs[SYMM_USER_ID])
            if SYMM_USER_ID in existing_profs
            else "symm (Dylan) [@symmetricalboy] — Founder of symm.city, indie game dev & synth musician in Minneapolis, MN."
        )

        slice_size = 85
        slices = [posts[i : i + slice_size] for i in range(0, len(posts), slice_size)]
        logger.info("Digesting %d chronological Bluesky slices with concurrency=8...", len(slices))

        sem = asyncio.Semaphore(8)
        total_saved_docs = 0
        completed_slices = 0

        async def _process_slice(idx: int, chunk: list[dict]) -> int:
            nonlocal completed_slices, total_saved_docs
            start_dt = chunk[0]["created_at"][:10]
            end_dt = chunk[-1]["created_at"][:10]
            lines = [f"[{p['created_at'][:10]}] @symmetricalboy.com: {p['line']}" for p in chunk]
            prompt = (
                f"EXISTING PROFILE FOR SYMM:\n{prof_block}\n\n"
                f"BLUESKY POST SLICE #{idx + 1}/{len(slices)} ({start_dt} to {end_dt}, {len(chunk)} posts):\n"
                + "\n".join(lines)
            )
            async with sem:
                for attempt in range(2):
                    try:
                        parsed = await generate_json(
                            prompt,
                            DIGESTION_RESPONSE_SCHEMA,
                            system_instruction=BLUESKY_DIGESTION_PROMPT,
                            thinking_level="high",
                        )
                        if isinstance(parsed, dict):
                            docs_n, _ = await memory_engine.apply_digested_memories(
                                parsed,
                                embed_now=False,
                            )
                            completed_slices += 1
                            total_saved_docs += docs_n
                            if completed_slices % 8 == 0 or completed_slices == len(slices):
                                logger.info(
                                    "Progress: %d/%d slices digested (+%d upserted memory docs so far)",
                                    completed_slices,
                                    len(slices),
                                    total_saved_docs,
                                )
                            return docs_n
                    except Exception as exc:
                        logger.warning(
                            "Slice %d/%d attempt %d failed: %s",
                            idx + 1,
                            len(slices),
                            attempt + 1,
                            exc,
                        )
                        await asyncio.sleep(2.0 * (attempt + 1))
                return 0

        await asyncio.gather(*(_process_slice(i, s) for i, s in enumerate(slices)))

        logger.info("Backfilling 768-dim gemini-embedding-2 pgvector embeddings...")
        total_embedded = 0
        while True:
            n = await memory_engine.backfill_missing_embeddings(batch_size=48)
            if n <= 0:
                break
            total_embedded += n

        async with db.pool.acquire() as conn:
            after_docs = await conn.fetchval("SELECT COUNT(*) FROM memory_documents")
            unembedded = await conn.fetchval(
                "SELECT COUNT(*) FROM memory_documents WHERE embedding IS NULL"
            )
            kw_count = await conn.fetchval("SELECT COUNT(*) FROM memory_keyword_index")

        logger.info(
            "DONE! memory_documents: %d -> %d (newly embedded=%d, unembedded=%d, keyword_index_rows=%d)",
            before_docs,
            after_docs,
            total_embedded,
            unembedded,
            kw_count,
        )
    finally:
        await db.disconnect()


if __name__ == "__main__":
    asyncio.run(main())
