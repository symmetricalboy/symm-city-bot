"""
Build — Cyberpunk RTS & City-Builder Catalog for symm.city.

Defines:
  - 12 distinct buildings across 4 categories (Power, Industry, Civic, RTS)
  - 3 tactical RTS Drone units (Scout, EMP Striker, Siege Mech)
  - 6 permanent City Tech Upgrades
  - 6 purchasable City Grid Biomes (visual themes)
  - 6 purchasable Nexus Core Skins
"""

from __future__ import annotations

from typing import Any

GRID_ROWS = 6
GRID_COLS = 6
MAX_BUILDING_LEVEL = 10

BUILD_CATEGORIES: list[dict[str, str]] = [
    {"key": "power", "label": "Power", "accent": "#fbbf24"},
    {"key": "industry", "label": "Industry", "accent": "#38bdf8"},
    {"key": "civic", "label": "Civic & CXP", "accent": "#34d399"},
    {"key": "rts", "label": "RTS & Defense", "accent": "#f472b6"},
]

# 12 Buildings
BUILDINGS_CATALOG: list[dict[str, Any]] = [
    # --- POWER (3) ---
    {
        "key": "solar_array",
        "name": "Solar Array",
        "category": "power",
        "base_cxp_cost": 120,
        "base_alloy_cost": 40,
        "energy_delta": 14,
        "alloy_per_hr": 0,
        "cxp_per_hr": 1.5,
        "pop_delta": 0,
        "defense": 4,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["cyber_bazaar", "hab_tower"],
        "accent": "#fbbf24",
        "tagline": "Clean photovoltaic array powering nearby neon blocks.",
    },
    {
        "key": "fusion_core",
        "name": "Fusion Core",
        "category": "power",
        "base_cxp_cost": 480,
        "base_alloy_cost": 160,
        "energy_delta": 38,
        "alloy_per_hr": 6,
        "cxp_per_hr": 3.5,
        "pop_delta": 0,
        "defense": 10,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["alloy_foundry", "nano_fab", "aegis_turret"],
        "accent": "#38bdf8",
        "tagline": "Magnetic tokamak supercharging adjacent industry & turrets.",
    },
    {
        "key": "zero_point_spire",
        "name": "Zero-Point Spire",
        "category": "power",
        "base_cxp_cost": 1800,
        "base_alloy_cost": 520,
        "energy_delta": 85,
        "alloy_per_hr": 14,
        "cxp_per_hr": 6.5,
        "pop_delta": 0,
        "defense": 18,
        "drone_cap": 0,
        "symmetry_boost": 0.05,
        "synergy_with": ["data_spire", "symmetry_monument", "orbital_lift"],
        "accent": "#c084fc",
        "tagline": "Quantum vacuum condenser humming with limitless energy.",
    },
    # --- INDUSTRY (3) ---
    {
        "key": "alloy_foundry",
        "name": "Alloy Foundry",
        "category": "industry",
        "base_cxp_cost": 150,
        "base_alloy_cost": 30,
        "energy_delta": -6,
        "alloy_per_hr": 34,
        "cxp_per_hr": 2.0,
        "pop_delta": 0,
        "defense": 8,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["fusion_core", "nano_fab", "drone_hangar"],
        "accent": "#fb923c",
        "tagline": "Smelts recycled cyber-steel for rapid district expansion.",
    },
    {
        "key": "nano_fab",
        "name": "Nano-Fabricator",
        "category": "industry",
        "base_cxp_cost": 650,
        "base_alloy_cost": 180,
        "energy_delta": -14,
        "alloy_per_hr": 78,
        "cxp_per_hr": 4.0,
        "pop_delta": 0,
        "defense": 12,
        "drone_cap": 2,
        "symmetry_boost": 0.0,
        "synergy_with": ["alloy_foundry", "fusion_core", "drone_hangar"],
        "accent": "#22d3ee",
        "tagline": "3D-prints molecular lattices and boosts drone production.",
    },
    {
        "key": "orbital_lift",
        "name": "Orbital Elevator",
        "category": "industry",
        "base_cxp_cost": 2600,
        "base_alloy_cost": 720,
        "energy_delta": -26,
        "alloy_per_hr": 160,
        "cxp_per_hr": 8.0,
        "pop_delta": 20,
        "defense": 22,
        "drone_cap": 4,
        "symmetry_boost": 0.04,
        "synergy_with": ["zero_point_spire", "cyber_bazaar", "data_spire"],
        "accent": "#60a5fa",
        "tagline": "Carbon-nanotube skyhook exporting high-margin orbital cargo.",
    },
    # --- CIVIC & CXP (4) ---
    {
        "key": "hab_tower",
        "name": "Neon Hab-Tower",
        "category": "civic",
        "base_cxp_cost": 180,
        "base_alloy_cost": 65,
        "energy_delta": -5,
        "alloy_per_hr": 4,
        "cxp_per_hr": 3.5,
        "pop_delta": 25,
        "defense": 6,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["cyber_bazaar", "solar_array", "symmetry_monument"],
        "accent": "#34d399",
        "tagline": "Vertical neon apartments housing thriving symm.city citizens.",
    },
    {
        "key": "cyber_bazaar",
        "name": "Cyber Bazaar",
        "category": "civic",
        "base_cxp_cost": 260,
        "base_alloy_cost": 90,
        "energy_delta": -8,
        "alloy_per_hr": 6,
        "cxp_per_hr": 6.5,
        "pop_delta": 10,
        "defense": 6,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["hab_tower", "data_spire", "orbital_lift"],
        "accent": "#10b981",
        "tagline": "24/7 holographic night market generating steady passive CXP.",
    },
    {
        "key": "data_spire",
        "name": "Data Spire",
        "category": "civic",
        "base_cxp_cost": 920,
        "base_alloy_cost": 280,
        "energy_delta": -16,
        "alloy_per_hr": 12,
        "cxp_per_hr": 9.5,
        "pop_delta": 15,
        "defense": 14,
        "drone_cap": 2,
        "symmetry_boost": 0.03,
        "synergy_with": ["cyber_bazaar", "zero_point_spire", "aegis_turret"],
        "accent": "#818cf8",
        "tagline": "AI compute monolith mining CXP and sharpening raid telemetry.",
    },
    {
        "key": "symmetry_monument",
        "name": "Symmetry Obelisk",
        "category": "civic",
        "base_cxp_cost": 1600,
        "base_alloy_cost": 460,
        "energy_delta": -10,
        "alloy_per_hr": 10,
        "cxp_per_hr": 7.5,
        "pop_delta": 18,
        "defense": 24,
        "drone_cap": 0,
        "symmetry_boost": 0.10,
        "synergy_with": ["hab_tower", "zero_point_spire", "cyber_bazaar"],
        "accent": "#fde047",
        "tagline": "Amplifies your entire city's Bilateral Symmetry Resonance!",
    },
    # --- RTS & DEFENSE (2) ---
    {
        "key": "aegis_turret",
        "name": "Aegis Turret",
        "category": "rts",
        "base_cxp_cost": 320,
        "base_alloy_cost": 110,
        "energy_delta": -10,
        "alloy_per_hr": 0,
        "cxp_per_hr": 2.0,
        "pop_delta": 0,
        "defense": 48,
        "drone_cap": 0,
        "symmetry_boost": 0.0,
        "synergy_with": ["fusion_core", "data_spire", "aegis_turret"],
        "accent": "#fb7185",
        "tagline": "Automated plasma point-defense grid shredding hostile drones.",
    },
    {
        "key": "drone_hangar",
        "name": "Drone Hangar",
        "category": "rts",
        "base_cxp_cost": 420,
        "base_alloy_cost": 140,
        "energy_delta": -12,
        "alloy_per_hr": 6,
        "cxp_per_hr": 2.5,
        "pop_delta": 0,
        "defense": 18,
        "drone_cap": 10,
        "symmetry_boost": 0.0,
        "synergy_with": ["alloy_foundry", "nano_fab", "aegis_turret"],
        "accent": "#f472b6",
        "tagline": "Expands your RTS fleet cap to train Scout, EMP & Siege drones.",
    },
]

