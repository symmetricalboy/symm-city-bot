"""
Ingest Dylan's (@symmetricalboy.com) Bluesky Post Archive into PostgreSQL Long-Term Memory:
  - `memory_documents` + `memory_keyword_index` + `768`-dim `gemini-embedding-2` `pgvector` embeddings
  - `user_memory_profiles` (`user_id = 6897577770`, `symm (Dylan)`)
  - Persistent per-slice checkpointing (`bluesky_ingest_checkpoints` table + optional local JSON fallback)
    so interrupted runs or incremental export updates skip already-digested slices automatically.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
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
from gemini_service import (
    GEMINI_BACKGROUND_MODEL,
    generate_json,
    get_gemini_client,
)
from memory_engine import (
    BACKGROUND_THINKING_LEVEL,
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
DEFAULT_LOCAL_CHECKPOINT_PATH = HERE / ".bluesky_ingest_checkpoints.json"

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
- Do NOT rewrite holistic bios here (holistic citizen dossiers are synthesized separately from the full memory archive). Only emit `alias_updates` for `user_id = {SYMM_USER_ID}` (`canonical_name = "symm (Dylan)"`, `username = "symmetricalboy"`) if new handles or nicknames appear in the slice; otherwise return `"alias_updates": []`.
"""

_TRIVIAL_RE = re.compile(
    r"^(lol|lmao|lmfao|haha+|real|true|yep|yup|nope|nice|hell yeah|thank you!*|thanks!*|ty!*|omg|wtf|based|mood|same|100%|👀|😂|😭|❤️|🔥)+\s*$",
    re.IGNORECASE,
)


def compute_slice_checkpoint_key(chunk: list[dict]) -> str:
    """Compute a deterministic content hash for a chronological Bluesky post slice."""
    hasher = hashlib.sha256()
    for p in chunk:
        hasher.update(f"{p.get('created_at', '')}\t{p.get('line', '')}\n".encode("utf-8"))
    digest = hasher.hexdigest()[:24]
    start_dt = (chunk[0].get("created_at") or "")[:10] if chunk else "empty"
    end_dt = (chunk[-1].get("created_at") or "")[:10] if chunk else "empty"
    return f"bsky_v1:{start_dt}:{end_dt}:{len(chunk)}:{digest}"


def _load_local_checkpoints(path: Path) -> set[str]:
    if not path.exists():
        return set()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("completed_keys"), list):
            return {str(k) for k in data["completed_keys"] if k}
    except Exception as exc:
        logger.debug("Could not read local checkpoint file %s: %s", path, exc)
    return set()


def _save_local_checkpoints(path: Path, keys: set[str]) -> None:
    try:
        payload = {"completed_keys": sorted(keys)}
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    except Exception as exc:
        logger.debug("Could not write local checkpoint file %s: %s", path, exc)


async def _ensure_db_checkpoint_table() -> None:
    async with db.pool.acquire() as conn:
        await conn.execute(
            """
            CREATE TABLE IF NOT EXISTS bluesky_ingest_checkpoints (
                slice_key VARCHAR(128) PRIMARY KEY,
                slice_index INTEGER NOT NULL,
                start_dt VARCHAR(32),
                end_dt VARCHAR(32),
                post_count INTEGER NOT NULL DEFAULT 0,
                docs_saved INTEGER NOT NULL DEFAULT 0,
                digested_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """
        )


async def _load_db_checkpoints() -> set[str]:
    async with db.pool.acquire() as conn:
        rows = await conn.fetch("SELECT slice_key FROM bluesky_ingest_checkpoints")
        return {str(r["slice_key"]) for r in rows if r["slice_key"]}


