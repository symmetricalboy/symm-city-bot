"""
Build — FastAPI Router (`/api/build/...`) for symm.city's RTS / City-Builder.

Endpoints:
  GET  /api/build/state                 - Lazy-ticks city resources, returns full state + catalog + targets + logs + leaderboard
  POST /api/build/rename                - Rename your Neon District
  POST /api/build/construct             - Construct a building on (r, c)
  POST /api/build/upgrade               - Upgrade a building on (r, c)
  POST /api/build/move                  - Free reposition of a building to optimize symmetry & adjacency
  POST /api/build/demolish              - Demolish a building for 50% Alloy refund
  POST /api/build/harvest               - Bank accrued Vault CXP into users.cxp (category='build')
  POST /api/build/train                 - Train Scout, EMP, or Siege drones
  POST /api/build/shield                - Activate a 12-hour Peace Shield
  POST /api/build/raid                  - Launch a 3-wave RTS Drone Raid against a rival citizen's unharvested vault
  GET  /api/build/scout/{target_uid}    - Scout a rival citizen's live 6x6 district grid
  POST /api/build/tech                  - Purchase a permanent City Tech Upgrade
  POST /api/build/cosmetic              - Purchase or equip a Grid Biome or Nexus Core Skin
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from achievements_engine import schedule_achievement_check
from build_catalog import (
    BIOME_BY_KEY,
    BUILD_BIOMES,
    BUILD_CATEGORIES,
    BUILD_CORE_SKINS,
    BUILD_TECH_UPGRADES,
    BUILDING_BY_KEY,
    BUILDINGS_CATALOG,
    CORE_SKIN_BY_KEY,
    DRONE_BY_KEY,
    DRONE_UNITS,
    GRID_COLS,
    GRID_ROWS,
    MAX_BUILDING_LEVEL,
    PEACE_SHIELD_COST_CXP,
    PEACE_SHIELD_HOURS,
    POST_RAID_SHIELD_HOURS,
    RAID_COOLDOWN_MINUTES,
    TECH_BY_KEY,
)
from build_engine import (
    accrue_passive_resources,
    building_upgrade_cost,
    compute_city_metrics,
    default_drones,
    default_starter_grid,
    default_upgrades,
    simulate_drone_raid,
    tech_upgrade_cost,
)
from database import db
from group_announcer import schedule_group_announcement
from mini_app_auth import get_authenticated_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/build", tags=["build"])


class RenameCityRequest(BaseModel):
    city_name: str = Field(min_length=2, max_length=32)


class ConstructRequest(BaseModel):
    r: int = Field(ge=0, le=GRID_ROWS - 1)
    c: int = Field(ge=0, le=GRID_COLS - 1)
    building_key: str = Field(min_length=1, max_length=40)


class TileCoordRequest(BaseModel):
    r: int = Field(ge=0, le=GRID_ROWS - 1)
    c: int = Field(ge=0, le=GRID_COLS - 1)


class MoveTileRequest(BaseModel):
    from_r: int = Field(ge=0, le=GRID_ROWS - 1)
    from_c: int = Field(ge=0, le=GRID_COLS - 1)
    to_r: int = Field(ge=0, le=GRID_ROWS - 1)
    to_c: int = Field(ge=0, le=GRID_COLS - 1)


class TrainDroneRequest(BaseModel):
    unit_key: str = Field(min_length=1, max_length=24)
    count: int = Field(default=1, ge=1, le=20)


class RaidTargetRequest(BaseModel):
    target_user_id: int = Field(gt=0)


class TechUpgradeRequest(BaseModel):
    tech_key: str = Field(min_length=1, max_length=40)


class CosmeticRequest(BaseModel):
    kind: str = Field(pattern="^(biome|core)$")
    item_key: str = Field(min_length=1, max_length=40)


def _parse_json(val: Any, fallback: Any) -> Any:
    if val is None:
        return fallback
    if isinstance(val, (dict, list)):
        return val
    try:
        return json.loads(val)
    except Exception:
        return fallback


async def _ensure_and_tick_city(conn, user_id: int, display_name: str = "Citizen") -> dict[str, Any]:
    """Load (or create) a citizen's Build city row and lazily accrue passive Alloy & Vault CXP."""
    row = await conn.fetchrow("SELECT * FROM build_cities WHERE user_id = $1 FOR UPDATE", user_id)
    now = datetime.now(timezone.utc)

    if not row:
        starter_grid = default_starter_grid()
        starter_drones = default_drones()
        starter_up = default_upgrades()
        metrics = compute_city_metrics(starter_grid, starter_up, starter_drones)
        default_name = f"{display_name[:22]}'s District" if display_name else "Neon District"
        row = await conn.fetchrow(
            """
            INSERT INTO build_cities (
                user_id, city_name, grid_json, alloy, vault_cxp, last_tick_at,
                drones_json, upgrades_json, prosperity_score, symmetry_pct, district_level
            )
            VALUES ($1, $2, $3::jsonb, 260, 0, $4, $5::jsonb, $6::jsonb, $7, $8, $9)
            RETURNING *
            """,
            user_id,
            default_name[:32],
            json.dumps(starter_grid),
            now,
            json.dumps(starter_drones),
            json.dumps(starter_up),
            metrics["prosperity_score"],
            metrics["symmetry_pct"],
            metrics["district_level"],
        )

    city = dict(row)
    grid = _parse_json(city.get("grid_json"), default_starter_grid())
    drones = _parse_json(city.get("drones_json"), default_drones())
    upgrades = _parse_json(city.get("upgrades_json"), default_upgrades())
    metrics = compute_city_metrics(grid, upgrades, drones)

    new_alloy, new_vault, elapsed = accrue_passive_resources(
        float(city.get("alloy") or 0),
        float(city.get("vault_cxp") or 0),
        city.get("last_tick_at"),
        metrics,
        now=now,
    )

    if elapsed > 2.0 or city.get("prosperity_score") != metrics["prosperity_score"]:
        await conn.execute(
            """
            UPDATE build_cities
            SET alloy = $2,
                vault_cxp = $3,
                last_tick_at = $4,
                prosperity_score = $5,
                symmetry_pct = $6,
                district_level = $7,
                updated_at = $4
            WHERE user_id = $1
            """,
            user_id,
            new_alloy,
            new_vault,
            now,
            metrics["prosperity_score"],
            metrics["symmetry_pct"],
            metrics["district_level"],
        )
        city["alloy"] = new_alloy
        city["vault_cxp"] = new_vault
        city["last_tick_at"] = now
        city["prosperity_score"] = metrics["prosperity_score"]
        city["symmetry_pct"] = metrics["symmetry_pct"]
        city["district_level"] = metrics["district_level"]

    city["grid"] = grid
    city["drones"] = drones
    city["upgrades"] = upgrades
    city["metrics"] = metrics
    return city


