"""
Catalog of 12 Purchasable Mini App Cyberpunk Themes / Colorways for symm.city.
"""

from __future__ import annotations

from typing import Any

APP_THEMES_CATALOG: list[dict[str, Any]] = [
    {
        "key": "cyber_nexus",
        "name": "Cyber Nexus",
        "tagline": "Signature symm.city midnight indigo & holographic cyan.",
        "cost_cxp": 0,
        "tier": "standard",
        "preview": {
            "bg": "#080b14",
            "card": "#101729",
            "primary": "#38bdf8",
            "secondary": "#818cf8",
            "gold": "#fbbf24",
        },
    },
    {
        "key": "phosphor_00ff00",
        "name": "#00FF00 Terminal",
        "tagline": "Pure symmetrical CRT phosphor lime & matrix emerald.",
        "cost_cxp": 600,
        "tier": "common",
        "preview": {
            "bg": "#040c06",
            "card": "#0a1a0e",
            "primary": "#00ff41",
            "secondary": "#34d399",
            "gold": "#a3e635",
        },
    },
    {
        "key": "neon_shibuya",
        "name": "Neon Shibuya",
        "tagline": "Rain-slicked hot magenta & electric laser cyan.",
        "cost_cxp": 1100,
        "tier": "common",
        "preview": {
            "bg": "#0d0617",
            "card": "#180d2b",
            "primary": "#ff2a85",
            "secondary": "#00f0ff",
            "gold": "#fde047",
        },
    },
    {
        "key": "synthwave_84",
        "name": "Outrun '84",
        "tagline": "Sunset horizon solar orange, laser pink & violet grid.",
        "cost_cxp": 1750,
        "tier": "rare",
        "preview": {
            "bg": "#11061e",
            "card": "#1e0c33",
            "primary": "#ff6b35",
            "secondary": "#f72585",
            "gold": "#ffb703",
        },
    },
    {
        "key": "arasaka_crimson",
        "name": "Zaibatsu Crimson",
        "tagline": "Tactical red-alert HUD laser & carbon-weave obsidian.",
        "cost_cxp": 2500,
        "tier": "rare",
        "preview": {
            "bg": "#0d0608",
            "card": "#1c0d12",
            "primary": "#ff2e4c",
            "secondary": "#fb923c",
            "gold": "#facc15",
        },
    },
    {
        "key": "atproto_azure",
        "name": "ATProto Skygrid",
        "tagline": "Bluesky firehose electric azure & atmosphere cyan.",
        "cost_cxp": 3400,
        "tier": "rare",
        "preview": {
            "bg": "#050e1d",
            "card": "#0b1c36",
            "primary": "#00a8ff",
            "secondary": "#38f9d7",
            "gold": "#fcd34d",
        },
    },
    {
        "key": "golden_bullion",
        "name": "Sovereign Gold",
        "tagline": "High-roller liquid cyber-gold over velvet onyx.",
        "cost_cxp": 4600,
        "tier": "epic",
        "preview": {
            "bg": "#0e0b05",
            "card": "#1c160a",
            "primary": "#fbbf24",
            "secondary": "#f59e0b",
            "gold": "#fef08a",
        },
    },
    {
        "key": "acid_overdrive",
        "name": "Acid Overdrive",
        "tagline": "TB-303 rave chartreuse volt & ultraviolet sub-bass.",
        "cost_cxp": 6200,
        "tier": "epic",
        "preview": {
            "bg": "#090d05",
            "card": "#131c0b",
            "primary": "#ccff00",
            "secondary": "#a855f7",
            "gold": "#fde047",
        },
    },
    {
        "key": "cryo_chrome",
        "name": "Cryo Chrome",
        "tagline": "Sub-zero glacial cyan & brushed liquid titanium.",
        "cost_cxp": 8200,
        "tier": "epic",
        "preview": {
            "bg": "#061017",
            "card": "#0e202c",
            "primary": "#67e8f9",
            "secondary": "#e2e8f0",
            "gold": "#bae6fd",
        },
    },
    {
        "key": "ultraviolet_void",
        "name": "Ultraviolet Void",
        "tagline": "Deep blacklight amethyst & plasma orchid nebula.",
        "cost_cxp": 11000,
        "tier": "legendary",
        "preview": {
            "bg": "#080414",
            "card": "#150b2e",
            "primary": "#c084fc",
            "secondary": "#f472b6",
            "gold": "#f5d0fe",
        },
    },
    {
        "key": "bio_luminescence",
        "name": "Bioluminescent Reef",
        "tagline": "Abyssal trench seafoam neon & glowing aqua spores.",
        "cost_cxp": 15000,
        "tier": "legendary",
        "preview": {
            "bg": "#031013",
            "card": "#082227",
            "primary": "#14f195",
            "secondary": "#00d4ff",
            "gold": "#6ee7b7",
        },
    },
    {
        "key": "prismatic_singularity",
        "name": "Prismatic Singularity",
        "tagline": "Mythic holofoil rose-gold, starlight cyan & E8 iridescence.",
        "cost_cxp": 22000,
        "tier": "mythic",
        "preview": {
            "bg": "#080612",
            "card": "#16112b",
            "primary": "#f472b6",
            "secondary": "#38bdf8",
            "gold": "#fde047",
        },
    },
]

APP_THEME_BY_KEY: dict[str, dict[str, Any]] = {t["key"]: t for t in APP_THEMES_CATALOG}
