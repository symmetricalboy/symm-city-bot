"""
Districts v2 (Metropolis Edition) — SimCity Multi-District & Reverse-TD Simulation Engine.

Handles:
  - 9-District Metropolis initialization (Slot 4 Central Capitol starter layout)
  - 1x1 & 2x2 structure footprint validation, Alloy-only construction/upgrade/repair costs
  - SimCity spatial rules per District:
      • Industrial Pollution vs. Park Clean-Air scrubbing radii
      • Mag-Lev Row & Column Transit corridors
      • Civic Service & Culture 3x3 coverage
      • Anno/SimCity Citizen Evolution (Tier 1 Settlers -> Tier 2 Technicians -> Tier 3 Architects)
      • Single-Axis & 4-Way Dual-Axis Quad Symmetry
  - Metropolis-wide Power & Food Supply vs. Demand pooling, Tug-of-War Budget, Ordinances, & City Weather
  - Mayor's Desk Petition queue generation
  - Tick-by-tick spatial Reverse Tower-Defense ("Tower Offense") Raid simulation with replay frames
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import random
from typing import Any

from build_catalog import (
    BUILDING_BY_KEY,
    CAPITOL_SLOT,
    CHARTER_BY_KEY,
    CITY_CONDITIONS,
    DISTRICT_SLOT_BY_ID,
    GRID_COLS,
    GRID_ROWS,
    MAX_ACTIVE_PETITIONS,
    MAX_BUILDING_LEVEL,
    MAYOR_PETITIONS_POOL,
    METROPOLIS_DISTRICTS,
    ORBITAL_BY_KEY,
    ORDINANCE_BY_KEY,
    PETITION_REFRESH_MINUTES,
    RAID_SQUAD_BY_KEY,
    STARTER_BUILDING_KEYS,
)


def default_capitol_tiles() -> list[dict[str, Any]]:
    """
    Symmetrical starter neighborhood in Central Capitol (Slot 4):
      - Row 1: Two Hydroponic Farms (Food)
      - Row 2: Two Solar Prism Arrays (Power)
      - Row 3: Two Neon Hab-Towers flanked by Two Night Bazaars (Housing + Commerce)
      - Row 5: Two Alloy Smelters on outer corners away from housing (Alloy without polluting Habs!)
    """
    return [
        {"r": 1, "c": 2, "type": "hydro_farm", "level": 1, "hp": 100, "powered": True},
        {"r": 1, "c": 3, "type": "hydro_farm", "level": 1, "hp": 100, "powered": True},
        {"r": 2, "c": 2, "type": "solar_array", "level": 1, "hp": 100, "powered": True},
        {"r": 2, "c": 3, "type": "solar_array", "level": 1, "hp": 100, "powered": True},
        {"r": 3, "c": 1, "type": "cyber_bazaar", "level": 1, "hp": 100, "powered": True},
        {"r": 3, "c": 2, "type": "hab_tower", "level": 1, "hp": 100, "powered": True},
        {"r": 3, "c": 3, "type": "hab_tower", "level": 1, "hp": 100, "powered": True},
        {"r": 3, "c": 4, "type": "cyber_bazaar", "level": 1, "hp": 100, "powered": True},
        {"r": 5, "c": 0, "type": "alloy_foundry", "level": 1, "hp": 100, "powered": True},
        {"r": 5, "c": 5, "type": "alloy_foundry", "level": 1, "hp": 100, "powered": True},
    ]


def default_metropolis() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for d in METROPOLIS_DISTRICTS:
        s = int(d["slot"])
        is_cap = s == CAPITOL_SLOT
        out[str(s)] = {
            "slot": s,
            "unlocked": is_cap,
            "charter": "general",
            "tiles": default_capitol_tiles() if is_cap else [],
        }
    return out


def normalize_metropolis(raw: Any) -> dict[str, dict[str, Any]]:
    base = default_metropolis()
    if not isinstance(raw, dict):
        return base
    for s_int in range(9):
        sk = str(s_int)
        src = raw.get(sk)
        if not isinstance(src, dict):
            continue
        unlocked = True if s_int == CAPITOL_SLOT else bool(src.get("unlocked", False))
        charter = str(src.get("charter") or "general")
        if charter not in CHARTER_BY_KEY:
            charter = "general"
        raw_tiles = src.get("tiles") if isinstance(src.get("tiles"), list) else []
        clean_tiles: list[dict[str, Any]] = []
        occupied: set[tuple[int, int]] = set()
        for t in raw_tiles:
            if not isinstance(t, dict):
                continue
            btype = str(t.get("type") or "")
            bdef = BUILDING_BY_KEY.get(btype)
            if not bdef:
                continue
            sz = int(bdef.get("size", 1))
            r = int(t.get("r", -1))
            c = int(t.get("c", -1))
            if r < 0 or c < 0 or r + sz > GRID_ROWS or c + sz > GRID_COLS:
                continue
            cells = [(r + dr, c + dc) for dr in range(sz) for dc in range(sz)]
            if any(cell in occupied for cell in cells):
                continue
            for cell in cells:
                occupied.add(cell)
            clean_tiles.append(
                {
                    "r": r,
                    "c": c,
                    "type": btype,
                    "level": max(1, min(MAX_BUILDING_LEVEL, int(t.get("level", 1)))),
                    "hp": max(15, min(100, int(t.get("hp", 100)))),
                    "powered": bool(t.get("powered", True)),
                }
            )
        base[sk] = {
            "slot": s_int,
            "unlocked": unlocked,
            "charter": charter,
            "tiles": clean_tiles,
        }
    return base


def default_budget() -> dict[str, int]:
    return {"utilities": 2, "welfare": 2, "research": 1, "defense": 1}


def max_budget_chips_for_metropolis(unlocked_districts_count: int) -> int:
    """Base 6 Budget Chips, +1 chip for every 2 extra Districts unlocked (up to 10)."""
    extra = max(0, unlocked_districts_count - 1) // 2
    return min(10, 6 + extra)


def normalize_budget(raw: Any, total_chips: int) -> dict[str, int]:
    keys = ("utilities", "welfare", "research", "defense")
    if not isinstance(raw, dict):
        b = default_budget()
    else:
        b = {k: max(0, min(5, int(raw.get(k, 0)))) for k in keys}
    # Clamp if over total_chips
    while sum(b.values()) > total_chips:
        tallest = max(keys, key=lambda k: b[k])
        if b[tallest] <= 0:
            break
        b[tallest] -= 1
    return b


def resolve_unlocked_blueprints(
    researched_list: list[str] | None,
    metropolis: dict[str, dict[str, Any]] | None = None,
) -> list[str]:
    unlocked = set(STARTER_BUILDING_KEYS)
    for k in researched_list or []:
        if k in BUILDING_BY_KEY:
            unlocked.add(k)
    if isinstance(metropolis, dict):
        for d in metropolis.values():
            for t in d.get("tiles") or []:
                bt = str(t.get("type") or "")
                if bt in BUILDING_BY_KEY:
                    unlocked.add(bt)
    return sorted(unlocked)


def building_alloy_cost(btype: str, target_level: int) -> int:
    """Strict 1-Resource Rule: Structures cost ONLY Alloy to construct or upgrade!"""
    bdef = BUILDING_BY_KEY[btype]
    base = int(bdef["alloy_cost"])
    if target_level <= 1:
        return base
    scale = 1.45 ** (target_level - 1)
    return max(20, int(round((base * scale) / 5.0) * 5))


def tile_repair_alloy_cost(
    btype: str,
    level: int,
    hp_pct: int,
    repair_discount: float = 0.0,
) -> int:
    missing = max(0, 100 - max(0, min(100, int(hp_pct))))
    if missing <= 0:
        return 0
    lvl_cost = building_alloy_cost(btype, max(1, level))
    raw = max(6.0, lvl_cost * 0.30 * (missing / 100.0))
    return max(4, int(round(raw * (1.0 - min(0.65, max(0.0, repair_discount))))))


def get_current_city_condition(now: datetime | None = None) -> dict[str, Any]:
    """Deterministic 4-hour rotating Metropolis weather/economic condition."""
    now_dt = now or datetime.now(timezone.utc)
    epoch_hours = int(now_dt.timestamp() // 3600)
    cycle_idx = (epoch_hours // 4) % len(CITY_CONDITIONS)
    cond = CITY_CONDITIONS[cycle_idx]
    next_boundary_ts = ((epoch_hours // 4) + 1) * 4 * 3600
    rem_sec = max(60, int(next_boundary_ts - now_dt.timestamp()))
    return {
        **cond,
        "remaining_seconds": rem_sec,
    }


def refresh_mayor_petitions(
    existing: Any,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Ensure the Mayor's Desk Inbox generates fresh SimCity petitions over time."""
    now_dt = now or datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())

    items: list[dict[str, Any]] = []
    last_gen_ts = 0
    if isinstance(existing, dict):
        raw_list = existing.get("items") if isinstance(existing.get("items"), list) else []
        last_gen_ts = int(existing.get("last_gen_ts") or 0)
    elif isinstance(existing, list):
        raw_list = existing
    else:
        raw_list = []

    valid_keys = {p["key"] for p in MAYOR_PETITIONS_POOL}
    for it in raw_list:
        if isinstance(it, dict) and it.get("key") in valid_keys:
            items.append(it)

    if last_gen_ts == 0 and not items:
        # Brand-new Mayor starts with 2 immediate petitions ready on their desk!
        picks = random.sample(MAYOR_PETITIONS_POOL, 2)
        for p in picks:
            items.append({"id": f"{p['key']}_{now_ts}", "key": p["key"], "created_ts": now_ts})
        last_gen_ts = now_ts
    else:
        interval_sec = PETITION_REFRESH_MINUTES * 60
        if len(items) < MAX_ACTIVE_PETITIONS and (now_ts - last_gen_ts) >= interval_sec:
            active_keys = {it["key"] for it in items}
            avail = [p for p in MAYOR_PETITIONS_POOL if p["key"] not in active_keys]
            if avail:
                chosen = random.choice(avail)
                items.append(
                    {
                        "id": f"{chosen['key']}_{now_ts}",
                        "key": chosen["key"],
                        "created_ts": now_ts,
                    }
                )
            last_gen_ts = now_ts

    return items[:MAX_ACTIVE_PETITIONS]


