"""
Districts v2 (Metropolis Edition) — FastAPI Router (`/api/build/...`).

Implements:
  - 3×3 Metropolis (9 Specialized 6×6 Districts, Alloy-only construction/upgrade/expansion)
  - Pure CXP Output (Tax Vault Harvest, Mayor Petitions, R&D Patent Exports, & Raid Heists)
  - Living Govern Desk (City Conditions, Petitions, Tug-of-War Budget, Ordinances, District Charters, R&D)
  - Interactive Reverse Tower-Defense ("Tower Offense") Lane Assault Raids (Fuel-only deployment)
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
    BUDGET_DEPARTMENTS,
    BUILD_BIOMES,
    BUILD_CATEGORIES,
    BUILD_CORE_SKINS,
    BUILDING_BY_KEY,
    BUILDINGS_CATALOG,
    CAPITOL_SLOT,
    CHARTER_BY_KEY,
    CITY_ORDINANCES,
    CORE_SKIN_BY_KEY,
    DISTRICT_CHARTERS,
    DISTRICT_SLOT_BY_ID,
    GRID_COLS,
    GRID_ROWS,
    MAX_BUILDING_LEVEL,
    METROPOLIS_DISTRICTS,
    ORBITAL_BY_KEY,
    ORDINANCE_BY_KEY,
    PETITION_BY_KEY,
    POST_RAID_SHIELD_HOURS,
    RAID_COOLDOWN_MINUTES,
    RAID_ORBITAL_POWERS,
    RAID_SQUAD_BY_KEY,
    RAID_SQUADS,
    RND_GRANT_BY_KEY,
    RND_GRANTS,
)
from build_engine import (
    accrue_metropolis_resources,
    building_alloy_cost,
    check_can_place_structure,
    compute_metropolis_metrics,
    default_budget,
    default_metropolis,
    footprint_cells_for_tile,
    max_budget_chips_for_metropolis,
    normalize_budget,
    normalize_metropolis,
    prune_active_buffs,
    refresh_mayor_petitions,
    resolve_unlocked_blueprints,
    simulate_reverse_td_raid,
    tile_repair_alloy_cost,
)
from database import db
from group_announcer import schedule_group_announcement
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/build", tags=["districts"])


# ---------------------------------------------------------------------------
# REQUEST SCHEMAS
# ---------------------------------------------------------------------------
class RenameCityRequest(BaseModel):
    city_name: str = Field(min_length=2, max_length=32)


class UnlockDistrictRequest(BaseModel):
    slot: int = Field(ge=0, le=8)


class ConstructRequest(BaseModel):
    slot: int = Field(default=CAPITOL_SLOT, ge=0, le=8)
    r: int = Field(ge=0, le=GRID_ROWS - 1)
    c: int = Field(ge=0, le=GRID_COLS - 1)
    building_key: str = Field(min_length=1, max_length=40)


class SlotTileRequest(BaseModel):
    slot: int = Field(default=CAPITOL_SLOT, ge=0, le=8)
    r: int = Field(ge=0, le=GRID_ROWS - 1)
    c: int = Field(ge=0, le=GRID_COLS - 1)


class MoveTileRequest(BaseModel):
    slot: int = Field(default=CAPITOL_SLOT, ge=0, le=8)
    from_r: int = Field(ge=0, le=GRID_ROWS - 1)
    from_c: int = Field(ge=0, le=GRID_COLS - 1)
    to_r: int = Field(ge=0, le=GRID_ROWS - 1)
    to_c: int = Field(ge=0, le=GRID_COLS - 1)


class RepairRequest(BaseModel):
    slot: int | None = Field(default=None, ge=0, le=8)
    r: int | None = Field(default=None, ge=0, le=GRID_ROWS - 1)
    c: int | None = Field(default=None, ge=0, le=GRID_COLS - 1)
    repair_all: bool = Field(default=False)


class OrdinanceRequest(BaseModel):
    ordinance_key: str = Field(min_length=1, max_length=40)


class BudgetRequest(BaseModel):
    budget: dict[str, int]


class DistrictCharterRequest(BaseModel):
    slot: int = Field(ge=0, le=8)
    charter_key: str = Field(min_length=1, max_length=40)


class PetitionResolveRequest(BaseModel):
    petition_id: str = Field(min_length=1, max_length=64)
    choice_id: str = Field(min_length=1, max_length=40)


class ResearchBlueprintRequest(BaseModel):
    building_key: str = Field(min_length=1, max_length=40)


class RndGrantRequest(BaseModel):
    grant_key: str = Field(min_length=1, max_length=40)


class RaidSquadOrder(BaseModel):
    squad_key: str = Field(min_length=1, max_length=32)
    lane: int = Field(ge=0, le=5)


class RaidOrbitalOrder(BaseModel):
    power_key: str = Field(min_length=1, max_length=32)
    r: int = Field(ge=0, le=5)
    c: int = Field(ge=0, le=5)


class LaunchReverseTdRaidRequest(BaseModel):
    target_user_id: int = Field(gt=0)
    slot: int = Field(default=CAPITOL_SLOT, ge=0, le=8)
    attack_edge: str = Field(default="north", pattern="^(north|south|west|east)$")
    squads: list[RaidSquadOrder] = Field(min_length=1, max_length=4)
    orbital: RaidOrbitalOrder | None = None


class CosmeticRequest(BaseModel):
    kind: str = Field(pattern="^(biome|core)$")
    item_key: str = Field(min_length=1, max_length=40)


# ---------------------------------------------------------------------------
# HELPERS & LAZY RESOURCE TICK
# ---------------------------------------------------------------------------
def _parse_json(val: Any, fallback: Any) -> Any:
    if val is None:
        return fallback
    if isinstance(val, (dict, list)):
        return val
    try:
        return json.loads(val)
    except Exception:
        return fallback


def _flatten_all_tiles(metro: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for sk in range(9):
        d = metro.get(str(sk)) or {}
        if d.get("unlocked"):
            out.extend(d.get("tiles") or [])
    return out


async def _ensure_and_tick_metropolis(conn, user_id: int, display_name: str = "Citizen") -> dict[str, Any]:
    row = await conn.fetchrow("SELECT * FROM build_cities WHERE user_id = $1 FOR UPDATE", user_id)
    now = datetime.now(timezone.utc)
    now_ts = int(now.timestamp())

    if not row or row.get("metropolis_v2_json") is None:
        starter_metro = default_metropolis()
        starter_budget = default_budget()
        starter_petitions = refresh_mayor_petitions(None, now)
        pet_blob = {"last_gen_ts": now_ts, "items": starter_petitions}
        metrics = compute_metropolis_metrics(starter_metro, "balanced", starter_budget, {}, now)
        default_name = f"{display_name[:20]}'s Metropolis" if display_name else "Neon Metropolis"

        if not row:
            row = await conn.fetchrow(
                """
                INSERT INTO build_cities (
                    user_id, city_name, grid_json, metropolis_v2_json,
                    alloy, data_pts, fuel, vault_cxp, last_tick_at,
                    ordinance, budget_json, petitions_json, buffs_json, researched_json,
                    prosperity_score, symmetry_pct, district_level
                )
                VALUES (
                    $1, $2, $3::jsonb, $4::jsonb,
                    300, 90, 120, 0, $5,
                    'balanced', $6::jsonb, $7::jsonb, '{}'::jsonb, '[]'::jsonb,
                    $8, $9, $10
                )
                RETURNING *
                """,
                user_id,
                default_name[:32],
                json.dumps(_flatten_all_tiles(starter_metro)),
                json.dumps(starter_metro),
                now,
                json.dumps(starter_budget),
                json.dumps(pet_blob),
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )
        else:
            row = await conn.fetchrow(
                """
                UPDATE build_cities
                SET metropolis_v2_json = $2::jsonb,
                    grid_json = $3::jsonb,
                    alloy = 300,
                    data_pts = 90,
                    fuel = 120,
                    vault_cxp = 0,
                    ordinance = 'balanced',
                    budget_json = $4::jsonb,
                    petitions_json = $5::jsonb,
                    buffs_json = '{}'::jsonb,
                    researched_json = '[]'::jsonb,
                    last_tick_at = $6,
                    prosperity_score = $7,
                    symmetry_pct = $8,
                    district_level = $9,
                    updated_at = $6
                WHERE user_id = $1
                RETURNING *
                """,
                user_id,
                json.dumps(starter_metro),
                json.dumps(_flatten_all_tiles(starter_metro)),
                json.dumps(starter_budget),
                json.dumps(pet_blob),
                now,
                metrics["prosperity_score"],
                metrics["symmetry_pct"],
                metrics["district_level"],
            )

    city = dict(row)
    metro = normalize_metropolis(_parse_json(city.get("metropolis_v2_json"), default_metropolis()))
    ordinance = str(city.get("ordinance") or "balanced")
    if ordinance not in ORDINANCE_BY_KEY:
        ordinance = "balanced"
    raw_budget = _parse_json(city.get("budget_json"), default_budget())
    raw_buffs = _parse_json(city.get("buffs_json"), {})
    researched = _parse_json(city.get("researched_json"), [])
    raw_petitions = _parse_json(city.get("petitions_json"), {})

    petitions_list = refresh_mayor_petitions(raw_petitions, now)
    pet_changed = len(petitions_list) != len(
        raw_petitions.get("items", []) if isinstance(raw_petitions, dict) else (raw_petitions if isinstance(raw_petitions, list) else [])
    )
    pet_blob = {
        "last_gen_ts": now_ts if pet_changed else int((raw_petitions.get("last_gen_ts") if isinstance(raw_petitions, dict) else now_ts) or now_ts),
        "items": petitions_list,
    }

    metrics = compute_metropolis_metrics(metro, ordinance, raw_budget, raw_buffs, now)
    new_alloy, new_data, new_fuel, new_vault, elapsed = accrue_metropolis_resources(
        float(city.get("alloy") or 0),
        float(city.get("data_pts") if city.get("data_pts") is not None else 90),
        float(city.get("fuel") if city.get("fuel") is not None else 120),
        float(city.get("vault_cxp") or 0),
        city.get("last_tick_at"),
        metrics,
        now=now,
    )

    if elapsed > 2.0 or pet_changed or city.get("prosperity_score") != metrics["prosperity_score"]:
        await conn.execute(
            """
            UPDATE build_cities
            SET alloy = $2,
                data_pts = $3,
                fuel = $4,
                vault_cxp = $5,
                petitions_json = $6::jsonb,
                last_tick_at = $7,
                prosperity_score = $8,
                symmetry_pct = $9,
                district_level = $10,
                updated_at = $7
            WHERE user_id = $1
            """,
            user_id,
            new_alloy,
            new_data,
            new_fuel,
            new_vault,
            json.dumps(pet_blob),
            now,
            metrics["prosperity_score"],
            metrics["symmetry_pct"],
            metrics["district_level"],
        )
        city["alloy"] = new_alloy
        city["data_pts"] = new_data
        city["fuel"] = new_fuel
        city["vault_cxp"] = new_vault
        city["last_tick_at"] = now

    city["metropolis"] = metro
    city["ordinance"] = ordinance
    city["raw_buffs"] = {k: v for k, v in (raw_buffs.items() if isinstance(raw_buffs, dict) else []) if int(v) > now_ts}
    city["petitions_blob"] = pet_blob
    city["petitions_active"] = [
        {**PETITION_BY_KEY[it["key"]], "instance_id": it["id"]}
        for it in petitions_list
        if it.get("key") in PETITION_BY_KEY
    ]
    city["researched"] = list(researched) if isinstance(researched, list) else []
    city["unlocked_blueprints"] = resolve_unlocked_blueprints(city["researched"], metro)
    city["metrics"] = metrics
    return city


async def _persist_metropolis(
    conn,
    uid: int,
    city: dict[str, Any],
    *,
    metro: dict[str, dict[str, Any]] | None = None,
    alloy: float | None = None,
    data_pts: float | None = None,
    fuel: float | None = None,
    ordinance: str | None = None,
    budget: dict[str, int] | None = None,
    researched: list[str] | None = None,
    petitions_blob: dict[str, Any] | None = None,
    raw_buffs: dict[str, int] | None = None,
) -> None:
    now = datetime.now(timezone.utc)
    eff_metro = metro if metro is not None else city["metropolis"]
    eff_ord = ordinance if ordinance is not None else city["ordinance"]
    eff_budget = budget if budget is not None else city["metrics"]["budget"]
    eff_buffs = raw_buffs if raw_buffs is not None else city["raw_buffs"]
    eff_res = researched if researched is not None else city["researched"]
    eff_pet = petitions_blob if petitions_blob is not None else city["petitions_blob"]

    metrics = compute_metropolis_metrics(eff_metro, eff_ord, eff_budget, eff_buffs, now)
    eff_alloy = min(float(metrics["alloy_cap"]), max(0.0, float(city["alloy"] if alloy is None else alloy)))
    eff_data = min(float(metrics["data_cap"]), max(0.0, float(city["data_pts"] if data_pts is None else data_pts)))
    eff_fuel = min(float(metrics["fuel_cap"]), max(0.0, float(city["fuel"] if fuel is None else fuel)))

    await conn.execute(
        """
        UPDATE build_cities
        SET metropolis_v2_json = $2::jsonb,
            grid_json = $3::jsonb,
            alloy = $4,
            data_pts = $5,
            fuel = $6,
            ordinance = $7,
            budget_json = $8::jsonb,
            researched_json = $9::jsonb,
            petitions_json = $10::jsonb,
            buffs_json = $11::jsonb,
            prosperity_score = $12,
            symmetry_pct = $13,
            district_level = $14,
            updated_at = $15
        WHERE user_id = $1
        """,
        uid,
        json.dumps(eff_metro),
        json.dumps(_flatten_all_tiles(eff_metro)),
        eff_alloy,
        eff_data,
        eff_fuel,
        eff_ord,
        json.dumps(metrics["budget"]),
        json.dumps(eff_res),
        json.dumps(eff_pet),
        json.dumps(eff_buffs),
        metrics["prosperity_score"],
        metrics["symmetry_pct"],
        metrics["district_level"],
        now,
    )


def _serialize_metropolis_state(city: dict[str, Any], now: datetime) -> dict[str, Any]:
    shield_until = city.get("shield_until")
    if shield_until and shield_until.tzinfo is None:
        shield_until = shield_until.replace(tzinfo=timezone.utc)
    shield_sec = max(0, int((shield_until - now).total_seconds())) if shield_until and shield_until > now else 0

    last_raid_at = city.get("last_raid_at")
    if last_raid_at and last_raid_at.tzinfo is None:
        last_raid_at = last_raid_at.replace(tzinfo=timezone.utc)
    cd_end = (last_raid_at + timedelta(minutes=RAID_COOLDOWN_MINUTES)) if last_raid_at else None
    raid_cd_sec = max(0, int((cd_end - now).total_seconds())) if cd_end and cd_end > now else 0

    m = city["metrics"]
    return {
        "user_id": int(city["user_id"]),
        "city_name": city.get("city_name") or "Neon Metropolis",
        "alloy": int(round(float(city.get("alloy") or 0))),
        "data_pts": int(round(float(city.get("data_pts") or 0))),
        "fuel": int(round(float(city.get("fuel") or 0))),
        "vault_cxp": round(float(city.get("vault_cxp") or 0), 2),
        "equipped_biome": city.get("equipped_biome") or "neon_asphalt",
        "unlocked_biomes": list(city.get("unlocked_biomes") or ["neon_asphalt"]),
        "equipped_core": city.get("equipped_core") or "emerald_crystal",
        "unlocked_cores": list(city.get("unlocked_cores") or ["emerald_crystal"]),
        "unlocked_blueprints": city["unlocked_blueprints"],
        "petitions": city.get("petitions_active") or [],
        "shield_seconds_remaining": shield_sec,
        "raid_cooldown_seconds": raid_cd_sec,
        "raid_wins": int(city.get("raid_wins") or 0),
        "raid_losses": int(city.get("raid_losses") or 0),
        "defenses_won": int(city.get("defenses_won") or 0),
        "total_cxp_harvested": int(city.get("total_cxp_harvested") or 0),
        "total_cxp_looted": int(city.get("total_cxp_looted") or 0),
        **m,
    }


async def _fetch_raid_targets(conn, my_user_id: int, now: datetime) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT b.*,
               COALESCE(u.display_name, u.username, 'Citizen ' || b.user_id::text) AS display_name,
               u.username
        FROM build_cities b
        JOIN users u ON u.user_id = b.user_id
        WHERE b.user_id <> $1 AND b.metropolis_v2_json IS NOT NULL
        ORDER BY b.prosperity_score DESC, b.vault_cxp DESC
        LIMIT 24
        """,
        my_user_id,
    )
    out: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        metro = normalize_metropolis(_parse_json(d.get("metropolis_v2_json"), default_metropolis()))
        ord_k = str(d.get("ordinance") or "balanced")
        bud = _parse_json(d.get("budget_json"), default_budget())
        buffs = _parse_json(d.get("buffs_json"), {})
        m = compute_metropolis_metrics(metro, ord_k, bud, buffs, now)
        est_alloy, est_data, _, est_vault, _ = accrue_metropolis_resources(
            float(d.get("alloy") or 0),
            float(d.get("data_pts") or 0),
            float(d.get("fuel") or 0),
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
                "city_name": d.get("city_name") or "Neon Metropolis",
                "district_level": m["district_level"],
                "unlocked_districts_count": m["unlocked_districts_count"],
                "prosperity_score": m["prosperity_score"],
                "defense_power": m["defense_power"],
                "symmetry_pct": m["symmetry_pct"],
                "est_vault_cxp": int(round(est_vault)),
                "est_alloy": int(round(est_alloy)),
                "est_data": int(round(est_data)),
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
            city = await _ensure_and_tick_metropolis(conn, user_id, display_name)
            cxp_row = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1", user_id)
            user_cxp = int(cxp_row["cxp"]) if cxp_row else 0
            targets = await _fetch_raid_targets(conn, user_id, now)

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
                "waves": _parse_json(lg.get("waves_json"), []),
                "created_at": lg["created_at"].isoformat() if lg.get("created_at") else "",
            }
        )

    return {
        "user": {
            "user_id": user_id,
            "display_name": display_name,
            "cxp": user_cxp,
        },
        "city": _serialize_metropolis_state(city, now),
        "catalog": {
            "grid_rows": GRID_ROWS,
            "grid_cols": GRID_COLS,
            "max_building_level": MAX_BUILDING_LEVEL,
            "metropolis_districts": METROPOLIS_DISTRICTS,
            "district_charters": DISTRICT_CHARTERS,
            "categories": BUILD_CATEGORIES,
            "buildings": BUILDINGS_CATALOG,
            "ordinances": CITY_ORDINANCES,
            "budget_departments": BUDGET_DEPARTMENTS,
            "rnd_grants": RND_GRANTS,
            "raid_squads": RAID_SQUADS,
            "raid_orbitals": RAID_ORBITAL_POWERS,
            "biomes": BUILD_BIOMES,
            "core_skins": BUILD_CORE_SKINS,
        },
        "raid_targets": targets,
        "raid_logs": raid_logs,
    }


