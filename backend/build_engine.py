"""
Districts (formerly Build) — Simulation Engine for symm.city's RTS, Governance & City-Builder.

Handles:
  - Starter 6×6 district initialization
  - Building construction, level-up, repair, & per-tile Overclock cost scaling
  - Civic Governance Project cost scaling & Blueprint Research validation
  - Adjacency Synergies + Single-Axis & Dual-Axis (4-Way Quad) Symmetry Resonance
  - Structural Integrity (HP) efficiency & repair calculation
  - Lazy passive accrual for Alloy, Data, Plasma, & Vault CXP
  - Strategic 3-Wave RTS Drone Raid simulation with Strike Doctrines, Fuel/Data costs, & Building Damage
"""

from __future__ import annotations

from datetime import datetime, timezone
import math
import random
from typing import Any

from build_catalog import (
    BUILDING_BY_KEY,
    DOCTRINE_BY_KEY,
    DRONE_BY_KEY,
    GRID_COLS,
    GRID_ROWS,
    MAX_BUILDING_LEVEL,
    MAX_TILE_BOOST_LEVEL,
    PROJECT_BY_KEY,
    STARTER_BUILDING_KEYS,
    TECH_BY_KEY,
)


def default_starter_grid() -> list[dict[str, Any]]:
    """
    Start every new Mayor with a balanced symmetrical core flanking the center axis
    including Power, Commerce, and a Research Lab pair or Solar + Bazaar starter.
    """
    return [
        {"r": 2, "c": 2, "type": "solar_array", "level": 1, "hp": 100, "boost": 0},
        {"r": 2, "c": 3, "type": "solar_array", "level": 1, "hp": 100, "boost": 0},
        {"r": 3, "c": 2, "type": "cyber_bazaar", "level": 1, "hp": 100, "boost": 0},
        {"r": 3, "c": 3, "type": "cyber_bazaar", "level": 1, "hp": 100, "boost": 0},
    ]


def default_drones() -> dict[str, int]:
    return {"scout": 2, "emp": 0, "siege": 0}


def default_upgrades() -> dict[str, int]:
    return {k: 0 for k in TECH_BY_KEY}


def default_projects() -> dict[str, int]:
    return {k: 0 for k in PROJECT_BY_KEY}


def resolve_unlocked_blueprints(
    researched_list: list[str] | None,
    grid: list[dict[str, Any]] | None = None,
) -> list[str]:
    """
    Return all unlocked building keys:
    - All 8 starter blueprints
    - Explicitly researched blueprints
    - Any non-starter building already standing on the player's grid (veteran backwards-compat)
    """
    unlocked = set(STARTER_BUILDING_KEYS)
    for k in researched_list or []:
        if k in BUILDING_BY_KEY:
            unlocked.add(k)
    for t in grid or []:
        btype = str(t.get("type", ""))
        if btype in BUILDING_BY_KEY:
            unlocked.add(btype)
    return sorted(unlocked)


def building_upgrade_cost(btype: str, target_level: int) -> tuple[int, int]:
    """Return (cxp_cost, alloy_cost) to build (level=1) or upgrade to target_level."""
    bdef = BUILDING_BY_KEY[btype]
    if target_level <= 1:
        return int(bdef["base_cxp_cost"]), int(bdef["base_alloy_cost"])
    scale = 1.30 ** (target_level - 1)
    cxp = int(round(bdef["base_cxp_cost"] * scale / 10.0) * 10)
    alloy = int(round(bdef["base_alloy_cost"] * scale / 5.0) * 5)
    return max(50, cxp), max(20, alloy)


def tile_boost_cost(btype: str, next_boost: int) -> tuple[int, int]:
    """Return (data_cost, plasma_cost) to allocate an Overclock tier (1..3) to a structure."""
    bdef = BUILDING_BY_KEY[btype]
    tier_factor = max(1, next_boost)
    base_weight = max(1.0, (bdef["base_cxp_cost"] / 220.0) ** 0.55)
    data_cost = int(round((28 * tier_factor * base_weight) / 5.0) * 5)
    plasma_cost = int(round((24 * tier_factor * base_weight) / 5.0) * 5)
    return max(20, data_cost), max(15, plasma_cost)