def prune_active_buffs(raw_buffs: Any, now: datetime | None = None) -> dict[str, int]:
    """Return map of active buff_key -> remaining_seconds."""
    now_dt = now or datetime.now(timezone.utc)
    now_ts = int(now_dt.timestamp())
    out: dict[str, int] = {}
    if not isinstance(raw_buffs, dict):
        return out
    for k, exp_ts in raw_buffs.items():
        try:
            rem = int(exp_ts) - now_ts
            if rem > 0:
                out[str(k)] = rem
        except Exception:
            continue
    return out


def footprint_cells_for_tile(t: dict[str, Any]) -> list[tuple[int, int]]:
    bdef = BUILDING_BY_KEY.get(str(t.get("type") or ""))
    sz = int(bdef.get("size", 1)) if bdef else 1
    r, c = int(t["r"]), int(t["c"])
    return [(r + dr, c + dc) for dr in range(sz) for dc in range(sz)]


def check_can_place_structure(
    tiles: list[dict[str, Any]],
    r: int,
    c: int,
    building_key: str,
    ignore_anchor: tuple[int, int] | None = None,
) -> tuple[bool, str]:
    bdef = BUILDING_BY_KEY.get(building_key)
    if not bdef:
        return False, "Unknown structure blueprint."
    sz = int(bdef.get("size", 1))
    if r < 0 or c < 0 or r + sz > GRID_ROWS or c + sz > GRID_COLS:
        return False, "2×2 Wonder needs a 2×2 area within the 6×6 grid (rows 1–5, cols 1–5)."
    occupied: set[tuple[int, int]] = set()
    for t in tiles:
        if ignore_anchor and (int(t["r"]), int(t["c"])) == ignore_anchor:
            continue
        for cell in footprint_cells_for_tile(t):
            occupied.add(cell)
    target_cells = [(r + dr, c + dc) for dr in range(sz) for dc in range(sz)]
    if any(cell in occupied for cell in target_cells):
        return False, "One or more tiles in that footprint are already occupied."
    return True, ""