# ---------------------------------------------------------------------------
# ENDPOINTS
# ---------------------------------------------------------------------------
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
        raise HTTPException(status_code=400, detail="Metropolis name must be at least 2 characters.")
    async with db.pool.acquire() as conn:
        await conn.execute(
            "UPDATE build_cities SET city_name = $2, updated_at = CURRENT_TIMESTAMP WHERE user_id = $1",
            uid,
            clean_name,
        )
    return {"ok": True, "city_name": clean_name}


@router.post("/unlock-district")
async def unlock_metropolis_district(
    body: UnlockDistrictRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    d_meta = DISTRICT_SLOT_BY_ID.get(body.slot)
    if not d_meta:
        raise HTTPException(status_code=400, detail="Invalid district slot.")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            if d_state["unlocked"]:
                raise HTTPException(status_code=400, detail="That District is already chartered!")

            req_pop = int(d_meta["min_pop_to_unlock"])
            cur_pop = int(city["metrics"]["population"])
            if cur_pop < req_pop:
                raise HTTPException(
                    status_code=400,
                    detail=f"Requires {req_pop:,} Metropolis Population (currently {cur_pop:,}).",
                )

            alloy_cost = int(d_meta["unlock_alloy_cost"])
            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {alloy_cost:,} Alloy to charter {d_meta['name']}.",
                )

            d_state["unlocked"] = True
            metro[str(body.slot)] = d_state
            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=float(city["alloy"]) - alloy_cost,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "slot": body.slot, "district_name": d_meta["name"], "state": state}