def tile_repair_cost(
    btype: str,
    level: int,
    current_hp: int,
    repair_discount: float = 0.0,
) -> int:
    """Return Alloy cost to restore a damaged tile back to 100% HP."""
    missing = max(0, 100 - max(0, min(100, int(current_hp))))
    if missing <= 0:
        return 0
    _, lvl_alloy = building_upgrade_cost(btype, max(1, level))
    raw_cost = max(8.0, lvl_alloy * 0.32 * (missing / 100.0))
    disc = min(0.60, max(0.0, float(repair_discount)))
    return max(5, int(round(raw_cost * (1.0 - disc))))


def project_allocation_cost(project_key: str, next_level: int) -> dict[str, int]:
    """Return {'alloy': x, 'data': y, 'plasma': z} to advance a Govern Civic Project."""
    pdef = PROJECT_BY_KEY[project_key]
    scale = 1.36 ** max(0, next_level - 1)
    alloy = int(round(pdef["base_alloy_cost"] * scale / 5.0) * 5) if pdef["base_alloy_cost"] > 0 else 0
    data = int(round(pdef["base_data_cost"] * scale / 5.0) * 5) if pdef["base_data_cost"] > 0 else 0
    plasma = int(round(pdef["base_plasma_cost"] * scale / 5.0) * 5) if pdef["base_plasma_cost"] > 0 else 0
    return {"alloy": alloy, "data": data, "plasma": plasma}


def tech_upgrade_cost(tech_key: str, next_level: int) -> tuple[int, int]:
    tdef = TECH_BY_KEY[tech_key]
    scale = 1.42 ** max(0, next_level - 1)
    cxp = int(round(tdef["base_cxp_cost"] * scale / 10.0) * 10)
    alloy = int(round(tdef["base_alloy_cost"] * scale / 5.0) * 5)
    return max(100, cxp), max(40, alloy)


def compute_peace_shield_cost(vault_cap_cxp: int) -> int:
    """Scale 12h Peace Shield cost dynamically with the district's Vault CXP capacity (400..3,500 CXP)."""
    return min(3500, 400 + int(round(max(0, int(vault_cap_cxp)) * 0.06 / 10.0) * 10))


def compute_raid_launch_cost(
    drones: dict[str, int],
    doctrine_key: str = "siphon",
) -> dict[str, int]:
    """Return {'plasma': p, 'data': d} required to launch a raid with the current fleet & doctrine."""
    doc = DOCTRINE_BY_KEY.get(doctrine_key) or DOCTRINE_BY_KEY["siphon"]
    total_drones = sum(max(0, int(drones.get(k, 0))) for k in DRONE_BY_KEY)
    plasma_cost = int(doc["base_plasma"] + doc["plasma_per_drone"] * max(1, total_drones))
    data_cost = int(doc["data_cost"])
    return {"plasma": plasma_cost, "data": data_cost}