async def _record_db_checkpoint(
    *,
    slice_key: str,
    slice_index: int,
    start_dt: str,
    end_dt: str,
    post_count: int,
    docs_saved: int,
) -> None:
    async with db.pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO bluesky_ingest_checkpoints (
                slice_key, slice_index, start_dt, end_dt, post_count, docs_saved, digested_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
            ON CONFLICT (slice_key) DO UPDATE
            SET slice_index = EXCLUDED.slice_index,
                docs_saved = EXCLUDED.docs_saved,
                digested_at = CURRENT_TIMESTAMP
            """,
            slice_key,
            int(slice_index),
            start_dt,
            end_dt,
            int(post_count),
            int(docs_saved),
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


async def main(
    *,
    reset_checkpoints: bool = False,
    checkpoint_file: Path = DEFAULT_LOCAL_CHECKPOINT_PATH,
    concurrency: int = 8,
) -> None:
    if not get_gemini_client():
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    posts = load_substantive_bluesky_posts()
    logger.info(
        "Loaded %d substantive Bluesky posts (out of %d total).",
        len(posts),
        archive.doc_count,
    )

    await db.connect()
    try:
        await _ensure_db_checkpoint_table()
        if reset_checkpoints:
            async with db.pool.acquire() as conn:
                await conn.execute("TRUNCATE TABLE bluesky_ingest_checkpoints")
            if checkpoint_file.exists():
                checkpoint_file.unlink(missing_ok=True)
            logger.info("Cleared Bluesky slice checkpoints (--reset-checkpoints).")

        completed_keys = (await _load_db_checkpoints()) | _load_local_checkpoints(
            checkpoint_file
        )
        checkpoint_lock = asyncio.Lock()

        async with db.pool.acquire() as conn:
            before_docs = await conn.fetchval("SELECT COUNT(*) FROM memory_documents")
            catalog_cnt = await conn.fetchval("SELECT COUNT(*) FROM triad_cards_catalog")
        logger.info(
            "Connected to PostgreSQL (existing memory_documents=%d, triad_cards_catalog=%d, checkpointed_slices=%d).",
            before_docs,
            catalog_cnt,
            len(completed_keys),
        )

        existing_profs = await db.get_user_memory_profiles_by_ids([SYMM_USER_ID])
        prof_block = (
            _format_profile_block(existing_profs[SYMM_USER_ID])
            if SYMM_USER_ID in existing_profs
            else "symm (Dylan) [@symmetricalboy] — Founder of symm.city, indie game dev & synth musician in Minneapolis, MN."
        )

        slice_size = 85
        slices = [posts[i : i + slice_size] for i in range(0, len(posts), slice_size)]
        pending_slices = [
            (idx, chunk, key)
            for idx, chunk in enumerate(slices)
            if (key := compute_slice_checkpoint_key(chunk)) not in completed_keys
        ]
        skipped_slices = len(slices) - len(pending_slices)
        logger.info(
            "Bluesky slices: %d total (%d checkpointed/skipped, %d pending) on %s (thinking=%s, concurrency=%d)...",
            len(slices),
            skipped_slices,
            len(pending_slices),
            GEMINI_BACKGROUND_MODEL,
            BACKGROUND_THINKING_LEVEL,
            concurrency,
        )

        sem = asyncio.Semaphore(max(1, int(concurrency)))
        total_saved_docs = 0
        completed_slices = 0

        async def _process_slice(idx: int, chunk: list[dict], slice_key: str) -> int:
            nonlocal completed_slices, total_saved_docs
            start_dt = chunk[0]["created_at"][:10]
            end_dt = chunk[-1]["created_at"][:10]
            lines = [
                f"[{p['created_at'][:10]}] @symmetricalboy.com: {p['line']}"
                for p in chunk
            ]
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
                            use_web_grounding=False,
                            thinking_level=BACKGROUND_THINKING_LEVEL,
                            model=GEMINI_BACKGROUND_MODEL,
                            max_output_tokens=4096,
                        )
                        if isinstance(parsed, dict):
                            docs_n, _ = await memory_engine.apply_digested_memories(
                                parsed,
                                embed_now=False,
                                source_origin="bluesky",
                            )
                            await _record_db_checkpoint(
                                slice_key=slice_key,
                                slice_index=idx,
                                start_dt=start_dt,
                                end_dt=end_dt,
                                post_count=len(chunk),
                                docs_saved=docs_n,
                            )
                            async with checkpoint_lock:
                                completed_keys.add(slice_key)
                                _save_local_checkpoints(checkpoint_file, completed_keys)
                                completed_slices += 1
                                total_saved_docs += docs_n
                                if (
                                    completed_slices % 8 == 0
                                    or completed_slices == len(pending_slices)
                                ):
                                    logger.info(
                                        "Progress: %d/%d pending slices digested (+%d upserted memory docs so far)",
                                        completed_slices,
                                        len(pending_slices),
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

        if pending_slices:
            await asyncio.gather(
                *(_process_slice(idx, chunk, key) for idx, chunk, key in pending_slices)
            )

        logger.info("Backfilling 768-dim gemini-embedding-2 pgvector embeddings...")
        total_embedded = 0
        while True:
            n = await memory_engine.backfill_missing_embeddings(batch_size=48)
            if n <= 0:
                break
            total_embedded += n

        if pending_slices:
            logger.info("Refreshing holistic citizen dossier for symm (user_id=%d)...", SYMM_USER_ID)
            await memory_engine.compile_holistic_user_dossier(SYMM_USER_ID)

        async with db.pool.acquire() as conn:
            after_docs = await conn.fetchval("SELECT COUNT(*) FROM memory_documents")
            unembedded = await conn.fetchval(
                "SELECT COUNT(*) FROM memory_documents WHERE embedding IS NULL"
            )
            kw_count = await conn.fetchval("SELECT COUNT(*) FROM memory_keyword_index")

        logger.info(
            "DONE! memory_documents: %d -> %d (skipped_slices=%d, newly_digested_slices=%d, newly_embedded=%d, unembedded=%d, keyword_index_rows=%d)",
            before_docs,
            after_docs,
            skipped_slices,
            completed_slices,
            total_embedded,
            unembedded,
            kw_count,
        )
    finally:
        await db.disconnect()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Ingest Bluesky archive slices into PostgreSQL long-term memory with slice checkpointing."
    )
    parser.add_argument(
        "--reset-checkpoints",
        action="store_true",
        help="Clear saved Bluesky slice checkpoints and re-digest all slices from scratch.",
    )
    parser.add_argument(
        "--checkpoint-file",
        type=Path,
        default=DEFAULT_LOCAL_CHECKPOINT_PATH,
        help="Local JSON mirror path for completed slice checkpoint keys.",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=8,
        help="Concurrent slice digestion workers (default: 8).",
    )
    cli_args = parser.parse_args()
    asyncio.run(
        main(
            reset_checkpoints=cli_args.reset_checkpoints,
            checkpoint_file=cli_args.checkpoint_file,
            concurrency=cli_args.concurrency,
        )
    )