BUILDING_BY_KEY: dict[str, dict[str, Any]] = {b["key"]: b for b in BUILDINGS_CATALOG}

# 3 Tactical RTS Drone Units
DRONE_UNITS: list[dict[str, Any]] = [
    {
        "key": "scout",
        "name": "Scout Drone",
        "cxp_cost": 65,
        "alloy_cost": 28,
        "attack": 14,
        "emp_power": 2,
        "loot_bonus": 0.025,
        "accent": "#22d3ee",
        "tagline": "Nimble recon flyer that maximizes Vault CXP extraction.",
    },
    {
        "key": "emp",
        "name": "EMP Striker",
        "cxp_cost": 130,
        "alloy_cost": 58,
        "attack": 22,
        "emp_power": 18,
        "loot_bonus": 0.01,
        "accent": "#c084fc",
        "tagline": "Disables enemy Aegis Turrets during Wave 1 before the breach.",
    },
    {
        "key": "siege",
        "name": "Siege Mech",
        "cxp_cost": 240,
        "alloy_cost": 110,
        "attack": 52,
        "emp_power": 5,
        "loot_bonus": 0.018,
        "accent": "#fb7185",
        "tagline": "Armored heavy walker built to smash fortified megacities.",
    },
]

DRONE_BY_KEY: dict[str, dict[str, Any]] = {d["key"]: d for d in DRONE_UNITS}