@router.post("/construct")
async def construct_building(
    body: ConstructRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    bdef = BUILDING_BY_KEY.get(body.building_key)
    if not bdef:
        raise HTTPException(status_code=400, detail="Unknown structure blueprint.")

    alloy_cost = building_alloy_cost(body.building_key, 1)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            if body.building_key not in city["unlocked_blueprints"]:
                raise HTTPException(
                    status_code=400,
                    detail=f"Discover {bdef['name']} in Govern → R&D first!",
                )
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            if not d_state["unlocked"]:
                raise HTTPException(status_code=400, detail="Charter this District first.")

            tiles = list(d_state["tiles"])
            ok, reason = check_can_place_structure(tiles, body.r, body.c, body.building_key)
            if not ok:
                raise HTTPException(status_code=400, detail=reason)

            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy to build {bdef['name']}.")

            tiles.append(
                {
                    "r": body.r,
                    "c": body.c,
                    "type": body.building_key,
                    "level": 1,
                    "hp": 100,
                    "powered": True,
                }
            )
            d_state["tiles"] = tiles
            metro[str(body.slot)] = d_state
            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=float(city["alloy"]) - alloy_cost,
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "cost_alloy": alloy_cost, "state": state}


@router.post("/upgrade")
async def upgrade_building(
    body: SlotTileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            tiles = list(d_state["tiles"])
            target = next(
                (t for t in tiles if (body.r, body.c) in footprint_cells_for_tile(t)),
                None,
            )
            if not target:
                raise HTTPException(status_code=404, detail="No structure on that tile.")

            cur_lvl = int(target.get("level", 1))
            if cur_lvl >= MAX_BUILDING_LEVEL:
                raise HTTPException(status_code=400, detail=f"Already at max level ({MAX_BUILDING_LEVEL}).")

            next_lvl = cur_lvl + 1
            alloy_cost = building_alloy_cost(target["type"], next_lvl)
            if float(city["alloy"]) < alloy_cost:
                raise HTTPException(status_code=400, detail=f"Need {alloy_cost:,} Alloy to upgrade.")

            target["level"] = next_lvl
            target["hp"] = 100
            d_state["tiles"] = tiles
            metro[str(body.slot)] = d_state
            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=float(city["alloy"]) - alloy_cost,
            )

    schedule_achievement_check(uid, name)
    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "new_level": next_lvl, "state": state}


