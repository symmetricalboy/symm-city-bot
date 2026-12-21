"""
Build — Pure Simulation Engine for symm.city's RTS / City-Builder.

Handles:
  - Starter 6×6 city initialization (symmetrical starter pair!)
  - Building construction/upgrade cost scaling
  - Adjacency Synergies & Bilateral Symmetry Resonance calculation
  - Lazy passive Alloy & CXP Vault accrual
  - Prosperity Score calculation
  - 3-Wave Tactical RTS Drone Raid combat simulation
"""

from __future__ import annotations

from datetime import datetime, timezone
import math
import random
from typing import Any

from build_catalog import (
    BUILDING_BY_KEY,
    DRONE_BY_KEY,
    GRID_COLS,
    GRID_ROWS,
    MAX_BUILDING_LEVEL,
    TECH_BY_KEY,
)


def default_starter_grid() -> list[dict[str, Any]]:
    """
    Start every new Mayor with a clean symmetrical starter pair flanking
    the central axis (col 2 & col 3) so bilateral symmetry lights up immediately!
    """
    return [
        {"r": 2, "c": 2, "type": "solar_array", "level": 1},
        {"r": 2, "c": 3, "type": "solar_array", "level": 1},
        {"r": 3, "c": 2, "type": "cyber_bazaar", "level": 1},
        {"r": 3, "c": 3, "type": "cyber_bazaar", "level": 1},
    ]


def default_drones() -> dict[str, int]:
    return {"scout": 2, "emp": 0, "siege": 0}


def default_upgrades() -> dict[str, int]:
    return {k: 0 for k in TECH_BY_KEY}


def building_upgrade_cost(btype: str, target_level: int) -> tuple[int, int]:
    """Return (cxp_cost, alloy_cost) to build (level=1) or upgrade to target_level."""
    bdef = BUILDING_BY_KEY[btype]
    if target_level <= 1:
        return int(bdef["base_cxp_cost"]), int(bdef["base_alloy_cost"])
    scale = 1.30 ** (target_level - 1)
    cxp = int(round(bdef["base_cxp_cost"] * scale / 10.0) * 10)
    alloy = int(round(bdef["base_alloy_cost"] * scale / 5.0) * 5)
    return max(50, cxp), max(20, alloy)


def tech_upgrade_cost(tech_key: str, next_level: int) -> tuple[int, int]:
    tdef = TECH_BY_KEY[tech_key]
    scale = 1.42 ** max(0, next_level - 1)
    cxp = int(round(tdef["base_cxp_cost"] * scale / 10.0) * 10)
    alloy = int(round(tdef["base_alloy_cost"] * scale / 5.0) * 5)
    return max(100, cxp), max(40, alloy)


def compute_peace_shield_cost(vault_cap_cxp: int) -> int:
    """Scale 12h Peace Shield cost dynamically with the city's Vault CXP capacity (400..3,500 CXP)."""
    return min(3500, 400 + int(round(max(0, int(vault_cap_cxp)) * 0.06 / 10.0) * 10))