def compute_metropolis_metrics(
    metropolis: dict[str, dict[str, Any]],
    ordinance_key: str = "balanced",
    raw_budget: Any = None,
    raw_buffs: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """
    Evaluate all 9 Districts + Metropolis-wide SimCity balances:
      - Pass 1: Local District spatial maps (Clean Air vs Pollution, Transit rows/cols,
        Service/Culture 3x3, Single-Axis & Dual-Axis Quad Symmetry, Citizen Tier 1->2->3,
        and raw Power & Food Supply/Demand).
      - Pass 2: Global Power & Food fulfillment ratios, Budget Chips, Ordinance, City Condition,
        and active R&D/Mayor buffs -> final hourly CXP, Alloy, Data, Fuel, Caps, & Prosperity.
    """
    now_dt = now or datetime.now(timezone.utc)
    metro = normalize_metropolis(metropolis)
    unlocked_slots = [s for s in range(9) if metro[str(s)]["unlocked"]]
    total_chips = max_budget_chips_for_metropolis(len(unlocked_slots))
    budget = normalize_budget(raw_budget, total_chips)
    ord_def = ORDINANCE_BY_KEY.get(ordinance_key) or ORDINANCE_BY_KEY["balanced"]
    ord_mods = ord_def["mods"]
    condition = get_current_city_condition(now_dt)
    cond_mods = condition["mods"]
    active_buffs = prune_active_buffs(raw_buffs, now_dt)

    # Global multipliers from Budget, Ordinance, Condition, & Temporary Buffs
    overdrive_mult = 1.25 if "overdrive_grid" in active_buffs else 1.0
    expo_cxp_mult = 1.25 if "expo_boom" in active_buffs else 1.0
    drill_turret_mult = 1.35 if "turret_drill" in active_buffs else 1.0

    global_power_supply_mult = (
        (1.0 + 0.08 * budget["utilities"])
        * float(cond_mods.get("power_mult", 1.0))
    )
    global_food_supply_mult = (
        (1.0 + 0.10 * budget["welfare"])
        * float(ord_mods.get("food_mult", 1.0))
    )
    global_food_demand_mult = float(cond_mods.get("food_demand_mult", 1.0))

    global_cxp_mult = (
        (1.0 + 0.10 * budget["welfare"])
        * float(ord_mods.get("cxp_mult", 1.0))
        * float(cond_mods.get("cxp_mult", 1.0))
        * overdrive_mult
        * expo_cxp_mult
    )
    global_alloy_mult = (
        (1.0 + 0.12 * budget["utilities"])
        * float(ord_mods.get("alloy_mult", 1.0))
        * float(cond_mods.get("alloy_mult", 1.0))
        * overdrive_mult
    )
    global_fuel_mult = (
        (1.0 + 0.12 * budget["utilities"])
        * float(ord_mods.get("fuel_mult", 1.0))
        * float(cond_mods.get("fuel_mult", 1.0))
        * overdrive_mult
    )
    global_data_mult = (
        (1.0 + 0.16 * budget["research"])
        * float(cond_mods.get("data_mult", 1.0))
    )
    global_turret_mult = (
        (1.0 + 0.12 * budget["defense"])
        * float(ord_mods.get("turret_mult", 1.0))
        * float(cond_mods.get("turret_mult", 1.0))
        * drill_turret_mult
    )

    # Global repair discount
    repair_discount = 0.10 * budget["defense"]
    for sk in unlocked_slots:
        for t in metro[str(sk)]["tiles"]:
            bt = t["type"]
            if bt == "nano_fab":
                repair_discount += 0.12
            elif bt == "med_clinic":
                repair_discount += 0.10
    repair_discount = min(0.65, repair_discount)

    # Base Capitol Core passive supplies
    total_power_supply = 12
    total_power_demand = 0
    total_food_supply = 10
    total_food_demand = 0

    district_drafts: dict[int, dict[str, Any]] = {}

    for slot_id in range(9):
        d_meta = DISTRICT_SLOT_BY_ID[slot_id]
        d_state = metro[str(slot_id)]
        if not d_state["unlocked"]:
            district_drafts[slot_id] = {
                "slot": slot_id,
                "unlocked": False,
                "charter": d_state["charter"],
                "tiles": [],
                "building_count": 0,
                "damaged_count": 0,
                "symmetry_pct": 0,
                "quad_symmetry_pct": 0,
                "population": 0,
                "defense_rating": 0,
                "turret_mult": 1.0,
            }
            continue

        charter_key = d_state["charter"]
        tiles = d_state["tiles"]
        d_bonuses = d_meta["bonuses"]

        # Map every cell (r, c) -> anchor tile for spatial & symmetry checks
        cell_to_tile: dict[tuple[int, int], dict[str, Any]] = {}
        for t in tiles:
            for cell in footprint_cells_for_tile(t):
                cell_to_tile[cell] = t

        # 1. Clean Air scrubbers, Pollution sources, Transit rows/cols, Service & Culture zones
        clean_cells: set[tuple[int, int]] = set()
        polluted_cells: set[tuple[int, int]] = set()
        transit_rows: set[int] = set()
        transit_cols: set[int] = set()
        full_district_transit = False
        service_cells: set[tuple[int, int]] = set()
        culture_cells: set[tuple[int, int]] = set()
        has_cathedral = False
        has_zero_point = False

        for t in tiles:
            if not t["powered"]:
                continue
            bdef = BUILDING_BY_KEY[t["type"]]
            cells = footprint_cells_for_tile(t)
            if t["type"] == "harmonic_cathedral":
                has_cathedral = True
            elif t["type"] == "zero_point_spire":
                has_zero_point = True
            elif t["type"] == "orbital_skyhook":
                full_district_transit = True

            rad = int(bdef.get("clean_air_radius", 0))
            if rad > 0:
                for cr, cc in cells:
                    for rr in range(max(0, cr - rad), min(GRID_ROWS, cr + rad + 1)):
                        for rc in range(max(0, cc - rad), min(GRID_COLS, cc + rad + 1)):
                            clean_cells.add((rr, rc))

            if bdef.get("provides_transit"):
                for cr, cc in cells:
                    transit_rows.add(cr)
                    transit_cols.add(cc)

            if bdef.get("provides_service"):
                s_rad = 6 if t["type"] == "harmonic_cathedral" else 1
                for cr, cc in cells:
                    for rr in range(max(0, cr - s_rad), min(GRID_ROWS, cr + s_rad + 1)):
                        for rc in range(max(0, cc - s_rad), min(GRID_COLS, cc + s_rad + 1)):
                            service_cells.add((rr, rc))

            if bdef.get("provides_culture"):
                c_rad = 6 if t["type"] == "harmonic_cathedral" else 1
                for cr, cc in cells:
                    for rr in range(max(0, cr - c_rad), min(GRID_ROWS, cr + c_rad + 1)):
                        for rc in range(max(0, cc - c_rad), min(GRID_COLS, cc + c_rad + 1)):
                            culture_cells.add((rr, rc))

        if not ord_mods.get("no_pollution"):
            for t in tiles:
                if not t["powered"]:
                    continue
                bdef = BUILDING_BY_KEY[t["type"]]
                pol = int(bdef.get("pollution", 0))
                if pol > 0:
                    p_rad = 1 if pol == 1 else 2
                    for cr, cc in footprint_cells_for_tile(t):
                        for dr in range(-p_rad, p_rad + 1):
                            for dc in range(-p_rad, p_rad + 1):
                                if abs(dr) + abs(dc) <= p_rad:
                                    nr, nc = cr + dr, cc + dc
                                    if 0 <= nr < GRID_ROWS and 0 <= nc < GRID_COLS:
                                        if (nr, nc) not in clean_cells:
                                            polluted_cells.add((nr, nc))

        # 2. Symmetry check per tile (all cells of footprint must mirror same structure type)
        sym_any_cnt = 0
        sym_quad_cnt = 0
        for t in tiles:
            cells = footprint_cells_for_tile(t)
            btype = t["type"]
            sym_x = all(
                cell_to_tile.get((cr, (GRID_COLS - 1) - cc), {}).get("type") == btype
                for cr, cc in cells
            )
            sym_y = all(
                cell_to_tile.get(((GRID_ROWS - 1) - cr, cc), {}).get("type") == btype
                for cr, cc in cells
            )
            sym_diag = all(
                cell_to_tile.get(((GRID_ROWS - 1) - cr, (GRID_COLS - 1) - cc), {}).get("type") == btype
                for cr, cc in cells
            )
            is_quad = bool(sym_x and sym_y and sym_diag)
            is_sym = bool(sym_x or sym_y)
            t["_sym"] = is_sym
            t["_quad"] = is_quad
            if is_sym:
                sym_any_cnt += 1
            if is_quad:
                sym_quad_cnt += 1

        sym_pct = int(round((sym_any_cnt / len(tiles)) * 100)) if tiles else 0
        quad_pct = int(round((sym_quad_cnt / len(tiles)) * 100)) if tiles else 0

        # Symmetry yield multiplier
        sym_amp = (
            float(d_bonuses.get("sym_mult", 1.0))
            * (1.35 if has_cathedral else 1.0)
            * (1.15 if has_zero_point else 1.0)
        )
        single_sym_bonus = 0.25 * sym_amp
        quad_sym_bonus = 0.60 * sym_amp

        # 3. First evaluate Citizen Tiers & Power/Food contributions
        for t in tiles:
            bdef = BUILDING_BY_KEY[t["type"]]
            lvl = t["level"]
            hp = t["hp"]
            integrity = 0.50 + 0.50 * (hp / 100.0)
            lvl_scale = 1.0 + 0.35 * (lvl - 1)
            cells = footprint_cells_for_tile(t)

            has_transit = full_district_transit or any(
                (cr in transit_rows or cc in transit_cols) for cr, cc in cells
            )
            is_polluted = any(cell in polluted_cells for cell in cells)
            has_service = any(cell in service_cells for cell in cells)
            has_culture = any(cell in culture_cells for cell in cells)

            t["_has_transit"] = has_transit
            t["_is_polluted"] = is_polluted
            t["_has_service"] = has_service
            t["_has_culture"] = has_culture

            # Citizen Tier (for residential structures)
            ctier = 0
            if int(bdef.get("base_pop", 0)) > 0 and int(bdef.get("max_citizen_tier", 0)) > 0:
                ctier = 1
                if (
                    t["powered"]
                    and charter_key != "heavy_industrial"
                    and int(bdef["max_citizen_tier"]) >= 2
                    and not is_polluted
                    and has_transit
                ):
                    ctier = 2
                    if (
                        int(bdef["max_citizen_tier"]) >= 3
                        and has_service
                        and has_culture
                        and t["_sym"]
                    ):
                        ctier = 3
            t["_citizen_tier"] = ctier

            if not t["powered"]:
                continue

            # Power delta
            pd = int(bdef["power_delta"])
            if pd > 0:
                extra_wind = 0
                if t["type"] == "wind_spire":
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nb = cell_to_tile.get((t["r"] + dr, t["c"] + dc))
                        if nb is None or nb["type"] == "holo_park":
                            extra_wind += 3
                p_out = (pd + extra_wind) * lvl_scale * integrity * float(d_bonuses.get("power_mult", 1.0)) * global_power_supply_mult
                total_power_supply += int(round(p_out))
            elif pd < 0:
                p_req = abs(pd) * (1.0 + 0.25 * (lvl - 1)) * (1.10 if charter_key == "research_campus" else 1.0)
                total_power_demand += int(round(p_req))

            # Food delta
            fd = int(bdef["food_delta"])
            if fd > 0:
                farm_adj = 1.0
                if t["type"] == "hydro_farm":
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nb = cell_to_tile.get((t["r"] + dr, t["c"] + dc))
                        if nb and nb is not t and nb["type"] in ("hydro_farm", "holo_park", "eden_dome"):
                            farm_adj = 1.20
                            break
                f_out = (
                    fd
                    * lvl_scale
                    * integrity
                    * farm_adj
                    * float(d_bonuses.get("food_mult", 1.0))
                    * (1.20 if charter_key == "residential_sanctuary" else 1.0)
                    * global_food_supply_mult
                )
                total_food_supply += int(round(f_out))
            elif fd < 0:
                f_req = abs(fd) * (1.0 + 0.25 * (lvl - 1)) * global_food_demand_mult
                total_food_demand += int(round(f_req))

        district_drafts[slot_id] = {
            "slot": slot_id,
            "unlocked": True,
            "charter": charter_key,
            "tiles_raw": tiles,
            "cell_to_tile": cell_to_tile,
            "sym_pct": sym_pct,
            "quad_pct": quad_pct,
            "single_sym_bonus": single_sym_bonus,
            "quad_sym_bonus": quad_sym_bonus,
            "d_bonuses": d_bonuses,
        }

    # Global Power & Food Fulfillment Ratios
    power_ratio = (
        1.0
        if total_power_supply >= total_power_demand
        else max(0.35, total_power_supply / max(1, total_power_demand))
    )
    if total_food_supply >= total_food_demand * 1.15 and total_food_demand > 0:
        food_tax_mult = 1.12  # Well-Fed Boom!
    elif total_food_supply >= total_food_demand:
        food_tax_mult = 1.0
    else:
        food_tax_mult = max(0.40, total_food_supply / max(1, total_food_demand))

    # Pass 2: Finalize per-tile & per-district hourly outputs
    metro_cxp_hr = 18.0  # Base Capitol trickle
    metro_alloy_hr = 24.0
    metro_data_hr = 12.0
    metro_fuel_hr = 10.0
    metro_pop = 10
    metro_vault_bonus = 0
    metro_buildings = 0
    metro_damaged = 0
    metro_repair_alloy = 0
    metro_defense_rating = 0
    intact_perimeter_count = 0

    districts_serialized: list[dict[str, Any]] = []

    for slot_id in range(9):
        d_meta = DISTRICT_SLOT_BY_ID[slot_id]
        draft = district_drafts[slot_id]
        if not draft["unlocked"]:
            districts_serialized.append(
                {
                    **d_meta,
                    "unlocked": False,
                    "charter": draft["charter"],
                    "tiles": [],
                    "building_count": 0,
                    "damaged_count": 0,
                    "repair_alloy_cost": 0,
                    "symmetry_pct": 0,
                    "quad_symmetry_pct": 0,
                    "population": 0,
                    "cxp_per_hr": 0,
                    "alloy_per_hr": 0,
                    "data_per_hr": 0,
                    "fuel_per_hr": 0,
                    "defense_rating": 0,
                    "turret_mult": 1.0,
                }
            )
            continue

        charter_key = draft["charter"]
        d_bonuses = draft["d_bonuses"]
        cell_to_tile = draft["cell_to_tile"]

        charter_all_mult = 1.05 if charter_key == "general" else 1.0
        d_cxp_mult = (
            charter_all_mult
            * float(d_bonuses.get("cxp_mult", 1.0))
            * (1.25 if charter_key == "commerce_freezone" else (0.85 if charter_key == "fortified_garrison" else 1.0))
        )
        d_ind_mult = (
            charter_all_mult
            * (1.25 if charter_key == "heavy_industrial" else (0.75 if charter_key == "residential_sanctuary" else 1.0))
        )
        d_data_mult = (
            charter_all_mult
            * float(d_bonuses.get("data_mult", 1.0))
            * (1.30 if charter_key == "research_campus" else 1.0)
        )
        d_turret_mult = (
            global_turret_mult
            * float(d_bonuses.get("turret_mult", 1.0))
            * (1.30 if charter_key == "fortified_garrison" else 1.0)
            * power_ratio
        )

        d_cxp = 0.0
        d_alloy = 0.0
        d_data = 0.0
        d_fuel = 0.0
        d_pop = 0
        d_damaged = 0
        d_repair_cost = 0
        d_def_rating = 20
        metro_vault_bonus += int(d_bonuses.get("vault_bonus", 0))

        enriched_tiles: list[dict[str, Any]] = []
        for t in draft["tiles_raw"]:
            bdef = BUILDING_BY_KEY[t["type"]]
            lvl = t["level"]
            hp = t["hp"]
            powered = t["powered"]
            metro_buildings += 1

            rep_cost = tile_repair_alloy_cost(t["type"], lvl, hp, repair_discount)
            if hp < 100:
                d_damaged += 1
                d_repair_cost += rep_cost

            integrity = 0.50 + 0.50 * (hp / 100.0)
            lvl_scale = 1.0 + 0.35 * (lvl - 1)
            eff_power = (1.0 if int(bdef["power_delta"]) >= 0 else power_ratio) if powered else 0.0

            sym_bonus = (
                draft["quad_sym_bonus"]
                if t["_quad"]
                else (draft["single_sym_bonus"] if t["_sym"] else 0.0)
            )
            transit_bonus = 0.12 if t["_has_transit"] else 0.0

            # Neighbor adjacency rules (SimCity spatial synergies!)
            adj_neighbors: set[int] = set()
            adj_types: list[str] = []
            for cr, cc in footprint_cells_for_tile(t):
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nb = cell_to_tile.get((cr + dr, cc + dc))
                    if nb and nb is not t and id(nb) not in adj_neighbors:
                        adj_neighbors.add(id(nb))
                        adj_types.append(nb["type"])

            adj_bonus = 0.0
            if t["type"] == "cyber_bazaar":
                # +25% CXP per adjacent Residential structure
                hab_cnt = sum(1 for bt in adj_types if BUILDING_BY_KEY[bt]["category"] == "residential")
                adj_bonus += min(1.0, 0.25 * hab_cnt)
            elif t["type"] == "neon_mall" and t["_has_transit"]:
                adj_bonus += 0.30
            elif t["type"] == "trade_port":
                ind_cnt = sum(1 for bt in adj_types if BUILDING_BY_KEY[bt]["category"] == "industry")
                adj_bonus += min(0.80, 0.20 * ind_cnt)
            elif t["type"] == "research_nexus":
                # +20% Data per adjacent Tier 2/3 Residential
                hi_hab = sum(
                    1
                    for cr, cc in footprint_cells_for_tile(t)
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1))
                    if (nb := cell_to_tile.get((cr + dr, cc + dc)))
                    and nb is not t
                    and nb.get("_citizen_tier", 0) >= 2
                )
                adj_bonus += min(0.80, 0.20 * hi_hab)
            elif bdef["category"] in ("industry", "defense") and "fusion_core" in adj_types:
                adj_bonus += 0.20
            elif bdef["category"] == "residential" and "holo_park" in adj_types:
                adj_bonus += 0.15

            # Citizen Tier multipliers
            ctier = t["_citizen_tier"]
            pop_tier_mult = 2.2 if ctier == 3 else (1.5 if ctier == 2 else 1.0)
            tax_tier_mult = 5.5 if ctier == 3 else (2.4 if ctier == 2 else 1.0)
            if t["_is_polluted"] and bdef["category"] == "residential":
                tax_tier_mult *= 0.65

            tile_pop = (
                int(
                    round(
                        int(bdef.get("base_pop", 0))
                        * lvl_scale
                        * pop_tier_mult
                        * integrity
                        * (1.20 if charter_key == "residential_sanctuary" else 1.0)
                    )
                )
                if powered
                else 0
            )
            d_pop += tile_pop

            spatial_mult = (1.0 + sym_bonus + transit_bonus + adj_bonus) * integrity * eff_power

            t_cxp = (
                float(bdef["cxp_per_hr"])
                * lvl_scale
                * tax_tier_mult
                * spatial_mult
                * d_cxp_mult
                * global_cxp_mult
                * food_tax_mult
            )
            t_alloy = (
                float(bdef["alloy_per_hr"])
                * lvl_scale
                * spatial_mult
                * d_ind_mult
                * float(d_bonuses.get("alloy_mult", 1.0))
                * global_alloy_mult
            )
            t_data = (
                float(bdef["data_per_hr"])
                * lvl_scale
                * spatial_mult
                * d_data_mult
                * global_data_mult
            )
            t_fuel = (
                float(bdef["fuel_per_hr"])
                * lvl_scale
                * spatial_mult
                * d_ind_mult
                * float(d_bonuses.get("fuel_mult", 1.0))
                * global_fuel_mult
            )

            d_cxp += t_cxp
            d_alloy += t_alloy
            d_data += t_data
            d_fuel += t_fuel
            metro_vault_bonus += int(bdef.get("vault_bonus", 0)) * lvl

            max_hp_scaled = int(
                round(
                    int(bdef["max_hp"])
                    * (1.0 + 0.22 * (lvl - 1))
                    * (1.0 + 0.08 * budget["defense"])
                    * (1.25 if charter_key == "fortified_garrison" else 1.0)
                )
            )
            t_dps = int(round(int(bdef["turret_dps"]) * (1.0 + 0.25 * (lvl - 1)) * d_turret_mult)) if powered else 0
            d_def_rating += int(round(max_hp_scaled * 0.12 + t_dps * 2.4 + (45 if bdef.get("shield_dome") else 0)))

            enriched_tiles.append(
                {
                    "r": t["r"],
                    "c": t["c"],
                    "type": t["type"],
                    "size": int(bdef.get("size", 1)),
                    "level": lvl,
                    "hp": hp,
                    "max_hp_value": max_hp_scaled,
                    "powered": powered,
                    "citizen_tier": ctier,
                    "population": tile_pop,
                    "is_polluted": t["_is_polluted"],
                    "has_transit": t["_has_transit"],
                    "has_service": t["_has_service"],
                    "has_culture": t["_has_culture"],
                    "is_symmetric": t["_sym"],
                    "is_quad_symmetric": t["_quad"],
                    "cxp_per_hr": round(t_cxp, 1),
                    "alloy_per_hr": round(t_alloy, 1),
                    "data_per_hr": round(t_data, 1),
                    "fuel_per_hr": round(t_fuel, 1),
                    "turret_dps": t_dps,
                    "repair_cost_alloy": rep_cost,
                    "upgrade_cost_alloy": (
                        building_alloy_cost(t["type"], lvl + 1)
                        if lvl < MAX_BUILDING_LEVEL
                        else 0
                    ),
                }
            )

        if d_meta["is_perimeter"] and len(enriched_tiles) >= 3 and d_damaged == 0:
            intact_perimeter_count += 1

        metro_cxp_hr += d_cxp
        metro_alloy_hr += d_alloy
        metro_data_hr += d_data
        metro_fuel_hr += d_fuel
        metro_pop += d_pop
        metro_damaged += d_damaged
        metro_repair_alloy += d_repair_cost
        metro_defense_rating += d_def_rating

        districts_serialized.append(
            {
                **d_meta,
                "unlocked": True,
                "charter": charter_key,
                "tiles": enriched_tiles,
                "building_count": len(enriched_tiles),
                "damaged_count": d_damaged,
                "repair_alloy_cost": d_repair_cost,
                "symmetry_pct": draft["sym_pct"],
                "quad_symmetry_pct": draft["quad_pct"],
                "population": d_pop,
                "cxp_per_hr": round(d_cxp, 1),
                "alloy_per_hr": round(d_alloy, 1),
                "data_per_hr": round(d_data, 1),
                "fuel_per_hr": round(d_fuel, 1),
                "defense_rating": d_def_rating,
                "turret_mult": round(d_turret_mult, 3),
            }
        )

    # Central Capitol Bastion Bonus: +35% Turret DPS if at least 2 Perimeter Districts stand undamaged!
    capitol_bastion_active = intact_perimeter_count >= 2
    if capitol_bastion_active:
        cap_d = districts_serialized[CAPITOL_SLOT]
        cap_d["turret_mult"] = round(float(cap_d["turret_mult"]) * 1.35, 3)
        cap_d["defense_rating"] = int(round(cap_d["defense_rating"] * 1.25))

    # Storage Capacities
    vault_cap_cxp = int(
        round(
            max(800, metro_cxp_hr * 16 + metro_vault_bonus)
            * (1.0 + 0.08 * budget["research"])
        )
    )
    alloy_cap = int(round(max(1600, metro_alloy_hr * 20 + len(unlocked_slots) * 500)))
    data_cap = int(round(max(800, metro_data_hr * 20 + len(unlocked_slots) * 200)))
    fuel_cap = int(round(max(500, metro_fuel_hr * 18 + len(unlocked_slots) * 150)))

    avg_sym = (
        int(
            round(
                sum(d["symmetry_pct"] for d in districts_serialized if d["unlocked"])
                / max(1, len(unlocked_slots))
            )
        )
    )
    avg_quad = (
        int(
            round(
                sum(d["quad_symmetry_pct"] for d in districts_serialized if d["unlocked"])
                / max(1, len(unlocked_slots))
            )
        )
    )

    prosperity_score = int(
        round(
            metro_buildings * 40
            + len(unlocked_slots) * 250
            + metro_pop * 2.2
            + metro_cxp_hr * 4.0
            + avg_sym * 3.0
            + avg_quad * 3.0
        )
    )
    metropolis_level = max(1, 1 + int(math.floor(math.sqrt(max(0, prosperity_score) / 70.0))))

    return {
        "districts": districts_serialized,
        "unlocked_districts_count": len(unlocked_slots),
        "capitol_bastion_active": capitol_bastion_active,
        "intact_perimeter_count": intact_perimeter_count,
        "ordinance": ord_def["key"],
        "budget": budget,
        "budget_total_chips": total_chips,
        "budget_used_chips": sum(budget.values()),
        "condition": condition,
        "active_buffs": active_buffs,
        "power_supply": total_power_supply,
        "power_demand": total_power_demand,
        "power_net": total_power_supply - total_power_demand,
        "power_ratio_pct": int(round(power_ratio * 100)),
        "food_supply": total_food_supply,
        "food_demand": total_food_demand,
        "food_net": total_food_supply - total_food_demand,
        "food_tax_mult_pct": int(round(food_tax_mult * 100)),
        "population": metro_pop,
        "cxp_per_hr": round(metro_cxp_hr, 1),
        "alloy_per_hr": round(metro_alloy_hr, 1),
        "data_per_hr": round(metro_data_hr, 1),
        "fuel_per_hr": round(metro_fuel_hr, 1),
        "vault_cap_cxp": vault_cap_cxp,
        "alloy_cap": alloy_cap,
        "data_cap": data_cap,
        "fuel_cap": fuel_cap,
        "symmetry_pct": avg_sym,
        "quad_symmetry_pct": avg_quad,
        "building_count": metro_buildings,
        "damaged_count": metro_damaged,
        "total_repair_alloy": metro_repair_alloy,
        "repair_discount_pct": int(round(repair_discount * 100)),
        "defense_power": metro_defense_rating,
        "prosperity_score": prosperity_score,
        "district_level": metropolis_level,
        "vault_shield_frac": min(0.55, float(ord_mods.get("vault_shield_bonus", 0.0))),
    }