@router.post("/toggle-power")
async def toggle_tile_power(
    body: SlotTileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            tiles = list(d_state["tiles"])
            target = next(
                (t for t in tiles if (body.r, body.c) in footprint_cells_for_tile(t)),
                None,
            )
            if not target:
                raise HTTPException(status_code=404, detail="No structure on that tile.")
            target["powered"] = not bool(target.get("powered", True))
            d_state["tiles"] = tiles
            metro[str(body.slot)] = d_state
            await _persist_metropolis(conn, uid, city, metro=metro)

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "powered": target["powered"], "state": state}


@router.post("/move")
async def move_building(
    body: MoveTileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            tiles = list(d_state["tiles"])
            src = next(
                (t for t in tiles if (body.from_r, body.from_c) in footprint_cells_for_tile(t)),
                None,
            )
            if not src:
                raise HTTPException(status_code=404, detail="No structure at source tile.")
            src_bdef = BUILDING_BY_KEY[src["type"]]
            src_sz = int(src_bdef.get("size", 1))

            dst = next(
                (t for t in tiles if (body.to_r, body.to_c) in footprint_cells_for_tile(t)),
                None,
            )
            if dst and dst is not src:
                dst_sz = int(BUILDING_BY_KEY[dst["type"]].get("size", 1))
                if src_sz == 1 and dst_sz == 1:
                    src_r, src_c = src["r"], src["c"]
                    src["r"], src["c"] = dst["r"], dst["c"]
                    dst["r"], dst["c"] = src_r, src_c
                else:
                    raise HTTPException(status_code=400, detail="2×2 Wonders must be moved onto open 2×2 space.")
            else:
                ok, reason = check_can_place_structure(
                    tiles,
                    body.to_r,
                    body.to_c,
                    src["type"],
                    ignore_anchor=(int(src["r"]), int(src["c"])),
                )
                if not ok:
                    raise HTTPException(status_code=400, detail=reason)
                src["r"], src["c"] = body.to_r, body.to_c

            d_state["tiles"] = tiles
            metro[str(body.slot)] = d_state
            await _persist_metropolis(conn, uid, city, metro=metro)

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "state": state}


