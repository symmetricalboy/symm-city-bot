"""
FastAPI CXP Analytics, Interactive Leaderboard, and Multi-User History Comparison API
for the symm.city Telegram Mini App (`/api/cxp/*`).
"""

from __future__ import annotations
import asyncio
from datetime import date, datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from database import db
from handlers.cxp import calculate_level
from handlers.history import _build_window_from_spec, build_cxp_history_report
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

cxp_analytics_router = APIRouter(prefix="/api/cxp", tags=["cxp_analytics"])

KNOWN_CATEGORIES = (
    "message",
    "reaction",
    "gamble",
    "steal",
    "trivia",
    "triad",
    "clicker",
    "give",
    "admin_give",
    "legacy",
    "other",
)


def _resolve_window_spec(
    timeframe: str,
    config: dict | None,
    start_date_str: str | None = None,
    end_date_str: str | None = None,
) -> tuple[dict, datetime]:
    now_utc = datetime.now(timezone.utc)
    tf = (timeframe or "all").strip().lower()

    if start_date_str and end_date_str:
        try:
            d1 = date.fromisoformat(start_date_str.strip())
            d2 = date.fromisoformat(end_date_str.strip())
            d_start, d_end = (d1, d2) if d1 <= d2 else (d2, d1)
            return (
                _build_window_from_spec(
                    "custom_dates", now_utc, config, custom_dates=(d_start, d_end)
                ),
                now_utc,
            )
        except ValueError:
            raise HTTPException(
                status_code=400, detail="Invalid start_date or end_date (expected YYYY-MM-DD)."
            )

    allowed_keys = {
        "all",
        "24h",
        "7d",
        "14d",
        "30d",
        "90d",
        "180d",
        "365d",
        "today",
        "yesterday",
        "week",
        "last_week",
        "month",
        "last_month",
        "year",
        "last_year",
        "contest",
    }
    key = tf if tf in allowed_keys else "all"
    spec = _build_window_from_spec(key, now_utc, config)
    if spec.get("error") and key == "contest":
        # Gracefully fall back to 30d if no contest window is active, while surfacing contest metadata
        fallback = _build_window_from_spec("30d", now_utc, config)
        fallback["contest_inactive"] = True
        return fallback, now_utc
    return spec, now_utc


def _display_name_for(row: dict[str, Any]) -> str:
    dn = (row.get("display_name") or "").strip()
    if dn:
        return dn
    un = (row.get("username") or "").strip().lstrip("@")
    if un:
        return f"@{un}"
    return f"User {row.get('user_id')}"