def _serialize_city(city: dict[str, Any], now: datetime) -> dict[str, Any]:
    shield_until = city.get("shield_until")
    if shield_until and shield_until.tzinfo is None:
        shield_until = shield_until.replace(tzinfo=timezone.utc)
    shield_sec = max(0, int((shield_until - now).total_seconds())) if shield_until and shield_until > now else 0

    last_raid_at = city.get("last_raid_at")
    if last_raid_at and last_raid_at.tzinfo is None:
        last_raid_at = last_raid_at.replace(tzinfo=timezone.utc)
    cooldown_end = (last_raid_at + timedelta(minutes=RAID_COOLDOWN_MINUTES)) if last_raid_at else None
    raid_cd_sec = max(0, int((cooldown_end - now).total_seconds())) if cooldown_end and cooldown_end > now else 0

    m = city["metrics"]
    return {
        "user_id": int(city["user_id"]),
        "city_name": city.get("city_name") or "Neon District",
        "alloy": int(round(float(city.get("alloy") or 0))),
        "vault_cxp": round(float(city.get("vault_cxp") or 0), 2),
        "equipped_biome": city.get("equipped_biome") or "neon_asphalt",
        "unlocked_biomes": list(city.get("unlocked_biomes") or ["neon_asphalt"]),
        "equipped_core": city.get("equipped_core") or "emerald_crystal",
        "unlocked_cores": list(city.get("unlocked_cores") or ["emerald_crystal"]),
        "shield_seconds_remaining": shield_sec,
        "raid_cooldown_seconds": raid_cd_sec,
        "raid_wins": int(city.get("raid_wins") or 0),
        "raid_losses": int(city.get("raid_losses") or 0),
        "defenses_won": int(city.get("defenses_won") or 0),
        "total_cxp_harvested": int(city.get("total_cxp_harvested") or 0),
        "total_cxp_looted": int(city.get("total_cxp_looted") or 0),
        "upgrades": city["upgrades"],
        **m,
    }