@router.post("/demolish")
async def demolish_building(
    body: SlotTileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            tiles = list(d_state["tiles"])
            target = next(
                (t for t in tiles if (body.r, body.c) in footprint_cells_for_tile(t)),
                None,
            )
            if not target:
                raise HTTPException(status_code=404, detail="No structure on that tile.")

            refund = int(round(building_alloy_cost(target["type"], int(target.get("level", 1))) * 0.5))
            tiles = [t for t in tiles if t is not target]
            d_state["tiles"] = tiles
            metro[str(body.slot)] = d_state
            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=float(city["alloy"]) + refund,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "refund_alloy": refund, "state": state}


@router.post("/repair")
async def repair_buildings(
    body: RepairRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            disc = city["metrics"].get("repair_discount_pct", 0) / 100.0
            targets: list[dict[str, Any]] = []

            if body.repair_all:
                for sk in range(9):
                    if metro[str(sk)]["unlocked"]:
                        for t in metro[str(sk)]["tiles"]:
                            if int(t.get("hp", 100)) < 100:
                                targets.append(t)
            else:
                slot_id = CAPITOL_SLOT if body.slot is None else int(body.slot)
                tiles = metro[str(slot_id)]["tiles"]
                if body.r is None or body.c is None:
                    targets = [t for t in tiles if int(t.get("hp", 100)) < 100]
                else:
                    tgt = next(
                        (t for t in tiles if (body.r, body.c) in footprint_cells_for_tile(t)),
                        None,
                    )
                    if tgt and int(tgt.get("hp", 100)) < 100:
                        targets = [tgt]

            if not targets:
                raise HTTPException(status_code=400, detail="Structures are already at 100% integrity.")

            cost = sum(
                tile_repair_alloy_cost(t["type"], int(t.get("level", 1)), int(t.get("hp", 100)), disc)
                for t in targets
            )
            if float(city["alloy"]) < cost:
                raise HTTPException(status_code=400, detail=f"Need {cost:,} Alloy to repair.")

            for t in targets:
                t["hp"] = 100

            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=float(city["alloy"]) - cost,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "repaired_count": len(targets), "alloy_spent": cost, "state": state}


@router.post("/harvest")
async def harvest_vault(auth_user: dict = Depends(get_authenticated_user)):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            harvestable = int(float(city["vault_cxp"]))
            if harvestable < 1:
                raise HTTPException(status_code=400, detail="Tax Vault needs at least 1 CXP before harvesting.")

            rem_vault = max(0.0, float(city["vault_cxp"]) - harvestable)
            await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
            await db._adjust_cxp_in_tx(
                conn,
                uid,
                harvestable,
                datetime.now(timezone.utc).date(),
                category="build",
                sub_type="harvest",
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


# ---------------------------------------------------------------------------
# GOVERN ENDPOINTS (ORDINANCES, BUDGET, CHARTERS, PETITIONS, R&D)
# ---------------------------------------------------------------------------
@router.post("/ordinance")
async def set_city_ordinance(
    body: OrdinanceRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    if body.ordinance_key not in ORDINANCE_BY_KEY:
        raise HTTPException(status_code=400, detail="Unknown City Ordinance.")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            await _persist_metropolis(conn, uid, city, ordinance=body.ordinance_key)

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "ordinance": body.ordinance_key, "state": state}


@router.post("/budget")
async def update_municipal_budget(
    body: BudgetRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            max_chips = max_budget_chips_for_metropolis(city["metrics"]["unlocked_districts_count"])
            clean = {
                k: max(0, min(5, int(body.budget.get(k, 0))))
                for k in ("utilities", "welfare", "research", "defense")
            }
            if sum(clean.values()) > max_chips:
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot allocate more than {max_chips} Budget Chips.",
                )
            await _persist_metropolis(conn, uid, city, budget=clean)

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "budget": clean, "state": state}