def compute_city_metrics(
    grid: list[dict[str, Any]],
    upgrades: dict[str, int],
    drones: dict[str, int],
) -> dict[str, Any]:
    """
    Evaluate all live stats for a 6×6 district:
    - Energy produced/used & Overclock efficiency
    - Adjacency synergies (+20% per complementary orthogonal neighbor)
    - Bilateral Symmetry pairs (col c mirrored with col 5-c)
    - Passive CXP/hr, Alloy/hr, Vault Caps, Population, Defense Power, Attack Power, Prosperity
    """
    tile_map: dict[tuple[int, int], dict[str, Any]] = {}
    for item in grid or []:
        r = int(item.get("r", -1))
        c = int(item.get("c", -1))
        btype = str(item.get("type", ""))
        lvl = max(1, min(MAX_BUILDING_LEVEL, int(item.get("level", 1))))
        if 0 <= r < GRID_ROWS and 0 <= c < GRID_COLS and btype in BUILDING_BY_KEY:
            tile_map[(r, c)] = {"r": r, "c": c, "type": btype, "level": lvl}

    up = {k: max(0, int((upgrades or {}).get(k, 0))) for k in TECH_BY_KEY}

    # Count symmetry monument bonus
    monument_sym_boost = 0.0
    for t in tile_map.values():
        bdef = BUILDING_BY_KEY[t["type"]]
        if bdef["symmetry_boost"] > 0:
            monument_sym_boost += bdef["symmetry_boost"] * (1.0 + 0.25 * (t["level"] - 1))

    energy_prod = 10  # Base Nexus Core power
    energy_used = 0
    total_pop = 10  # Base Nexus Core population
    drone_cap = 8 + up["drone_ai"] * 2

    sym_tiles_count = 0
    total_tiles = len(tile_map)
    sym_pairs: list[list[list[int]]] = []

    for (r, c), t in tile_map.items():
        mc = (GRID_COLS - 1) - c
        mirror = tile_map.get((r, mc))
        is_sym = bool(mirror and mirror["type"] == t["type"])
        t["is_symmetric"] = is_sym
        if is_sym:
            sym_tiles_count += 1
            if c < mc:
                sym_pairs.append([[r, c], [r, mc]])

    symmetry_pct = int(round((sym_tiles_count / total_tiles) * 100)) if total_tiles > 0 else 0
    # Base bilateral symmetry bonus per symmetric tile: +15%, amplified by Tech + Symmetry Monuments
    sym_tile_bonus = 0.15 + up["symmetry_amp"] * 0.025 + min(0.15, monument_sym_boost)

    raw_cxp_hr = 32.0  # Base Nexus Core passive CXP/hr
    raw_alloy_hr = 18.0  # Base Nexus Core passive Alloy/hr
    raw_defense = 25.0  # Base Nexus Core defense

    enriched_tiles: list[dict[str, Any]] = []

    for (r, c), t in sorted(tile_map.items()):
        bdef = BUILDING_BY_KEY[t["type"]]
        lvl = t["level"]
        cxp_lvl_mult = 1.0 + 0.14 * (lvl - 1)
        alloy_lvl_mult = 1.0 + 0.35 * (lvl - 1)

        ed = int(round(bdef["energy_delta"] * (1.0 + 0.30 * (lvl - 1))))
        if ed >= 0:
            energy_prod += ed
        else:
            energy_used += abs(ed)

        total_pop += int(round(bdef["pop_delta"] * alloy_lvl_mult))
        drone_cap += int(bdef["drone_cap"] * (1 + (lvl - 1) // 2))

        # Orthogonal adjacency synergy check
        synergy_hits = 0
        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nb = tile_map.get((r + dr, c + dc))
            if nb and nb["type"] in bdef["synergy_with"]:
                synergy_hits += 1

        cxp_tile_mult = 1.0 + min(0.24, 0.06 * synergy_hits) + (sym_tile_bonus if t["is_symmetric"] else 0.0)
        alloy_tile_mult = 1.0 + (0.14 * synergy_hits) + (sym_tile_bonus if t["is_symmetric"] else 0.0)
        tile_cxp = bdef["cxp_per_hr"] * cxp_lvl_mult * cxp_tile_mult
        tile_alloy = bdef["alloy_per_hr"] * alloy_lvl_mult * alloy_tile_mult
        tile_def = bdef["defense"] * alloy_lvl_mult * (1.0 + (0.20 if t["is_symmetric"] else 0.0))

        raw_cxp_hr += tile_cxp
        raw_alloy_hr += tile_alloy
        raw_defense += tile_def

        enriched_tiles.append(
            {
                "r": r,
                "c": c,
                "type": t["type"],
                "level": lvl,
                "is_symmetric": t["is_symmetric"],
                "synergy_hits": synergy_hits,
                "cxp_per_hr": round(tile_cxp, 1),
                "alloy_per_hr": round(tile_alloy, 1),
                "defense": int(round(tile_def)),
            }
        )

    # Energy Efficiency & Overclock
    energy_net = energy_prod - energy_used
    if energy_net >= 25:
        efficiency = 1.10  # Overclocked!
    elif energy_net >= 0:
        efficiency = 1.0 + (energy_net / 25.0) * 0.08
    else:
        ratio = energy_prod / max(1, energy_used)
        efficiency = max(0.45, ratio)

    # Population commerce multiplier (up to +15%)
    pop_mult = 1.0 + min(0.15, total_pop / 1200.0)

    # Tech multipliers
    cxp_per_hr = raw_cxp_hr * efficiency * pop_mult * (1.0 + 0.04 * up["harvest_yield"])
    alloy_per_hr = raw_alloy_hr * efficiency * (1.0 + 0.15 * up["alloy_refining"])
    defense_power = int(round(raw_defense * (1.0 + 0.14 * up["aegis_grid"])))

    # Vault storage caps
    vault_hours = 12 + up["vault_capacity"] * 3
    vault_cap_cxp = int(round(max(600, cxp_per_hr * vault_hours + up["vault_capacity"] * 500)))
    alloy_cap = int(round(max(1200, alloy_per_hr * 18 + up["alloy_refining"] * 400)))

    # Attack power from trained drones
    clean_drones = {
        k: max(0, int((drones or {}).get(k, 0)))
        for k in DRONE_BY_KEY
    }
    total_drones = sum(clean_drones.values())
    raw_attack = sum(clean_drones[k] * DRONE_BY_KEY[k]["attack"] for k in DRONE_BY_KEY)
    raw_emp = sum(clean_drones[k] * DRONE_BY_KEY[k]["emp_power"] for k in DRONE_BY_KEY)
    attack_power = int(round(raw_attack * (1.0 + 0.12 * up["drone_ai"])))

    # Prosperity Score (drives Leaderboard & City Tier)
    total_levels = sum(t["level"] for t in enriched_tiles)
    tech_levels = sum(up.values())
    prosperity_score = int(
        round(
            total_levels * 45
            + cxp_per_hr * 3.5
            + defense_power * 1.4
            + symmetry_pct * 4.0
            + tech_levels * 35
            + total_pop * 1.2
        )
    )

    district_level = max(1, 1 + int(math.floor(math.sqrt(max(0, prosperity_score) / 60.0))))

    return {
        "tiles": enriched_tiles,
        "symmetry_pairs": sym_pairs,
        "symmetry_pct": symmetry_pct,
        "symmetry_bonus_pct": int(round(sym_tile_bonus * 100)),
        "energy_prod": energy_prod,
        "energy_used": energy_used,
        "energy_net": energy_net,
        "efficiency_pct": int(round(efficiency * 100)),
        "population": total_pop,
        "cxp_per_hr": round(cxp_per_hr, 1),
        "alloy_per_hr": round(alloy_per_hr, 1),
        "vault_cap_cxp": vault_cap_cxp,
        "alloy_cap": alloy_cap,
        "defense_power": defense_power,
        "attack_power": attack_power,
        "emp_power": raw_emp,
        "drones": clean_drones,
        "total_drones": total_drones,
        "drone_cap": drone_cap,
        "prosperity_score": prosperity_score,
        "district_level": district_level,
        "building_count": total_tiles,
        "vault_shield_pct": min(55, up["aegis_grid"] * 5),
    }


def accrue_passive_resources(
    alloy: float,
    vault_cxp: float,
    last_tick_at: datetime | None,
    metrics: dict[str, Any],
    now: datetime | None = None,
) -> tuple[float, float, float]:
    """
    Lazily accrue passive Alloy & Vault CXP since `last_tick_at`.
    Returns (new_alloy, new_vault_cxp, elapsed_seconds).
    """
    now_dt = now or datetime.now(timezone.utc)
    if last_tick_at is None:
        return float(alloy), float(vault_cxp), 0.0
    if last_tick_at.tzinfo is None:
        last_tick_at = last_tick_at.replace(tzinfo=timezone.utc)
    elapsed_sec = max(0.0, (now_dt - last_tick_at).total_seconds())
    if elapsed_sec <= 1.0:
        return float(alloy), float(vault_cxp), elapsed_sec

    hours = elapsed_sec / 3600.0
    added_alloy = metrics["alloy_per_hr"] * hours
    added_cxp = metrics["cxp_per_hr"] * hours

    new_alloy = min(float(metrics["alloy_cap"]), float(alloy) + added_alloy)
    new_vault = min(float(metrics["vault_cap_cxp"]), float(vault_cxp) + added_cxp)
    return new_alloy, new_vault, elapsed_sec


def simulate_drone_raid(
    attacker_drones: dict[str, int],
    attacker_upgrades: dict[str, int],
    defender_metrics: dict[str, Any],
    defender_vault_cxp: float,
    defender_alloy: float,
) -> dict[str, Any]:
    """
    3-Wave Tactical RTS Drone Raid Simulation:
      Wave 1: EMP Strikers suppress enemy Aegis Turrets.
      Wave 2: Swarm Breach vs. remaining Defense Power (+ small tactical variance).
      Wave 3: Vault Extraction of unharvested CXP + Alloy, plus drone attrition.
    """
    scouts = max(0, int(attacker_drones.get("scout", 0)))
    emps = max(0, int(attacker_drones.get("emp", 0)))
    sieges = max(0, int(attacker_drones.get("siege", 0)))

    ai_lvl = max(0, int((attacker_upgrades or {}).get("drone_ai", 0)))
    atk_mult = 1.0 + 0.12 * ai_lvl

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
    )
    emp_reduction = min(0.38, emp_total / max(60.0, raw_def * 1.4))
    effective_def = max(15, int(round(raw_def * (1.0 - emp_reduction))))

    # Mild tactical variance (+/- 8%)
    atk_roll = attacker_power * random.uniform(0.93, 1.08)
    def_roll = effective_def * random.uniform(0.93, 1.07)
    attacker_won = atk_roll >= def_roll

    waves: list[dict[str, Any]] = [
        {
            "wave": 1,
            "title": "EMP Perimeter Jamming",
            "detail": (
                f"EMP payload disrupted {int(round(emp_reduction * 100))}% of enemy turret targeting "
                f"(Defense {raw_def} -> {effective_def})."
                if emp_reduction >= 0.03
                else f"No significant EMP jamming; enemy defense holds at {raw_def} PWR."
            ),
        },
        {
            "wave": 2,
            "title": "Drone Swarm Breach",
            "detail": (
                f"Attack squad ({attacker_power} PWR) punched cleanly through the district grid!"
                if attacker_won
                else f"Aegis defense grid ({effective_def} PWR) repelled the incoming swarm ({attacker_power} PWR)!"
            ),
        },
    ]

    # Drone losses
    loss_ratio = (
        min(0.45, max(0.10, (def_roll / max(1.0, atk_roll)) * 0.35))
        if attacker_won
        else min(0.75, max(0.35, (def_roll / max(1.0, atk_roll)) * 0.55))
    )
    lost_scout = min(scouts, int(round(scouts * loss_ratio)))
    lost_emp = min(emps, int(round(emps * loss_ratio)))
    lost_siege = min(sieges, int(round(sieges * loss_ratio)))
    # Ensure at least 1 drone lost on defeat so raids carry real stakes
    if not attacker_won and (lost_scout + lost_emp + lost_siege) == 0:
        if scouts > 0:
            lost_scout = 1
        elif emps > 0:
            lost_emp = 1
        elif sieges > 0:
            lost_siege = 1

    cxp_looted = 0
    alloy_looted = 0
    salvage_alloy = 0

    if attacker_won:
        vault_shield = defender_metrics.get("vault_shield_pct", 0) / 100.0
        loot_bonus = min(
            0.25,
            scouts * DRONE_BY_KEY["scout"]["loot_bonus"]
            + emps * DRONE_BY_KEY["emp"]["loot_bonus"]
            + sieges * DRONE_BY_KEY["siege"]["loot_bonus"],
        )
        steal_frac = min(0.55, max(0.18, (0.30 + loot_bonus) * (1.0 - vault_shield)))
        cxp_looted = int(round(max(0.0, defender_vault_cxp) * steal_frac))
        alloy_looted = int(round(max(0.0, defender_alloy) * min(0.35, steal_frac * 0.7)))
        # Minimum raid victory bounty so winning a raid against a freshly harvested city still feels rewarding
        victory_bonus_cxp = 75 + min(175, int(defender_metrics["district_level"] * 15))
        waves.append(
            {
                "wave": 3,
                "title": "Vault Siphon Complete",
                "detail": (
                    f"Extracted +{cxp_looted:,} Vault CXP, +{victory_bonus_cxp:,} Raid Bounty CXP, "
                    f"and +{alloy_looted:,} Alloy!"
                ),
            }
        )
    else:
        victory_bonus_cxp = 0
        salvage_alloy = 30 + (lost_scout * 10 + lost_emp * 20 + lost_siege * 35)
        waves.append(
            {
                "wave": 3,
                "title": "Defense Salvage",
                "detail": (
                    f"Defender salvaged +{salvage_alloy:,} Alloy from downed drones. "
                    f"Attacker lost {lost_scout + lost_emp + lost_siege} drone(s)."
                ),
            }
        )

    return {
        "attacker_won": attacker_won,
        "attacker_power": attacker_power,
        "defender_power": effective_def,
        "cxp_looted": cxp_looted,
        "victory_bonus_cxp": victory_bonus_cxp,
        "alloy_looted": alloy_looted,
        "salvage_alloy": salvage_alloy,
        "drones_lost": {
            "scout": lost_scout,
            "emp": lost_emp,
            "siege": lost_siege,
        },
        "waves": waves,
    }