def accrue_metropolis_resources(
    alloy: float,
    data_pts: float,
    fuel: float,
    vault_cxp: float,
    last_tick_at: datetime | None,
    metrics: dict[str, Any],
    now: datetime | None = None,
) -> tuple[float, float, float, float, float]:
    now_dt = now or datetime.now(timezone.utc)
    if last_tick_at is None:
        return float(alloy), float(data_pts), float(fuel), float(vault_cxp), 0.0
    if last_tick_at.tzinfo is None:
        last_tick_at = last_tick_at.replace(tzinfo=timezone.utc)
    elapsed_sec = max(0.0, (now_dt - last_tick_at).total_seconds())
    if elapsed_sec <= 1.0:
        return float(alloy), float(data_pts), float(fuel), float(vault_cxp), elapsed_sec

    hours = elapsed_sec / 3600.0
    new_alloy = min(float(metrics["alloy_cap"]), float(alloy) + metrics["alloy_per_hr"] * hours)
    new_data = min(float(metrics["data_cap"]), float(data_pts) + metrics["data_per_hr"] * hours)
    new_fuel = min(float(metrics["fuel_cap"]), float(fuel) + metrics["fuel_per_hr"] * hours)
    new_vault = min(float(metrics["vault_cap_cxp"]), float(vault_cxp) + metrics["cxp_per_hr"] * hours)
    return new_alloy, new_data, new_fuel, new_vault, elapsed_sec