@router.post("/charter")
async def set_district_charter(
    body: DistrictCharterRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    if body.charter_key not in CHARTER_BY_KEY:
        raise HTTPException(status_code=400, detail="Unknown District Charter.")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            metro = dict(city["metropolis"])
            d_state = dict(metro[str(body.slot)])
            if not d_state["unlocked"]:
                raise HTTPException(status_code=400, detail="Charter/unlock this District first.")
            d_state["charter"] = body.charter_key
            metro[str(body.slot)] = d_state
            await _persist_metropolis(conn, uid, city, metro=metro)

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "slot": body.slot, "charter": body.charter_key, "state": state}


@router.post("/petition")
async def resolve_mayor_petition(
    body: PetitionResolveRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    now = datetime.now(timezone.utc)
    now_ts = int(now.timestamp())

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            pet_blob = dict(city["petitions_blob"])
            items = list(pet_blob.get("items") or [])
            matched = next((it for it in items if it.get("id") == body.petition_id), None)
            if not matched:
                raise HTTPException(status_code=404, detail="That petition was already resolved.")

            pdef = PETITION_BY_KEY.get(matched["key"])
            if not pdef:
                raise HTTPException(status_code=400, detail="Invalid petition definition.")
            choice = next((c for c in pdef["choices"] if c["id"] == body.choice_id), None)
            if not choice:
                raise HTTPException(status_code=400, detail="Unknown petition choice.")

            rew = choice["reward"]
            new_alloy = float(city["alloy"]) + float(rew.get("alloy", 0))
            new_data = float(city["data_pts"]) + float(rew.get("data", 0))
            new_fuel = float(city["fuel"]) + float(rew.get("fuel", 0))
            metro = dict(city["metropolis"])
            buffs = dict(city["raw_buffs"])

            if int(rew.get("heal_hp", 0)) > 0:
                heal = int(rew["heal_hp"])
                for sk in range(9):
                    for t in metro[str(sk)]["tiles"]:
                        t["hp"] = min(100, int(t.get("hp", 100)) + heal)

            if rew.get("buff_key"):
                bhours = int(rew.get("buff_hours", 2))
                buffs[str(rew["buff_key"])] = now_ts + bhours * 3600

            wallet_cxp = int(rew.get("wallet_cxp", 0))
            if wallet_cxp > 0:
                await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                await db._adjust_cxp_in_tx(
                    conn,
                    uid,
                    wallet_cxp,
                    now.date(),
                    category="build",
                    sub_type="harvest",
                    metadata={"petition": matched["key"], "choice": body.choice_id},
                )

            pet_blob["items"] = [it for it in items if it.get("id") != body.petition_id]
            pet_blob["last_gen_ts"] = now_ts
            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                alloy=new_alloy,
                data_pts=new_data,
                fuel=new_fuel,
                petitions_blob=pet_blob,
                raw_buffs=buffs,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "summary": choice["summary"], "state": state}


