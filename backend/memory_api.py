"""
Read-Only FastAPI Explorer for the AI Chatbot's Long-Term Memory Database (`/api/memories/*`).

Lets Mini App users browse, filter, and search what @symmcitybot knows across:
  - 740+ structured long-term memories (`memory_documents` + `memory_keyword_index`), organized
    into reader-friendly shelves (Community Lore, Projects & Tech, Citizen Life & Gear,
    Interests & Passions, Hot Takes & Tastes, Timeline & Events, Banter & Personas)
  - Living Citizen Memory Dossiers (`user_memory_profiles`)
  - Instant multi-signal search combining 60,000+ weighted unigram/bigram/trigram keywords
    with exact/phrase title, subject, summary, and content matching
  - Connected / related memory discovery on individual memory cards
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from database import db
from memory_engine import KeywordIndexer
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

memory_router = APIRouter(prefix="/api/memories", tags=["memories"])

MEMORY_SHELF_DEFS: list[dict[str, Any]] = [
    {
        "key": "all",
        "label": "All Memories",
        "tagline": "Every lore entry, project, fact, and memory in the AI archive",
        "icon": "memories",
        "categories": [],
    },
    {
        "key": "community_lore",
        "label": "Community Lore",
        "tagline": "Inside jokes, running gags, CXP legends & group debates",
        "icon": "sparkle",
        "categories": ["COMMUNITY_LORE"],
    },
    {
        "key": "projects_tech",
        "label": "Projects & Tech",
        "tagline": "Symmetris, Wristy, ATProto, Bluesky tools, AI agents & builds",
        "icon": "bot",
        "categories": ["PROJECT_KNOWLEDGE"],
    },
    {
        "key": "citizen_facts",
        "label": "Citizen Life & Gear",
        "tagline": "Member backgrounds, cities, hardware, instruments & daily life",
        "icon": "profile",
        "categories": ["USER_FACT"],
    },
    {
        "key": "interests_hobbies",
        "label": "Interests & Passions",
        "tagline": "Music, games, philosophy, smartwatches, coding & obsessions",
        "icon": "star",
        "categories": ["INTEREST"],
    },
    {
        "key": "tastes_opinions",
        "label": "Hot Takes & Tastes",
        "tagline": "Favorites, strong opinions, aesthetics & pet peeves",
        "icon": "flame",
        "categories": ["PREFERENCE_TASTE"],
    },
    {
        "key": "chronicles_events",
        "label": "Timeline & Events",
        "tagline": "Memorable milestones, launches, adventures & upcoming plans",
        "icon": "clock",
        "categories": ["EVENT_PAST", "EVENT_FUTURE"],
    },
    {
        "key": "social_vibes",
        "label": "Banter & Personas",
        "tagline": "Friendships, rivalries, slang & custom bot directives",
        "icon": "chat",
        "categories": ["SOCIAL_TIE", "COMMUNICATION_STYLE", "DIRECTIVE"],
    },
]

SHELF_BY_KEY: dict[str, dict[str, Any]] = {s["key"]: s for s in MEMORY_SHELF_DEFS}
CATEGORY_TO_SHELF: dict[str, dict[str, Any]] = {}
for _s in MEMORY_SHELF_DEFS:
    for _cat in _s["categories"]:
        CATEGORY_TO_SHELF[_cat] = _s

CATEGORY_DISPLAY_NAMES: dict[str, str] = {
    "COMMUNITY_LORE": "Community Lore",
    "PROJECT_KNOWLEDGE": "Projects & Tech",
    "USER_FACT": "Citizen Fact",
    "INTEREST": "Interest & Hobby",
    "PREFERENCE_TASTE": "Taste & Opinion",
    "EVENT_PAST": "Past Milestone",
    "EVENT_FUTURE": "Upcoming Plan",
    "SOCIAL_TIE": "Social Connection",
    "COMMUNICATION_STYLE": "Chat Style",
    "DIRECTIVE": "Bot Persona Rule",
}


def _parse_json_list(val: Any) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    if isinstance(val, str):
        try:
            parsed = json.loads(val)
            if isinstance(parsed, list):
                return [str(x).strip() for x in parsed if str(x).strip()]
        except Exception:
            pass
    return []


def _format_doc_row(
    row: Any,
    keywords_by_doc: dict[int, list[str]],
) -> dict[str, Any]:
    doc_id = int(row["id"])
    raw_cat = str(row["category"] or "USER_FACT")
    shelf_def = CATEGORY_TO_SHELF.get(raw_cat, SHELF_BY_KEY["citizen_facts"])
    subj_uid = row["subject_user_id"]
    return {
        "id": doc_id,
        "scope": str(row["scope"] or "USER"),
        "category": raw_cat,
        "category_label": CATEGORY_DISPLAY_NAMES.get(raw_cat, raw_cat.replace("_", " ").title()),
        "shelf": shelf_def["key"],
        "shelf_label": shelf_def["label"],
        "shelf_icon": shelf_def["icon"],
        "subject_user_id": int(subj_uid) if subj_uid is not None and int(subj_uid) > 0 else None,
        "subject_name": str(row["subject_name"] or "symm.city"),
        "title": str(row["title"] or "Untitled Memory"),
        "summary": str(row["summary"] or ""),
        "content": str(row["content"] or ""),
        "importance_score": round(float(row["importance_score"] or 5.0), 1),
        "keywords": keywords_by_doc.get(doc_id, []),
        "match_score": round(float(row["match_score"]), 2)
        if "match_score" in row and row["match_score"] is not None
        else None,
        "created_at": row["created_at"].isoformat() if row.get("created_at") else None,
        "updated_at": row["updated_at"].isoformat() if row.get("updated_at") else None,
    }


async def _fetch_keywords_for_docs(conn, doc_ids: list[int], max_per_doc: int = 6) -> dict[int, list[str]]:
    if not doc_ids:
        return {}
    kw_rows = await conn.fetch(
        """
        SELECT document_id, keyword_or_phrase, weight
        FROM (
            SELECT
                document_id,
                keyword_or_phrase,
                weight,
                ROW_NUMBER() OVER (
                    PARTITION BY document_id
                    ORDER BY weight DESC, LENGTH(keyword_or_phrase) DESC
                ) AS rn
            FROM memory_keyword_index
            WHERE document_id = ANY($1::bigint[])
              AND LENGTH(keyword_or_phrase) BETWEEN 3 AND 32
        ) ranked
        WHERE rn <= $2
        ORDER BY document_id, rn
        """,
        doc_ids,
        max_per_doc,
    )
    out: dict[int, list[str]] = {}
    for r in kw_rows:
        did = int(r["document_id"])
        kw = str(r["keyword_or_phrase"])
        arr = out.setdefault(did, [])
        if kw not in arr:
            arr.append(kw)
    return out


@memory_router.get("/explore")
async def explore_memories(
    q: str = Query(default="", max_length=200),
    shelf: str = Query(default="all", max_length=40),
    scope: str = Query(default="ALL", max_length=20),
    subject_user_id: int | None = Query(default=None),
    subject_name: str | None = Query(default=None, max_length=120),
    sort: str = Query(default="recent", max_length=20),
    limit: int = Query(default=36, ge=1, le=80),
    offset: int = Query(default=0, ge=0, le=5000),
    _auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    clean_q = (q or "").strip()
    shelf_key = shelf if shelf in SHELF_BY_KEY else "all"
    shelf_cats = SHELF_BY_KEY[shelf_key]["categories"]
    norm_scope = scope.upper() if scope.upper() in {"ALL", "COMMUNITY", "USER"} else "ALL"
    norm_sort = sort.lower() if sort.lower() in {"featured", "recent", "alpha", "random"} else "recent"

    async with db.pool.acquire() as conn:
        # 1. Global archive telemetry & per-category counts
        cat_rows = await conn.fetch(
            """
            SELECT scope, category, COUNT(*)::int AS cnt
            FROM memory_documents
            GROUP BY scope, category
            """
        )
        total_memories = 0
        community_memories = 0
        citizen_memories = 0
        cat_counts: dict[str, int] = {}
        for r in cat_rows:
            cnt = int(r["cnt"] or 0)
            total_memories += cnt
            if str(r["scope"]).upper() == "COMMUNITY":
                community_memories += cnt
            else:
                citizen_memories += cnt
            cat_name = str(r["category"] or "")
            cat_counts[cat_name] = cat_counts.get(cat_name, 0) + cnt

        total_keywords = int(
            await conn.fetchval("SELECT COUNT(*)::int FROM memory_keyword_index") or 0
        )

        shelves_payload = []
        for s_def in MEMORY_SHELF_DEFS:
            if s_def["key"] == "all":
                s_cnt = total_memories
            else:
                s_cnt = sum(cat_counts.get(c, 0) for c in s_def["categories"])
            shelves_payload.append(
                {
                    "key": s_def["key"],
                    "label": s_def["label"],
                    "tagline": s_def["tagline"],
                    "icon": s_def["icon"],
                    "count": s_cnt,
                }
            )

        # 2. Top subjects (people & symm.city community) for 1-tap filtering
        subj_rows = await conn.fetch(
            """
            SELECT
                COALESCE(NULLIF(TRIM(md.subject_name), ''), 'symm.city') AS subject_name,
                CASE WHEN md.subject_user_id IS NOT NULL AND md.subject_user_id > 0
                     THEN md.subject_user_id ELSE NULL END AS subject_user_id,
                MAX(md.scope) AS scope,
                COUNT(*)::int AS cnt
            FROM memory_documents md
            GROUP BY
                COALESCE(NULLIF(TRIM(md.subject_name), ''), 'symm.city'),
                CASE WHEN md.subject_user_id IS NOT NULL AND md.subject_user_id > 0
                     THEN md.subject_user_id ELSE NULL END
            ORDER BY cnt DESC, subject_name ASC
            LIMIT 24
            """
        )
        subjects_payload = [
            {
                "subject_name": str(r["subject_name"]),
                "subject_user_id": int(r["subject_user_id"]) if r["subject_user_id"] else None,
                "scope": str(r["scope"] or "USER"),
                "count": int(r["cnt"] or 0),
            }
            for r in subj_rows
        ]

        # 3. Searchable Citizens Filter Directory (users with associated memories or profiles)
        citizens_payload: list[dict[str, Any]] = []
        try:
            citizen_rows = await conn.fetch(
                """
                WITH direct_counts AS (
                    SELECT subject_user_id AS user_id, COUNT(*)::int AS cnt
                    FROM memory_documents
                    WHERE subject_user_id IS NOT NULL AND subject_user_id > 0
                    GROUP BY subject_user_id
                ),
                name_counts AS (
                    SELECT LOWER(TRIM(subject_name)) AS norm_name, COUNT(*)::int AS cnt
                    FROM memory_documents
                    WHERE (subject_user_id IS NULL OR subject_user_id <= 0)
                      AND subject_name IS NOT NULL
                      AND TRIM(subject_name) <> ''
                    GROUP BY LOWER(TRIM(subject_name))
                )
                SELECT
                    u.user_id,
                    COALESCE(NULLIF(TRIM(u.display_name), ''), ump.canonical_name, 'Citizen') AS display_name,
                    COALESCE(u.username, ump.username) AS username,
                    (
                        COALESCE(dc.cnt, 0)
                        + COALESCE(nc_disp.cnt, 0)
                        + CASE
                            WHEN ump.canonical_name IS NOT NULL
                                 AND LOWER(TRIM(ump.canonical_name)) <> LOWER(TRIM(COALESCE(u.display_name, '')))
                            THEN COALESCE(nc_canon.cnt, 0)
                            ELSE 0
                          END
                    )::int AS memory_count
                FROM users u
                LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                LEFT JOIN user_memory_profiles ump ON ump.user_id = u.user_id
                LEFT JOIN direct_counts dc ON dc.user_id = u.user_id
                LEFT JOIN name_counts nc_disp
                  ON NULLIF(LOWER(TRIM(u.display_name)), '') IS NOT NULL
                 AND nc_disp.norm_name = LOWER(TRIM(u.display_name))
                LEFT JOIN name_counts nc_canon
                  ON NULLIF(LOWER(TRIM(ump.canonical_name)), '') IS NOT NULL
                 AND nc_canon.norm_name = LOWER(TRIM(ump.canonical_name))
                WHERE cl.channel_id IS NULL
                  AND (u.is_blacklisted IS NULL OR u.is_blacklisted = FALSE)
                  AND u.user_id > 0
                  AND u.user_id NOT IN (777000, 136817688, 1087968824)
                  AND (
                      COALESCE(dc.cnt, 0) > 0
                      OR COALESCE(nc_disp.cnt, 0) > 0
                      OR COALESCE(nc_canon.cnt, 0) > 0
                      OR ump.user_id IS NOT NULL
                      OR COALESCE(u.cxp, 0) > 0
                  )
                ORDER BY memory_count DESC, COALESCE(u.cxp, 0) DESC, display_name ASC
                LIMIT 150
                """
            )
            for cr in citizen_rows:
                c_dn = str(cr["display_name"] or "").strip()
                c_un = str(cr["username"] or "").strip().lstrip("@")
                citizens_payload.append(
                    {
                        "user_id": int(cr["user_id"]),
                        "display_name": c_dn or (f"@{c_un}" if c_un else f"User {cr['user_id']}"),
                        "username": c_un or None,
                        "memory_count": int(cr["memory_count"] or 0),
                    }
                )
        except Exception as cit_err:
            logger.warning("Failed to build citizens filter list in /api/memories/explore: %s", cit_err)

        # 4. Build dynamic WHERE filters & multi-signal search ranking for `memory_documents`
        where_clauses: list[str] = ["TRUE"]
        params: list[Any] = []

        def _add_param(val: Any) -> str:
            params.append(val)
            return f"${len(params)}"

        if shelf_cats:
            p_cats = _add_param(shelf_cats)
            where_clauses.append(f"md.category = ANY({p_cats}::varchar[])")

        if norm_scope in {"COMMUNITY", "USER"}:
            p_scope = _add_param(norm_scope)
            where_clauses.append(f"UPPER(md.scope) = {p_scope}")

        if subject_user_id is not None:
            if int(subject_user_id) == 0:
                where_clauses.append("UPPER(md.scope) = 'COMMUNITY'")
            else:
                target_uid = int(subject_user_id)
                u_aliases_row = await conn.fetchrow(
                    """
                    SELECT u.display_name, u.username, ump.canonical_name, ump.known_aliases
                    FROM users u
                    LEFT JOIN user_memory_profiles ump ON ump.user_id = u.user_id
                    WHERE u.user_id = $1
                    """,
                    target_uid,
                )
                alias_names: list[str] = []
                if u_aliases_row:
                    raw_candidates = [
                        u_aliases_row["display_name"],
                        u_aliases_row["canonical_name"],
                        u_aliases_row["username"],
                        f"@{str(u_aliases_row['username']).lstrip('@')}" if u_aliases_row["username"] else None,
                        *_parse_json_list(u_aliases_row["known_aliases"]),
                    ]
                    for raw_alias in raw_candidates:
                        cleaned_alias = str(raw_alias or "").strip().lower()
                        if len(cleaned_alias) >= 2 and cleaned_alias not in alias_names:
                            alias_names.append(cleaned_alias)
                p_suid = _add_param(target_uid)
                if alias_names:
                    p_aliases = _add_param(alias_names)
                    where_clauses.append(
                        f"(md.subject_user_id = {p_suid} OR ((md.subject_user_id IS NULL OR md.subject_user_id <= 0) AND LOWER(TRIM(md.subject_name)) = ANY({p_aliases}::text[])))"
                    )
                else:
                    where_clauses.append(f"md.subject_user_id = {p_suid}")
        elif subject_name:
            p_sname = _add_param(subject_name.strip())
            where_clauses.append(f"LOWER(TRIM(md.subject_name)) = LOWER({p_sname})")

        score_expr = "md.importance_score"
        kw_join_sql = ""

        if clean_q:
            q_tokens = KeywordIndexer.tokenize(clean_q)[:18]
            p_like = _add_param(f"%{clean_q}%")
            if q_tokens:
                p_toks = _add_param(q_tokens)
                kw_join_sql = f"""
                LEFT JOIN (
                    SELECT document_id, SUM(weight) AS kw_score, COUNT(DISTINCT keyword_or_phrase) AS kw_hits
                    FROM memory_keyword_index
                    WHERE keyword_or_phrase = ANY({p_toks}::varchar[])
                    GROUP BY document_id
                ) kw ON kw.document_id = md.id
                """
                where_clauses.append(
                    f"""(
                        COALESCE(kw.kw_score, 0) > 0
                        OR md.title ILIKE {p_like}
                        OR md.summary ILIKE {p_like}
                        OR md.content ILIKE {p_like}
                        OR md.subject_name ILIKE {p_like}
                    )"""
                )
                score_expr = f"""(
                    COALESCE(kw.kw_score, 0) * 1.4
                    + COALESCE(kw.kw_hits, 0) * 2.2
                    + CASE WHEN md.title ILIKE {p_like} THEN 14.0 ELSE 0.0 END
                    + CASE WHEN md.subject_name ILIKE {p_like} THEN 10.0 ELSE 0.0 END
                    + CASE WHEN md.summary ILIKE {p_like} THEN 7.0 ELSE 0.0 END
                    + CASE WHEN md.content ILIKE {p_like} THEN 4.0 ELSE 0.0 END
                    + COALESCE(md.importance_score, 5.0) * 0.35
                )"""
            else:
                where_clauses.append(
                    f"""(
                        md.title ILIKE {p_like}
                        OR md.summary ILIKE {p_like}
                        OR md.content ILIKE {p_like}
                        OR md.subject_name ILIKE {p_like}
                    )"""
                )
                score_expr = f"""(
                    CASE WHEN md.title ILIKE {p_like} THEN 14.0 ELSE 0.0 END
                    + CASE WHEN md.subject_name ILIKE {p_like} THEN 10.0 ELSE 0.0 END
                    + CASE WHEN md.summary ILIKE {p_like} THEN 7.0 ELSE 0.0 END
                    + CASE WHEN md.content ILIKE {p_like} THEN 4.0 ELSE 0.0 END
                    + COALESCE(md.importance_score, 5.0) * 0.35
                )"""

        where_sql = " AND ".join(where_clauses)

        total_matching = int(
            await conn.fetchval(
                f"""
                SELECT COUNT(*)::int
                FROM memory_documents md
                {kw_join_sql}
                WHERE {where_sql}
                """,
                *params,
            )
            or 0
        )

        if norm_sort == "recent":
            order_sql = "md.updated_at DESC NULLS LAST, md.id DESC"
        elif norm_sort == "alpha":
            order_sql = "LOWER(md.title) ASC, md.id DESC"
        elif norm_sort == "random":
            order_sql = "RANDOM()"
        else:
            if clean_q:
                order_sql = "match_score DESC, (md.importance_score + LEAST(1.8, (COALESCE(md.reinforcement_count, 1) - 1) * 0.4)) DESC, md.id DESC"
            else:
                order_sql = "(md.importance_score + LEAST(1.8, (COALESCE(md.reinforcement_count, 1) - 1) * 0.4)) DESC, COALESCE(md.reinforcement_count, 1) DESC, md.id ASC"

        p_limit = _add_param(int(limit))
        p_offset = _add_param(int(offset))

        doc_rows = await conn.fetch(
            f"""
            SELECT
                md.id,
                md.scope,
                md.category,
                md.subject_user_id,
                md.subject_name,
                md.title,
                md.summary,
                md.content,
                md.importance_score,
                md.created_at,
                md.updated_at,
                {score_expr} AS match_score
            FROM memory_documents md
            {kw_join_sql}
            WHERE {where_sql}
            ORDER BY {order_sql}
            LIMIT {p_limit} OFFSET {p_offset}
            """,
            *params,
        )

        doc_ids = [int(r["id"]) for r in doc_rows]
        keywords_by_doc = await _fetch_keywords_for_docs(conn, doc_ids, max_per_doc=6)
        items_payload = [_format_doc_row(r, keywords_by_doc) for r in doc_rows]

    return {
        "ok": True,
        "query": clean_q,
        "shelf": shelf_key,
        "scope": norm_scope,
        "sort": norm_sort,
        "total_matching": total_matching,
        "stats": {
            "total_memories": total_memories,
            "community_memories": community_memories,
            "citizen_memories": citizen_memories,
            "total_keywords": total_keywords,
        },
        "shelves": shelves_payload,
        "subjects": subjects_payload,
        "citizens": citizens_payload,
        "items": items_payload,
    }


@memory_router.get("/item/{doc_id}")
async def get_memory_item(
    doc_id: int,
    _auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    async with db.pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT
                md.id,
                md.scope,
                md.category,
                md.subject_user_id,
                md.subject_name,
                md.title,
                md.summary,
                md.content,
                md.importance_score,
                md.created_at,
                md.updated_at,
                md.importance_score AS match_score
            FROM memory_documents md
            WHERE md.id = $1
            """,
            int(doc_id),
        )
        if not row:
            raise HTTPException(status_code=404, detail="Memory entry not found.")

        keywords_by_doc = await _fetch_keywords_for_docs(conn, [int(doc_id)], max_per_doc=12)
        item = _format_doc_row(row, keywords_by_doc)

        # Find up to 6 connected memories via shared high-weight keywords & subject/category affinity
        rel_rows = await conn.fetch(
            """
            WITH target_kws AS (
                SELECT keyword_or_phrase, weight
                FROM memory_keyword_index
                WHERE document_id = $1
                  AND LENGTH(keyword_or_phrase) >= 3
                ORDER BY weight DESC
                LIMIT 18
            ),
            shared AS (
                SELECT mki.document_id, SUM(mki.weight + tk.weight) AS shared_score
                FROM memory_keyword_index mki
                JOIN target_kws tk ON tk.keyword_or_phrase = mki.keyword_or_phrase
                WHERE mki.document_id <> $1
                GROUP BY mki.document_id
            )
            SELECT
                md.id,
                md.scope,
                md.category,
                md.subject_user_id,
                md.subject_name,
                md.title,
                md.summary,
                md.content,
                md.importance_score,
                md.created_at,
                md.updated_at,
                (
                    COALESCE(sh.shared_score, 0)
                    + CASE WHEN md.subject_name = $2 THEN 5.0 ELSE 0.0 END
                    + CASE WHEN md.category = $3 THEN 2.5 ELSE 0.0 END
                    + COALESCE(md.importance_score, 5.0) * 0.25
                ) AS match_score
            FROM memory_documents md
            LEFT JOIN shared sh ON sh.document_id = md.id
            WHERE md.id <> $1
              AND (COALESCE(sh.shared_score, 0) > 0 OR md.subject_name = $2 OR md.category = $3)
            ORDER BY match_score DESC, md.importance_score DESC, md.id DESC
            LIMIT 6
            """,
            int(doc_id),
            str(row["subject_name"] or ""),
            str(row["category"] or ""),
        )
        rel_ids = [int(r["id"]) for r in rel_rows]
        rel_kws = await _fetch_keywords_for_docs(conn, rel_ids, max_per_doc=4)
        related = [_format_doc_row(r, rel_kws) for r in rel_rows]

    return {
        "ok": True,
        "item": item,
        "related": related,
    }