# ---------------------------------------------------------------------------
# INTERACTIVE REVERSE TOWER-DEFENSE ("TOWER OFFENSE") RAID ENGINE
# ---------------------------------------------------------------------------
def _step_coord(edge: str, lane: int, depth: int) -> tuple[int, int]:
    lane_c = max(0, min(5, int(lane)))
    d = max(0, min(5, int(depth)))
    if edge == "north":
        return d, lane_c
    if edge == "south":
        return 5 - d, lane_c
    if edge == "west":
        return lane_c, d
    # east
    return lane_c, 5 - d


def simulate_reverse_td_raid(
    *,
    defender_raw_tiles: list[dict[str, Any]],
    defender_enriched_district: dict[str, Any],
    defender_vault_cxp: float,
    defender_alloy: float,
    defender_data: float,
    vault_shield_frac: float,
    attack_edge: str,
    squads: list[dict[str, Any]],
    orbital: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Simulate a 14-tick spatial Reverse Tower-Defense assault on a 6×6 District!
    Returns looted CXP/Alloy/Data, salvage Alloy, damaged structures, updated raw tiles,
    and a tick-by-tick `frames` list for live visual animation on the frontend 6×6 grid.
    """
    edge = attack_edge if attack_edge in ("north", "south", "west", "east") else "north"
    turret_mult = float(defender_enriched_district.get("turret_mult", 1.0))

    # Build mutable combat state for each structure on the 6×6 grid
    structs: list[dict[str, Any]] = []
    cell_to_struct: dict[tuple[int, int], dict[str, Any]] = {}

    for idx, rt in enumerate(defender_raw_tiles):
        bdef = BUILDING_BY_KEY.get(rt["type"])
        if not bdef:
            continue
        lvl = int(rt.get("level", 1))
        hp_pct = max(15, min(100, int(rt.get("hp", 100))))
        max_hp = int(round(int(bdef["max_hp"]) * (1.0 + 0.22 * (lvl - 1))))
        cur_hp = max(15, int(round(max_hp * (hp_pct / 100.0))))
        min_floor_hp = max(10, int(round(max_hp * 0.15)))
        st = {
            "idx": idx,
            "r": int(rt["r"]),
            "c": int(rt["c"]),
            "type": rt["type"],
            "name": bdef["name"],
            "category": bdef["category"],
            "size": int(bdef.get("size", 1)),
            "level": lvl,
            "powered": bool(rt.get("powered", True)),
            "max_hp": max_hp,
            "hp_val": cur_hp,
            "start_hp_pct": hp_pct,
            "floor_hp": min_floor_hp,
            "disabled": hp_pct <= 20,
            "stun_ticks": 0,
            "ransacked": False,
            "bdef": bdef,
            "raw_ref": dict(rt),
        }
        structs.append(st)
        for cell in footprint_cells_for_tile(rt):
            cell_to_struct[cell] = st

    # Identify Precinct protection cells (3x3 around standing Security Precincts)
    def is_cell_precinct_guarded(r: int, c: int) -> bool:
        for st in structs:
            if st["type"] == "civic_precinct" and not st["disabled"] and st["powered"]:
                if abs(st["r"] - r) <= 1 and abs(st["c"] - c) <= 1:
                    return True
        return False

    def has_standing_power_plant() -> bool:
        has_any_plant = False
        for st in structs:
            if int(st["bdef"]["power_delta"]) > 0 and st["powered"]:
                has_any_plant = True
                if not st["disabled"]:
                    return True
        # If district has zero power plants at all, rely on Capitol grid unless broken
        return not has_any_plant

    def is_struct_dome_shielded(target_st: dict[str, Any]) -> bool:
        if not has_standing_power_plant():
            return False
        for st in structs:
            if st["bdef"].get("shield_dome") and not st["disabled"] and st["powered"]:
                if abs(st["r"] - target_st["r"]) <= 1 and abs(st["c"] - target_st["c"]) <= 1:
                    return True
        return False

    # Build attacker drone units (up to 4 squads)
    units: list[dict[str, Any]] = []
    lane_spawn_counts: dict[int, int] = {}
    for u_id, sq in enumerate(squads[:4]):
        sdef = RAID_SQUAD_BY_KEY.get(str(sq.get("squad_key") or ""))
        if not sdef:
            continue
        lane = max(0, min(5, int(sq.get("lane", 2))))
        delay = lane_spawn_counts.get(lane, 0)
        lane_spawn_counts[lane] = delay + 1
        units.append(
            {
                "id": u_id,
                "key": sdef["key"],
                "name": sdef["name"],
                "icon": sdef["icon"],
                "accent": sdef["accent"],
                "lane": lane,
                "spawn_tick": delay,
                "depth": -1,
                "hp": int(sdef["hp"]),
                "max_hp": int(sdef["hp"]),
                "speed": int(sdef["speed"]),
                "bldg_damage": int(sdef["bldg_damage"]),
                "emp_radius": int(sdef.get("emp_radius", 0)),
                "emp_used": False,
                "splash": bool(sdef.get("splash", False)),
                "loot_mult": float(sdef["loot_mult"]),
                "slow_ticks": 0,
                "alive": True,
                "exited": False,
            }
        )

    # Available loot pools in this District
    avail_cxp = max(0.0, float(defender_vault_cxp) * (1.0 - min(0.65, vault_shield_frac)))
    avail_alloy = max(0.0, float(defender_alloy) * 0.40)
    avail_data = max(0.0, float(defender_data) * 0.35)

    looted_cxp = 0.0
    looted_alloy = 0.0
    looted_data = 0.0
    tiles_breached = 0
    drones_downed = 0

    frames: list[dict[str, Any]] = []
    prev_shields_up = has_standing_power_plant()

    def apply_damage_to_struct(st: dict[str, Any], raw_dmg: float, loot_mult: float, bursts: list[dict[str, Any]]) -> None:
        nonlocal looted_cxp, looted_alloy, looted_data, tiles_breached
        if st["disabled"]:
            return
        shielded = is_struct_dome_shielded(st)
        dmg = int(round(raw_dmg * (0.48 if shielded else 1.0)))
        st["hp_val"] = max(st["floor_hp"], st["hp_val"] - max(6, dmg))

        # Siphon loot on hit!
        cat = st["category"]
        precinct_mult = 0.65 if is_cell_precinct_guarded(st["r"], st["c"]) else 1.0
        if not st["ransacked"] and loot_mult > 0:
            if cat in ("commercial", "residential", "civic") or st["size"] == 2:
                chunk = min(
                    avail_cxp - looted_cxp,
                    (18.0 + float(st["bdef"]["cxp_per_hr"]) * 3.2) * loot_mult * precinct_mult,
                )
                if chunk >= 1.0:
                    looted_cxp += chunk
                    bursts.append({"r": st["r"], "c": st["c"], "kind": "loot_cxp", "label": f"+{int(round(chunk))} CXP"})
            if cat in ("industry", "power", "defense") or st["size"] == 2:
                a_chunk = min(
                    avail_alloy - looted_alloy,
                    (14.0 + float(st["bdef"]["alloy_per_hr"]) * 0.55) * loot_mult,
                )
                if a_chunk >= 1.0:
                    looted_alloy += a_chunk
                    bursts.append({"r": st["r"], "c": st["c"], "kind": "loot_alloy", "label": f"+{int(round(a_chunk))} Alloy"})
            if cat == "science" or st["size"] == 2:
                d_chunk = min(
                    avail_data - looted_data,
                    (10.0 + float(st["bdef"]["data_per_hr"]) * 0.55) * loot_mult,
                )
                if d_chunk >= 1.0:
                    looted_data += d_chunk
                    bursts.append({"r": st["r"], "c": st["c"], "kind": "loot_data", "label": f"+{int(round(d_chunk))} Data"})
            st["ransacked"] = True

        if st["hp_val"] <= int(round(st["max_hp"] * 0.22)):
            st["disabled"] = True
            tiles_breached += 1
            bursts.append({"r": st["r"], "c": st["c"], "kind": "breach", "label": "BREACHED!"})

    # Run 14 spatial ticks
    for tick in range(14):
        lasers: list[dict[str, Any]] = []
        bursts: list[dict[str, Any]] = []

        # 1. Tick 2 Orbital Support Strike
        if tick == 2 and isinstance(orbital, dict):
            okey = str(orbital.get("power_key") or "")
            orow = max(0, min(5, int(orbital.get("r", 2))))
            ocol = max(0, min(5, int(orbital.get("c", 2))))
            if okey == "orbital_emp":
                bursts.append({"r": orow, "c": ocol, "kind": "emp", "label": "ORBITAL EMP!"})
                for st in structs:
                    if abs(st["r"] - orow) <= 1 and abs(st["c"] - ocol) <= 1:
                        st["stun_ticks"] = max(st["stun_ticks"], 4)
            elif okey == "orbital_lance":
                bursts.append({"r": orow, "c": ocol, "kind": "lance", "label": "LANCE HIT!"})
                tgt = cell_to_struct.get((orow, ocol))
                if tgt:
                    apply_damage_to_struct(tgt, 125.0, 0.8, bursts)

        # 2. Drone movement & attacks
        for u in units:
            if not u["alive"] or u["exited"] or tick < u["spawn_tick"]:
                continue

            steps = 1 if u["slow_ticks"] > 0 else u["speed"]
            if u["slow_ticks"] > 0:
                u["slow_ticks"] -= 1

            for _ in range(steps):
                next_d = u["depth"] + 1
                if next_d >= 6:
                    u["exited"] = True
                    break
                nr, nc = _step_coord(edge, u["lane"], next_d)
                st = cell_to_struct.get((nr, nc))

                if st and not st["disabled"]:
                    # EMP Striker triggers 3x3 stun on first building contact
                    if u["emp_radius"] > 0 and not u["emp_used"]:
                        u["emp_used"] = True
                        bursts.append({"r": nr, "c": nc, "kind": "emp", "label": "EMP!"})
                        for other in structs:
                            if abs(other["r"] - nr) <= 1 and abs(other["c"] - nc) <= 1:
                                other["stun_ticks"] = max(other["stun_ticks"], 3)

                    apply_damage_to_struct(st, u["bldg_damage"], u["loot_mult"], bursts)

                    # Breach Bomber splash hits adjacent lane cell
                    if u["splash"]:
                        for s_lane in (u["lane"] - 1, u["lane"] + 1):
                            if 0 <= s_lane <= 5:
                                sr, sc = _step_coord(edge, s_lane, next_d)
                                sp_st = cell_to_struct.get((sr, sc))
                                if sp_st and sp_st is not st and not sp_st["disabled"]:
                                    apply_damage_to_struct(sp_st, u["bldg_damage"] * 0.55, u["loot_mult"] * 0.5, bursts)

                    # Hard fortifications block lane advance until disabled; soft civilian tiles allow advance after hit
                    is_hard_blocker = st["category"] == "defense" or st["size"] == 2 or st["type"] == "fusion_core"
                    if is_hard_blocker and not st["disabled"]:
                        u["depth"] = max(0, next_d - 1) if u["depth"] >= 0 else 0
                    else:
                        u["depth"] = next_d
                    break
                else:
                    u["depth"] = next_d

        # Check if Power collapse just dropped Shield Domes!
        cur_shields_up = has_standing_power_plant()
        if prev_shields_up and not cur_shields_up:
            for st in structs:
                if st["bdef"].get("shield_dome") and not st["disabled"]:
                    bursts.append({"r": st["r"], "c": st["c"], "kind": "shield_down", "label": "SHIELDS DOWN!"})
        prev_shields_up = cur_shields_up

        # 3. Defender Turrets Fire
        active_drones = [
            u for u in units if u["alive"] and not u["exited"] and tick >= u["spawn_tick"] and u["depth"] >= 0
        ]
        for st in structs:
            if st["disabled"] or not st["powered"]:
                continue
            if st["stun_ticks"] > 0:
                st["stun_ticks"] -= 1
                continue
            base_dps = int(st["bdef"].get("turret_dps", 0))
            if base_dps <= 0:
                continue
            rng = int(st["bdef"].get("turret_range", 1))
            dps = int(round(base_dps * (1.0 + 0.25 * (st["level"] - 1)) * turret_mult))

            # Find closest living drone within Chebyshev range
            in_range: list[tuple[int, dict[str, Any], int, int]] = []
            for u in active_drones:
                if not u["alive"]:
                    continue
                ur, uc = _step_coord(edge, u["lane"], u["depth"])
                dist = max(abs(ur - st["r"]), abs(uc - st["c"]))
                if dist <= rng:
                    in_range.append((dist, u, ur, uc))

            if in_range:
                in_range.sort(key=lambda x: (x[0], x[1]["hp"]))
                _, tgt_u, tur, tuc = in_range[0]
                tgt_u["hp"] = max(0, tgt_u["hp"] - dps)
                if float(st["bdef"].get("turret_slow", 0)) > 0:
                    tgt_u["slow_ticks"] = max(tgt_u["slow_ticks"], 2)
                lasers.append(
                    {
                        "from_r": st["r"],
                        "from_c": st["c"],
                        "to_r": tur,
                        "to_c": tuc,
                        "color": st["bdef"]["accent"],
                    }
                )
                if tgt_u["hp"] <= 0:
                    tgt_u["alive"] = False
                    drones_downed += 1
                    bursts.append({"r": tur, "c": tuc, "kind": "drone_down", "label": "DOWNED!"})

        # Snapshot frame for frontend live playback
        frame_drones = []
        for u in units:
            if tick < u["spawn_tick"] or u["exited"] or u["depth"] < 0:
                continue
            ur, uc = _step_coord(edge, u["lane"], u["depth"])
            frame_drones.append(
                {
                    "id": u["id"],
                    "key": u["key"],
                    "icon": u["icon"],
                    "accent": u["accent"],
                    "r": ur,
                    "c": uc,
                    "hp": u["hp"],
                    "max_hp": u["max_hp"],
                    "alive": u["alive"],
                }
            )

        tile_hps = {
            f"{st['r']},{st['c']}": max(15, min(100, int(round((st["hp_val"] / st["max_hp"]) * 100))))
            for st in structs
        }
        frames.append(
            {
                "tick": tick,
                "drones": frame_drones,
                "lasers": lasers,
                "bursts": bursts,
                "shields_up": cur_shields_up,
                "tile_hps": tile_hps,
            }
        )

        # Early exit once all spawned drones have either died or exited
        if all((not u["alive"] or u["exited"]) for u in units if tick >= u["spawn_tick"]) and tick >= 3:
            if all(tick >= u["spawn_tick"] for u in units):
                break

    # Finalize updated defender tiles & damaged list
    updated_tiles: list[dict[str, Any]] = []
    damaged_structures: list[dict[str, Any]] = []
    for st in structs:
        end_pct = max(15, min(100, int(round((st["hp_val"] / st["max_hp"]) * 100))))
        nt = dict(st["raw_ref"])
        nt["hp"] = end_pct
        updated_tiles.append(nt)
        if end_pct < st["start_hp_pct"]:
            damaged_structures.append(
                {
                    "r": st["r"],
                    "c": st["c"],
                    "type": st["type"],
                    "name": st["name"],
                    "hp_before": st["start_hp_pct"],
                    "hp_after": end_pct,
                    "hp_lost": st["start_hp_pct"] - end_pct,
                }
            )

    surviving_drones = sum(1 for u in units if u["alive"])
    attacker_won = tiles_breached > 0 or looted_cxp >= 15 or surviving_drones > 0 and (looted_alloy >= 15 or looted_data >= 10)
    final_cxp = int(round(looted_cxp))
    final_alloy = int(round(looted_alloy))
    final_data = int(round(looted_data))
    victory_bonus_cxp = (55 + tiles_breached * 25) if attacker_won else 0
    salvage_alloy = drones_downed * 28

    summary_waves = [
        {
            "wave": 1,
            "title": f"{edge.upper()} Perimeter Assault",
            "detail": f"Deployed {len(units)} drone squad(s); breached {tiles_breached} structure(s) ({surviving_drones}/{len(units)} squads survived).",
        },
        {
            "wave": 2,
            "title": "Heist Extraction",
            "detail": (
                f"Siphoned +{final_cxp:,} Vault CXP (+{victory_bonus_cxp:,} Breach Bounty), +{final_alloy:,} Alloy, & +{final_data:,} Data!"
                if attacker_won
                else f"Assault repelled! Defender salvaged +{salvage_alloy:,} Alloy from {drones_downed} downed squad(s)."
            ),
        },
    ]

    return {
        "attacker_won": attacker_won,
        "attack_edge": edge,
        "attacker_power": len(units) * 35,
        "defender_power": int(defender_enriched_district.get("defense_rating", 40)),
        "cxp_looted": final_cxp,
        "victory_bonus_cxp": victory_bonus_cxp,
        "alloy_looted": final_alloy,
        "data_looted": final_data,
        "salvage_alloy": salvage_alloy,
        "tiles_breached": tiles_breached,
        "drones_downed": drones_downed,
        "damaged_structures": damaged_structures,
        "defender_tiles_after": updated_tiles,
        "frames": frames,
        "waves": summary_waves,
    }