async def _fetch_raid_targets(conn, my_user_id: int, now: datetime) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT b.*,
               COALESCE(u.display_name, u.username, 'Citizen ' || b.user_id::text) AS display_name,
               u.username
        FROM build_cities b
        LEFT JOIN users u ON u.user_id = b.user_id
        WHERE b.user_id <> $1
        ORDER BY b.prosperity_score DESC, b.vault_cxp DESC
        LIMIT 24
        """,
        my_user_id,
    )
    out: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        grid = _parse_json(d.get("grid_json"), [])
        drones = _parse_json(d.get("drones_json"), {})
        upgrades = _parse_json(d.get("upgrades_json"), {})
        m = compute_city_metrics(grid, upgrades, drones)
        est_alloy, est_vault, _ = accrue_passive_resources(
            float(d.get("alloy") or 0),
            float(d.get("vault_cxp") or 0),
            d.get("last_tick_at"),
            m,
            now=now,
        )
        su = d.get("shield_until")
        if su and su.tzinfo is None:
            su = su.replace(tzinfo=timezone.utc)
        shield_sec = max(0, int((su - now).total_seconds())) if su and su > now else 0
        out.append(
            {
                "user_id": int(d["user_id"]),
                "display_name": d["display_name"],
                "username": d.get("username"),
                "city_name": d.get("city_name") or "Neon District",
                "district_level": m["district_level"],
                "prosperity_score": m["prosperity_score"],
                "defense_power": m["defense_power"],
                "symmetry_pct": m["symmetry_pct"],
                "est_vault_cxp": int(round(est_vault)),
                "est_alloy": int(round(est_alloy)),
                "equipped_biome": d.get("equipped_biome") or "neon_asphalt",
                "shield_seconds_remaining": shield_sec,
            }
        )
    return out


async def _build_full_state_payload(user_id: int, display_name: str) -> dict[str, Any]:
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable")
    now = datetime.now(timezone.utc)
    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, user_id, display_name)
            cxp_row = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1", user_id)
            user_cxp = int(cxp_row["cxp"]) if cxp_row else 0
            targets = await _fetch_raid_targets(conn, user_id, now)

    lb = await db.get_build_leaderboard(limit=30)
    logs_raw = await db.get_build_raid_logs(user_id, limit=16)
    raid_logs = []
    for lg in logs_raw:
        raid_logs.append(
            {
                "id": int(lg["id"]),
                "attacker_id": int(lg["attacker_id"]),
                "defender_id": int(lg["defender_id"]),
                "attacker_name": lg["attacker_name"],
                "defender_name": lg["defender_name"],
                "attacker_power": int(lg["attacker_power"]),
                "defender_power": int(lg["defender_power"]),
                "attacker_won": bool(lg["attacker_won"]),
                "cxp_looted": int(lg["cxp_looted"]),
                "victory_bonus_cxp": int(lg["victory_bonus_cxp"]),
                "alloy_looted": int(lg["alloy_looted"]),
                "salvage_alloy": int(lg["salvage_alloy"]),
                "drones_lost": _parse_json(lg.get("drones_lost_json"), {}),
                "waves": _parse_json(lg.get("waves_json"), []),
                "created_at": lg["created_at"].isoformat() if lg.get("created_at") else "",
            }
        )

    # Include live upgrade cost hints on tech items
    up_map = city["upgrades"]
    tech_catalog = []
    for t in BUILD_TECH_UPGRADES:
        cur_lvl = int(up_map.get(t["key"], 0))
        next_cxp, next_alloy = tech_upgrade_cost(t["key"], cur_lvl + 1)
        tech_catalog.append(
            {
                **t,
                "current_level": cur_lvl,
                "next_cxp_cost": next_cxp,
                "next_alloy_cost": next_alloy,
            }
        )

    return {
        "user": {
            "user_id": user_id,
            "display_name": display_name,
            "cxp": user_cxp,
        },
        "city": _serialize_city(city, now),
        "catalog": {
            "grid_rows": GRID_ROWS,
            "grid_cols": GRID_COLS,
            "max_building_level": MAX_BUILDING_LEVEL,
            "categories": BUILD_CATEGORIES,
            "buildings": BUILDINGS_CATALOG,
            "drones": DRONE_UNITS,
            "tech_upgrades": tech_catalog,
            "biomes": BUILD_BIOMES,
            "core_skins": BUILD_CORE_SKINS,
            "peace_shield_cost_cxp": PEACE_SHIELD_COST_CXP,
            "peace_shield_hours": PEACE_SHIELD_HOURS,
        },
        "raid_targets": targets,
        "raid_logs": raid_logs,
        "leaderboard": lb,
    }


@router.get("/state")
async def get_build_state(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    return await _build_full_state_payload(uid, name)


@router.post("/rename")
async def rename_city(
    body: RenameCityRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    clean_name = " ".join(body.city_name.strip().split())[:32]
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="City name must be at least 2 characters.")
    async with db.pool.acquire() as conn:
        await conn.execute(
            "UPDATE build_cities SET city_name = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1",
            uid,
            clean_name,
        )
    return {"ok": True, "city_name": clean_name}


@router.post("/construct")
async def construct_building(
    body: ConstructRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    if body.building_key not in BUILDING_BY_KEY:
        raise HTTPException(status_code=400, detail="Unknown building type.")

    cxp_cost, alloy_cost = building_upgrade_cost(body.building_key, 1)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            grid = list(city["grid"])
            if any(int(t["r"]) == body.r and int(t["c"]) == body.c for t in grid):
                raise HTTPException(status_code=400, detail="That tile is already occupied.")

            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy to build.")

            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            if cur_cxp < cxp_cost:
                raise HTTPException(status_code=400, detail=f"Need {cxp_cost:,} CXP to build.")

            new_cxp = cur_cxp - cxp_cost
            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'construct')
                """,
                uid,
                -cxp_cost,
                new_cxp,
            )

            grid.append({"r": body.r, "c": body.c, "type": body.building_key, "level": 1})
            new_alloy = float(city["alloy"]) - alloy_cost
            metrics = compute_city_metrics(grid, city["upgrades"], city["drones"])

            await conn.execute(
                """
                UPDATE build_cities
                SET grid_json = $2::jsonb,
                    alloy = $3,
                    prosperity_score = $4,
                    symmetry_pct = $5,
                    district_level = $6,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(grid),
                new_alloy,
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "cost_cxp": cxp_cost, "cost_alloy": alloy_cost, "state": state}


@router.post("/upgrade")
async def upgrade_building(
    body: TileCoordRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            grid = list(city["grid"])
            target = next((t for t in grid if int(t["r"]) == body.r and int(t["c"]) == body.c), None)
            if not target:
                raise HTTPException(status_code=404, detail="No building on that tile.")
            cur_lvl = int(target.get("level", 1))
            if cur_lvl >= MAX_BUILDING_LEVEL:
                raise HTTPException(status_code=400, detail="Building is already at max level (10).")

            next_lvl = cur_lvl + 1
            cxp_cost, alloy_cost = building_upgrade_cost(target["type"], next_lvl)
            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy to upgrade.")

            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            if cur_cxp < cxp_cost:
                raise HTTPException(status_code=400, detail=f"Need {cxp_cost:,} CXP to upgrade.")

            new_cxp = cur_cxp - cxp_cost
            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'construct')
                """,
                uid,
                -cxp_cost,
                new_cxp,
            )

            target["level"] = next_lvl
            new_alloy = float(city["alloy"]) - alloy_cost
            metrics = compute_city_metrics(grid, city["upgrades"], city["drones"])

            await conn.execute(
                """
                UPDATE build_cities
                SET grid_json = $2::jsonb,
                    alloy = $3,
                    prosperity_score = $4,
                    symmetry_pct = $5,
                    district_level = $6,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(grid),
                new_alloy,
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "new_level": next_lvl, "state": state}


@router.post("/move")
async def move_building(
    body: MoveTileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            grid = list(city["grid"])
            src = next((t for t in grid if int(t["r"]) == body.from_r and int(t["c"]) == body.from_c), None)
            if not src:
                raise HTTPException(status_code=404, detail="No building at source tile.")
            dst = next((t for t in grid if int(t["r"]) == body.to_r and int(t["c"]) == body.to_c), None)
            if dst:
                # Swap seamlessly!
                dst["r"], dst["c"] = body.from_r, body.from_c
            src["r"], src["c"] = body.to_r, body.to_c
            metrics = compute_city_metrics(grid, city["upgrades"], city["drones"])
            await conn.execute(
                """
                UPDATE build_cities
                SET grid_json = $2::jsonb,
                    prosperity_score = $3,
                    symmetry_pct = $4,
                    district_level = $5,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(grid),
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "state": state}