# 6 Permanent City Tech Upgrades (Levels 0 -> 10)
BUILD_TECH_UPGRADES: list[dict[str, Any]] = [
    {
        "key": "vault_capacity",
        "name": "Quantum Vaults",
        "max_level": 10,
        "base_cxp_cost": 350,
        "base_alloy_cost": 120,
        "effect_label": "+3h offline CXP storage & +500 Vault cap per level",
        "accent": "#fbbf24",
    },
    {
        "key": "harvest_yield",
        "name": "Hyper-Commerce Grid",
        "max_level": 10,
        "base_cxp_cost": 450,
        "base_alloy_cost": 140,
        "effect_label": "+4% passive CXP/hr across every building",
        "accent": "#34d399",
    },
    {
        "key": "alloy_refining",
        "name": "Molecular Refining",
        "max_level": 10,
        "base_cxp_cost": 300,
        "base_alloy_cost": 90,
        "effect_label": "+15% passive Alloy/hr & +400 Alloy storage",
        "accent": "#38bdf8",
    },
    {
        "key": "symmetry_amp",
        "name": "Axis Resonance Amp",
        "max_level": 10,
        "base_cxp_cost": 550,
        "base_alloy_cost": 180,
        "effect_label": "+2.5% extra Bilateral Symmetry bonus per level",
        "accent": "#c084fc",
    },
    {
        "key": "drone_ai",
        "name": "Swarm Tactical AI",
        "max_level": 10,
        "base_cxp_cost": 480,
        "base_alloy_cost": 160,
        "effect_label": "+12% Drone Attack Power & +2 Fleet Cap per level",
        "accent": "#f472b6",
    },
    {
        "key": "aegis_grid",
        "name": "Orbital Aegis Grid",
        "max_level": 10,
        "base_cxp_cost": 480,
        "base_alloy_cost": 160,
        "effect_label": "+14% City Defense Power & +5% Vault Raid Shielding",
        "accent": "#fb7185",
    },
]

TECH_BY_KEY: dict[str, dict[str, Any]] = {u["key"]: u for u in BUILD_TECH_UPGRADES}