def compute_city_metrics(
    grid: list[dict[str, Any]],
    upgrades: dict[str, int],
    drones: dict[str, int],
    projects: dict[str, int] | None = None,
    surge_active: bool = False,
) -> dict[str, Any]:
    """
    Evaluate all live stats for a 6×6 district:
    - Energy produced/used & Grid Overclock efficiency
    - Adjacency synergies (+ orthogonal neighbor matches)
    - Single-Axis (Vertical OR Horizontal) & Dual-Axis (4-Way Quad) Symmetry Resonance
    - Structural Integrity (HP) and Per-Tile Overclock (`boost` 0..3)
    - Passive CXP/hr, Alloy/hr, Data/hr, Plasma/hr, Storage Caps, Defense, Attack, Prosperity
    """
    tile_map: dict[tuple[int, int], dict[str, Any]] = {}
    for item in grid or []:
        r = int(item.get("r", -1))
        c = int(item.get("c", -1))
        btype = str(item.get("type", ""))
        lvl = max(1, min(MAX_BUILDING_LEVEL, int(item.get("level", 1))))
        hp = max(10, min(100, int(item.get("hp", 100))))
        boost = max(0, min(MAX_TILE_BOOST_LEVEL, int(item.get("boost", 0))))
        if 0 <= r < GRID_ROWS and 0 <= c < GRID_COLS and btype in BUILDING_BY_KEY:
            tile_map[(r, c)] = {
                "r": r,
                "c": c,
                "type": btype,
                "level": lvl,
                "hp": hp,
                "boost": boost,
            }

    up = {k: max(0, int((upgrades or {}).get(k, 0))) for k in TECH_BY_KEY}
    proj = {k: max(0, int((projects or {}).get(k, 0))) for k in PROJECT_BY_KEY}

    # Global monument boost, repair discount, & raid structural damage shield
    monument_sym_boost = 0.0
    repair_discount = 0.0
    global_damage_shield = 0.04 * up["aegis_grid"] + 0.05 * proj["aegis_mandate"]

    for t in tile_map.values():
        bdef = BUILDING_BY_KEY[t["type"]]
        if bdef["symmetry_boost"] > 0:
            monument_sym_boost += bdef["symmetry_boost"] * (1.0 + 0.22 * (t["level"] - 1))
        if bdef.get("repair_discount", 0) > 0:
            repair_discount += float(bdef["repair_discount"])
        if bdef.get("damage_shield", 0) > 0:
            global_damage_shield += float(bdef["damage_shield"])

    repair_discount = min(0.60, repair_discount)
    global_damage_shield = min(0.68, global_damage_shield)

    energy_prod = 12  # Base Nexus Core power
    energy_used = 0
    total_pop = 12 + proj["urban_charter"] * 30
    drone_cap = 8 + up["drone_ai"] * 2

    sym_any_count = 0
    sym_quad_count = 0
    total_tiles = len(tile_map)
    sym_pairs: list[list[list[int]]] = []

    for (r, c), t in tile_map.items():
        mc = (GRID_COLS - 1) - c
        mr = (GRID_ROWS - 1) - r
        mirror_x = tile_map.get((r, mc))
        mirror_y = tile_map.get((mr, c))
        mirror_diag = tile_map.get((mr, mc))

        is_sym_x = bool(mirror_x and mirror_x["type"] == t["type"])
        is_sym_y = bool(mirror_y and mirror_y["type"] == t["type"])
        is_quad = bool(
            is_sym_x
            and is_sym_y
            and mirror_diag
            and mirror_diag["type"] == t["type"]
        )

        axes = 2 if is_quad else (1 if (is_sym_x or is_sym_y) else 0)
        t["sym_x"] = is_sym_x
        t["sym_y"] = is_sym_y
        t["is_quad_symmetric"] = is_quad
        t["sym_axes"] = axes
        t["is_symmetric"] = axes > 0

        if axes > 0:
            sym_any_count += 1
        if is_quad:
            sym_quad_count += 1
        if is_sym_x and c < mc:
            sym_pairs.append([[r, c], [r, mc]])

    symmetry_pct = int(round((sym_any_count / total_tiles) * 100)) if total_tiles > 0 else 0
    quad_symmetry_pct = int(round((sym_quad_count / total_tiles) * 100)) if total_tiles > 0 else 0

    # Single-Axis vs Dual-Axis (Quad) Symmetry multipliers
    capped_monument = min(0.24, monument_sym_boost)
    sym_single_bonus = (
        0.15
        + up["symmetry_amp"] * 0.025
        + proj["axis_directive"] * 0.03
        + capped_monument
    )
    sym_quad_bonus = (
        0.42
        + up["symmetry_amp"] * 0.05
        + proj["axis_directive"] * 0.06
        + capped_monument * 1.75
    )

    # Base Nexus Core passive trickles so new mayors never stall
    raw_cxp_hr = 32.0
    raw_alloy_hr = 20.0
    raw_data_hr = 10.0
    raw_plasma_hr = 8.0
    raw_defense = 25.0

    damaged_count = 0
    total_repair_alloy = 0
    enriched_tiles: list[dict[str, Any]] = []

    for (r, c), t in sorted(tile_map.items()):
        bdef = BUILDING_BY_KEY[t["type"]]
        lvl = t["level"]
        hp = t["hp"]
        boost = t["boost"]

        if hp < 100:
            damaged_count += 1
            total_repair_alloy += tile_repair_cost(t["type"], lvl, hp, repair_discount)

        # Damaged structures operate at 50%..100% capacity until repaired
        integrity_mult = 0.50 + 0.50 * (hp / 100.0)
        # Per-structure Overclock allocated in Govern (+25% / +50% / +75%)
        boost_mult = 1.0 + 0.25 * boost

        cxp_lvl_mult = 1.0 + 0.14 * (lvl - 1)
        res_lvl_mult = 1.0 + 0.34 * (lvl - 1)

        ed = int(round(bdef["energy_delta"] * (1.0 + 0.30 * (lvl - 1))))
        if ed >= 0:
            energy_prod += int(round(ed * integrity_mult * (1.0 + 0.12 * boost)))
        else:
            energy_used += abs(ed)

        total_pop += int(round(bdef["pop_delta"] * res_lvl_mult * integrity_mult))
        drone_cap += int(bdef["drone_cap"] * (1 + (lvl - 1) // 2))

        # Orthogonal adjacency synergy check
        synergy_hits = 0
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nb = tile_map.get((r + dr, c + dc))
            if nb and nb["type"] in bdef["synergy_with"]:
                synergy_hits += 1

        active_sym_bonus = (
            sym_quad_bonus
            if t["is_quad_symmetric"]
            else (sym_single_bonus if t["is_symmetric"] else 0.0)
        )
        def_sym_bonus = 0.35 if t["is_quad_symmetric"] else (0.18 if t["is_symmetric"] else 0.0)

        cxp_tile_mult = (1.0 + min(0.24, 0.06 * synergy_hits) + active_sym_bonus) * integrity_mult * boost_mult
        res_tile_mult = (1.0 + 0.14 * synergy_hits + active_sym_bonus) * integrity_mult * boost_mult

        tile_cxp = bdef["cxp_per_hr"] * cxp_lvl_mult * cxp_tile_mult
        tile_alloy = bdef["alloy_per_hr"] * res_lvl_mult * res_tile_mult
        tile_data = float(bdef.get("data_per_hr", 0)) * res_lvl_mult * res_tile_mult
        tile_plasma = float(bdef.get("plasma_per_hr", 0)) * res_lvl_mult * res_tile_mult
        tile_def = bdef["defense"] * res_lvl_mult * (1.0 + def_sym_bonus) * integrity_mult * boost_mult

        raw_cxp_hr += tile_cxp
        raw_alloy_hr += tile_alloy
        raw_data_hr += tile_data
        raw_plasma_hr += tile_plasma
        raw_defense += tile_def

        next_boost_data, next_boost_plasma = (
            tile_boost_cost(t["type"], boost + 1)
            if boost < MAX_TILE_BOOST_LEVEL
            else (0, 0)
        )

        enriched_tiles.append(
            {
                "r": r,
                "c": c,
                "type": t["type"],
                "level": lvl,
                "hp": hp,
                "boost": boost,
                "is_symmetric": t["is_symmetric"],
                "is_quad_symmetric": t["is_quad_symmetric"],
                "sym_axes": t["sym_axes"],
                "synergy_hits": synergy_hits,
                "cxp_per_hr": round(tile_cxp, 1),
                "alloy_per_hr": round(tile_alloy, 1),
                "data_per_hr": round(tile_data, 1),
                "plasma_per_hr": round(tile_plasma, 1),
                "defense": int(round(tile_def)),
                "repair_cost_alloy": tile_repair_cost(t["type"], lvl, hp, repair_discount),
                "next_boost_data_cost": next_boost_data,
                "next_boost_plasma_cost": next_boost_plasma,
            }
        )

    # Energy Efficiency & Grid Overclock
    energy_net = energy_prod - energy_used
    if energy_net >= 25:
        efficiency = 1.10
    elif energy_net >= 0:
        efficiency = 1.0 + (energy_net / 25.0) * 0.08
    else:
        ratio = energy_prod / max(1, energy_used)
        efficiency = max(0.45, ratio)

    # Govern Surge (+15% all yields while active)
    surge_mult = 1.15 if surge_active else 1.0

    # Population commerce multiplier (up to +18%)
    pop_mult = 1.0 + min(0.18, total_pop / 1200.0)

    # Global Tech + Govern Project multipliers
    overdrive_mult = 1.0 + 0.05 * proj["grid_overdrive"]
    cxp_per_hr = (
        raw_cxp_hr
        * efficiency
        * surge_mult
        * pop_mult
        * overdrive_mult
        * (1.0 + 0.04 * up["harvest_yield"])
    )
    alloy_per_hr = (
        raw_alloy_hr
        * efficiency
        * surge_mult
        * overdrive_mult
        * (1.0 + 0.15 * up["alloy_refining"])
    )
    data_per_hr = (
        raw_data_hr
        * efficiency
        * surge_mult
        * (1.0 + 0.04 * up["harvest_yield"] + 0.06 * proj["urban_charter"])
    )
    plasma_per_hr = (
        raw_plasma_hr
        * efficiency
        * surge_mult
        * (1.0 + 0.15 * up["alloy_refining"])
    )
    defense_power = int(
        round(
            raw_defense
            * (1.0 + 0.14 * up["aegis_grid"] + 0.08 * proj["aegis_mandate"])
        )
    )

    # Storage Caps
    vault_hours = 12 + up["vault_capacity"] * 3
    vault_cap_cxp = int(
        round(
            max(600, cxp_per_hr * vault_hours + up["vault_capacity"] * 500)
            * (1.0 + 0.08 * proj["urban_charter"])
        )
    )
    alloy_cap = int(round(max(1200, alloy_per_hr * 18 + up["alloy_refining"] * 450)))
    data_cap = int(round(max(600, data_per_hr * 20 + up["harvest_yield"] * 180 + proj["urban_charter"] * 150)))
    plasma_cap = int(round(max(500, plasma_per_hr * 20 + up["alloy_refining"] * 180)))

    # Attack power from trained drones
    clean_drones = {
        k: max(0, int((drones or {}).get(k, 0)))
        for k in DRONE_BY_KEY
    }
    total_drones = sum(clean_drones.values())
    raw_attack = sum(clean_drones[k] * DRONE_BY_KEY[k]["attack"] for k in DRONE_BY_KEY)
    raw_emp = sum(clean_drones[k] * DRONE_BY_KEY[k]["emp_power"] for k in DRONE_BY_KEY)
    attack_power = int(round(raw_attack * (1.0 + 0.12 * up["drone_ai"])))

    # Prosperity Score (drives Leaderboard & District Level)
    total_levels = sum(t["level"] + t["boost"] for t in enriched_tiles)
    tech_levels = sum(up.values()) + sum(proj.values())
    prosperity_score = int(
        round(
            total_levels * 45
            + cxp_per_hr * 3.5
            + data_per_hr * 1.4
            + plasma_per_hr * 1.2
            + defense_power * 1.4
            + symmetry_pct * 3.0
            + quad_symmetry_pct * 3.5
            + tech_levels * 35
            + total_pop * 1.2
        )
    )

    district_level = max(1, 1 + int(math.floor(math.sqrt(max(0, prosperity_score) / 60.0))))

    return {
        "tiles": enriched_tiles,
        "symmetry_pairs": sym_pairs,
        "symmetry_pct": symmetry_pct,
        "quad_symmetry_pct": quad_symmetry_pct,
        "symmetry_bonus_pct": int(round(sym_single_bonus * 100)),
        "quad_symmetry_bonus_pct": int(round(sym_quad_bonus * 100)),
        "energy_prod": energy_prod,
        "energy_used": energy_used,
        "energy_net": energy_net,
        "efficiency_pct": int(round(efficiency * 100)),
        "population": total_pop,
        "cxp_per_hr": round(cxp_per_hr, 1),
        "alloy_per_hr": round(alloy_per_hr, 1),
        "data_per_hr": round(data_per_hr, 1),
        "plasma_per_hr": round(plasma_per_hr, 1),
        "vault_cap_cxp": vault_cap_cxp,
        "alloy_cap": alloy_cap,
        "data_cap": data_cap,
        "plasma_cap": plasma_cap,
        "defense_power": defense_power,
        "attack_power": attack_power,
        "emp_power": raw_emp,
        "drones": clean_drones,
        "total_drones": total_drones,
        "drone_cap": drone_cap,
        "prosperity_score": prosperity_score,
        "district_level": district_level,
        "building_count": total_tiles,
        "damaged_count": damaged_count,
        "total_repair_alloy": total_repair_alloy,
        "repair_discount_pct": int(round(repair_discount * 100)),
        "damage_shield_pct": int(round(global_damage_shield * 100)),
        "vault_shield_pct": min(55, up["aegis_grid"] * 5),
    }


def accrue_passive_resources(
    alloy: float,
    data_pts: float,
    plasma: float,
    vault_cxp: float,
    last_tick_at: datetime | None,
    metrics: dict[str, Any],
    now: datetime | None = None,
) -> tuple[float, float, float, float, float]:
    """
    Lazily accrue passive Alloy, Data, Plasma, & Vault CXP since `last_tick_at`.
    Returns (new_alloy, new_data, new_plasma, new_vault_cxp, elapsed_seconds).
    """
    now_dt = now or datetime.now(timezone.utc)
    if last_tick_at is None:
        return float(alloy), float(data_pts), float(plasma), float(vault_cxp), 0.0
    if last_tick_at.tzinfo is None:
        last_tick_at = last_tick_at.replace(tzinfo=timezone.utc)
    elapsed_sec = max(0.0, (now_dt - last_tick_at).total_seconds())
    if elapsed_sec <= 1.0:
        return float(alloy), float(data_pts), float(plasma), float(vault_cxp), elapsed_sec

    hours = elapsed_sec / 3600.0
    new_alloy = min(float(metrics["alloy_cap"]), float(alloy) + metrics["alloy_per_hr"] * hours)
    new_data = min(float(metrics["data_cap"]), float(data_pts) + metrics["data_per_hr"] * hours)
    new_plasma = min(float(metrics["plasma_cap"]), float(plasma) + metrics["plasma_per_hr"] * hours)
    new_vault = min(float(metrics["vault_cap_cxp"]), float(vault_cxp) + metrics["cxp_per_hr"] * hours)
    return new_alloy, new_data, new_plasma, new_vault, elapsed_sec


def simulate_drone_raid(
    attacker_drones: dict[str, int],
    attacker_upgrades: dict[str, int],
    defender_metrics: dict[str, Any],
    defender_vault_cxp: float,
    defender_alloy: float,
    defender_data: float = 0.0,
    defender_grid: list[dict[str, Any]] | None = None,
    doctrine_key: str = "siphon",
) -> dict[str, Any]:
    """
    3-Wave Strategic RTS Drone Raid Simulation with Strike Doctrines & Structural Building Damage:
      Wave 1: EMP Perimeter Jamming (amplified by EMP Telemetry Blitz doctrine).
      Wave 2: Swarm Breach vs. remaining Defense Power.
      Wave 3: Resource Extraction (Vault CXP, Alloy, Data) + Structural Collateral Damage to enemy tiles!
    """
    doc = DOCTRINE_BY_KEY.get(doctrine_key) or DOCTRINE_BY_KEY["siphon"]

    scouts = max(0, int(attacker_drones.get("scout", 0)))
    emps = max(0, int(attacker_drones.get("emp", 0)))
    sieges = max(0, int(attacker_drones.get("siege", 0)))

    ai_lvl = max(0, int((attacker_upgrades or {}).get("drone_ai", 0)))
    atk_mult = (1.0 + 0.12 * ai_lvl) * float(doc["atk_mult"])

    base_atk = (
        scouts * DRONE_BY_KEY["scout"]["attack"]
        + emps * DRONE_BY_KEY["emp"]["attack"]
        + sieges * DRONE_BY_KEY["siege"]["attack"]
    )
    attacker_power = int(round(base_atk * atk_mult))

    raw_def = max(20, int(defender_metrics["defense_power"]))
    emp_total = (
        scouts * DRONE_BY_KEY["scout"]["emp_power"]
        + emps * DRONE_BY_KEY["emp"]["emp_power"]
        + sieges * DRONE_BY_KEY["siege"]["emp_power"]
    ) * float(doc["emp_mult"])
    emp_reduction = min(0.46, emp_total / max(60.0, raw_def * 1.35))
    effective_def = max(15, int(round(raw_def * (1.0 - emp_reduction))))

    atk_roll = attacker_power * random.uniform(0.93, 1.08)
    def_roll = effective_def * random.uniform(0.93, 1.07)
    attacker_won = atk_roll >= def_roll

    waves: list[dict[str, Any]] = [
        {
            "wave": 1,
            "title": f"Wave 1 • {doc['name']} Recon & Jamming",
            "detail": (
                f"EMP jamming suppressed {int(round(emp_reduction * 100))}% of turret targeting "
                f"(Defense {raw_def} → {effective_def} PWR)."
                if emp_reduction >= 0.03
                else f"Minimal EMP disruption; defender grid holds at {raw_def} PWR."
            ),
        },
        {
            "wave": 2,
            "title": "Wave 2 • Drone Swarm Breach",
            "detail": (
                f"Strike fleet ({attacker_power} PWR) breached the district perimeter!"
                if attacker_won
                else f"Aegis defense bastion ({effective_def} PWR) repelled the strike fleet ({attacker_power} PWR)!"
            ),
        },
    ]

    # Drone casualties (modified by doctrine casualty_mult)
    raw_loss_ratio = (
        min(0.45, max(0.10, (def_roll / max(1.0, atk_roll)) * 0.34))
        if attacker_won
        else min(0.75, max(0.35, (def_roll / max(1.0, atk_roll)) * 0.55))
    )
    loss_ratio = min(0.80, max(0.06, raw_loss_ratio * float(doc["casualty_mult"])))

    lost_scout = min(scouts, int(round(scouts * loss_ratio)))
    lost_emp = min(emps, int(round(emps * loss_ratio)))
    lost_siege = min(sieges, int(round(sieges * loss_ratio)))
    if not attacker_won and (lost_scout + lost_emp + lost_siege) == 0:
        if scouts > 0:
            lost_scout = 1
        elif emps > 0:
            lost_emp = 1
        elif sieges > 0:
            lost_siege = 1

    cxp_looted = 0
    alloy_looted = 0
    data_looted = 0
    salvage_alloy = 0
    victory_bonus_cxp = 0

    # Structural damage calculation on defender grid
    updated_def_grid = [dict(t) for t in (defender_grid or [])]
    damaged_structures: list[dict[str, Any]] = []

    can_inflict_damage = updated_def_grid and (
        attacker_won or (doctrine_key == "siege_breaker" and atk_roll >= def_roll * 0.72)
    )
    if can_inflict_damage:
        # Build quick coord map to check adjacent Aegis Turrets
        coord_map = {(int(t["r"]), int(t["c"])): t for t in updated_def_grid}
        raw_siege = (
            scouts * DRONE_BY_KEY["scout"]["siege_damage"]
            + emps * DRONE_BY_KEY["emp"]["siege_damage"]
            + sieges * DRONE_BY_KEY["siege"]["siege_damage"]
        ) * float(doc["structure_damage_mult"])
        if not attacker_won:
            raw_siege *= 0.45

        hit_count = min(
            len(updated_def_grid),
            max(1, min(4, 1 + (1 if sieges >= 1 else 0) + (1 if doctrine_key == "siege_breaker" else 0) + (1 if raw_siege >= 60 else 0))),
        )
        candidates = [t for t in updated_def_grid if int(t.get("hp", 100)) > 20]
        if not candidates:
            candidates = updated_def_grid
        chosen_targets = random.sample(candidates, min(hit_count, len(candidates)))

        global_shield = defender_metrics.get("damage_shield_pct", 0) / 100.0
        for tgt in chosen_targets:
            tr, tc = int(tgt["r"]), int(tgt["c"])
            # Orthogonally adjacent Aegis Turret grants -35% local damage mitigation
            adj_turret = any(
                coord_map.get((tr + dr, tc + dc), {}).get("type") == "aegis_turret"
                for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1))
            )
            mitigation = min(0.75, global_shield + (0.35 if adj_turret else 0.0))
            base_drop = min(52, max(14, int(round((14 + raw_siege * 0.28) * random.uniform(0.85, 1.15)))))
            hp_loss = max(6, int(round(base_drop * (1.0 - mitigation))))
            old_hp = max(10, min(100, int(tgt.get("hp", 100))))
            new_hp = max(15, old_hp - hp_loss)
            tgt["hp"] = new_hp
            bname = BUILDING_BY_KEY.get(str(tgt["type"]), {}).get("name", str(tgt["type"]))
            damaged_structures.append(
                {
                    "r": tr,
                    "c": tc,
                    "type": str(tgt["type"]),
                    "name": bname,
                    "hp_before": old_hp,
                    "hp_after": new_hp,
                    "hp_lost": old_hp - new_hp,
                }
            )

    if attacker_won:
        vault_shield = defender_metrics.get("vault_shield_pct", 0) / 100.0
        loot_bonus = min(
            0.25,
            scouts * DRONE_BY_KEY["scout"]["loot_bonus"]
            + emps * DRONE_BY_KEY["emp"]["loot_bonus"]
            + sieges * DRONE_BY_KEY["siege"]["loot_bonus"],
        )
        steal_frac = min(0.55, max(0.16, (0.28 + loot_bonus) * (1.0 - vault_shield)))
        cxp_looted = int(round(max(0.0, defender_vault_cxp) * min(0.60, steal_frac * float(doc["cxp_loot_mult"]))))
        alloy_looted = int(round(max(0.0, defender_alloy) * min(0.42, steal_frac * 0.68 * float(doc["alloy_loot_mult"]))))
        data_looted = int(round(max(0.0, defender_data) * min(0.38, steal_frac * 0.55 * float(doc["data_loot_mult"]))))
        victory_bonus_cxp = 75 + min(185, int(defender_metrics["district_level"] * 15))

        dmg_note = (
            f" Damaged {len(damaged_structures)} enemy structure(s)!"
            if damaged_structures
            else ""
        )
        waves.append(
            {
                "wave": 3,
                "title": "Wave 3 • Extraction & Bombardment",
                "detail": (
                    f"Looted +{cxp_looted:,} Vault CXP (+{victory_bonus_cxp:,} Bounty), "
                    f"+{alloy_looted:,} Alloy, and +{data_looted:,} Data!{dmg_note}"
                ),
            }
        )
    else:
        salvage_alloy = 35 + (lost_scout * 10 + lost_emp * 20 + lost_siege * 35)
        dmg_note = (
            f" Siege fire still scorched {len(damaged_structures)} outer structure(s)."
            if damaged_structures
            else ""
        )
        waves.append(
            {
                "wave": 3,
                "title": "Wave 3 • Defense Salvage",
                "detail": (
                    f"Defender salvaged +{salvage_alloy:,} Alloy from {lost_scout + lost_emp + lost_siege} downed drone(s).{dmg_note}"
                ),
            }
        )

    return {
        "doctrine_key": doc["key"],
        "doctrine_name": doc["name"],
        "attacker_won": attacker_won,
        "attacker_power": attacker_power,
        "defender_power": effective_def,
        "cxp_looted": cxp_looted,
        "victory_bonus_cxp": victory_bonus_cxp,
        "alloy_looted": alloy_looted,
        "data_looted": data_looted,
        "salvage_alloy": salvage_alloy,
        "drones_lost": {
            "scout": lost_scout,
            "emp": lost_emp,
            "siege": lost_siege,
        },
        "damaged_structures": damaged_structures,
        "defender_grid_after": updated_def_grid,
        "waves": waves,
    }