@router.post("/demolish")
async def demolish_building(
    body: TileCoordRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            grid = list(city["grid"])
            target = next((t for t in grid if int(t["r"]) == body.r and int(t["c"]) == body.c), None)
            if not target:
                raise HTTPException(status_code=404, detail="No building on that tile.")
            _, base_alloy = building_upgrade_cost(target["type"], int(target.get("level", 1)))
            refund_alloy = int(round(base_alloy * 0.5))
            grid = [t for t in grid if not (int(t["r"]) == body.r and int(t["c"]) == body.c)]
            metrics = compute_city_metrics(grid, city["upgrades"], city["drones"])
            new_alloy = min(float(metrics["alloy_cap"]), float(city["alloy"]) + refund_alloy)
            await conn.execute(
                """
                UPDATE build_cities
                SET grid_json = $2::jsonb,
                    alloy = $3,
                    prosperity_score = $4,
                    symmetry_pct = $5,
                    district_level = $6,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(grid),
                new_alloy,
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "refund_alloy": refund_alloy, "state": state}


@router.post("/harvest")
async def harvest_vault(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            harvestable = int(float(city["vault_cxp"]))
            if harvestable < 1:
                raise HTTPException(status_code=400, detail="Vault needs at least 1 CXP before harvesting.")

            rem_vault = max(0.0, float(city["vault_cxp"]) - harvestable)
            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            new_cxp = cur_cxp + harvestable

            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'harvest')
                """,
                uid,
                harvestable,
                new_cxp,
            )
            await conn.execute(
                """
                UPDATE build_cities
                SET vault_cxp = $2,
                    total_cxp_harvested = total_cxp_harvested + $3,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                rem_vault,
                harvestable,
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "harvested_cxp": harvestable, "state": state}


@router.post("/train")
async def train_drones(
    body: TrainDroneRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    if body.unit_key not in DRONE_BY_KEY:
        raise HTTPException(status_code=400, detail="Unknown drone unit.")

    udef = DRONE_BY_KEY[body.unit_key]
    cxp_cost = int(udef["cxp_cost"]) * body.count
    alloy_cost = int(udef["alloy_cost"]) * body.count

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            drones = dict(city["drones"])
            cur_total = sum(int(v) for v in drones.values())
            cap = int(city["metrics"]["drone_cap"])
            if cur_total + body.count > cap:
                raise HTTPException(
                    status_code=400,
                    detail=f"Drone capacity full ({cur_total}/{cap}). Build or upgrade Drone Hangars!",
                )
            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy to train.")

            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            if cur_cxp < cxp_cost:
                raise HTTPException(status_code=400, detail=f"Need {cxp_cost:,} CXP to train.")

            new_cxp = cur_cxp - cxp_cost
            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'construct')
                """,
                uid,
                -cxp_cost,
                new_cxp,
            )

            drones[body.unit_key] = int(drones.get(body.unit_key, 0)) + body.count
            new_alloy = float(city["alloy"]) - alloy_cost
            await conn.execute(
                """
                UPDATE build_cities
                SET drones_json = $2::jsonb,
                    alloy = $3,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(drones),
                new_alloy,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "trained": body.count, "unit_key": body.unit_key, "state": state}


@router.post("/shield")
async def activate_peace_shield(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    now = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            await _ensure_and_tick_city(conn, uid, name)
            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            if cur_cxp < PEACE_SHIELD_COST_CXP:
                raise HTTPException(status_code=400, detail=f"Need {PEACE_SHIELD_COST_CXP:,} CXP for Peace Shield.")

            new_cxp = cur_cxp - PEACE_SHIELD_COST_CXP
            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'shield')
                """,
                uid,
                -PEACE_SHIELD_COST_CXP,
                new_cxp,
            )
            shield_until = now + timedelta(hours=PEACE_SHIELD_HOURS)
            await conn.execute(
                "UPDATE build_cities SET shield_until = $2, updated_at = $3 WHERE user_id = $1",
                uid,
                shield_until,
                now,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "shield_hours": PEACE_SHIELD_HOURS, "state": state}


@router.post("/raid")
async def launch_drone_raid(
    body: RaidTargetRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    target_uid = int(body.target_user_id)
    if target_uid == uid:
        raise HTTPException(status_code=400, detail="You cannot raid your own district!")

    now = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            # Lock in deterministic order to avoid deadlocks
            first_id, second_id = (uid, target_uid) if uid < target_uid else (target_uid, uid)
            first_city = await _ensure_and_tick_city(conn, first_id)
            second_city = await _ensure_and_tick_city(conn, second_id)
            atk_city = first_city if first_id == uid else second_city
            def_city = second_city if first_id == uid else first_city

            last_raid = atk_city.get("last_raid_at")
            if last_raid:
                if last_raid.tzinfo is None:
                    last_raid = last_raid.replace(tzinfo=timezone.utc)
                cd_end = last_raid + timedelta(minutes=RAID_COOLDOWN_MINUTES)
                if cd_end > now:
                    mins = max(1, int((cd_end - now).total_seconds() // 60) + 1)
                    raise HTTPException(status_code=400, detail=f"Drone squad recharging ({mins}m remaining).")

            su = def_city.get("shield_until")
            if su:
                if su.tzinfo is None:
                    su = su.replace(tzinfo=timezone.utc)
                if su > now:
                    raise HTTPException(status_code=400, detail="That district is protected by an active Aegis Shield!")

            drones = dict(atk_city["drones"])
            if sum(int(v) for v in drones.values()) <= 0:
                raise HTTPException(status_code=400, detail="Train at least 1 drone before launching a raid!")

            result = simulate_drone_raid(
                attacker_drones=drones,
                attacker_upgrades=atk_city["upgrades"],
                defender_metrics=def_city["metrics"],
                defender_vault_cxp=float(def_city["vault_cxp"]),
                defender_alloy=float(def_city["alloy"]),
            )

            # Subtract lost drones from attacker
            for uk, lost in result["drones_lost"].items():
                drones[uk] = max(0, int(drones.get(uk, 0)) - int(lost))

            total_gain_cxp = int(result["cxp_looted"]) + int(result["victory_bonus_cxp"])

            if result["attacker_won"]:
                # Credit attacker wallet with looted Vault CXP + Raid Victory Bounty
                urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                cur_cxp = int(urow["cxp"]) if urow else 0
                new_cxp = cur_cxp + total_gain_cxp
                await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
                await conn.execute(
                    """
                    INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type, counterparty_id)
                    VALUES ($1, $2, $3, 'build', 'raid_win', $4)
                    """,
                    uid,
                    total_gain_cxp,
                    new_cxp,
                    target_uid,
                )

                new_atk_alloy = min(
                    float(atk_city["metrics"]["alloy_cap"]),
                    float(atk_city["alloy"]) + result["alloy_looted"],
                )
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET drones_json = $2::jsonb,
                        alloy = $3,
                        last_raid_at = $4,
                        shield_until = NULL,
                        raid_wins = raid_wins + 1,
                        total_cxp_looted = total_cxp_looted + $5,
                        updated_at = $4
                    WHERE user_id = $1
                    """,
                    uid,
                    json.dumps(drones),
                    new_atk_alloy,
                    now,
                    total_gain_cxp,
                )

                new_def_vault = max(0.0, float(def_city["vault_cxp"]) - result["cxp_looted"])
                new_def_alloy = max(0.0, float(def_city["alloy"]) - result["alloy_looted"])
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET vault_cxp = $2,
                        alloy = $3,
                        shield_until = $4,
                        updated_at = $5
                    WHERE user_id = $1
                    """,
                    target_uid,
                    new_def_vault,
                    new_def_alloy,
                    now + timedelta(hours=POST_RAID_SHIELD_HOURS),
                    now,
                )
            else:
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET drones_json = $2::jsonb,
                        last_raid_at = $3,
                        shield_until = NULL,
                        raid_losses = raid_losses + 1,
                        updated_at = $3
                    WHERE user_id = $1
                    """,
                    uid,
                    json.dumps(drones),
                    now,
                )
                new_def_alloy = min(
                    float(def_city["metrics"]["alloy_cap"]),
                    float(def_city["alloy"]) + result["salvage_alloy"],
                )
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET alloy = $2,
                        defenses_won = defenses_won + 1,
                        updated_at = $3
                    WHERE user_id = $1
                    """,
                    target_uid,
                    new_def_alloy,
                    now,
                )

            await conn.execute(
                """
                INSERT INTO build_raids (
                    attacker_id, defender_id, attacker_power, defender_power,
                    attacker_won, cxp_looted, victory_bonus_cxp, alloy_looted,
                    salvage_alloy, drones_lost_json, waves_json
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb)
                """,
                uid,
                target_uid,
                result["attacker_power"],
                result["defender_power"],
                result["attacker_won"],
                result["cxp_looted"],
                result["victory_bonus_cxp"],
                result["alloy_looted"],
                result["salvage_alloy"],
                json.dumps(result["drones_lost"]),
                json.dumps(result["waves"]),
            )

            def_user = await conn.fetchrow(
                "SELECT COALESCE(display_name, username, 'Citizen') AS dn FROM users WHERE user_id = $1",
                target_uid,
            )
            def_name = def_user["dn"] if def_user else f"Citizen {target_uid}"

    if result["attacker_won"] and total_gain_cxp >= 200:
        schedule_group_announcement(
            f"🏙️ <b>BUILD DRONE RAID!</b>\n"
            f"<b>{name}</b>'s drone swarm breached <b>{def_name}</b>'s district vault and siphoned "
            f"<b>+{total_gain_cxp:,} CXP</b> &amp; <b>+{result['alloy_looted']:,} Alloy</b>!"
        )

    schedule_achievement_check(uid, name)
    schedule_achievement_check(target_uid, def_name)
    state = await _build_full_state_payload(uid, name)
    return {
        "ok": True,
        "defender_name": def_name,
        "result": result,
        "state": state,
    }


@router.get("/scout/{target_user_id}")
async def scout_rival_city(
    target_user_id: int,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable")
    now = datetime.now(timezone.utc)
    async with db.pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT b.*, COALESCE(u.display_name, u.username, 'Citizen ' || b.user_id::text) AS display_name
            FROM build_cities b
            LEFT JOIN users u ON u.user_id = b.user_id
            WHERE b.user_id = $1
            """,
            target_user_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="That citizen hasn't founded a district yet.")
        city = dict(row)
        grid = _parse_json(city.get("grid_json"), [])
        drones = _parse_json(city.get("drones_json"), {})
        upgrades = _parse_json(city.get("upgrades_json"), {})
        metrics = compute_city_metrics(grid, upgrades, drones)
        est_alloy, est_vault, _ = accrue_passive_resources(
            float(city.get("alloy") or 0),
            float(city.get("vault_cxp") or 0),
            city.get("last_tick_at"),
            metrics,
            now=now,
        )
        city["alloy"] = est_alloy
        city["vault_cxp"] = est_vault
        city["grid"] = grid
        city["drones"] = drones
        city["upgrades"] = upgrades
        city["metrics"] = metrics

    return {
        "display_name": city["display_name"],
        "city": _serialize_city(city, now),
    }


@router.post("/tech")
async def buy_tech_upgrade(
    body: TechUpgradeRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    if body.tech_key not in TECH_BY_KEY:
        raise HTTPException(status_code=400, detail="Unknown tech upgrade.")
    tdef = TECH_BY_KEY[body.tech_key]

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            upgrades = dict(city["upgrades"])
            cur_lvl = int(upgrades.get(body.tech_key, 0))
            if cur_lvl >= int(tdef["max_level"]):
                raise HTTPException(status_code=400, detail="Tech upgrade already maxed out!")

            next_lvl = cur_lvl + 1
            cxp_cost, alloy_cost = tech_upgrade_cost(body.tech_key, next_lvl)
            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy.")

            urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            cur_cxp = int(urow["cxp"]) if urow else 0
            if cur_cxp < cxp_cost:
                raise HTTPException(status_code=400, detail=f"Need {cxp_cost:,} CXP.")

            new_cxp = cur_cxp - cxp_cost
            await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
            await conn.execute(
                """
                INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                VALUES ($1, $2, $3, 'build', 'construct')
                """,
                uid,
                -cxp_cost,
                new_cxp,
            )

            upgrades[body.tech_key] = next_lvl
            new_alloy = float(city["alloy"]) - alloy_cost
            metrics = compute_city_metrics(city["grid"], upgrades, city["drones"])
            await conn.execute(
                """
                UPDATE build_cities
                SET upgrades_json = $2::jsonb,
                    alloy = $3,
                    prosperity_score = $4,
                    district_level = $5,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = $1
                """,
                uid,
                json.dumps(upgrades),
                new_alloy,
                metrics["prosperity_score"],
                metrics["district_level"],
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "new_level": next_lvl, "state": state}


@router.post("/cosmetic")
async def select_build_cosmetic(
    body: CosmeticRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    if body.kind == "biome":
        item = BIOME_BY_KEY.get(body.item_key)
        col_eq, col_un = "equipped_biome", "unlocked_biomes"
    else:
        item = CORE_SKIN_BY_KEY.get(body.item_key)
        col_eq, col_un = "equipped_core", "unlocked_cores"

    if not item:
        raise HTTPException(status_code=400, detail="Unknown cosmetic item.")

    cost = int(item["cost_cxp"])
    purchased = False

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_city(conn, uid, name)
            unlocked = list(city.get(col_un) or [])
            if body.item_key not in unlocked and cost > 0:
                urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                cur_cxp = int(urow["cxp"]) if urow else 0
                if cur_cxp < cost:
                    raise HTTPException(status_code=400, detail=f"Need {cost:,} CXP to unlock {item['name']}.")
                new_cxp = cur_cxp - cost
                await conn.execute("UPDATE users SET cxp = $2 WHERE user_id = $1", uid, new_cxp)
                await conn.execute(
                    """
                    INSERT INTO cxp_history (user_id, delta_cxp, balance_after, category, sub_type)
                    VALUES ($1, $2, $3, 'build', 'cosmetic')
                    """,
                    uid,
                    -cost,
                    new_cxp,
                )
                unlocked.append(body.item_key)
                purchased = True
            elif body.item_key not in unlocked:
                unlocked.append(body.item_key)

            await conn.execute(
                f"UPDATE build_cities SET {col_eq} = $2, {col_un} = $3, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1",
                uid,
                body.item_key,
                unlocked,
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "purchased": purchased, "state": state}