@cxp_analytics_router.get("/leaderboard")
async def get_cxp_leaderboard(
    timeframe: str = Query(default="all"),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    category: str = Query(default="all"),
    metric: str = Query(default="auto"),
    sort_dir: str = Query(default="desc"),
    include_admins: bool = Query(default=True),
    limit: int = Query(default=100, ge=5, le=200),
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    cfg_row = await db.get_config()
    config = dict(cfg_row) if cfg_row else {}
    window_spec, now_utc = _resolve_window_spec(timeframe, config, start_date, end_date)
    start_dt: datetime | None = window_spec.get("start_dt")
    end_dt: datetime = window_spec.get("end_dt") or now_utc

    cat_filter = (category or "all").strip().lower()
    if cat_filter != "all" and cat_filter not in KNOWN_CATEGORIES:
        cat_filter = "all"

    if metric == "auto":
        effective_metric = (
            "total_balance"
            if (window_spec["mode"] == "all" and cat_filter == "all")
            else "net_change"
        )
    elif metric in ("total_balance", "net_change", "gained", "lost", "activity_count"):
        effective_metric = metric
    else:
        effective_metric = "total_balance"

    ascending = (sort_dir or "desc").strip().lower() == "asc"

    async with db.pool.acquire() as conn:
        # 1. Fetch all eligible community members (excluding unlinked channel rows & blacklisted users)
        user_rows = await conn.fetch(
            """
            SELECT u.user_id, u.display_name, u.username,
                   COALESCE(u.is_admin, FALSE) AS is_admin,
                   COALESCE(u.cxp, 0) AS cxp
            FROM users u
            LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
            WHERE cl.channel_id IS NULL
              AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
              AND u.user_id > 0
            """
        )

        # 2. Aggregate granular cxp_history ledger rows inside [start_dt, end_dt]
        if start_dt is not None:
            hist_rows = await conn.fetch(
                """
                SELECT user_id,
                       category,
                       COALESCE(SUM(delta_cxp), 0) AS net,
                       COALESCE(SUM(CASE WHEN delta_cxp > 0 THEN delta_cxp ELSE 0 END), 0) AS gained,
                       COALESCE(SUM(CASE WHEN delta_cxp < 0 THEN -delta_cxp ELSE 0 END), 0) AS lost,
                       COUNT(*) AS cnt
                FROM cxp_history
                WHERE created_at >= $1 AND created_at <= $2
                GROUP BY user_id, category
                """,
                start_dt,
                end_dt,
            )
        else:
            hist_rows = await conn.fetch(
                """
                SELECT user_id,
                       category,
                       COALESCE(SUM(delta_cxp), 0) AS net,
                       COALESCE(SUM(CASE WHEN delta_cxp > 0 THEN delta_cxp ELSE 0 END), 0) AS gained,
                       COALESCE(SUM(CASE WHEN delta_cxp < 0 THEN -delta_cxp ELSE 0 END), 0) AS lost,
                       COUNT(*) AS cnt
                FROM cxp_history
                GROUP BY user_id, category
                """
            )

        # 3. Reconcile pre-ledger `user_daily_cxp` dates strictly prior to each user's first `cxp_history` date
        pre_daily_rows = []
        if cat_filter in ("all", "legacy"):
            if start_dt is not None:
                pre_daily_rows = await conn.fetch(
                    """
                    WITH first_ledger AS (
                        SELECT user_id, MIN(created_at::date) AS first_date
                        FROM cxp_history
                        GROUP BY user_id
                    )
                    SELECT d.user_id,
                           COALESCE(SUM(d.cxp_gained), 0) AS net,
                           COALESCE(SUM(CASE WHEN d.cxp_gained > 0 THEN d.cxp_gained ELSE 0 END), 0) AS gained,
                           COALESCE(SUM(CASE WHEN d.cxp_gained < 0 THEN -d.cxp_gained ELSE 0 END), 0) AS lost,
                           COUNT(*) AS cnt
                    FROM user_daily_cxp d
                    LEFT JOIN first_ledger fl ON fl.user_id = d.user_id
                    WHERE d.date >= $1
                      AND d.date <= $2
                      AND (fl.first_date IS NULL OR d.date < fl.first_date)
                    GROUP BY d.user_id
                    """,
                    start_dt.date(),
                    end_dt.date(),
                )
            else:
                pre_daily_rows = await conn.fetch(
                    """
                    WITH first_ledger AS (
                        SELECT user_id, MIN(created_at::date) AS first_date
                        FROM cxp_history
                        GROUP BY user_id
                    )
                    SELECT d.user_id,
                           COALESCE(SUM(d.cxp_gained), 0) AS net,
                           COALESCE(SUM(CASE WHEN d.cxp_gained > 0 THEN d.cxp_gained ELSE 0 END), 0) AS gained,
                           COALESCE(SUM(CASE WHEN d.cxp_gained < 0 THEN -d.cxp_gained ELSE 0 END), 0) AS lost,
                           COUNT(*) AS cnt
                    FROM user_daily_cxp d
                    LEFT JOIN first_ledger fl ON fl.user_id = d.user_id
                    WHERE (fl.first_date IS NULL OR d.date < fl.first_date)
                    GROUP BY d.user_id
                    """
                )

    # Assemble per-user structures
    per_user_cats: dict[int, dict[str, dict[str, int]]] = {}
    for hr in hist_rows:
        uid = int(hr["user_id"])
        cat = hr["category"] if hr["category"] in KNOWN_CATEGORIES else "other"
        u_map = per_user_cats.setdefault(uid, {})
        bkt = u_map.setdefault(cat, {"net": 0, "gained": 0, "lost": 0, "count": 0})
        bkt["net"] += int(hr["net"] or 0)
        bkt["gained"] += int(hr["gained"] or 0)
        bkt["lost"] += int(hr["lost"] or 0)
        bkt["count"] += int(hr["cnt"] or 0)

    for pr in pre_daily_rows:
        uid = int(pr["user_id"])
        net_v = int(pr["net"] or 0)
        if net_v == 0:
            continue
        u_map = per_user_cats.setdefault(uid, {})
        bkt = u_map.setdefault("legacy", {"net": 0, "gained": 0, "lost": 0, "count": 0})
        bkt["net"] += net_v
        bkt["gained"] += int(pr["gained"] or 0)
        bkt["lost"] += int(pr["lost"] or 0)
        bkt["count"] += int(pr["cnt"] or 0)

    # Build lightweight member directory (always sorted by total CXP for search/comparison picker)
    all_users_sorted = sorted(
        [dict(r) for r in user_rows],
        key=lambda u: int(u["cxp"] or 0),
        reverse=True,
    )
    directory = [
        {
            "user_id": int(u["user_id"]),
            "display_name": _display_name_for(u),
            "username": u.get("username"),
            "is_admin": bool(u["is_admin"]),
            "total_cxp": int(u["cxp"] or 0),
            "level": calculate_level(int(u["cxp"] or 0)),
        }
        for u in all_users_sorted[:150]
        if int(u["cxp"] or 0) > 0 or int(u["user_id"]) == int(auth_user["user_id"])
    ]

    community_by_cat: dict[str, dict[str, int]] = {
        c: {"net": 0, "gained": 0, "lost": 0, "count": 0} for c in KNOWN_CATEGORIES
    }
    total_comm_cxp = 0
    period_total_gained = 0
    period_total_lost = 0
    period_events = 0

    candidates: list[dict[str, Any]] = []
    for u in all_users_sorted:
        uid = int(u["user_id"])
        is_adm = bool(u["is_admin"])
        if not include_admins and is_adm:
            continue

        total_cxp = int(u["cxp"] or 0)
        u_cats = per_user_cats.get(uid, {})

        if cat_filter == "all":
            p_net = sum(v["net"] for v in u_cats.values())
            p_gained = sum(v["gained"] for v in u_cats.values())
            p_lost = sum(v["lost"] for v in u_cats.values())
            p_cnt = sum(v["count"] for v in u_cats.values())
        else:
            only_c = u_cats.get(cat_filter, {"net": 0, "gained": 0, "lost": 0, "count": 0})
            p_net = only_c["net"]
            p_gained = only_c["gained"]
            p_lost = only_c["lost"]
            p_cnt = only_c["count"]

        for ck, cv in u_cats.items():
            cb = community_by_cat[ck]
            cb["net"] += cv["net"]
            cb["gained"] += cv["gained"]
            cb["lost"] += cv["lost"]
            cb["count"] += cv["count"]

        total_comm_cxp += total_cxp
        period_total_gained += p_gained
        period_total_lost += p_lost
        period_events += p_cnt

        # Skip completely inactive zero-balance users unless they're the caller
        if effective_metric == "total_balance":
            if total_cxp <= 0 and p_cnt == 0 and uid != int(auth_user["user_id"]):
                continue
            m_val = total_cxp
        elif effective_metric == "net_change":
            if p_cnt == 0 and p_net == 0 and uid != int(auth_user["user_id"]):
                continue
            m_val = p_net
        elif effective_metric == "gained":
            if p_gained <= 0 and uid != int(auth_user["user_id"]):
                continue
            m_val = p_gained
        elif effective_metric == "lost":
            if p_lost <= 0 and uid != int(auth_user["user_id"]):
                continue
            m_val = p_lost
        else:
            if p_cnt <= 0 and uid != int(auth_user["user_id"]):
                continue
            m_val = p_cnt

        by_cat_net = {ck: cv["net"] for ck, cv in u_cats.items() if cv["net"] != 0 or cv["count"] > 0}
        by_cat_gained = {ck: cv["gained"] for ck, cv in u_cats.items() if cv["gained"] > 0}

        candidates.append(
            {
                "user_id": uid,
                "display_name": _display_name_for(u),
                "username": u.get("username"),
                "is_admin": is_adm,
                "level": calculate_level(total_cxp),
                "total_cxp": total_cxp,
                "period_net": p_net,
                "period_gained": p_gained,
                "period_lost": p_lost,
                "event_count": p_cnt,
                "metric_value": m_val,
                "by_category_net": by_cat_net,
                "by_category_gained": by_cat_gained,
            }
        )

    candidates.sort(
        key=lambda item: (item["metric_value"], item["total_cxp"]),
        reverse=not ascending,
    )

    my_entry = None
    for idx, item in enumerate(candidates):
        item["rank"] = idx + 1
        if item["user_id"] == int(auth_user["user_id"]):
            my_entry = item

    c_start = config.get("contest_start")
    c_end = config.get("contest_end")
    contest_info = {
        "active": bool(c_start and c_end),
        "start_date": c_start.isoformat() if c_start else None,
        "end_date": c_end.isoformat() if c_end else None,
        "label": (
            f"{c_start.strftime('%b %d')} – {c_end.strftime('%b %d, %Y')}"
            if (c_start and c_end)
            else None
        ),
    }

    return {
        "ok": True,
        "window_label": window_spec["label"],
        "window_start": start_dt.isoformat() if start_dt else None,
        "window_end": end_dt.isoformat(),
        "effective_metric": effective_metric,
        "category": cat_filter,
        "include_admins": include_admins,
        "sort_dir": "asc" if ascending else "desc",
        "contest": contest_info,
        "totals": {
            "ranked_members": len(candidates),
            "total_community_cxp": total_comm_cxp,
            "period_total_gained": period_total_gained,
            "period_total_lost": period_total_lost,
            "period_events": period_events,
            "by_category": community_by_cat,
        },
        "my_entry": my_entry,
        "entries": candidates[:limit],
        "directory": directory,
    }


@cxp_analytics_router.get("/history")
async def get_cxp_multi_user_history(
    user_ids: str | None = Query(default=None),
    preset: str | None = Query(default=None),
    timeframe: str = Query(default="30d"),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    caller_id = int(auth_user["user_id"])
    cfg_row = await db.get_config()
    config = dict(cfg_row) if cfg_row else {}
    window_spec, now_utc = _resolve_window_spec(timeframe, config, start_date, end_date)

    # Resolve target user IDs (1..6 users) from explicit `user_ids` or `preset`
    target_ids: list[int] = []
    if preset in ("me_top3", "top5", "rivals"):
        async with db.pool.acquire() as conn:
            top_rows = await conn.fetch(
                """
                SELECT u.user_id
                FROM users u
                LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
                WHERE cl.channel_id IS NULL
                  AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
                  AND u.user_id > 0
                ORDER BY COALESCE(u.cxp, 0) DESC
                LIMIT 150
                """
            )
        ranked_ids = [int(r["user_id"]) for r in top_rows]
        if preset == "me_top3":
            target_ids = [caller_id] + [x for x in ranked_ids[:4] if x != caller_id][:3]
        elif preset == "top5":
            target_ids = ranked_ids[:5]
        elif preset == "rivals":
            if caller_id in ranked_ids:
                idx = ranked_ids.index(caller_id)
                lo = max(0, idx - 2)
                hi = min(len(ranked_ids), idx + 3)
                target_ids = ranked_ids[lo:hi]
            else:
                target_ids = [caller_id] + ranked_ids[:3]
    elif user_ids:
        for part in user_ids.split(","):
            s = part.strip()
            if s.lstrip("-").isdigit():
                val = int(s)
                if val > 0 and val not in target_ids:
                    target_ids.append(val)

    if not target_ids:
        target_ids = [caller_id]
    target_ids = target_ids[:6]

    async def _build_single_series(uid: int) -> dict[str, Any] | None:
        raw_data = await db.get_user_cxp_history_data(uid)
        if not raw_data or not raw_data.get("user"):
            if uid != caller_id:
                return None
            raw_data = {
                "user": {
                    "user_id": caller_id,
                    "display_name": auth_user.get("display_name"),
                    "username": auth_user.get("username"),
                    "cxp": 0,
                    "is_admin": False,
                },
                "daily": [],
                "ledger": [],
                "questions": [],
            }
        u_row = raw_data["user"]
        rep = build_cxp_history_report(uid, raw_data, window_spec, now_utc=now_utc)
        start_bal = int(rep["start_balance"])
        end_bal = int(rep["end_balance"])
        net_chg = int(rep["net_change"])
        pct_chg = (
            round((net_chg / start_bal) * 100.0, 2)
            if start_bal > 0
            else (100.0 if net_chg > 0 else 0.0)
        )

        trajectory = [
            {
                "t": int(pt[0].timestamp() * 1000),
                "b": int(pt[1]),
                "d": int(pt[1]) - start_bal,
            }
            for pt in rep["plot_points"]
        ]

        return {
            "user": {
                "user_id": uid,
                "display_name": _display_name_for(u_row),
                "username": u_row.get("username"),
                "is_admin": bool(u_row.get("is_admin", False)),
                "current_cxp": int(rep["current_cxp"]),
                "level": calculate_level(int(rep["current_cxp"])),
            },
            "summary": {
                "start_balance": start_bal,
                "end_balance": end_bal,
                "net_change": net_chg,
                "pct_change": pct_chg,
                "high_balance": int(rep["high_balance"]),
                "high_ts": int(rep["high_ts"].timestamp() * 1000),
                "low_balance": int(rep["low_balance"]),
                "low_ts": int(rep["low_ts"].timestamp() * 1000),
                "event_count": int(rep["event_count"]),
            },
            "trajectory": trajectory,
            "daily_series": rep.get("daily_series", []),
            "categories": rep["categories"],
        }

    built = await asyncio.gather(*(_build_single_series(uid) for uid in target_ids))
    series_list = [s for s in built if s is not None]

    # Compute unified global time bounds across all compared series so multi-user X-axes align!
    if series_list:
        min_t = min(s["trajectory"][0]["t"] for s in series_list if s["trajectory"])
        max_t = max(s["trajectory"][-1]["t"] for s in series_list if s["trajectory"])
    else:
        max_t = int(now_utc.timestamp() * 1000)
        min_t = max_t - 86_400_000

    c_start = config.get("contest_start")
    c_end = config.get("contest_end")

    return {
        "ok": True,
        "window_label": window_spec["label"],
        "min_ts": min_t,
        "max_ts": max_t,
        "contest_active": bool(c_start and c_end),
        "series": series_list,
    }
