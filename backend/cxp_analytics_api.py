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
    "ai_chat",
    "reaction",
    "gamble",
    "steal",
    "trivia",
    "triad",
    "clicker",
    "build",
    "curio",
    "achievement",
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

    try:
        from achievements_engine import schedule_counter_and_achievement_check

        schedule_counter_and_achievement_check(
            caller_id, "cmd_history", delta=1, display_name=auth_user.get("display_name")
        )
    except Exception:
        pass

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


@cxp_analytics_router.get("/game-leaderboards")
async def get_all_game_leaderboards(
    limit: int = Query(default=25, ge=5, le=50),
    auth_user: dict = Depends(get_authenticated_user),
):
    """Return leaderboards for every game & feature in the Mini App in a single unified response."""
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    from achievements_engine import ACHIEVEMENTS_CATALOG, schedule_counter_and_achievement_check

    schedule_counter_and_achievement_check(
        int(auth_user["user_id"]),
        "cmd_leaderboard",
        delta=1,
        display_name=auth_user.get("display_name"),
    )

    triad_lb = await db.get_triad_leaderboard(limit=limit)

    async with db.pool.acquire() as conn:
        # 2. Symm Slots Leaderboard
        slots_rows = await conn.fetch(
            """
            SELECT s.user_id, s.total_pulls, s.total_spins_spent, s.total_wins,
                   s.total_jackpots, s.total_raids, s.biggest_win_cxp, s.biggest_bet_cxp,
                   s.total_won_cxp, s.equipped_skin,
                   u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp
            FROM slots_user_state s
            JOIN users u ON u.user_id = s.user_id
            WHERE s.total_spins_spent > 0
            ORDER BY s.total_won_cxp DESC, s.biggest_win_cxp DESC
            LIMIT $1
            """,
            limit,
        )
        slots_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "total_won_cxp": int(r["total_won_cxp"] or 0),
                "biggest_win_cxp": int(r["biggest_win_cxp"] or 0),
                "biggest_bet_cxp": int(r["biggest_bet_cxp"] or 0),
                "total_jackpots": int(r["total_jackpots"] or 0),
                "total_raids": int(r["total_raids"] or 0),
                "total_spins_spent": int(r["total_spins_spent"] or 0),
            }
            for i, r in enumerate(slots_rows)
        ]

        # 3. CXP Clicker Leaderboard
        clicker_rows = await conn.fetch(
            """
            SELECT c.user_id, c.total_taps, c.total_crits, c.total_orbs,
                   (c.total_tap_cxp + c.total_bank_cxp) AS total_earned_cxp,
                   c.equipped_colorway,
                   u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp
            FROM clicker_user_state c
            JOIN users u ON u.user_id = c.user_id
            WHERE c.total_taps > 0 OR c.total_bank_cxp > 0
            ORDER BY (c.total_tap_cxp + c.total_bank_cxp) DESC, c.total_taps DESC
            LIMIT $1
            """,
            limit,
        )
        clicker_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "total_earned_cxp": int(r["total_earned_cxp"] or 0),
                "total_taps": int(r["total_taps"] or 0),
                "total_crits": int(r["total_crits"] or 0),
                "total_orbs": int(r["total_orbs"] or 0),
            }
            for i, r in enumerate(clicker_rows)
        ]

        # 4. Stealing, Shields & Traps Leaderboard
        steal_rows = await conn.fetch(
            """
            SELECT s.user_id, s.steals_succeeded, s.targeted_steals,
                   s.total_stolen_cxp, s.shields_triggered, s.traps_triggered,
                   s.trap_reversed_cxp,
                   u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp
            FROM steal_user_state s
            JOIN users u ON u.user_id = s.user_id
            WHERE s.total_stolen_cxp > 0 OR s.traps_triggered > 0 OR s.shields_triggered > 0 OR s.steals_succeeded > 0
            ORDER BY (s.total_stolen_cxp + s.trap_reversed_cxp) DESC, s.steals_succeeded DESC
            LIMIT $1
            """,
            limit,
        )
        steal_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "combined_haul_cxp": int((r["total_stolen_cxp"] or 0) + (r["trap_reversed_cxp"] or 0)),
                "total_stolen_cxp": int(r["total_stolen_cxp"] or 0),
                "steals_succeeded": int(r["steals_succeeded"] or 0),
                "targeted_steals": int(r["targeted_steals"] or 0),
                "traps_triggered": int(r["traps_triggered"] or 0),
                "trap_reversed_cxp": int(r["trap_reversed_cxp"] or 0),
                "shields_triggered": int(r["shields_triggered"] or 0),
            }
            for i, r in enumerate(steal_rows)
        ]
        # Fallback to cxp_history steal stats if `steal_user_state` hasn't been populated yet for legacy thieves
        if not steal_lb:
            leg_steal = await conn.fetch(
                """
                SELECT h.user_id,
                       COUNT(*) FILTER (WHERE h.sub_type = 'stole' AND h.delta_cxp > 0) AS steals_won,
                       COALESCE(SUM(CASE WHEN h.delta_cxp > 0 THEN h.delta_cxp ELSE 0 END), 0) AS haul_cxp,
                       u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp
                FROM cxp_history h
                JOIN users u ON u.user_id = h.user_id
                WHERE h.category = 'steal'
                GROUP BY h.user_id, u.display_name, u.username, u.cxp
                HAVING COALESCE(SUM(CASE WHEN h.delta_cxp > 0 THEN h.delta_cxp ELSE 0 END), 0) > 0
                ORDER BY haul_cxp DESC
                LIMIT $1
                """,
                limit,
            )
            steal_lb = [
                {
                    "rank": i + 1,
                    "user_id": int(r["user_id"]),
                    "display_name": _display_name_for(dict(r)),
                    "username": r["username"],
                    "level": calculate_level(max(0, int(r["cxp"] or 0))),
                    "combined_haul_cxp": int(r["haul_cxp"] or 0),
                    "total_stolen_cxp": int(r["haul_cxp"] or 0),
                    "steals_succeeded": int(r["steals_won"] or 0),
                    "targeted_steals": 0,
                    "traps_triggered": 0,
                    "trap_reversed_cxp": 0,
                    "shields_triggered": 0,
                }
                for i, r in enumerate(leg_steal)
            ]

        # 5. Group Trivia Leaderboard
        trivia_rows = await conn.fetch(
            """
            WITH participants AS (
                SELECT asker_id AS uid FROM questions WHERE asker_id IS NOT NULL
                UNION
                SELECT winner_id AS uid FROM questions WHERE winner_id IS NOT NULL
            )
            SELECT p.uid AS user_id,
                   (SELECT COUNT(*) FROM questions q WHERE q.winner_id = p.uid AND q.status = 'answered') AS wins,
                   (SELECT COALESCE(SUM(q.prize_cxp), 0) FROM questions q WHERE q.winner_id = p.uid AND q.status = 'answered') AS prize_won_cxp,
                   (SELECT COUNT(*) FROM questions q WHERE q.asker_id = p.uid) AS hosted,
                   (SELECT COALESCE(SUM(q.collected_cxp), 0) FROM questions q WHERE q.asker_id = p.uid) AS fees_cxp,
                   u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp
            FROM participants p
            JOIN users u ON u.user_id = p.uid
            ORDER BY wins DESC, prize_won_cxp DESC, hosted DESC
            LIMIT $1
            """,
            limit,
        )
        trivia_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "wins": int(r["wins"] or 0),
                "prize_won_cxp": int(r["prize_won_cxp"] or 0),
                "hosted": int(r["hosted"] or 0),
                "fees_cxp": int(r["fees_cxp"] or 0),
            }
            for i, r in enumerate(trivia_rows)
        ]

        # 6. Top Achievement Hunters Leaderboard
        ach_hunter_rows = await conn.fetch(
            """
            SELECT ua.user_id,
                   COUNT(*) AS unlocked_count,
                   COALESCE(SUM(ua.reward_cxp), 0) AS bonus_cxp_earned,
                   MAX(ua.unlocked_at) AS latest_unlock,
                   u.display_name,
                   u.username,
                   COALESCE(u.cxp, 0) AS cxp
            FROM user_achievements ua
            JOIN users u ON u.user_id = ua.user_id
            LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
            WHERE cl.channel_id IS NULL
              AND (u.is_blacklisted = FALSE OR u.is_blacklisted IS NULL)
              AND u.user_id > 0
            GROUP BY ua.user_id, u.display_name, u.username, u.cxp
            ORDER BY unlocked_count DESC, bonus_cxp_earned DESC, latest_unlock ASC
            LIMIT $1
            """,
            limit,
        )
        achievements_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "unlocked_count": int(r["unlocked_count"] or 0),
                "total_achievements": len(ACHIEVEMENTS_CATALOG),
                "bonus_cxp_earned": int(r["bonus_cxp_earned"] or 0),
            }
            for i, r in enumerate(ach_hunter_rows)
        ]

        # 7. Curios Collector Leaderboard
        ach_curio_rows = await conn.fetch(
            """
            SELECT u.user_id, u.display_name, u.username, COALESCE(u.cxp, 0) AS cxp,
                   (SELECT COUNT(*) FROM user_achievements ua WHERE ua.user_id = u.user_id) AS ach_count,
                   (SELECT COALESCE(SUM(ua.reward_cxp), 0) FROM user_achievements ua WHERE ua.user_id = u.user_id) AS ach_cxp,
                   (SELECT COUNT(DISTINCT uc.curio_key) FROM user_curios uc WHERE uc.owner_user_id = u.user_id) AS unique_curios,
                   (SELECT COUNT(*) FROM user_curios uc WHERE uc.gifted_by_user_id = u.user_id AND uc.owner_user_id != u.user_id) AS gifts_sent
            FROM users u
            LEFT JOIN channel_links cl ON u.user_id = cl.channel_id
            WHERE cl.channel_id IS NULL AND u.user_id > 0
            ORDER BY ach_count DESC, unique_curios DESC, gifts_sent DESC, COALESCE(u.cxp, 0) DESC
            LIMIT $1
            """,
            limit,
        )
        collectors_lb = [
            {
                "rank": i + 1,
                "user_id": int(r["user_id"]),
                "display_name": _display_name_for(dict(r)),
                "username": r["username"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
                "ach_count": int(r["ach_count"] or 0),
                "ach_total": len(ACHIEVEMENTS_CATALOG),
                "ach_cxp": int(r["ach_cxp"] or 0),
                "unique_curios": int(r["unique_curios"] or 0),
                "gifts_sent": int(r["gifts_sent"] or 0),
            }
            for i, r in enumerate(ach_curio_rows)
            if int(r["ach_count"] or 0) > 0 or int(r["unique_curios"] or 0) > 0 or int(r["cxp"] or 0) > 0
        ]

    for i, item in enumerate(triad_lb):
        item["rank"] = i + 1
        item["level"] = calculate_level(max(0, int(item.get("cxp") or 0)))

    return {
        "ok": True,
        "games": {
            "triad": triad_lb,
            "slots": slots_lb,
            "clicker": clicker_lb,
            "steal": steal_lb,
            "trivia": trivia_lb,
            "achievements": achievements_lb,
            "collectors": collectors_lb,
        },
    }


def _describe_cxp_activity_row(
    category: str,
    sub_type: str | None,
    delta_cxp: int,
    counterparty_name: str | None,
    metadata: dict[str, Any],
) -> str:
    cat = (category or "other").lower()
    sub = (sub_type or "").lower()
    cp = counterparty_name or "a citizen"

    if cat == "message":
        return "Group chat message"
    if cat == "donation":
        amt = metadata.get("amount_usd")
        return f"Community Donation thank-you gift (${amt})" if amt else "Community Donation thank-you gift"
    if cat == "ai_chat":
        if metadata.get("generated_image"):
            return "AI Chat bonus (image studio)"
        return "AI Chat bonus"
    if cat == "reaction":
        return f"Positive reaction from {cp}" if delta_cxp >= 0 else f"Negative reaction from {cp}"
    if cat == "gamble":
        if sub == "progressive_jackpot":
            return "Symm Slots Progressive Community Jackpot!"
        if sub == "vault_raid":
            return "Symm Slots Piggy Vault Raid"
        if sub in ("pity_bonus", "hype_bonus", "hype_chest"):
            return "Symm Slots Pity Surge Bonus"
        if sub == "fever_win":
            return f"Symm Slots Fever Overdrive ({metadata.get('fever_mult', 2)}×)"
        if sub == "double_up_win":
            return f"Symm Slots Double-or-Dust WIN (Flip #{metadata.get('flip_number', 1)})"
        if sub == "double_up_loss":
            return "Symm Slots Double-or-Dust busted"
        if sub == "symm_jackpot_tax":
            return "Smug 1 CXP Jackpot Symmetry Tax → symm"
        if sub == "symm_jackpot_tax_recv":
            return f"Smug 1 CXP Jackpot Tax from {cp}"
        if sub == "milestone_bonus":
            return "Symm Slots milestone bonus"
        if sub == "upgrade_buy":
            return "Symm Slots machine upgrade"
        if sub == "skin_buy":
            return "Symm Slots cabinet skin"
        if sub == "win":
            return f"Symm Slots win ({metadata.get('spins', 1)}×)"
        if sub == "partial":
            return f"Symm Slots partial return ({metadata.get('spins', 1)}×)"
        if sub == "loss":
            return f"Symm Slots spin ({metadata.get('spins', 1)}×)"
        return "Symm Slots"
    if cat == "triad":
        if sub == "pack_buy":
            return "Symm Triad card pack"
        if sub == "scrap":
            return "Symm Triad card scrap"
        if sub == "cosmetic_buy":
            return "Symm Triad board/deck style"
        if "story" in sub:
            return "Symm Triad Story reward"
        if "practice" in sub:
            return "Symm Triad Bot Practice"
        return "Symm Triad duel"
    if cat == "clicker":
        if sub == "upgrade_buy":
            return "CXP Clicker upgrade"
        if sub == "cosmetic_buy":
            return "CXP Clicker button style"
        if sub == "bank_collect":
            return "CXP Clicker bank cashout"
        return "CXP Clicker taps"
    if cat == "build":
        if sub == "harvest":
            return "Districts vault harvest"
        if sub == "raid_win":
            return f"Districts raid vs. {cp}" if counterparty_name else "Districts raid victory"
        if sub == "construct":
            return "Districts construction"
        if sub == "upgrade":
            return "Districts structure upgrade"
        if sub in ("train", "train_drone"):
            return "Districts drone fleet training"
        if sub == "shield":
            return "Districts Peace Shield"
        if sub in ("tech", "tech_upgrade"):
            return "Districts tech upgrade"
        if sub == "cosmetic":
            return "Districts biome / core style"
        return "Districts activity"
    if cat == "steal":
        if sub == "stole":
            return f"Heist from {cp}"
        if sub == "robbed":
            return f"Robbed by {cp}"
        if sub == "trap_reversed":
            return f"Reversal Trap triggered on {cp}"
        if sub == "targeted_fee":
            return f"Targeted heist fee ({cp})"
        if sub == "upgrade_buy":
            return "CXP Heists upgrade"
        if sub == "item_buy":
            return "Vault defense item"
        return "CXP Heists"
    if cat == "trivia":
        if sub == "win":
            return "Quiz Show winning answer"
        if sub == "wrong_guess":
            return "Quiz Show guess"
        if sub == "escrow_prize":
            return "Quiz Show hosted prize"
        if sub == "cancel_refund":
            return "Quiz Show prize refund"
        if sub == "host_fees":
            return "Quiz Show host fees"
        return "Quiz Show"
    if cat == "curio":
        if sub == "app_theme_buy":
            return f"Unlocked color ({metadata.get('theme_key', 'color')})"
        if sub == "app_bg_buy":
            return f"Unlocked background ({metadata.get('bg_key', 'background')})"
        if sub == "title_buy":
            return f"Unlocked title ({metadata.get('title_key', 'title')})"
        if sub == "gift_buy":
            return f"Sent curio gift to {cp}"
        if sub == "self_buy":
            return f"Collected {metadata.get('curio_name', 'curio')}"
        return "Symmetrical Store"
    if cat == "achievement":
        return "Achievement bonus"
    if cat == "give":
        return f"CXP gift from {cp}" if delta_cxp >= 0 else f"CXP gift sent to {cp}"
    if cat == "admin_give":
        return "Admin CXP grant" if delta_cxp >= 0 else "Admin CXP adjustment"
    return (sub or cat).replace("_", " ").title()


@cxp_analytics_router.get("/activity")
async def get_cxp_activity_log(
    category: str = Query(default="all"),
    limit: int = Query(default=60, ge=10, le=150),
    offset: int = Query(default=0, ge=0, le=5000),
    auth_user: dict = Depends(get_authenticated_user),
):
    """Live chronological log of the authenticated user's +/- CXP ledger events across app & chat."""
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid = int(auth_user["user_id"])
    cat_filter = (category or "all").strip().lower()
    if cat_filter != "all" and cat_filter not in KNOWN_CATEGORIES:
        cat_filter = "all"

    async with db.pool.acquire() as conn:
        cur_cxp = int(
            await conn.fetchval("SELECT COALESCE(cxp, 0) FROM users WHERE user_id = $1", uid)
            or 0
        )
        if cat_filter == "all":
            total_count = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::int FROM cxp_history WHERE user_id = $1",
                    uid,
                )
                or 0
            )
            rows = await conn.fetch(
                """
                SELECT h.id, h.delta_cxp, h.balance_after, h.category, h.sub_type,
                       h.counterparty_id, h.metadata, h.created_at,
                       cu.display_name AS cp_display_name, cu.username AS cp_username
                FROM cxp_history h
                LEFT JOIN users cu ON cu.user_id = h.counterparty_id
                WHERE h.user_id = $1
                ORDER BY h.created_at DESC, h.id DESC
                LIMIT $2 OFFSET $3
                """,
                uid,
                int(limit),
                int(offset),
            )
        else:
            total_count = int(
                await conn.fetchval(
                    "SELECT COUNT(*)::int FROM cxp_history WHERE user_id = $1 AND category = $2",
                    uid,
                    cat_filter,
                )
                or 0
            )
            rows = await conn.fetch(
                """
                SELECT h.id, h.delta_cxp, h.balance_after, h.category, h.sub_type,
                       h.counterparty_id, h.metadata, h.created_at,
                       cu.display_name AS cp_display_name, cu.username AS cp_username
                FROM cxp_history h
                LEFT JOIN users cu ON cu.user_id = h.counterparty_id
                WHERE h.user_id = $1 AND h.category = $2
                ORDER BY h.created_at DESC, h.id DESC
                LIMIT $3 OFFSET $4
                """,
                uid,
                cat_filter,
                int(limit),
                int(offset),
            )

    items: list[dict[str, Any]] = []
    for r in rows:
        meta = r["metadata"]
        if isinstance(meta, str):
            try:
                import json as _json
                meta = _json.loads(meta)
            except Exception:
                meta = {}
        if not isinstance(meta, dict):
            meta = {}
        cp_name = None
        if r["counterparty_id"]:
            dn = (r["cp_display_name"] or "").strip()
            un = (r["cp_username"] or "").strip().lstrip("@")
            cp_name = dn or (f"@{un}" if un else f"User {r['counterparty_id']}")
        cat_k = r["category"] if r["category"] in KNOWN_CATEGORIES else "other"
        delta = int(r["delta_cxp"] or 0)
        items.append(
            {
                "id": int(r["id"]),
                "delta_cxp": delta,
                "balance_after": int(r["balance_after"] or 0),
                "category": cat_k,
                "sub_type": r["sub_type"],
                "counterparty_id": int(r["counterparty_id"]) if r["counterparty_id"] else None,
                "counterparty_name": cp_name,
                "summary": _describe_cxp_activity_row(cat_k, r["sub_type"], delta, cp_name, meta),
                "created_at": r["created_at"].isoformat() if r["created_at"] else "",
            }
        )

    return {
        "ok": True,
        "cxp": cur_cxp,
        "total_count": total_count,
        "category": cat_filter,
        "items": items,
    }