# 6 Purchasable City Grid Biomes (Visual Themes)
BUILD_BIOMES: list[dict[str, Any]] = [
    {
        "key": "neon_asphalt",
        "name": "Neon Asphalt",
        "cost_cxp": 0,
        "tier": "starter",
        "bg": "linear-gradient(145deg, #07121e 0%, #0b1929 50%, #060d18 100%)",
        "grid_line": "rgba(52, 211, 153, 0.24)",
        "accent": "#34d399",
        "tagline": "Rain-slicked midnight avenues lit by emerald holograms.",
    },
    {
        "key": "phosphor_grid",
        "name": "#00FF00 Matrix",
        "cost_cxp": 1200,
        "tier": "common",
        "bg": "linear-gradient(145deg, #030e05 0%, #071f0b 50%, #020803 100%)",
        "grid_line": "rgba(0, 255, 0, 0.34)",
        "accent": "#00ff00",
        "tagline": "Pure symmetrical CRT phosphor wireframe district.",
    },
    {
        "key": "synthwave_bay",
        "name": "Synthwave Bay",
        "cost_cxp": 2400,
        "tier": "rare",
        "bg": "linear-gradient(145deg, #160726 0%, #240d3a 55%, #12051d 100%)",
        "grid_line": "rgba(244, 114, 182, 0.34)",
        "accent": "#f472b6",
        "tagline": "Laser-magenta waterfront beneath a retro sunset horizon.",
    },
    {
        "key": "cryo_tundra",
        "name": "Cryo Spire",
        "cost_cxp": 4200,
        "tier": "epic",
        "bg": "linear-gradient(145deg, #04131d 0%, #0a2538 55%, #051019 100%)",
        "grid_line": "rgba(103, 232, 249, 0.36)",
        "accent": "#67e8f9",
        "tagline": "Sub-zero liquid-cooled server metropolis on glacial ice.",
    },
    {
        "key": "sakura_ward",
        "name": "Sakura Cyber-Ward",
        "cost_cxp": 6800,
        "tier": "epic",
        "bg": "linear-gradient(145deg, #1b0a18 0%, #2a1026 55%, #120612 100%)",
        "grid_line": "rgba(249, 168, 212, 0.34)",
        "accent": "#f9a8d4",
        "tagline": "Drifting neon cherry petals over high-tech pagoda spires.",
    },
    {
        "key": "sovereign_gold",
        "name": "Sovereign Bullion",
        "cost_cxp": 12000,
        "tier": "mythic",
        "bg": "linear-gradient(145deg, #140f04 0%, #261b07 55%, #0e0a03 100%)",
        "grid_line": "rgba(251, 191, 36, 0.38)",
        "accent": "#fbbf24",
        "tagline": "Gilded onyx citadel reserved for symm.city's top mayors.",
    },
]

BIOME_BY_KEY: dict[str, dict[str, Any]] = {b["key"]: b for b in BUILD_BIOMES}

# 6 Purchasable Nexus Core Skins
BUILD_CORE_SKINS: list[dict[str, Any]] = [
    {
        "key": "emerald_crystal",
        "name": "Emerald Nexus",
        "cost_cxp": 0,
        "tier": "starter",
        "accent": "#34d399",
        "glow": "rgba(52, 211, 153, 0.55)",
        "tagline": "Standard crystalline city beacon.",
    },
    {
        "key": "cyan_reactor",
        "name": "ATProto Prism",
        "cost_cxp": 1000,
        "tier": "common",
        "accent": "#38bdf8",
        "glow": "rgba(56, 189, 248, 0.58)",
        "tagline": "Electric sky-blue federation relay core.",
    },
    {
        "key": "plasma_violet",
        "name": "Ultraviolet Singularity",
        "cost_cxp": 2800,
        "tier": "rare",
        "accent": "#c084fc",
        "glow": "rgba(192, 132, 252, 0.62)",
        "tagline": "Orbiting amethyst rings warping ambient light.",
    },
    {
        "key": "crimson_overdrive",
        "name": "Crimson Overdrive",
        "cost_cxp": 5000,
        "tier": "epic",
        "accent": "#fb7185",
        "glow": "rgba(251, 113, 133, 0.62)",
        "tagline": "Tactical red-alert fortress core.",
    },
    {
        "key": "solar_corona",
        "name": "Solar Corona",
        "cost_cxp": 8500,
        "tier": "epic",
        "accent": "#fbbf24",
        "glow": "rgba(251, 191, 36, 0.65)",
        "tagline": "Blazing liquid-gold miniature star core.",
    },
    {
        "key": "prismatic_e8",
        "name": "Prismatic E8 Core",
        "cost_cxp": 16000,
        "tier": "mythic",
        "accent": "#f472b6",
        "glow": "rgba(244, 114, 182, 0.7)",
        "tagline": "Mythic iridescent 8-dimensional symmetry engine.",
    },
]

CORE_SKIN_BY_KEY: dict[str, dict[str, Any]] = {c["key"]: c for c in BUILD_CORE_SKINS}

PEACE_SHIELD_COST_CXP = 400
PEACE_SHIELD_HOURS = 12
POST_RAID_SHIELD_HOURS = 8
RAID_COOLDOWN_MINUTES = 20

assert len(BUILDINGS_CATALOG) == 12
assert len(DRONE_UNITS) == 3
assert len(BUILD_TECH_UPGRADES) == 6
assert len(BUILD_BIOMES) == 6
assert len(BUILD_CORE_SKINS) == 6