@router.post("/research")
async def research_blueprint(
    body: ResearchBlueprintRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    bdef = BUILDING_BY_KEY.get(body.building_key)
    if not bdef or bdef.get("starter"):
        raise HTTPException(status_code=400, detail="Invalid researchable blueprint.")

    data_cost = int(bdef["research_data_cost"])
    prereq = bdef.get("requires_research")

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            if body.building_key in city["unlocked_blueprints"]:
                raise HTTPException(status_code=400, detail="Blueprint already discovered!")
            if prereq and prereq not in city["unlocked_blueprints"]:
                req_name = BUILDING_BY_KEY.get(prereq, {}).get("name", prereq)
                raise HTTPException(status_code=400, detail=f"Requires {req_name} first.")
            if float(city["data_pts"]) < data_cost:
                raise HTTPException(status_code=400, detail=f"Need {data_cost:,} Data to discover {bdef['name']}.")

            researched = list(city["researched"])
            if body.building_key not in researched:
                researched.append(body.building_key)

            await _persist_metropolis(
                conn,
                uid,
                city,
                data_pts=float(city["data_pts"]) - data_cost,
                researched=researched,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "building_name": bdef["name"], "state": state}


@router.post("/rnd-grant")
async def claim_rnd_grant(
    body: RndGrantRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    gdef = RND_GRANT_BY_KEY.get(body.grant_key)
    if not gdef:
        raise HTTPException(status_code=400, detail="Unknown R&D Grant.")

    data_cost = int(gdef["data_cost"])
    now = datetime.now(timezone.utc)
    now_ts = int(now.timestamp())

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            if float(city["data_pts"]) < data_cost:
                raise HTTPException(status_code=400, detail=f"Need {data_cost:,} Data.")

            metro = dict(city["metropolis"])
            buffs = dict(city["raw_buffs"])

            if body.grant_key == "patent_export":
                await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                await db._adjust_cxp_in_tx(
                    conn,
                    uid,
                    320,
                    now.date(),
                    category="build",
                    sub_type="harvest",
                    metadata={"grant": "patent_export"},
                )
            elif body.grant_key == "overdrive_grid":
                buffs["overdrive_grid"] = now_ts + 3 * 3600
            elif body.grant_key == "nano_repair_swarm":
                for sk in range(9):
                    for t in metro[str(sk)]["tiles"]:
                        t["hp"] = 100

            await _persist_metropolis(
                conn,
                uid,
                city,
                metro=metro,
                data_pts=float(city["data_pts"]) - data_cost,
                raw_buffs=buffs,
            )

    state = await _build_full_state_payload(uid, name)
    return {"ok": True, "grant_name": gdef["name"], "state": state}


# ---------------------------------------------------------------------------
# RAID ENDPOINTS (SCOUT METROPOLIS & LAUNCH REVERSE-TD LANE ASSAULT)
# ---------------------------------------------------------------------------
@router.get("/scout/{target_user_id}")
async def scout_rival_metropolis(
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
            WHERE b.user_id = $1 AND b.metropolis_v2_json IS NOT NULL
            """,
            target_user_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="That citizen hasn't founded a Metropolis yet.")

        city = dict(row)
        metro = normalize_metropolis(_parse_json(city.get("metropolis_v2_json"), default_metropolis()))
        ord_k = str(city.get("ordinance") or "balanced")
        bud = _parse_json(city.get("budget_json"), default_budget())
        buffs = _parse_json(city.get("buffs_json"), {})
        metrics = compute_metropolis_metrics(metro, ord_k, bud, buffs, now)
        est_alloy, est_data, est_fuel, est_vault, _ = accrue_metropolis_resources(
            float(city.get("alloy") or 0),
            float(city.get("data_pts") or 0),
            float(city.get("fuel") or 0),
            float(city.get("vault_cxp") or 0),
            city.get("last_tick_at"),
            metrics,
            now=now,
        )
        city["alloy"] = est_alloy
        city["data_pts"] = est_data
        city["fuel"] = est_fuel
        city["vault_cxp"] = est_vault
        city["unlocked_blueprints"] = resolve_unlocked_blueprints([], metro)
        city["petitions_active"] = []
        city["metrics"] = metrics

    return {
        "display_name": city["display_name"],
        "city": _serialize_metropolis_state(city, now),
    }


@router.post("/raid")
async def launch_reverse_td_raid(
    body: LaunchReverseTdRaidRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    uid = int(auth_user["user_id"])
    name = auth_user.get("display_name") or auth_user.get("username") or f"Citizen {uid}"
    target_uid = int(body.target_user_id)
    if target_uid == uid:
        raise HTTPException(status_code=400, detail="You cannot raid your own Metropolis!")

    # Calculate Fuel cost of deployed squads + optional orbital support
    fuel_cost = 0
    squad_dicts: list[dict[str, Any]] = []
    for sq in body.squads:
        sdef = RAID_SQUAD_BY_KEY.get(sq.squad_key)
        if not sdef:
            raise HTTPException(status_code=400, detail=f"Unknown squad type: {sq.squad_key}")
        fuel_cost += int(sdef["fuel_cost"])
        squad_dicts.append({"squad_key": sq.squad_key, "lane": sq.lane})

    orbital_dict: dict[str, Any] | None = None
    if body.orbital:
        odef = ORBITAL_BY_KEY.get(body.orbital.power_key)
        if not odef:
            raise HTTPException(status_code=400, detail="Unknown orbital support power.")
        fuel_cost += int(odef["fuel_cost"])
        orbital_dict = {
            "power_key": body.orbital.power_key,
            "r": body.orbital.r,
            "c": body.orbital.c,
        }

    now = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            def_exists = await conn.fetchrow(
                "SELECT user_id FROM build_cities WHERE user_id = $1 AND metropolis_v2_json IS NOT NULL",
                target_uid,
            )
            if not def_exists:
                raise HTTPException(status_code=404, detail="That citizen hasn't founded a Metropolis yet.")

            first_id, second_id = (uid, target_uid) if uid < target_uid else (target_uid, uid)
            first_city = await _ensure_and_tick_metropolis(conn, first_id)
            second_city = await _ensure_and_tick_metropolis(conn, second_id)
            atk_city = first_city if first_id == uid else second_city
            def_city = second_city if first_id == uid else first_city

            last_raid = atk_city.get("last_raid_at")
            if last_raid:
                if last_raid.tzinfo is None:
                    last_raid = last_raid.replace(tzinfo=timezone.utc)
                cd_end = last_raid + timedelta(minutes=RAID_COOLDOWN_MINUTES)
                if cd_end > now:
                    mins = max(1, int((cd_end - now).total_seconds() // 60) + 1)
                    raise HTTPException(status_code=400, detail=f"Strike hangar rearming ({mins}m remaining).")

            su = def_city.get("shield_until")
            if su:
                if su.tzinfo is None:
                    su = su.replace(tzinfo=timezone.utc)
                if su > now:
                    raise HTTPException(status_code=400, detail="Rival Metropolis has an active Post-Raid Truce Shield!")

            if float(atk_city["fuel"]) < fuel_cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {fuel_cost:,} Fuel for this loadout ({int(atk_city['fuel']):,} available).",
                )

            def_metro = dict(def_city["metropolis"])
            target_d_raw = dict(def_metro[str(body.slot)])
            if not target_d_raw["unlocked"]:
                raise HTTPException(status_code=400, detail="That District slot is not chartered yet.")

            target_d_enriched = def_city["metrics"]["districts"][body.slot]
            unlocked_cnt = max(1, int(def_city["metrics"]["unlocked_districts_count"]))

            result = simulate_reverse_td_raid(
                defender_raw_tiles=target_d_raw["tiles"],
                defender_enriched_district=target_d_enriched,
                defender_vault_cxp=float(def_city["vault_cxp"]) / (1.0 if body.slot == CAPITOL_SLOT else min(2.2, 0.7 + 0.3 * unlocked_cnt)),
                defender_alloy=float(def_city["alloy"]),
                defender_data=float(def_city["data_pts"]),
                vault_shield_frac=float(def_city["metrics"]["vault_shield_frac"]),
                attack_edge=body.attack_edge,
                squads=squad_dicts,
                orbital=orbital_dict,
            )

            rem_atk_fuel = max(0.0, float(atk_city["fuel"]) - fuel_cost)
            total_gain_cxp = int(result["cxp_looted"]) + int(result["victory_bonus_cxp"])

            # Persist damaged tiles on defender District
            target_d_raw["tiles"] = result["defender_tiles_after"]
            def_metro[str(body.slot)] = target_d_raw

            if result["attacker_won"]:
                if total_gain_cxp > 0:
                    await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                    await db._adjust_cxp_in_tx(
                        conn,
                        uid,
                        total_gain_cxp,
                        now.date(),
                        category="build",
                        sub_type="raid_win",
                        counterparty_id=target_uid,
                        metadata={
                            "district_slot": body.slot,
                            "attack_edge": body.attack_edge,
                            "cxp_looted": int(result["cxp_looted"]),
                            "victory_bonus_cxp": int(result["victory_bonus_cxp"]),
                        },
                    )

                new_atk_alloy = min(float(atk_city["metrics"]["alloy_cap"]), float(atk_city["alloy"]) + result["alloy_looted"])
                new_atk_data = min(float(atk_city["metrics"]["data_cap"]), float(atk_city["data_pts"]) + result["data_looted"])
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET alloy = $2,
                        data_pts = $3,
                        fuel = $4,
                        last_raid_at = $5,
                        shield_until = NULL,
                        raid_wins = raid_wins + 1,
                        total_cxp_looted = total_cxp_looted + $6,
                        updated_at = $5
                    WHERE user_id = $1
                    """,
                    uid,
                    new_atk_alloy,
                    new_atk_data,
                    rem_atk_fuel,
                    now,
                    total_gain_cxp,
                )

                new_def_vault = max(0.0, float(def_city["vault_cxp"]) - result["cxp_looted"])
                new_def_alloy = max(0.0, float(def_city["alloy"]) - result["alloy_looted"])
                new_def_data = max(0.0, float(def_city["data_pts"]) - result["data_looted"])
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET metropolis_v2_json = $2::jsonb,
                        grid_json = $3::jsonb,
                        vault_cxp = $4,
                        alloy = $5,
                        data_pts = $6,
                        shield_until = $7,
                        updated_at = $8
                    WHERE user_id = $1
                    """,
                    target_uid,
                    json.dumps(def_metro),
                    json.dumps(_flatten_all_tiles(def_metro)),
                    new_def_vault,
                    new_def_alloy,
                    new_def_data,
                    now + timedelta(hours=POST_RAID_SHIELD_HOURS),
                    now,
                )
            else:
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET fuel = $2,
                        last_raid_at = $3,
                        shield_until = NULL,
                        raid_losses = raid_losses + 1,
                        updated_at = $3
                    WHERE user_id = $1
                    """,
                    uid,
                    rem_atk_fuel,
                    now,
                )
                new_def_alloy = min(float(def_city["metrics"]["alloy_cap"]), float(def_city["alloy"]) + result["salvage_alloy"])
                await conn.execute(
                    """
                    UPDATE build_cities
                    SET metropolis_v2_json = $2::jsonb,
                        grid_json = $3::jsonb,
                        alloy = $4,
                        defenses_won = defenses_won + 1,
                        updated_at = $5
                    WHERE user_id = $1
                    """,
                    target_uid,
                    json.dumps(def_metro),
                    json.dumps(_flatten_all_tiles(def_metro)),
                    new_def_alloy,
                    now,
                )

            await conn.execute(
                """
                INSERT INTO build_raids (
                    attacker_id, defender_id, district_slot, attacker_power, defender_power,
                    attacker_won, cxp_looted, victory_bonus_cxp, alloy_looted,
                    salvage_alloy, waves_json, replay_json
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)
                """,
                uid,
                target_uid,
                body.slot,
                result["attacker_power"],
                result["defender_power"],
                result["attacker_won"],
                result["cxp_looted"],
                result["victory_bonus_cxp"],
                result["alloy_looted"],
                result["salvage_alloy"],
                json.dumps(result["waves"]),
                json.dumps({"frames": result["frames"], "edge": body.attack_edge}),
            )

            def_user = await conn.fetchrow(
                "SELECT COALESCE(display_name, username, 'Citizen') AS dn FROM users WHERE user_id = $1",
                target_uid,
            )
            def_name = def_user["dn"] if def_user else f"Citizen {target_uid}"

    if result["attacker_won"] and total_gain_cxp >= 180:
        d_title = DISTRICT_SLOT_BY_ID[body.slot]["name"]
        schedule_group_announcement(
            f"🏙️ <b>DISTRICTS RAID!</b>\n"
            f"<b>{name}</b> assaulted <b>{def_name}</b>'s <i>{d_title}</i> from the {body.attack_edge.upper()} and extracted "
            f"<b>+{total_gain_cxp:,} CXP</b> &amp; <b>+{result['alloy_looted']:,} Alloy</b>!"
        )

    schedule_achievement_check(uid, name)
    schedule_achievement_check(target_uid, def_name)
    client_result = {k: v for k, v in result.items() if k != "defender_tiles_after"}
    state = await _build_full_state_payload(uid, name)
    return {
        "ok": True,
        "defender_name": def_name,
        "district_slot": body.slot,
        "fuel_spent": fuel_cost,
        "result": client_result,
        "state": state,
    }


# ---------------------------------------------------------------------------
# STYLE COSMETIC ENDPOINT
# ---------------------------------------------------------------------------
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
            city = await _ensure_and_tick_metropolis(conn, uid, name)
            unlocked = list(city.get(col_un) or [])
            if body.item_key not in unlocked and cost > 0:
                urow = await conn.fetchrow("SELECT COALESCE(cxp, 0) AS cxp FROM users WHERE user_id = $1 FOR UPDATE", uid)
                cur_cxp = int(urow["cxp"]) if urow else 0
                if cur_cxp < cost:
                    raise HTTPException(status_code=400, detail=f"Need {cost:,} CXP to unlock {item['name']}.")
                await db._adjust_cxp_in_tx(
                    conn,
                    uid,
                    -cost,
                    datetime.now(timezone.utc).date(),
                    category="build",
                    sub_type="cosmetic",
                    metadata={"kind": body.kind, "item_key": body.item_key},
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
