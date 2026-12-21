"""
FastAPI Backend for Symm Slots (`/api/slots/*`) in the symm.city Telegram Mini App.

Arcade Casino Architecture & Calibrated Economy:
  - Fixed 250 CXP wager per spin (`LOCKED_BET_PER_SPIN = 250`) with linear Multi-Spin gears
    (`1×, 2×, 3×, 5×, 10×`) consuming spins from the passive Spin Bank.
  - 3 Identical-EV Volatility Cabinets (`steady`, `arcade`, `degen`), each Monte-Carlo calibrated
    to ~95.0%–95.8% total RTP at Lv.0 and ~102.0% total RTP (+2.0% max-level EV) at Lv.5 MAX
    (verifiable via `python backend/verify_slots_monte_carlo.py`).
  - Visible 0–100% Dry-Streak Pity Surge Bar (invariant per CXP wagered across gear changes),
    guaranteeing a Piggy Vault Raid, Fever Overdrive Round, or Stacked Prism Wild Reel at 100%
    alongside a stake-scaled Surge Chest payout (`mult × stake × raid_mult`).
  - Mode-Shift Fever Overdrive Rounds (8–12 free overdrive spins triggered by 3+ Scatter Capsules,
    stepping a live win multiplier `2× → 3× → 5× → 10×` on consecutive hits).
  - Voluntary "Double or Dust?" CSPRNG Prism Flip (`POST /api/slots/double`, up to 3 flips / 8×).
  - Shared Social FOMO: 1.5%-skimmed Live Progressive Community Pot + 15-minute group-wide Hot Hour
    ignited whenever any player cracks a Mega Piggy Vault Safe.
  - Ultra-Rare Non-CXP Reel Drops: exclusive Cabinet Skins, Glitch-Foil Symm Triad cards, and
    unbuyable Prismatic Curio variants — plus a 10% Smug Confetti 1-CXP Jackpot Tax sent to symm.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import os
import random
import secrets
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from curio_catalog import CURIOS_CATALOG, CURIO_SLOT_EXCLUSIVE_VARIANTS
from database import db
from group_announcer import (
    announce_slots_hot_hour,
    announce_slots_jackpot_or_megawin,
    announce_slots_rare_drop,
    schedule_group_announcement,
)
from handlers.cxp import calculate_level
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

slots_router = APIRouter(prefix="/api/slots", tags=["symm_slots"])

LOCKED_BET_PER_SPIN = 250
BASE_SPIN_STAKE = LOCKED_BET_PER_SPIN
MULTI_SPIN_OPTIONS = [1, 2, 3, 5, 10]
SYMM_OWNER_USER_ID = int(os.getenv("BOT_OWNER_ID") or 6897577770)

PROGRESSIVE_SEED_CXP = 5000
PROGRESSIVE_SKIM_RATE = 0.015
HOT_HOUR_DURATION_MINUTES = 15
HOT_HOUR_ANNOUNCE_COOLDOWN_SEC = 600
HOT_HOUR_PAYOUT_BOOST = 1.025
HOT_HOUR_BONUS_SPIN_CHANCE = 0.06

FEVER_MULT_LADDER = [2, 3, 5, 10]
FEVER_MAX_EXTRA_SPINS = 4
DOUBLE_UP_MAX_FLIPS = 3
DOUBLE_UP_WINDOW_SEC = 18

SlotProfileKey = Literal["steady", "arcade", "degen"]

SCATTER_IDX = 4
VAULT_IDX = 5
WILD_IDX = 6
SEVEN_IDX = 7
SUBSTITUTABLE_SYMS = {0, 1, 2, 3, 7}
TEASE_SYMBOL_INDICES = {3, 4, 5, 6, 7}

# ---------------------------------------------------------------------------
# 8 CUSTOM ILLUSTRATED SLOT SYMBOLS (Rendered as vector SVG art in Mini App)
# ---------------------------------------------------------------------------

SLOT_SYMBOLS_CATALOG: list[dict[str, Any]] = [
    {
        "index": 0,
        "key": "cherry",
        "name": "Neon Cherries",
        "tier": "common",
        "accent": "#fb7185",
        "three_mult": 0.66,
        "pair_mult": 0.00,
        "special": None,
        "desc": "Glossy twin cyber-cherries. Frequent bread-and-butter line connector.",
    },
    {
        "index": 1,
        "key": "coin",
        "name": "Symm Bullion",
        "tier": "common",
        "accent": "#fbbf24",
        "three_mult": 0.90,
        "pair_mult": 0.00,
        "special": None,
        "desc": "24K stamped CXP bullion coin with crisp arcade line payouts.",
    },
    {
        "index": 2,
        "key": "clover",
        "name": "Symmetry Clover",
        "tier": "uncommon",
        "accent": "#34d399",
        "three_mult": 1.35,
        "pair_mult": 0.15,
        "special": None,
        "desc": "Four-leaf emerald neon clover paying on 3-of-a-kind and left pairs.",
    },
    {
        "index": 3,
        "key": "bell",
        "name": "Golden Chime",
        "tier": "uncommon",
        "accent": "#f59e0b",
        "three_mult": 2.15,
        "pair_mult": 0.22,
        "special": None,
        "desc": "Polished arcade liberty bell with Reel-3 slow-roll tease potential.",
    },
    {
        "index": 4,
        "key": "energy",
        "name": "Fever Capsule",
        "tier": "special",
        "accent": "#22d3ee",
        "three_mult": 0.70,
        "pair_mult": 0.00,
        "special": "scatter_fever",
        "free_spins_base": 8,
        "desc": "SCATTER! Land 3+ anywhere on the 3×3 grid to ignite 8–12 Free FEVER OVERDRIVE Spins (2×→3×→5×→10×)!",
    },
    {
        "index": 5,
        "key": "vault",
        "name": "Piggy Vault",
        "tier": "special",
        "accent": "#f472b6",
        "three_mult": 0.70,
        "pair_mult": 0.15,
        "special": "vault_raid",
        "desc": "3-in-a-row triggers the 3-Hammer Piggy Vault Raid — crack a Mega Safe to ignite a 15m city-wide Hot Hour!",
    },
    {
        "index": 6,
        "key": "diamond",
        "name": "Prism Wild",
        "tier": "rare",
        "accent": "#a78bfa",
        "three_mult": 6.80,
        "pair_mult": 0.36,
        "special": "wild",
        "desc": "WILD! Substitutes to complete any 3-of-a-kind payline (except Capsule/Vault) and can land as a full Stacked Wild Reel!",
    },
    {
        "index": 7,
        "key": "seven",
        "name": "Triple-7 Jackpot",
        "tier": "jackpot",
        "accent": "#ef4444",
        "three_mult": 20.00,
        "pair_mult": 0.58,
        "special": "jackpot",
        "desc": "Blazing Vegas neon jackpot emblem + chance to crack the Live Progressive Community Pot!",
    },
]

PAYLINE_DEFS: list[dict[str, Any]] = [
    {"index": 0, "name": "Middle Row", "coords": [(0, 1), (1, 1), (2, 1)], "color": "#fbbf24"},
    {"index": 1, "name": "Top Row", "coords": [(0, 0), (1, 0), (2, 0)], "color": "#22d3ee"},
    {"index": 2, "name": "Bottom Row", "coords": [(0, 2), (1, 2), (2, 2)], "color": "#34d399"},
    {"index": 3, "name": "Diagonal ↘", "coords": [(0, 0), (1, 1), (2, 2)], "color": "#f472b6"},
    {"index": 4, "name": "Diagonal ↗", "coords": [(0, 2), (1, 1), (2, 0)], "color": "#c084fc"},
]

# ---------------------------------------------------------------------------
# 3 IDENTICAL-EV VOLATILITY PROFILES (~95% Lv.0 -> ~102.0% Lv.5 MAX)
# ---------------------------------------------------------------------------

VOLATILITY_PROFILES: dict[str, dict[str, Any]] = {
    "steady": {
        "key": "steady",
        "name": "Steady",
        "subtitle": "Chill Grind",
        "badge": "🌊",
        "accent": "#34d399",
        "hit_rate_label": "~71% Hit Rate",
        "ceiling_label": "Up to 140×",
        "tagline": "Frequent small hits & pairs for smooth, low-tilt grinding. Identical +2% max-level EV.",
        "weights_base": [23.2, 21.6, 18.6, 15.1, 2.15, 7.65, 6.6, 5.1],
        "weights_max": [22.8, 21.3, 18.6, 15.2, 2.20, 7.80, 6.8, 5.3],
        "align_weights": [27.0, 24.0, 19.0, 13.5, 0.0, 8.5, 4.5, 3.5],
        "align_base": 0.084,
        "align_max": 0.090,
        "double_line_base": 0.06,
        "natural_wild_stack_chance": 0.0022,
        "near_miss_respin_chance": 0.14,
        "whiff_pity_gain": 12,
        "micro_pity_gain": 4,
        "pity_chest_mult": 0.25,
        "three_mult": [0.63, 0.79, 1.13, 1.70, 0.71, 0.71, 3.30, 7.50],
        "pair_mult": [0.16, 0.19, 0.23, 0.29, 0.00, 0.17, 0.37, 0.55],
        "scatter_mult": 0.71,
        "progressive_jp_cond_prob": 0.0252,
    },
    "arcade": {
        "key": "arcade",
        "name": "Arcade",
        "subtitle": "Classic Pacing",
        "badge": "🕹️",
        "accent": "#22d3ee",
        "hit_rate_label": "~53% Hit Rate",
        "ceiling_label": "Up to 240×",
        "tagline": "Classic Vault-Raid & Fever Overdrive cadence with 20× 777s. Identical +2% max-level EV.",
        "weights_base": [23.8, 22.0, 19.2, 15.8, 2.12, 7.58, 5.3, 4.2],
        "weights_max": [23.4, 21.7, 19.2, 15.9, 2.17, 7.73, 5.5, 4.4],
        "align_weights": [24.0, 21.5, 18.0, 14.0, 0.0, 11.5, 6.0, 5.0],
        "align_base": 0.060,
        "align_max": 0.065,
        "double_line_base": 0.09,
        "natural_wild_stack_chance": 0.0030,
        "near_miss_respin_chance": 0.16,
        "whiff_pity_gain": 10,
        "micro_pity_gain": 3,
        "pity_chest_mult": 0.30,
        "three_mult": [0.61, 0.84, 1.26, 2.00, 0.66, 0.66, 6.35, 19.50],
        "pair_mult": [0.00, 0.00, 0.14, 0.20, 0.00, 0.14, 0.34, 0.55],
        "scatter_mult": 0.71,
        "progressive_jp_cond_prob": 0.0345,
    },
    "degen": {
        "key": "degen",
        "name": "Pure Symmetry",
        "subtitle": "Degen Nukes",
        "badge": "☢️",
        "accent": "#f43f5e",
        "hit_rate_label": "~30% Hit Rate",
        "ceiling_label": "65×–650× Nukes",
        "tagline": "Brutal dry streaks & screen-shaking 65×–650× jackpot/Fever nukes. Identical +2% max-level EV.",
        "weights_base": [23.2, 22.5, 21.6, 20.4, 1.90, 6.60, 2.2, 1.6],
        "weights_max": [23.0, 22.3, 21.5, 20.4, 1.95, 6.75, 2.35, 1.75],
        "align_weights": [21.0, 20.0, 19.0, 17.5, 0.0, 11.5, 6.5, 4.5],
        "align_base": 0.015,
        "align_max": 0.018,
        "double_line_base": 0.15,
        "natural_wild_stack_chance": 0.0032,
        "near_miss_respin_chance": 0.20,
        "whiff_pity_gain": 7,
        "micro_pity_gain": 2,
        "pity_chest_mult": 0.38,
        "three_mult": [0.98, 1.35, 2.02, 3.42, 1.04, 1.04, 22.00, 65.00],
        "pair_mult": [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.74, 1.48],
        "scatter_mult": 1.15,
        "progressive_jp_cond_prob": 0.2300,
    },
}

# ---------------------------------------------------------------------------
# 5 NORMALIZED UPGRADE TRACKS (228,600 CXP Total Across All 5 Tracks)
# ---------------------------------------------------------------------------

UPGRADE_TRACKS: dict[str, dict[str, Any]] = {
    "regen": {
        "key": "regen",
        "name": "Spin Generator",
        "icon": "⚡",
        "unit": "Spins / cycle",
        "description": "Drops bigger batches of free spins on a faster recharge timer.",
        "tiers": [
            {"level": 0, "name": "Street Dynamo", "spins": 5, "interval_min": 20, "value_label": "+5 / 20m", "cost": 0},
            {"level": 1, "name": "Neon Alternator", "spins": 6, "interval_min": 18, "value_label": "+6 / 18m", "cost": 900},
            {"level": 2, "name": "Turbo Flywheel", "spins": 7, "interval_min": 16, "value_label": "+7 / 16m", "cost": 2500},
            {"level": 3, "name": "Plasma Injector", "spins": 8, "interval_min": 15, "value_label": "+8 / 15m", "cost": 6500},
            {"level": 4, "name": "Harmonic Cyclotron", "spins": 10, "interval_min": 14, "value_label": "+10 / 14m", "cost": 14500},
            {"level": 5, "name": "Symmetry Reactor", "spins": 12, "interval_min": 12, "value_label": "+12 / 12m", "cost": 28000},
        ],
    },
    "bank": {
        "key": "bank",
        "name": "Spin Bank Vault",
        "icon": "🏦",
        "unit": "Max Spins",
        "description": "Expands passive spin storage & grants instant bonus spins when upgraded!",
        "tiers": [
            {"level": 0, "name": "Pocket Dispenser", "capacity": 30, "value_label": "30 Spins", "cost": 0},
            {"level": 1, "name": "Arcade Token Tube", "capacity": 45, "value_label": "45 Spins", "cost": 800},
            {"level": 2, "name": "Velvet Coin Pouch", "capacity": 65, "value_label": "65 Spins", "cost": 2200},
            {"level": 3, "name": "Chrome Hopper", "capacity": 90, "value_label": "90 Spins", "cost": 5500},
            {"level": 4, "name": "Executive Safe", "capacity": 125, "value_label": "125 Spins", "cost": 12500},
            {"level": 5, "name": "Symmetry Megavault", "capacity": 175, "value_label": "175 Spins", "cost": 24000},
        ],
    },
    "juice": {
        "key": "juice",
        "name": "Reel Juice Multiplier",
        "icon": "💰",
        "unit": "Payline Boost",
        "description": "Supercharges your wagered CXP payout value on every payline & Fever spin.",
        "tiers": [
            {"level": 0, "name": "Standard Paytable", "mult": 1.000, "value_label": "1.00× Payouts", "cost": 0},
            {"level": 1, "name": "Overvolted Solenoids", "mult": 1.006, "value_label": "+0.6% Payouts", "cost": 850},
            {"level": 2, "name": "Gold-Plated Contacts", "mult": 1.012, "value_label": "+1.2% Payouts", "cost": 2400},
            {"level": 3, "name": "High-Limit Chip", "mult": 1.018, "value_label": "+1.8% Payouts", "cost": 6000},
            {"level": 4, "name": "VIP Pit Boss Key", "mult": 1.024, "value_label": "+2.4% Payouts", "cost": 13500},
            {"level": 5, "name": "Pure Symmetry Overdrive", "mult": 1.030, "value_label": "+3.0% Payouts", "cost": 26000},
        ],
    },
    "luck": {
        "key": "luck",
        "name": "High-Roller Luck",
        "icon": "🍀",
        "unit": "Reel Odds",
        "description": "Unlocks up to 100% of max reel strip weights toward 777s, Prism Wilds, Fever Scatters & rare drops.",
        "tiers": [
            {"level": 0, "name": "Factory Reel Strips", "luck_ratio": 0.00, "value_label": "Base Odds", "cost": 0},
            {"level": 1, "name": "Weighted Stoppers", "luck_ratio": 0.20, "value_label": "+20% Strip Luck", "cost": 750},
            {"level": 2, "name": "Magnetic Payline", "luck_ratio": 0.40, "value_label": "+40% Strip Luck", "cost": 2100},
            {"level": 3, "name": "Quantum RNG Seed", "luck_ratio": 0.60, "value_label": "+60% Strip Luck", "cost": 5200},
            {"level": 4, "name": "Harmonic Synchronizer", "luck_ratio": 0.80, "value_label": "+80% Strip Luck", "cost": 12000},
            {"level": 5, "name": "Miracle Alignment Core", "luck_ratio": 1.00, "value_label": "100% MAX Luck", "cost": 23000},
        ],
    },
    "raid": {
        "key": "raid",
        "name": "Vault Heist & Pity Amp",
        "icon": "🔨",
        "unit": "Bonus Mult",
        "description": "Multiplies CXP cracked from Piggy Vault Raids & 100% Pity Surge Breaches!",
        "tiers": [
            {"level": 0, "name": "Rubber Mallet", "mult": 1.00, "value_label": "1.00× Bonus", "cost": 0},
            {"level": 1, "name": "Brass Sledge", "mult": 1.05, "value_label": "1.05× Bonus", "cost": 700},
            {"level": 2, "name": "Neon Crowbar", "mult": 1.10, "value_label": "1.10× Bonus", "cost": 1900},
            {"level": 3, "name": "Hydraulic Breacher", "mult": 1.15, "value_label": "1.15× Bonus", "cost": 4800},
            {"level": 4, "name": "Thermal Lance", "mult": 1.20, "value_label": "1.20× Bonus", "cost": 11000},
            {"level": 5, "name": "Diamond Megahammer", "mult": 1.25, "value_label": "1.25× Bonus", "cost": 21000},
        ],
    },
    "radar": {
        "key": "radar",
        "name": "Chase Radar",
        "icon": "📡",
        "unit": "Drop Odds",
        "description": "Boosts odds of pulling reel-only Cabinet Skins, Glitch-Foil Triad cards & Prismatic Curios. Lv.5 rerolls duplicate skins into a Foil card or Prismatic Curio.",
        "tiers": [
            {"level": 0, "name": "Passive Scanner", "mult": 1.00, "dup_guard": False, "value_label": "1.00× Drops", "cost": 0},
            {"level": 1, "name": "Signal Dish", "mult": 1.15, "dup_guard": False, "value_label": "1.15× Drops", "cost": 1500},
            {"level": 2, "name": "Frequency Lock", "mult": 1.35, "dup_guard": False, "value_label": "1.35× Drops", "cost": 4200},
            {"level": 3, "name": "Deep-Reel Sonar", "mult": 1.65, "dup_guard": False, "value_label": "1.65× Drops", "cost": 10500},
            {"level": 4, "name": "Quantum Array", "mult": 2.00, "dup_guard": False, "value_label": "2.00× Drops", "cost": 24000},
            {"level": 5, "name": "Prism Lock + Dup Guard", "mult": 2.50, "dup_guard": True, "value_label": "2.50× + Dup Guard", "cost": 48000},
        ],
    },
}

# ---------------------------------------------------------------------------
# CABINET SKINS (9 Buyable + 3 Ultra-Rare Reel-Drop Exclusives),
# REEL ICON ART THEMES (6) & SOUND EFFECT PACKS (4)
# ---------------------------------------------------------------------------

CABINET_SKINS: list[dict[str, Any]] = [
    {
        "key": "vegas_gold",
        "name": "Royal Vegas Marquee",
        "cost": 0,
        "badge": "👑",
        "frame_grad": "linear-gradient(155deg, #fbbf24 0%, #b45309 48%, #451a03 100%)",
        "accent_color": "#fbbf24",
        "glow_color": "rgba(251, 191, 36, 0.45)",
        "reel_tint": "#0c1222",
        "tagline": "Warm 24K casino brass trim with ruby marquee bulbs.",
        "reel_drop_only": False,
    },
    {
        "key": "cyber_downtown",
        "name": "symm.city Neon Grid",
        "cost": 1500,
        "badge": "🏙️",
        "frame_grad": "linear-gradient(155deg, #22d3ee 0%, #0284c7 50%, #1e1b4b 100%)",
        "accent_color": "#22d3ee",
        "glow_color": "rgba(34, 211, 238, 0.48)",
        "reel_tint": "#071324",
        "tagline": "Electric cyan & ultraviolet synthwave arcade cabinet.",
        "reel_drop_only": False,
    },
    {
        "key": "crimson_velvet",
        "name": "Crimson Velvet Lounge",
        "cost": 2200,
        "badge": "🍒",
        "frame_grad": "linear-gradient(155deg, #fb7185 0%, #be123c 50%, #3b0712 100%)",
        "accent_color": "#fb7185",
        "glow_color": "rgba(251, 113, 133, 0.50)",
        "reel_tint": "#1a060b",
        "tagline": "Plush velvet ruby & champagne-rose VIP parlor frame.",
        "reel_drop_only": False,
    },
    {
        "key": "boinker_pink",
        "name": "Boinker Bubblegum Deluxe",
        "cost": 3200,
        "badge": "🐷",
        "frame_grad": "linear-gradient(155deg, #f472b6 0%, #db2777 52%, #581c87 100%)",
        "accent_color": "#f472b6",
        "glow_color": "rgba(244, 114, 182, 0.50)",
        "reel_tint": "#1c0921",
        "tagline": "Hyper-juicy hot pink & purple candy-coated slot frame.",
        "reel_drop_only": False,
    },
    {
        "key": "sunset_vapor",
        "name": "Sunset Outrun 1986",
        "cost": 4500,
        "badge": "🌅",
        "frame_grad": "linear-gradient(155deg, #fb923c 0%, #ec4899 50%, #311042 100%)",
        "accent_color": "#fb923c",
        "glow_color": "rgba(251, 146, 60, 0.52)",
        "reel_tint": "#180a1f",
        "tagline": "Tangerine sunset gradient into retro magenta twilight.",
        "reel_drop_only": False,
    },
    {
        "key": "arctic_chrome",
        "name": "Cryo Chrome Vault",
        "cost": 6000,
        "badge": "❄️",
        "frame_grad": "linear-gradient(155deg, #e0f2fe 0%, #38bdf8 48%, #0f172a 100%)",
        "accent_color": "#7dd3fc",
        "glow_color": "rgba(125, 211, 252, 0.52)",
        "reel_tint": "#061320",
        "tagline": "Sub-zero brushed titanium & frosted glacier glass.",
        "reel_drop_only": False,
    },
    {
        "key": "emerald_vip",
        "name": "High-Limit Emerald",
        "cost": 7500,
        "badge": "🍀",
        "frame_grad": "linear-gradient(155deg, #34d399 0%, #059669 50%, #064e3b 100%)",
        "accent_color": "#34d399",
        "glow_color": "rgba(52, 211, 153, 0.48)",
        "reel_tint": "#061c17",
        "tagline": "Monte Carlo high-roller felt green & brushed gold trim.",
        "reel_drop_only": False,
    },
    {
        "key": "toxic_hazard",
        "name": "Bio-Neon Overclock",
        "cost": 12000,
        "badge": "☢️",
        "frame_grad": "linear-gradient(155deg, #bef264 0%, #65a30d 48%, #111827 100%)",
        "accent_color": "#a3e635",
        "glow_color": "rgba(163, 230, 53, 0.52)",
        "reel_tint": "#0a1608",
        "tagline": "Radioactive volt-lime circuitry encased in carbon steel.",
        "reel_drop_only": False,
    },
    {
        "key": "singularity_noir",
        "name": "25,000-CXP Obsidian VIP",
        "cost": 25000,
        "badge": "💎",
        "frame_grad": "linear-gradient(155deg, #c084fc 0%, #4c1d95 45%, #020617 100%)",
        "accent_color": "#c084fc",
        "glow_color": "rgba(192, 132, 252, 0.58)",
        "reel_tint": "#050712",
        "tagline": "Pure decorative status symbol for slot legends.",
        "reel_drop_only": False,
    },
    {
        "key": "glitch_overdrive",
        "name": "Glitch Overdrive // 0xFF",
        "cost": 0,
        "badge": "⚡",
        "frame_grad": "linear-gradient(155deg, #00ffcc 0%, #ff00a0 52%, #110624 100%)",
        "accent_color": "#00ffcc",
        "glow_color": "rgba(0, 255, 204, 0.62)",
        "reel_tint": "#0a071b",
        "tagline": "REEL DROP EXCLUSIVE — Iridescent cyber-glitch chassis won only from spinning.",
        "reel_drop_only": True,
    },
    {
        "key": "symm_sovereign",
        "name": "Pure Symmetry Sovereign",
        "cost": 0,
        "badge": "۞",
        "frame_grad": "linear-gradient(155deg, #fef08a 0%, #38bdf8 48%, #311042 100%)",
        "accent_color": "#fde047",
        "glow_color": "rgba(253, 224, 71, 0.64)",
        "reel_tint": "#090d1f",
        "tagline": "REEL DROP EXCLUSIVE — Mythic white-gold & plasma cabinet forged on the reels.",
        "reel_drop_only": True,
    },
    {
        "key": "celestial_prism",
        "name": "Celestial Prism // Aurora",
        "cost": 0,
        "badge": "🌌",
        "frame_grad": "linear-gradient(155deg, #e879f9 0%, #38bdf8 45%, #1e1b4b 100%)",
        "accent_color": "#e879f9",
        "glow_color": "rgba(232, 121, 249, 0.64)",
        "reel_tint": "#0b0820",
        "tagline": "REEL DROP EXCLUSIVE — Starlight aurora borealis prism chassis won only from spinning.",
        "reel_drop_only": True,
    },
]

SKIN_BY_KEY = {s["key"]: s for s in CABINET_SKINS}
REEL_EXCLUSIVE_SKIN_KEYS = [s["key"] for s in CABINET_SKINS if s.get("reel_drop_only")]

REEL_THEMES: list[dict[str, Any]] = [
    {
        "key": "arcade_gloss",
        "name": "Arcade Gloss",
        "cost": 0,
        "badge": "✨",
        "accent_color": "#38bdf8",
        "preview_bg": "linear-gradient(145deg, #0f172a 0%, #1e293b 100%)",
        "tagline": "Vibrant glossy 3D arcade emblems with studio specular highlights.",
    },
    {
        "key": "cyber_neon",
        "name": "Neon Wireframe",
        "cost": 2000,
        "badge": "⚡",
        "accent_color": "#22d3ee",
        "preview_bg": "linear-gradient(145deg, #040b18 0%, #0f172a 100%)",
        "tagline": "Hollow laser-etched vector outlines glowing over dark cyber-glass.",
    },
    {
        "key": "retro_pixel",
        "name": "8-Bit Pixel",
        "cost": 3500,
        "badge": "👾",
        "accent_color": "#a3e635",
        "preview_bg": "linear-gradient(145deg, #0f1a12 0%, #1a2e1f 100%)",
        "tagline": "Crisp retro 1988 pixel-art sprites crafted on a sharp blocky grid.",
    },
    {
        "key": "stained_glass",
        "name": "Art Deco Glass",
        "cost": 5500,
        "badge": "🏛️",
        "accent_color": "#fbbf24",
        "preview_bg": "linear-gradient(145deg, #1c1308 0%, #2d1e0c 100%)",
        "tagline": "Geometric cathedral stained-glass facets leaded in 24K gold.",
    },
    {
        "key": "kawaii_pastel",
        "name": "Kawaii Candy",
        "cost": 8000,
        "badge": "🍬",
        "accent_color": "#f472b6",
        "preview_bg": "linear-gradient(145deg, #27102a 0%, #3d163c 100%)",
        "tagline": "Cute pastel chibi stickers with rosy cheeks & sugar sparkles.",
    },
    {
        "key": "royal_gilded",
        "name": "Obsidian & Gold",
        "cost": 15000,
        "badge": "👑",
        "accent_color": "#fde047",
        "preview_bg": "linear-gradient(145deg, #09090b 0%, #272013 100%)",
        "tagline": "Luxury matte-obsidian medallions engraved in high-relief 24K gold.",
    },
]

REEL_THEME_BY_KEY = {r["key"]: r for r in REEL_THEMES}

SFX_PACKS: list[dict[str, Any]] = [
    {
        "key": "arcade_synth",
        "name": "Classic Arcade",
        "cost": 0,
        "badge": "🎛️",
        "accent_color": "#38bdf8",
        "tagline": "Crisp modern synth reels, bright bell chimes, and neon fanfares.",
    },
    {
        "key": "chiptune_8bit",
        "name": "8-Bit Chiptune",
        "cost": 2500,
        "badge": "🕹️",
        "accent_color": "#a3e635",
        "tagline": "Nostalgic square-wave arpeggios, pulse blips, and retro victory jingles.",
    },
    {
        "key": "vegas_mech",
        "name": "Vegas Mechanical",
        "cost": 4500,
        "badge": "🔔",
        "accent_color": "#fbbf24",
        "tagline": "Heavy brass lever clicks, physical reel clunks, and warm coin cascades.",
    },
    {
        "key": "cosmic_lofi",
        "name": "Cosmic Lo-Fi",
        "cost": 7000,
        "badge": "🌌",
        "accent_color": "#c084fc",
        "tagline": "Velvet sine-wave chords, dreamy shimmer pads, and deep sub-bass drops.",
    },
]

SFX_PACK_BY_KEY = {s["key"]: s for s in SFX_PACKS}
ELIGIBLE_DROP_CURIOS = [
    c for c in CURIOS_CATALOG if c["tier"] in ("studio", "artisan", "relic", "monument")
]

MILESTONES: list[dict[str, Any]] = [
    {
        "key": "spins_25",
        "name": "First Frenzy",
        "icon": "🎰",
        "desc": "Spend 25 total spins on Symm Slots",
        "reward_cxp": 150,
        "reward_spins": 5,
    },
    {
        "key": "spins_150",
        "name": "Reel Regular",
        "icon": "⚡",
        "desc": "Spend 150 total spins on Symm Slots",
        "reward_cxp": 400,
        "reward_spins": 8,
    },
    {
        "key": "spins_750",
        "name": "Slot Machine Veteran",
        "icon": "🔥",
        "desc": "Spend 750 total spins on Symm Slots",
        "reward_cxp": 1000,
        "reward_spins": 12,
    },
    {
        "key": "spins_2500",
        "name": "Downtown Whale",
        "icon": "👑",
        "desc": "Spend 2,500 total spins on Symm Slots",
        "reward_cxp": 2500,
        "reward_spins": 20,
    },
    {
        "key": "raid_1",
        "name": "Piggy Breaker",
        "icon": "🐷",
        "desc": "Trigger your first 3-Hammer Piggy Vault Raid",
        "reward_cxp": 200,
        "reward_spins": 5,
    },
    {
        "key": "raid_15",
        "name": "Master Safecracker",
        "icon": "🔨",
        "desc": "Trigger 15 Piggy Vault Raids",
        "reward_cxp": 900,
        "reward_spins": 10,
    },
    {
        "key": "jackpot_1",
        "name": "Triple-7 Club",
        "icon": "🚨",
        "desc": "Land a 3-of-a-kind 777 Jackpot line",
        "reward_cxp": 500,
        "reward_spins": 10,
    },
    {
        "key": "bigwin_2500",
        "name": "High-Roller Hit",
        "icon": "💎",
        "desc": "Win 2,500+ CXP in a single spin, Double-Up, or Vault Raid",
        "reward_cxp": 450,
        "reward_spins": 8,
    },
    {
        "key": "fever_1",
        "name": "Fever Overdrive",
        "icon": "🌈",
        "desc": "Trigger your first 8–12 Spin Fever Overdrive Bonus Round",
        "reward_cxp": 400,
        "reward_spins": 6,
    },
    {
        "key": "double_3",
        "name": "Prism Gambler",
        "icon": "🪙",
        "desc": "Win 3 Double-or-Dust prism flips",
        "reward_cxp": 500,
        "reward_spins": 6,
    },
    {
        "key": "drop_1",
        "name": "Chase Collector",
        "icon": "✨",
        "desc": "Pull an ultra-rare non-CXP Chase Drop off the reels",
        "reward_cxp": 600,
        "reward_spins": 8,
    },
]


# ---------------------------------------------------------------------------
# REQUEST SCHEMAS
# ---------------------------------------------------------------------------

class SlotSpinRequest(BaseModel):
    multiplier: int = Field(default=1, ge=1, le=10)
    profile: SlotProfileKey = Field(default="arcade")


class SelectProfileRequest(BaseModel):
    profile: SlotProfileKey


class DoubleUpRequest(BaseModel):
    action: Literal["flip", "collect"] = Field(default="flip")
    choice: Literal["gold", "cyan"] = Field(default="gold")


class VaultRaidPickRequest(BaseModel):
    vault_index: int = Field(ge=-1, le=3)


class SlotUpgradeRequest(BaseModel):
    track: Literal["regen", "bank", "juice", "luck", "raid", "radar"]


class EquipSkinRequest(BaseModel):
    skin_key: str = Field(min_length=1, max_length=48)


class EquipReelThemeRequest(BaseModel):
    theme_key: str = Field(min_length=1, max_length=48)


class EquipSfxRequest(BaseModel):
    sfx_key: str = Field(min_length=1, max_length=48)


# ---------------------------------------------------------------------------
# INTERNAL HELPERS
# ---------------------------------------------------------------------------

def _ensure_utc(dt_val: datetime | None, fallback: datetime) -> datetime:
    if dt_val is None:
        return fallback
    if dt_val.tzinfo is None:
        return dt_val.replace(tzinfo=timezone.utc)
    return dt_val.astimezone(timezone.utc)


def _normalize_profile_key(raw_key: Any) -> SlotProfileKey:
    s = str(raw_key or "arcade").strip().lower()
    if s in ("steady", "arcade", "degen"):
        return s  # type: ignore[return-value]
    return "arcade"


def _extract_auth_identity(auth_user: dict[str, Any]) -> tuple[int, str, str | None]:
    raw_id = auth_user.get("user_id")
    if raw_id is None:
        raw_id = auth_user["id"]
    uid = int(raw_id)
    explicit_disp = (auth_user.get("display_name") or "").strip()
    first = (auth_user.get("first_name") or "").strip()
    last = (auth_user.get("last_name") or "").strip()
    disp = (
        explicit_disp
        or f"{first} {last}".strip()
        or auth_user.get("username")
        or f"User {uid}"
    )
    return uid, disp, auth_user.get("username")


def _get_tier_stats(s_row: dict[str, Any]) -> dict[str, Any]:
    regen_lvl = min(int(s_row["regen_level"]), len(UPGRADE_TRACKS["regen"]["tiers"]) - 1)
    bank_lvl = min(int(s_row["bank_level"]), len(UPGRADE_TRACKS["bank"]["tiers"]) - 1)
    juice_lvl = min(int(s_row["juice_level"]), len(UPGRADE_TRACKS["juice"]["tiers"]) - 1)
    luck_lvl = min(int(s_row["luck_level"]), len(UPGRADE_TRACKS["luck"]["tiers"]) - 1)
    raid_lvl = min(int(s_row["raid_level"]), len(UPGRADE_TRACKS["raid"]["tiers"]) - 1)
    radar_lvl = min(int(s_row.get("radar_level") or 0), len(UPGRADE_TRACKS["radar"]["tiers"]) - 1)

    regen_tier = UPGRADE_TRACKS["regen"]["tiers"][regen_lvl]
    bank_tier = UPGRADE_TRACKS["bank"]["tiers"][bank_lvl]
    juice_tier = UPGRADE_TRACKS["juice"]["tiers"][juice_lvl]
    luck_tier = UPGRADE_TRACKS["luck"]["tiers"][luck_lvl]
    raid_tier = UPGRADE_TRACKS["raid"]["tiers"][raid_lvl]
    radar_tier = UPGRADE_TRACKS["radar"]["tiers"][radar_lvl]

    return {
        "regen_level": regen_lvl,
        "bank_level": bank_lvl,
        "juice_level": juice_lvl,
        "luck_level": luck_lvl,
        "raid_level": raid_lvl,
        "radar_level": radar_lvl,
        "regen_batch": int(regen_tier["spins"]),
        "regen_interval_min": int(regen_tier["interval_min"]),
        "regen_interval_sec": int(regen_tier["interval_min"]) * 60,
        "bank_capacity": int(bank_tier["capacity"]),
        "juice_mult": float(juice_tier["mult"]),
        "luck_ratio": float(luck_tier["luck_ratio"]),
        "raid_mult": float(raid_tier["mult"]),
        "radar_mult": float(radar_tier["mult"]),
        "radar_dup_guard": bool(radar_tier.get("dup_guard", False)),
    }


def _compute_regen_snapshot(s_row: dict[str, Any], now_utc: datetime) -> dict[str, Any]:
    stats = _get_tier_stats(s_row)
    cur_spins = int(s_row["spins"])
    bank_cap = stats["bank_capacity"]
    batch_size = stats["regen_batch"]
    interval_sec = stats["regen_interval_sec"]
    last_regen = _ensure_utc(s_row.get("last_regen_at"), now_utc)

    if cur_spins >= bank_cap:
        return {
            **stats,
            "spins": cur_spins,
            "last_regen_at": now_utc,
            "next_drop_sec": 0,
            "dirty": (now_utc - last_regen).total_seconds() > 5.0,
        }

    elapsed = max(0.0, (now_utc - last_regen).total_seconds())
    cycles = int(elapsed // interval_sec)
    if cycles > 0:
        new_spins = min(bank_cap, cur_spins + cycles * batch_size)
        if new_spins >= bank_cap:
            new_anchor = now_utc
            next_drop_sec = 0
        else:
            new_anchor = last_regen + timedelta(seconds=cycles * interval_sec)
            rem = interval_sec - max(0.0, (now_utc - new_anchor).total_seconds())
            next_drop_sec = max(1, int(math.ceil(rem)))
        return {
            **stats,
            "spins": new_spins,
            "last_regen_at": new_anchor,
            "next_drop_sec": next_drop_sec,
            "dirty": True,
        }

    rem = interval_sec - elapsed
    return {
        **stats,
        "spins": cur_spins,
        "last_regen_at": last_regen,
        "next_drop_sec": max(1, int(math.ceil(rem))),
        "dirty": False,
    }


async def _get_or_init_global_pool(
    conn,
    now_utc: datetime,
    *,
    for_update: bool = False,
) -> dict[str, Any]:
    await conn.execute(
        """
        INSERT INTO slots_progressive_pool (id, pot_cxp, seed_cxp, updated_at)
        VALUES (1, $1, $1, $2)
        ON CONFLICT (id) DO NOTHING
        """,
        PROGRESSIVE_SEED_CXP,
        now_utc,
    )
    lock_sql = " FOR UPDATE" if for_update else ""
    row = await conn.fetchrow(f"SELECT * FROM slots_progressive_pool WHERE id = 1{lock_sql}")
    return dict(row) if row else {
        "id": 1,
        "pot_cxp": PROGRESSIVE_SEED_CXP,
        "seed_cxp": PROGRESSIVE_SEED_CXP,
        "total_contributed_cxp": 0,
        "total_popped_count": 0,
        "last_winner_user_id": None,
        "last_winner_name": None,
        "last_won_cxp": 0,
        "last_won_at": None,
        "hot_hour_until": None,
        "hot_hour_triggered_by_id": None,
        "hot_hour_triggered_by_name": None,
        "hot_hour_announced_at": None,
    }


def _serialize_global_pool(pool_row: dict[str, Any], now_utc: datetime) -> dict[str, Any]:
    hh_raw = pool_row.get("hot_hour_until")
    hh_rem_sec = 0
    if hh_raw is not None:
        hh_dt = _ensure_utc(hh_raw, now_utc)
        if hh_dt > now_utc:
            hh_rem_sec = max(1, int(math.ceil((hh_dt - now_utc).total_seconds())))

    lw_at = pool_row.get("last_won_at")
    return {
        "pot_cxp": int(pool_row.get("pot_cxp") or PROGRESSIVE_SEED_CXP),
        "seed_cxp": int(pool_row.get("seed_cxp") or PROGRESSIVE_SEED_CXP),
        "skim_pct": round(PROGRESSIVE_SKIM_RATE * 100, 1),
        "total_popped_count": int(pool_row.get("total_popped_count") or 0),
        "last_winner_name": pool_row.get("last_winner_name"),
        "last_won_cxp": int(pool_row.get("last_won_cxp") or 0),
        "last_won_at": lw_at.isoformat() if hasattr(lw_at, "isoformat") else None,
        "hot_hour_active": hh_rem_sec > 0,
        "hot_hour_remaining_sec": hh_rem_sec,
        "hot_hour_boost_pct": round((HOT_HOUR_PAYOUT_BOOST - 1.0) * 100, 1),
        "hot_hour_triggered_by": pool_row.get("hot_hour_triggered_by_name"),
    }


async def _ensure_user_and_slots_row(
    conn,
    user_id: int,
    display_name: str,
    username: str | None,
    now_utc: datetime,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    await conn.execute(
        """
        INSERT INTO users (user_id, cxp, display_name, username)
        VALUES ($1, 0, $2, $3)
        ON CONFLICT (user_id) DO UPDATE
        SET display_name = COALESCE(NULLIF($2, ''), users.display_name),
            username = COALESCE(NULLIF($3, ''), users.username)
        """,
        user_id,
        display_name,
        username,
    )
    await conn.execute(
        """
        INSERT INTO slots_user_state (user_id, spins, last_regen_at)
        VALUES ($1, 30, $2)
        ON CONFLICT (user_id) DO NOTHING
        """,
        user_id,
        now_utc,
    )
    u_row = dict(
        await conn.fetchrow("SELECT * FROM users WHERE user_id = $1 FOR UPDATE", user_id)
    )
    s_row = dict(
        await conn.fetchrow(
            "SELECT * FROM slots_user_state WHERE user_id = $1 FOR UPDATE",
            user_id,
        )
    )
    snap = _compute_regen_snapshot(s_row, now_utc)
    if snap["dirty"]:
        await conn.execute(
            """
            UPDATE slots_user_state
            SET spins = $2,
                last_regen_at = $3,
                updated_at = $4
            WHERE user_id = $1
            """,
            user_id,
            snap["spins"],
            snap["last_regen_at"],
            now_utc,
        )
        s_row["spins"] = snap["spins"]
        s_row["last_regen_at"] = snap["last_regen_at"]
    return u_row, s_row, snap


def _schedule_slots_achievements(user_id: int, display_name: str | None = None) -> None:
    if user_id <= 0:
        return

    async def _runner() -> None:
        try:
            from achievements_engine import evaluate_and_unlock_achievements

            await evaluate_and_unlock_achievements(user_id, display_name=display_name)
        except Exception as exc:
            logger.debug("Slots achievement check skipped for %s: %s", user_id, exc)

    try:
        asyncio.get_running_loop().create_task(_runner())
    except RuntimeError:
        pass


async def _apply_slots_cxp_delta_in_tx(
    conn,
    user_id: int,
    delta_cxp: int,
    sub_type: str,
    metadata: dict[str, Any] | None = None,
    *,
    counterparty_id: int | None = None,
    record_zero: bool = False,
) -> int:
    if delta_cxp == 0:
        cur = await conn.fetchval("SELECT cxp FROM users WHERE user_id = $1", user_id)
        bal = int(cur or 0)
        if record_zero:
            await db._record_cxp_history_in_tx(
                conn,
                user_id=user_id,
                delta_cxp=0,
                balance_after=bal,
                category="gamble",
                sub_type=sub_type,
                counterparty_id=counterparty_id,
                metadata=metadata,
            )
        return bal

    old_val = int(await conn.fetchval("SELECT cxp FROM users WHERE user_id = $1", user_id) or 0)
    new_cxp = await conn.fetchval(
        """
        UPDATE users
        SET cxp = GREATEST(0, cxp + $2)
        WHERE user_id = $1
        RETURNING cxp
        """,
        user_id,
        delta_cxp,
    )
    balance_after = int(new_cxp or 0)
    applied_delta = balance_after - old_val
    utc_date = datetime.now(timezone.utc).date()

    await conn.execute(
        """
        INSERT INTO user_daily_cxp (user_id, date, cxp_gained)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, date) DO UPDATE
        SET cxp_gained = user_daily_cxp.cxp_gained + $3
        """,
        user_id,
        utc_date,
        applied_delta,
    )

    await db._record_cxp_history_in_tx(
        conn,
        user_id=user_id,
        delta_cxp=applied_delta,
        balance_after=balance_after,
        category="gamble",
        sub_type=sub_type,
        counterparty_id=counterparty_id,
        metadata=metadata,
    )
    return balance_after


def _parse_json_dict(raw_val: Any) -> dict[str, Any] | None:
    if not raw_val:
        return None
    if isinstance(raw_val, dict):
        return raw_val
    if isinstance(raw_val, str):
        try:
            parsed = json.loads(raw_val)
            return parsed if isinstance(parsed, dict) else None
        except Exception:
            return None
    return None


def _sanitize_pending_raid_for_client(raid_obj: dict[str, Any] | None) -> dict[str, Any] | None:
    """Mask unopened vault contents so players cannot inspect hidden safes in DevTools."""
    if not raid_obj:
        return None
    opened_map = {int(item["index"]): item for item in (raid_obj.get("opened") or [])}
    slots_view: list[dict[str, Any]] = []
    for idx in range(4):
        if idx in opened_map:
            slots_view.append(
                {
                    "index": idx,
                    "opened": True,
                    "cxp": int(opened_map[idx]["cxp"]),
                    "tier": opened_map[idx]["tier"],
                }
            )
        else:
            slots_view.append({"index": idx, "opened": False, "cxp": None, "tier": None})

    return {
        "multiplier": int(raid_obj.get("multiplier", 1)),
        "bet_per_spin": int(raid_obj.get("bet_per_spin", LOCKED_BET_PER_SPIN)),
        "picks_left": int(raid_obj.get("picks_left", 0)),
        "total_won": int(raid_obj.get("total_won", 0)),
        "safes": slots_view,
    }


def _sanitize_pending_double_up(
    raw_obj: Any,
    now_utc: datetime,
) -> dict[str, Any] | None:
    obj = _parse_json_dict(raw_obj)
    if not obj:
        return None
    flips_left = int(obj.get("flips_left") or 0)
    amount = int(obj.get("amount") or 0)
    if flips_left <= 0 or amount <= 0:
        return None
    exp_str = obj.get("expires_at")
    if not exp_str:
        return None
    try:
        exp_dt = _ensure_utc(datetime.fromisoformat(str(exp_str)), now_utc)
    except Exception:
        return None
    rem_ms = int((exp_dt - now_utc).total_seconds() * 1000)
    if rem_ms <= 0:
        return None
    return {
        "amount": amount,
        "initial_amount": int(obj.get("initial_amount") or amount),
        "next_win_amount": amount * 2,
        "flips_done": int(obj.get("flips_done") or 0),
        "flips_left": flips_left,
        "max_flips": DOUBLE_UP_MAX_FLIPS,
        "remaining_ms": rem_ms,
        "expires_at": exp_dt.isoformat(),
    }


def _build_pity_info(s_row: dict[str, Any], raid_mult: float) -> dict[str, Any]:
    prof_key = _normalize_profile_key(s_row.get("selected_profile"))
    prof = VOLATILITY_PROFILES[prof_key]
    raw_pts = max(0, int(s_row.get("dry_streak_pts") or 0))
    base_chest = int(round(prof["pity_chest_mult"] * LOCKED_BET_PER_SPIN * raid_mult))
    return {
        "points": raw_pts,
        "base_target": 100,
        "pct_1x": min(100, raw_pts),
        "whiff_gain_pct": int(prof["whiff_pity_gain"]),
        "micro_gain_pct": int(prof["micro_pity_gain"]),
        "base_chest_cxp": base_chest,
        "chest_mult": float(prof["pity_chest_mult"]),
    }


async def _check_and_award_milestones_in_tx(
    conn,
    user_id: int,
    s_row: dict[str, Any],
    now_utc: datetime,
) -> tuple[list[dict[str, Any]], int | None]:
    claimed = set(s_row.get("claimed_milestones") or [])
    newly_unlocked: list[dict[str, Any]] = []

    checks = {
        "spins_25": int(s_row["total_spins_spent"]) >= 25,
        "spins_150": int(s_row["total_spins_spent"]) >= 150,
        "spins_750": int(s_row["total_spins_spent"]) >= 750,
        "spins_2500": int(s_row["total_spins_spent"]) >= 2500,
        "raid_1": int(s_row["total_raids"]) >= 1,
        "raid_15": int(s_row["total_raids"]) >= 15,
        "jackpot_1": int(s_row["total_jackpots"]) >= 1,
        "bigwin_2500": int(s_row["biggest_win_cxp"]) >= 2500,
        "fever_1": int(s_row.get("total_fever_rounds") or 0) >= 1,
        "double_3": int(s_row.get("total_double_wins") or 0) >= 3,
        "drop_1": int(s_row.get("total_rare_drops") or 0) >= 1,
    }

    bonus_cxp = 0
    bonus_spins = 0
    for m in MILESTONES:
        mk = m["key"]
        if mk not in claimed and checks.get(mk, False):
            claimed.add(mk)
            newly_unlocked.append(m)
            bonus_cxp += int(m["reward_cxp"])
            bonus_spins += int(m["reward_spins"])

    if not newly_unlocked:
        return [], None

    claimed_list = sorted(claimed)
    new_spins = int(s_row["spins"]) + bonus_spins
    await conn.execute(
        """
        UPDATE slots_user_state
        SET claimed_milestones = $2::text[],
            spins = $3,
            total_won_cxp = total_won_cxp + $4,
            updated_at = $5
        WHERE user_id = $1
        """,
        user_id,
        claimed_list,
        new_spins,
        bonus_cxp,
        now_utc,
    )
    s_row["claimed_milestones"] = claimed_list
    s_row["spins"] = new_spins
    s_row["total_won_cxp"] = int(s_row["total_won_cxp"]) + bonus_cxp

    new_bal = None
    if bonus_cxp > 0:
        new_bal = await _apply_slots_cxp_delta_in_tx(
            conn,
            user_id=user_id,
            delta_cxp=bonus_cxp,
            sub_type="milestone_bonus",
            metadata={
                "milestones": [m["key"] for m in newly_unlocked],
                "bonus_spins": bonus_spins,
            },
        )
    return newly_unlocked, new_bal


async def _roll_non_cxp_chase_drop_in_tx(
    conn,
    user_id: int,
    s_row: dict[str, Any],
    multiplier: int,
    luck_ratio: float,
    now_utc: datetime,
    radar_mult: float = 1.0,
    radar_dup_guard: bool = False,
) -> dict[str, Any] | None:
    """Rare post-spin chase loot roll awarding unbuyable Curio variants, Foil Triad cards, or exclusive Skins."""
    base_prob = 0.0030 + 0.0012 * min(1.0, luck_ratio)
    per_spin_prob = min(0.05, base_prob * max(1.0, radar_mult))
    pull_prob = 1.0 - ((1.0 - per_spin_prob) ** max(1, multiplier))
    if secrets.SystemRandom().random() >= pull_prob:
        return None

    rng = secrets.SystemRandom()
    unlocked_skins = list(s_row.get("unlocked_skins") or ["vegas_gold"])

    roll = rng.random()
    # 1. Exclusive Reel-Only Cabinet Skin (20% bucket)
    if REEL_EXCLUSIVE_SKIN_KEYS and roll < 0.20:
        chosen_skin_key = rng.choice(REEL_EXCLUSIVE_SKIN_KEYS)
        if chosen_skin_key not in unlocked_skins:
            skin_def = SKIN_BY_KEY[chosen_skin_key]
            unlocked_skins.append(chosen_skin_key)
            await conn.execute(
                """
                UPDATE slots_user_state
                SET unlocked_skins = $2::text[],
                    total_rare_drops = COALESCE(total_rare_drops, 0) + 1,
                    updated_at = $3
                WHERE user_id = $1
                """,
                user_id,
                unlocked_skins,
                now_utc,
            )
            s_row["unlocked_skins"] = unlocked_skins
            s_row["total_rare_drops"] = int(s_row.get("total_rare_drops") or 0) + 1
            return {
                "kind": "skin",
                "item_key": chosen_skin_key,
                "badge": skin_def["badge"],
                "title": skin_def["name"],
                "subtitle": "Slot-Exclusive Arcade Cabinet Skin",
                "announce": True,
            }
        # Duplicate skin rolled:
        # Lv.5 Chase Radar Duplicate-Skin Guard rerolls it into a Prismatic Curio or Glitch-Foil Triad card.
        if not radar_dup_guard:
            return None
        roll = 0.35 if rng.random() < 0.50 else 0.85

    # 2. Unbuyable Prismatic / 777-Foil Curio Variant (~44%)
    if roll < 0.62 and ELIGIBLE_DROP_CURIOS:
        curio = rng.choice(ELIGIBLE_DROP_CURIOS)
        variant = rng.choice(CURIO_SLOT_EXCLUSIVE_VARIANTS)
        await conn.execute(
            """
            INSERT INTO user_curios (
                owner_user_id, curio_key, color_variant,
                purchased_by_user_id, gifted_by_user_id, gift_message, cost_cxp
            )
            VALUES ($1, $2, $3, $1, NULL, $4, 0)
            """,
            user_id,
            curio["key"],
            variant["key"],
            "Won as an ultra-rare Reel Drop on Symm Slots!",
        )
        await conn.execute(
            """
            UPDATE slots_user_state
            SET total_rare_drops = COALESCE(total_rare_drops, 0) + 1,
                updated_at = $2
            WHERE user_id = $1
            """,
            user_id,
            now_utc,
        )
        s_row["total_rare_drops"] = int(s_row.get("total_rare_drops") or 0) + 1
        return {
            "kind": "curio",
            "item_key": curio["key"],
            "color_variant": variant["key"],
            "badge": variant["badge"],
            "title": f"{curio['name']} • {variant['label'].split(' (')[0]}",
            "subtitle": f"Unbuyable {curio['tier_label']} Curio Variant",
            "announce": curio["tier"] in ("relic", "monument"),
        }

    # 3. Glitch-Foil Symm Triad Card (Rarity 3..5, is_foil=True)
    card_row = await conn.fetchrow(
        """
        SELECT card_key, name, rarity, glyph
        FROM triad_cards_catalog
        WHERE rarity >= 3
        ORDER BY RANDOM()
        LIMIT 1
        """
    )
    if card_row:
        await conn.execute(
            """
            INSERT INTO triad_user_cards (owner_user_id, card_key, is_foil, acquired_via)
            VALUES ($1, $2, TRUE, 'slots_drop')
            """,
            user_id,
            card_row["card_key"],
        )
        await conn.execute(
            """
            UPDATE slots_user_state
            SET total_rare_drops = COALESCE(total_rare_drops, 0) + 1,
                updated_at = $2
            WHERE user_id = $1
            """,
            user_id,
            now_utc,
        )
        s_row["total_rare_drops"] = int(s_row.get("total_rare_drops") or 0) + 1
        stars = "★" * int(card_row["rarity"])
        return {
            "kind": "triad_foil",
            "item_key": card_row["card_key"],
            "badge": "🃏",
            "title": f"Prismatic Foil {card_row['name']} ({stars})",
            "subtitle": "Glitch-Foil Symm Triad Card added to your Binder!",
            "announce": int(card_row["rarity"]) >= 4,
        }

    return None


async def _fetch_slots_leaderboard(conn, limit: int = 30) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT s.user_id,
               s.total_pulls,
               s.total_spins_spent,
               s.total_wins,
               s.total_jackpots,
               s.total_raids,
               s.biggest_win_cxp,
               s.total_won_cxp,
               s.equipped_skin,
               u.display_name,
               u.username,
               u.cxp
        FROM slots_user_state s
        JOIN users u ON u.user_id = s.user_id
        WHERE s.total_spins_spent > 0
        ORDER BY s.total_won_cxp DESC, s.biggest_win_cxp DESC
        LIMIT $1
        """,
        limit,
    )
    out: list[dict[str, Any]] = []
    for idx, r in enumerate(rows):
        dn = (r["display_name"] or "").strip()
        un = (r["username"] or "").strip().lstrip("@")
        name = dn or (f"@{un}" if un else f"User {r['user_id']}")
        out.append(
            {
                "rank": idx + 1,
                "user_id": int(r["user_id"]),
                "display_name": name,
                "total_pulls": int(r["total_pulls"]),
                "total_spins_spent": int(r["total_spins_spent"]),
                "total_wins": int(r["total_wins"]),
                "total_jackpots": int(r["total_jackpots"]),
                "total_raids": int(r["total_raids"]),
                "biggest_win_cxp": int(r["biggest_win_cxp"]),
                "total_won_cxp": int(r["total_won_cxp"]),
                "equipped_skin": r["equipped_skin"],
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
            }
        )
    return out


def _get_daily_drop_spins(user_id: int, day_utc: Any) -> int:
    """Deterministic daily free spin roll (+8, +10, +12, or +15) per user & UTC date."""
    rng = random.Random(f"symm_slots_daily_drop:{int(user_id)}:{day_utc.isoformat()}")
    return rng.choices([8, 10, 12, 15], weights=[25, 40, 25, 10], k=1)[0]


def _seconds_until_next_utc_midnight(now_utc: datetime) -> int:
    tomorrow_utc = now_utc.date() + timedelta(days=1)
    next_midnight = datetime(
        tomorrow_utc.year, tomorrow_utc.month, tomorrow_utc.day, tzinfo=timezone.utc
    )
    return max(1, int((next_midnight - now_utc).total_seconds()))


def _serialize_slots_state(
    u_row: dict[str, Any],
    s_row: dict[str, Any],
    now_utc: datetime,
    pool_row: dict[str, Any] | None = None,
) -> dict[str, Any]:
    snap = _compute_regen_snapshot(s_row, now_utc)
    cxp_val = int(u_row.get("cxp") or 0)
    uid_int = int(u_row["user_id"])
    today_utc = now_utc.date()
    daily_claimed = s_row.get("daily_drop_date") == today_utc
    daily_spins_amt = _get_daily_drop_spins(uid_int, today_utc)
    daily_reset_sec = _seconds_until_next_utc_midnight(now_utc) if daily_claimed else 0
    pending_raid = _parse_json_dict(s_row.get("pending_raid"))
    pending_double = _sanitize_pending_double_up(s_row.get("pending_double_up"), now_utc)

    bonus_spins_left = max(0, int(s_row.get("bonus_spins_left") or 0))
    bonus_mult = max(1, int(s_row.get("bonus_mult") or 1))
    bonus_spin_multi = max(1, int(s_row.get("bonus_spin_multi") or 1))
    pity_info = _build_pity_info(s_row, snap["raid_mult"])
    selected_profile = _normalize_profile_key(s_row.get("selected_profile"))

    return {
        "user_id": uid_int,
        "cxp": cxp_val,
        "level": calculate_level(max(0, cxp_val)),
        "spins": snap["spins"],
        "bank_capacity": snap["bank_capacity"],
        "regen_batch": snap["regen_batch"],
        "regen_interval_min": snap["regen_interval_min"],
        "regen_interval_sec": snap["regen_interval_sec"],
        "next_drop_sec": snap["next_drop_sec"],
        "base_spin_cxp": LOCKED_BET_PER_SPIN,
        "biggest_bet_cxp": int(s_row.get("biggest_bet_cxp") or 0),
        "max_multi_used": int(s_row.get("max_multi_used") or 1),
        "selected_profile": selected_profile,
        "effective_spin_cxp": int(round(LOCKED_BET_PER_SPIN * snap["juice_mult"])),
        "juice_mult": snap["juice_mult"],
        "luck_ratio": snap["luck_ratio"],
        "raid_mult": snap["raid_mult"],
        "radar_mult": snap["radar_mult"],
        "radar_dup_guard": snap["radar_dup_guard"],
        "regen_level": snap["regen_level"],
        "bank_level": snap["bank_level"],
        "juice_level": snap["juice_level"],
        "luck_level": snap["luck_level"],
        "raid_level": snap["raid_level"],
        "radar_level": snap["radar_level"],
        "pity": pity_info,
        "bonus_mode": {
            "active": bonus_spins_left > 0,
            "spins_left": bonus_spins_left,
            "current_mult": bonus_mult if bonus_spins_left > 0 else 1,
            "locked_spin_multi": bonus_spin_multi,
            "palette": "fever_overdrive" if bonus_spins_left > 0 else "normal",
        },
        "pending_double_up": pending_double,
        "pending_raid": _sanitize_pending_raid_for_client(pending_raid),
        "community": _serialize_global_pool(pool_row or {}, now_utc),
        "daily_drop_available": not daily_claimed,
        "daily_drop_spins": daily_spins_amt,
        "daily_drop_reset_sec": daily_reset_sec,
        "equipped_skin": s_row["equipped_skin"],
        "unlocked_skins": list(s_row.get("unlocked_skins") or ["vegas_gold"]),
        "equipped_reel_theme": str(s_row.get("equipped_reel_theme") or "arcade_gloss"),
        "unlocked_reel_themes": list(s_row.get("unlocked_reel_themes") or ["arcade_gloss"]),
        "equipped_sfx": str(s_row.get("equipped_sfx") or "arcade_synth"),
        "unlocked_sfx": list(s_row.get("unlocked_sfx") or ["arcade_synth"]),
        "claimed_milestones": list(s_row.get("claimed_milestones") or []),
        "total_pulls": int(s_row["total_pulls"]),
        "total_spins_spent": int(s_row["total_spins_spent"]),
        "total_wins": int(s_row["total_wins"]),
        "total_jackpots": int(s_row["total_jackpots"]),
        "total_raids": int(s_row["total_raids"]),
        "total_fever_rounds": int(s_row.get("total_fever_rounds") or 0),
        "total_double_wins": int(s_row.get("total_double_wins") or 0),
        "total_rare_drops": int(s_row.get("total_rare_drops") or 0),
        "biggest_win_cxp": int(s_row["biggest_win_cxp"]),
        "total_won_cxp": int(s_row["total_won_cxp"]),
        "total_spent_cxp": int(s_row["total_spent_cxp"]),
        "server_ts": int(now_utc.timestamp() * 1000),
    }


def _evaluate_reel_grid(
    reels: list[list[int]],
    prof: dict[str, Any],
    stake_cxp: float,
    fever_mult: int,
    *,
    allow_raid: bool = True,
) -> dict[str, Any]:
    three_mults = prof["three_mult"]
    pair_mults = prof["pair_mult"]
    winning_lines: list[dict[str, Any]] = []
    total_mult = 0.0
    triggers_raid = False
    jackpots_hit = 0
    reel3_tease = False
    has_three = False

    for pdef in PAYLINE_DEFS:
        coords = pdef["coords"]
        s0 = reels[coords[0][0]][coords[0][1]]
        s1 = reels[coords[1][0]][coords[1][1]]
        s2 = reels[coords[2][0]][coords[2][1]]

        if s0 == s1 and s0 in TEASE_SYMBOL_INDICES:
            reel3_tease = True
        elif WILD_IDX in (s0, s1) and (s0 in {3, 6, 7} and s1 in {3, 6, 7}):
            reel3_tease = True

        matched_three_sym: int | None = None
        wild_assisted = False
        if s0 == s1 == s2:
            matched_three_sym = s0
        else:
            non_wilds = [s for s in (s0, s1, s2) if s != WILD_IDX]
            if len(non_wilds) < 3 and all(s in SUBSTITUTABLE_SYMS for s in non_wilds):
                if len(set(non_wilds)) == 1:
                    matched_three_sym = non_wilds[0]
                    wild_assisted = True

        if matched_three_sym is not None:
            has_three = True
            sym_info = SLOT_SYMBOLS_CATALOG[matched_three_sym]
            line_mult = round(float(three_mults[matched_three_sym]) * fever_mult, 3)
            line_cxp = max(1, int(round(stake_cxp * line_mult)))
            is_raid = (matched_three_sym == VAULT_IDX) and allow_raid
            if is_raid:
                triggers_raid = True
            if matched_three_sym == SEVEN_IDX:
                jackpots_hit += 1
            total_mult += line_mult
            winning_lines.append(
                {
                    "line_index": pdef["index"],
                    "line_name": pdef["name"],
                    "color": pdef["color"],
                    "symbol_key": sym_info["key"],
                    "symbol_name": sym_info["name"],
                    "match_count": 3,
                    "cells": [[r, c] for c, r in coords],
                    "multiplier": line_mult,
                    "cxp_payout": line_cxp,
                    "wild_assisted": wild_assisted,
                    "triggers_raid": is_raid,
                }
            )
            continue

        if s0 == s1 and float(pair_mults[s0]) > 0:
            sym_info = SLOT_SYMBOLS_CATALOG[s0]
            pair_mult = round(float(pair_mults[s0]) * fever_mult, 3)
            line_cxp = max(1, int(round(stake_cxp * pair_mult)))
            total_mult += pair_mult
            winning_lines.append(
                {
                    "line_index": pdef["index"],
                    "line_name": f"{pdef['name']} Pair",
                    "color": pdef["color"],
                    "symbol_key": sym_info["key"],
                    "symbol_name": sym_info["name"],
                    "match_count": 2,
                    "cells": [[coords[0][1], coords[0][0]], [coords[1][1], coords[1][0]]],
                    "multiplier": pair_mult,
                    "cxp_payout": line_cxp,
                    "wild_assisted": False,
                    "triggers_raid": False,
                }
            )

    scatter_cells: list[list[int]] = []
    scatter_cols_01 = 0
    for c in range(3):
        for r in range(3):
            if reels[c][r] == SCATTER_IDX:
                scatter_cells.append([r, c])
                if c < 2:
                    scatter_cols_01 += 1
    if scatter_cols_01 >= 2:
        reel3_tease = True

    scatter_count = len(scatter_cells)
    scatter_payout_cxp = 0
    if scatter_count >= 3:
        sm = round(float(prof["scatter_mult"]) * fever_mult, 3)
        scatter_payout_cxp = max(1, int(round(stake_cxp * sm)))
        total_mult += sm

    payout_cxp = sum(int(w["cxp_payout"]) for w in winning_lines) + scatter_payout_cxp
    return {
        "winning_lines": winning_lines,
        "total_multiplier": round(total_mult, 3),
        "payout_cxp": payout_cxp,
        "scatter_count": scatter_count,
        "scatter_cells": scatter_cells,
        "scatter_payout_cxp": scatter_payout_cxp,
        "triggers_raid": triggers_raid,
        "jackpots_hit": jackpots_hit,
        "reel3_tease": reel3_tease,
        "has_three": has_three,
    }


def _reels_to_grid_keys(reels: list[list[int]]) -> list[list[str]]:
    return [
        [SLOT_SYMBOLS_CATALOG[reels[col][row]]["key"] for col in range(3)]
        for row in range(3)
    ]


def _execute_slot_spin_math(
    *,
    profile_key: SlotProfileKey,
    multiplier: int,
    bet_per_spin: int,
    juice_mult: float,
    luck_ratio: float,
    hot_hour_mult: float = 1.0,
    fever_mult: int = 1,
    in_fever: bool = False,
    forced_pity_feature: Literal["vault_raid", "fever_spins", "stacked_wild"] | None = None,
) -> dict[str, Any]:
    prof = VOLATILITY_PROFILES[profile_key]
    eff_luck_ratio = max(0.0, min(1.0, luck_ratio))
    eff_align_chance = prof["align_base"] + (prof["align_max"] - prof["align_base"]) * eff_luck_ratio
    double_line_chance = min(0.35, prof["double_line_base"] + 0.02 * eff_luck_ratio)

    weights = [
        base + (high - base) * eff_luck_ratio
        for base, high in zip(prof["weights_base"], prof["weights_max"])
    ]

    rng = secrets.SystemRandom()
    reels: list[list[int]] = []
    for _ in range(3):
        while True:
            col = rng.choices(range(len(SLOT_SYMBOLS_CATALOG)), weights=weights, k=3)
            if not (col[0] == col[1] == col[2]):
                reels.append(col)
                break

    stacked_wild_col: int | None = None
    if forced_pity_feature == "stacked_wild":
        stacked_wild_col = rng.choice([0, 1])
        reels[stacked_wild_col] = [WILD_IDX, WILD_IDX, WILD_IDX]
    elif forced_pity_feature == "vault_raid":
        pdef = rng.choice(PAYLINE_DEFS)
        for c, r in pdef["coords"]:
            reels[c][r] = VAULT_IDX
    elif forced_pity_feature == "fever_spins":
        cells = rng.sample([(c, r) for c in range(3) for r in range(3)], k=3)
        for c, r in cells:
            reels[c][r] = SCATTER_IDX
    else:
        wild_stack_p = prof["natural_wild_stack_chance"] * (1.0 + 0.12 * eff_luck_ratio)
        if rng.random() < wild_stack_p:
            stacked_wild_col = rng.choice([0, 1, 2])
            reels[stacked_wild_col] = [WILD_IDX, WILD_IDX, WILD_IDX]
        elif rng.random() < eff_align_chance:
            num_lines = 2 if rng.random() < double_line_chance else 1
            sym = rng.choices(
                range(len(SLOT_SYMBOLS_CATALOG)),
                weights=prof["align_weights"],
                k=1,
            )[0]
            if in_fever and sym == VAULT_IDX:
                sym = 3
            chosen_lines = rng.sample(PAYLINE_DEFS, k=num_lines)
            forced_cells = {(c, r) for pdef in chosen_lines for c, r in pdef["coords"]}
            for c, r in forced_cells:
                reels[c][r] = sym
            for c in range(3):
                if reels[c][0] == reels[c][1] == reels[c][2] and sym != WILD_IDX:
                    off_rows = [r for r in range(3) if (c, r) not in forced_cells]
                    if off_rows:
                        r_off = rng.choice(off_rows)
                        alt_syms = [s for s in range(len(SLOT_SYMBOLS_CATALOG)) if s != sym]
                        alt_weights = [weights[s] for s in alt_syms]
                        reels[c][r_off] = rng.choices(alt_syms, weights=alt_weights, k=1)[0]

    stake_cxp = bet_per_spin * multiplier * juice_mult * hot_hour_mult
    eval_res = _evaluate_reel_grid(
        reels, prof, stake_cxp, fever_mult, allow_raid=not in_fever
    )

    near_miss_respin = False
    pre_respin_grid: list[list[str]] | None = None
    if (
        forced_pity_feature is None
        and eval_res["reel3_tease"]
        and not eval_res["has_three"]
        and eval_res["scatter_count"] < 3
        and rng.random() < prof["near_miss_respin_chance"]
    ):
        near_miss_respin = True
        pre_respin_grid = _reels_to_grid_keys(reels)
        while True:
            col2 = rng.choices(range(len(SLOT_SYMBOLS_CATALOG)), weights=weights, k=3)
            if not (col2[0] == col2[1] == col2[2]):
                reels[2] = col2
                break
        eval_res = _evaluate_reel_grid(
            reels, prof, stake_cxp, fever_mult, allow_raid=not in_fever
        )
        eval_res["reel3_tease"] = True

    grid_keys = _reels_to_grid_keys(reels)
    payout_cxp = int(eval_res["payout_cxp"])
    total_mult = float(eval_res["total_multiplier"])
    triggers_raid = bool(eval_res["triggers_raid"])
    jackpots_hit = int(eval_res["jackpots_hit"])
    scatter_count = int(eval_res["scatter_count"])

    fever_spins_awarded = 0
    if not in_fever and scatter_count >= 3:
        fever_spins_awarded = 8 if scatter_count == 3 else (10 if scatter_count == 4 else 12)

    if jackpots_hit > 0 or total_mult >= 15.0:
        win_tier = "jackpot"
    elif triggers_raid:
        win_tier = "raid"
    elif total_mult >= 5.0 or fever_spins_awarded > 0:
        win_tier = "mega"
    elif total_mult >= 1.8:
        win_tier = "big"
    elif payout_cxp > 0:
        win_tier = "win"
    else:
        win_tier = "miss"

    return {
        "profile": profile_key,
        "grid": grid_keys,
        "pre_respin_grid": pre_respin_grid,
        "near_miss_respin": near_miss_respin,
        "stacked_wild_col": stacked_wild_col,
        "winning_lines": eval_res["winning_lines"],
        "scatter_count": scatter_count,
        "scatter_cells": eval_res["scatter_cells"],
        "scatter_payout_cxp": int(eval_res["scatter_payout_cxp"]),
        "fever_spins_awarded": fever_spins_awarded,
        "active_fever_mult": fever_mult if in_fever else 1,
        "total_multiplier": total_mult,
        "payout_cxp": payout_cxp,
        "triggers_raid": triggers_raid,
        "jackpots_hit": jackpots_hit,
        "reel3_tease": bool(eval_res["reel3_tease"]),
        "win_tier": win_tier,
    }


def _generate_pending_raid(multiplier: int, bet_per_spin: int, raid_mult: float) -> dict[str, Any]:
    """Generate 4 hidden Piggy Vaults scaled by `bet_per_spin * multiplier * raid_mult`."""
    rng = secrets.SystemRandom()
    is_mega_board = rng.random() < 0.30
    raw_mults = (
        [0.65, 0.95, 1.30, 2.30]
        if is_mega_board
        else [0.55, 0.75, 1.05, 1.45]
    )
    rng.shuffle(raw_mults)
    vaults: list[dict[str, Any]] = []
    for m in raw_mults:
        amt = max(5, int(round(bet_per_spin * multiplier * raid_mult * m)))
        tier = "mega" if m >= 2.0 else ("gold" if m >= 1.1 else "standard")
        vaults.append({"cxp": amt, "tier": tier})

    return {
        "multiplier": multiplier,
        "bet_per_spin": bet_per_spin,
        "raid_mult": raid_mult,
        "picks_left": 3,
        "opened": [],
        "vaults": vaults,
        "total_won": 0,
    }


def _build_catalog_payload() -> dict[str, Any]:
    profiles_out: dict[str, dict[str, Any]] = {}
    for pk, pdef in VOLATILITY_PROFILES.items():
        syms_for_prof = []
        for idx, base_sym in enumerate(SLOT_SYMBOLS_CATALOG):
            syms_for_prof.append(
                {
                    **base_sym,
                    "three_mult": float(pdef["three_mult"][idx]),
                    "pair_mult": float(pdef["pair_mult"][idx]),
                }
            )
        profiles_out[pk] = {
            "key": pdef["key"],
            "name": pdef["name"],
            "subtitle": pdef["subtitle"],
            "badge": pdef["badge"],
            "accent": pdef["accent"],
            "hit_rate_label": pdef["hit_rate_label"],
            "ceiling_label": pdef["ceiling_label"],
            "tagline": pdef["tagline"],
            "whiff_pity_gain": int(pdef["whiff_pity_gain"]),
            "pity_chest_mult": float(pdef["pity_chest_mult"]),
            "scatter_mult": float(pdef["scatter_mult"]),
            "symbols": syms_for_prof,
        }

    return {
        "locked_bet_per_spin": LOCKED_BET_PER_SPIN,
        "symbols": SLOT_SYMBOLS_CATALOG,
        "profiles": profiles_out,
        "fever_mult_ladder": FEVER_MULT_LADDER,
        "paylines": [
            {
                "index": p["index"],
                "name": p["name"],
                "color": p["color"],
                "cells": [[r, c] for c, r in p["coords"]],
            }
            for p in PAYLINE_DEFS
        ],
        "multi_options": MULTI_SPIN_OPTIONS,
        "upgrades": UPGRADE_TRACKS,
        "skins": CABINET_SKINS,
        "reel_themes": REEL_THEMES,
        "sfx_packs": SFX_PACKS,
        "milestones": [],
    }


async def get_user_slots_summary_for_bot(
    user_id: int,
    display_name: str,
    username: str | None = None,
) -> dict[str, Any] | None:
    """Lightweight helper used by Telegram `/slots` & `/gamble` bot commands."""
    if not db.pool or user_id <= 0:
        return None
    now_utc = datetime.now(timezone.utc)
    try:
        async with db.pool.acquire() as conn:
            async with conn.transaction():
                _, s_row, snap = await _ensure_user_and_slots_row(
                    conn, user_id, display_name, username, now_utc
                )
                pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)
        comm = _serialize_global_pool(pool_row, now_utc)
        return {
            "spins": snap["spins"],
            "bank_capacity": snap["bank_capacity"],
            "regen_batch": snap["regen_batch"],
            "regen_interval_min": snap["regen_interval_min"],
            "next_drop_sec": snap["next_drop_sec"],
            "effective_spin_cxp": int(round(BASE_SPIN_STAKE * snap["juice_mult"])),
            "total_won_cxp": int(s_row["total_won_cxp"]),
            "progressive_pot_cxp": comm["pot_cxp"],
            "hot_hour_remaining_sec": comm["hot_hour_remaining_sec"],
        }
    except Exception as exc:
        logger.warning("Could not fetch slots summary for user %s: %s", user_id, exc)
        return None


# ---------------------------------------------------------------------------
# FASTAPI ENDPOINTS
# ---------------------------------------------------------------------------

@slots_router.get("/state")
async def get_slots_state(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)
        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    return {
        "ok": True,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
        "catalog": _build_catalog_payload(),
        "leaderboard": leaderboard,
    }


@slots_router.post("/profile")
async def select_slots_profile(
    payload: SelectProfileRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)
    prof_key = _normalize_profile_key(payload.profile)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            if int(s_row.get("bonus_spins_left") or 0) > 0:
                raise HTTPException(
                    status_code=400,
                    detail="Finish your active Fever Overdrive spins before switching cabinets!",
                )
            await conn.execute(
                """
                UPDATE slots_user_state
                SET selected_profile = $2,
                    updated_at = $3
                WHERE user_id = $1
                """,
                uid,
                prof_key,
                now_utc,
            )
            s_row["selected_profile"] = prof_key
            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

    return {
        "ok": True,
        "selected_profile": prof_key,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
    }


@slots_router.post("/spin")
async def post_slots_spin(
    payload: SlotSpinRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    req_mult = int(payload.multiplier)
    if req_mult not in MULTI_SPIN_OPTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid multi-spin multiplier (choose from {MULTI_SPIN_OPTIONS}).",
        )

    req_profile = _normalize_profile_key(payload.profile)
    bet_per_spin = LOCKED_BET_PER_SPIN
    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    progressive_won_cxp = 0
    rare_drop: dict[str, Any] | None = None
    symm_tax_triggered = False

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, snap = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )

            existing_raid = _parse_json_dict(s_row.get("pending_raid"))
            if existing_raid and int(existing_raid.get("picks_left", 0)) > 0:
                raise HTTPException(
                    status_code=400,
                    detail="Smash your open Piggy Vaults first before spinning again!",
                )

            bonus_spins_before = max(0, int(s_row.get("bonus_spins_left") or 0))
            in_fever = bonus_spins_before > 0

            if in_fever:
                # Fever Overdrive Mode: 0 CXP & 0 Spin Bank cost; locked to triggering gear & profile!
                mult = max(1, int(s_row.get("bonus_spin_multi") or 1))
                active_profile = _normalize_profile_key(s_row.get("selected_profile"))
                active_fever_mult = max(2, int(s_row.get("bonus_mult") or 2))
                total_bet_cxp = 0
                spins_spent_now = 0
            else:
                mult = req_mult
                active_profile = req_profile
                active_fever_mult = 1
                total_bet_cxp = bet_per_spin * mult
                spins_spent_now = mult

                cur_spins = int(snap["spins"])
                if cur_spins < mult:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Not enough spins for {mult}× Multi-Spin (you have {cur_spins} spins).",
                    )
                cur_cxp = int(u_row.get("cxp") or 0)
                if cur_cxp < total_bet_cxp:
                    raise HTTPException(
                        status_code=400,
                        detail=(
                            f"Not enough CXP for a {total_bet_cxp:,} CXP wager "
                            f"({bet_per_spin:,} CXP × {mult}×) — you have {cur_cxp:,} CXP."
                        ),
                    )

            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=True)
            comm_snap = _serialize_global_pool(pool_row, now_utc)
            hot_hour_active = bool(comm_snap["hot_hour_active"])
            hot_hour_mult = HOT_HOUR_PAYOUT_BOOST if hot_hour_active else 1.0
            hot_hour_bonus_spin = (
                1
                if (
                    not in_fever
                    and hot_hour_active
                    and secrets.SystemRandom().random() < HOT_HOUR_BONUS_SPIN_CHANCE
                )
                else 0
            )

            # Skim 1.5% of paid spin wagers into Live Progressive Community Pot
            if total_bet_cxp > 0:
                skim_cxp = max(3, int(round(total_bet_cxp * PROGRESSIVE_SKIM_RATE)))
                pool_row["pot_cxp"] = int(pool_row["pot_cxp"]) + skim_cxp
                pool_row["total_contributed_cxp"] = int(pool_row["total_contributed_cxp"]) + skim_cxp
                await conn.execute(
                    """
                    UPDATE slots_progressive_pool
                    SET pot_cxp = $1,
                        total_contributed_cxp = $2,
                        updated_at = $3
                    WHERE id = 1
                    """,
                    pool_row["pot_cxp"],
                    pool_row["total_contributed_cxp"],
                    now_utc,
                )

            prof_def = VOLATILITY_PROFILES[active_profile]
            dry_pts = max(0, int(s_row.get("dry_streak_pts") or 0))
            pity_target_pts = 100 * mult
            pity_triggered = False
            pity_feature: Literal["vault_raid", "fever_spins", "stacked_wild"] | None = None
            pity_chest_cxp = 0

            if not in_fever and dry_pts >= pity_target_pts:
                dry_pts -= pity_target_pts
                pity_triggered = True
                pity_feature = secrets.SystemRandom().choices(
                    ["vault_raid", "fever_spins", "stacked_wild"],
                    weights=[55, 12, 33],
                    k=1,
                )[0]  # type: ignore[assignment]
                pity_chest_cxp = max(
                    25,
                    int(round(prof_def["pity_chest_mult"] * total_bet_cxp * snap["raid_mult"])),
                )

            outcome = _execute_slot_spin_math(
                profile_key=active_profile,
                multiplier=mult,
                bet_per_spin=bet_per_spin,
                juice_mult=snap["juice_mult"],
                luck_ratio=snap["luck_ratio"],
                hot_hour_mult=hot_hour_mult,
                fever_mult=active_fever_mult,
                in_fever=in_fever,
                forced_pity_feature=pity_feature,
            )

            reel_cxp = int(outcome["payout_cxp"])

            # Update Dry-Streak Pity Meter on normal paid spins
            pity_gained_pts = 0
            if not in_fever and not pity_triggered:
                if (
                    outcome["triggers_raid"]
                    or int(outcome["fever_spins_awarded"]) > 0
                    or int(outcome["jackpots_hit"]) > 0
                    or outcome["stacked_wild_col"] is not None
                ):
                    dry_pts = 0
                elif reel_cxp == 0:
                    pity_gained_pts = int(prof_def["whiff_pity_gain"]) * mult
                    dry_pts += pity_gained_pts
                elif reel_cxp < total_bet_cxp:
                    pity_gained_pts = int(prof_def["micro_pity_gain"]) * mult
                    dry_pts += pity_gained_pts

            # Update Mode-Shift Fever Overdrive state
            fever_extra_spins_won = 0
            if in_fever:
                rem_fever = max(0, bonus_spins_before - 1)
                extra_used = max(0, int(s_row.get("bonus_extra_granted") or 0))
                if int(outcome["scatter_count"]) >= 3 and extra_used < FEVER_MAX_EXTRA_SPINS:
                    fever_extra_spins_won = 2
                    rem_fever += 2
                    extra_used += 2
                if rem_fever <= 0:
                    new_bonus_spins_left = 0
                    new_bonus_mult = 1
                    new_bonus_spin_multi = 1
                    new_bonus_extra = 0
                else:
                    new_bonus_spins_left = rem_fever
                    new_bonus_spin_multi = mult
                    new_bonus_extra = extra_used
                    if reel_cxp > 0:
                        try:
                            cur_step = FEVER_MULT_LADDER.index(active_fever_mult)
                        except ValueError:
                            cur_step = 0
                        next_step = min(len(FEVER_MULT_LADDER) - 1, cur_step + 1)
                        new_bonus_mult = FEVER_MULT_LADDER[next_step]
                    else:
                        new_bonus_mult = FEVER_MULT_LADDER[0]
                fever_triggered_now = 0
            else:
                awarded_fever = int(outcome["fever_spins_awarded"])
                if awarded_fever > 0:
                    new_bonus_spins_left = awarded_fever
                    new_bonus_mult = FEVER_MULT_LADDER[0]
                    new_bonus_spin_multi = mult
                    new_bonus_extra = 0
                    fever_triggered_now = 1
                else:
                    new_bonus_spins_left = 0
                    new_bonus_mult = 1
                    new_bonus_spin_multi = 1
                    new_bonus_extra = 0
                    fever_triggered_now = 0

            # Progressive Community Jackpot check on 777 hits (identical EV per CXP across all 3 profiles)
            if not in_fever and int(outcome["jackpots_hit"]) > 0:
                cond_p = min(0.95, float(prof_def["progressive_jp_cond_prob"]) * mult)
                if secrets.SystemRandom().random() < cond_p:
                    progressive_won_cxp = int(pool_row["pot_cxp"])
                    seed_v = int(pool_row["seed_cxp"] or PROGRESSIVE_SEED_CXP)
                    pool_row["pot_cxp"] = seed_v
                    pool_row["total_popped_count"] = int(pool_row["total_popped_count"]) + 1
                    pool_row["last_winner_user_id"] = uid
                    pool_row["last_winner_name"] = disp[:120]
                    pool_row["last_won_cxp"] = progressive_won_cxp
                    pool_row["last_won_at"] = now_utc
                    await conn.execute(
                        """
                        UPDATE slots_progressive_pool
                        SET pot_cxp = $1,
                            total_popped_count = $2,
                            last_winner_user_id = $3,
                            last_winner_name = $4,
                            last_won_cxp = $5,
                            last_won_at = $6,
                            updated_at = $6
                        WHERE id = 1
                        """,
                        seed_v,
                        pool_row["total_popped_count"],
                        uid,
                        disp[:120],
                        progressive_won_cxp,
                        now_utc,
                    )

            cur_spins = int(snap["spins"])
            bank_cap = snap["bank_capacity"]
            was_at_or_above_cap = cur_spins >= bank_cap
            new_spins = cur_spins - spins_spent_now + hot_hour_bonus_spin

            if new_spins >= bank_cap:
                new_regen_anchor = now_utc
            elif was_at_or_above_cap and spins_spent_now > 0:
                new_regen_anchor = now_utc
            else:
                new_regen_anchor = snap["last_regen_at"]

            new_pending_raid = (
                _generate_pending_raid(mult, bet_per_spin, snap["raid_mult"])
                if outcome["triggers_raid"]
                else None
            )

            # Voluntary Double-or-Dust eligibility (mid-sized+ paid spin wins outside Raid / Fever / Progressive)
            new_pending_double: dict[str, Any] | None = None
            if (
                not in_fever
                and not outcome["triggers_raid"]
                and new_bonus_spins_left == 0
                and progressive_won_cxp == 0
                and reel_cxp >= max(125, int(round(total_bet_cxp * 0.50)))
            ):
                new_pending_double = {
                    "amount": reel_cxp,
                    "initial_amount": reel_cxp,
                    "flips_done": 0,
                    "flips_left": DOUBLE_UP_MAX_FLIPS,
                    "expires_at": (now_utc + timedelta(seconds=DOUBLE_UP_WINDOW_SEC)).isoformat(),
                }

            net_reel_delta = reel_cxp - total_bet_cxp
            total_immediate_cxp = reel_cxp + pity_chest_cxp + progressive_won_cxp
            is_win = (
                1
                if (
                    reel_cxp > total_bet_cxp
                    or fever_triggered_now > 0
                    or outcome["triggers_raid"]
                    or progressive_won_cxp > 0
                )
                else 0
            )
            new_biggest = max(int(s_row["biggest_win_cxp"]), total_immediate_cxp)
            new_biggest_bet = max(int(s_row.get("biggest_bet_cxp") or 0), total_bet_cxp)
            new_max_multi = max(int(s_row.get("max_multi_used") or 1), mult)

            await conn.execute(
                """
                UPDATE slots_user_state
                SET spins = $2,
                    last_regen_at = $3,
                    selected_profile = $4,
                    dry_streak_pts = $5,
                    bonus_spins_left = $6,
                    bonus_mult = $7,
                    bonus_spin_multi = $8,
                    bonus_extra_granted = $9,
                    pending_double_up = $10::jsonb,
                    pending_raid = $11::jsonb,
                    total_pulls = total_pulls + 1,
                    total_spins_spent = total_spins_spent + $12,
                    total_wins = total_wins + $13,
                    total_jackpots = total_jackpots + $14,
                    total_raids = total_raids + $15,
                    total_fever_rounds = COALESCE(total_fever_rounds, 0) + $16,
                    biggest_win_cxp = $17,
                    total_won_cxp = total_won_cxp + $18,
                    total_spent_cxp = total_spent_cxp + $19,
                    last_bet_cxp = $20,
                    biggest_bet_cxp = $21,
                    max_multi_used = $22,
                    updated_at = $23
                WHERE user_id = $1
                """,
                uid,
                new_spins,
                new_regen_anchor,
                active_profile,
                dry_pts,
                new_bonus_spins_left,
                new_bonus_mult,
                new_bonus_spin_multi,
                new_bonus_extra,
                json.dumps(new_pending_double) if new_pending_double else None,
                json.dumps(new_pending_raid) if new_pending_raid else None,
                spins_spent_now,
                is_win,
                int(outcome["jackpots_hit"]),
                1 if outcome["triggers_raid"] else 0,
                fever_triggered_now,
                new_biggest,
                total_immediate_cxp,
                total_bet_cxp,
                bet_per_spin,
                new_biggest_bet,
                new_max_multi,
                now_utc,
            )

            s_row["spins"] = new_spins
            s_row["last_regen_at"] = new_regen_anchor
            s_row["selected_profile"] = active_profile
            s_row["dry_streak_pts"] = dry_pts
            s_row["bonus_spins_left"] = new_bonus_spins_left
            s_row["bonus_mult"] = new_bonus_mult
            s_row["bonus_spin_multi"] = new_bonus_spin_multi
            s_row["bonus_extra_granted"] = new_bonus_extra
            s_row["pending_double_up"] = new_pending_double
            s_row["pending_raid"] = new_pending_raid
            s_row["total_pulls"] = int(s_row["total_pulls"]) + 1
            s_row["total_spins_spent"] = int(s_row["total_spins_spent"]) + spins_spent_now
            s_row["total_wins"] = int(s_row["total_wins"]) + is_win
            s_row["total_jackpots"] = int(s_row["total_jackpots"]) + int(outcome["jackpots_hit"])
            s_row["total_raids"] = int(s_row["total_raids"]) + (1 if outcome["triggers_raid"] else 0)
            s_row["total_fever_rounds"] = int(s_row.get("total_fever_rounds") or 0) + fever_triggered_now
            s_row["biggest_win_cxp"] = new_biggest
            s_row["total_won_cxp"] = int(s_row["total_won_cxp"]) + total_immediate_cxp
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + total_bet_cxp
            s_row["last_bet_cxp"] = bet_per_spin
            s_row["biggest_bet_cxp"] = new_biggest_bet
            s_row["max_multi_used"] = new_max_multi

            if in_fever:
                spin_sub = "fever_win" if reel_cxp > 0 else "push"
                record_zero_flag = False
            elif reel_cxp == 0:
                spin_sub = "loss"
                record_zero_flag = True
            elif net_reel_delta > 0:
                spin_sub = "win"
                record_zero_flag = True
            elif net_reel_delta < 0:
                spin_sub = "partial"
                record_zero_flag = True
            else:
                spin_sub = "push"
                record_zero_flag = True

            new_bal = await _apply_slots_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=net_reel_delta,
                sub_type=spin_sub,
                metadata={
                    "profile": active_profile,
                    "bet_per_spin": bet_per_spin,
                    "bet": total_bet_cxp,
                    "spins": mult,
                    "payout": reel_cxp,
                    "net": net_reel_delta,
                    "multiplier": outcome["total_multiplier"],
                    "fever_mult": active_fever_mult if in_fever else 1,
                    "winning_lines": len(outcome["winning_lines"]),
                },
                record_zero=record_zero_flag,
            )
            u_row["cxp"] = new_bal

            if pity_chest_cxp > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=pity_chest_cxp,
                    sub_type="pity_bonus",
                    metadata={
                        "profile": active_profile,
                        "feature": pity_feature,
                        "spins": mult,
                    },
                )
                u_row["cxp"] = new_bal

            if progressive_won_cxp > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=progressive_won_cxp,
                    sub_type="progressive_jackpot",
                    metadata={
                        "profile": active_profile,
                        "spins": mult,
                        "pot_cxp": progressive_won_cxp,
                    },
                )
                u_row["cxp"] = new_bal

            # 10% Smug Confetti Easter Egg: confiscate 1 CXP on Jackpots and wire straight to symm!
            if (
                (int(outcome["jackpots_hit"]) > 0 or outcome["win_tier"] == "jackpot")
                and uid != SYMM_OWNER_USER_ID
                and int(u_row["cxp"] or 0) >= 1
                and secrets.randbelow(10) == 0
            ):
                symm_tax_triggered = True
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-1,
                    sub_type="symm_jackpot_tax",
                    counterparty_id=SYMM_OWNER_USER_ID,
                    metadata={"note": "Smug Confetti 1-CXP Jackpot Symmetry Tax"},
                )
                u_row["cxp"] = new_bal

                symm_exists = await conn.fetchval(
                    "SELECT 1 FROM users WHERE user_id = $1", SYMM_OWNER_USER_ID
                )
                if symm_exists:
                    await _apply_slots_cxp_delta_in_tx(
                        conn,
                        user_id=SYMM_OWNER_USER_ID,
                        delta_cxp=1,
                        sub_type="symm_jackpot_tax_recv",
                        counterparty_id=uid,
                        metadata={"from_user": disp, "note": "Smug 1-CXP Jackpot Symmetry Tax"},
                    )

            # Non-CXP Chase Loot Table Roll on paid spins
            if not in_fever:
                rare_drop = await _roll_non_cxp_chase_drop_in_tx(
                    conn,
                    uid,
                    s_row,
                    mult,
                    snap["luck_ratio"],
                    now_utc,
                    radar_mult=snap["radar_mult"],
                    radar_dup_guard=snap["radar_dup_guard"],
                )

            # Milestones have been migrated to global Achievements (achievements_engine.py)
            new_milestones: list[dict[str, Any]] = []

    prof_label = VOLATILITY_PROFILES[active_profile]["name"]
    is_jackpot = int(outcome["jackpots_hit"]) > 0

    if progressive_won_cxp > 0:
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_progressive",
            summary=(
                f"{disp} cracked the Symm Slots Progressive Community Jackpot for "
                f"+{progressive_won_cxp:,} CXP on {prof_label}!"
            ),
            metadata={
                "pot_cxp": progressive_won_cxp,
                "reel_cxp": reel_cxp,
                "profile": active_profile,
                "multiplier": mult,
            },
            importance=5,
        )
        schedule_group_announcement(
            announce_slots_jackpot_or_megawin(
                uid,
                disp,
                is_jackpot=True,
                payout_cxp=progressive_won_cxp + reel_cxp,
                bet_per_spin=bet_per_spin,
                multiplier=mult,
                is_raid=False,
                profile_name=prof_label,
                is_progressive=True,
            )
        )
    elif is_jackpot or (reel_cxp >= 8000 and reel_cxp > total_bet_cxp):
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_jackpot" if is_jackpot else "slots_megawin",
            summary=(
                f"{disp} hit a {'777 JACKPOT' if is_jackpot else 'Mega Win'} of +{reel_cxp:,} CXP "
                f"on Symm Slots ({prof_label} • {bet_per_spin:,} CXP × {mult}×)!"
            ),
            metadata={
                "payout_cxp": reel_cxp,
                "profile": active_profile,
                "bet_per_spin": bet_per_spin,
                "multiplier": mult,
                "is_jackpot": is_jackpot,
            },
            importance=5 if is_jackpot else 4,
        )
        schedule_group_announcement(
            announce_slots_jackpot_or_megawin(
                uid,
                disp,
                is_jackpot=is_jackpot,
                payout_cxp=reel_cxp,
                bet_per_spin=bet_per_spin,
                multiplier=mult,
                is_raid=False,
                profile_name=prof_label,
            )
        )

    if rare_drop:
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_rare_drop",
            summary=f"{disp} pulled a rare Symm Slots drop: {rare_drop['title']}!",
            metadata=rare_drop,
            importance=5 if rare_drop.get("announce") else 4,
        )
        if rare_drop.get("announce"):
            schedule_group_announcement(
                announce_slots_rare_drop(
                    uid,
                    disp,
                    drop_badge=str(rare_drop["badge"]),
                    drop_title=str(rare_drop["title"]),
                    drop_subtitle=str(rare_drop["subtitle"]),
                )
            )

    _schedule_slots_achievements(uid, disp)

    net_delta_out = net_reel_delta + pity_chest_cxp + progressive_won_cxp - (1 if symm_tax_triggered else 0)

    return {
        "ok": True,
        "spin": {
            "multiplier": mult,
            "bet_per_spin": bet_per_spin,
            "total_bet_cxp": total_bet_cxp,
            "is_fever_spin": in_fever,
            "fever_extra_spins_won": fever_extra_spins_won,
            "net_cxp_delta": net_delta_out,
            "stake_value_cxp": int(round(bet_per_spin * mult * snap["juice_mult"] * hot_hour_mult)),
            **outcome,
            "pity_triggered": pity_triggered,
            "pity_feature": pity_feature,
            "pity_chest_cxp": pity_chest_cxp,
            "pity_gained_pct": int(round(pity_gained_pts / max(1, mult))),
            "progressive_won_cxp": progressive_won_cxp,
            "hot_hour_active": hot_hour_active,
            "hot_hour_bonus_spin": hot_hour_bonus_spin,
            "symm_tax_triggered": symm_tax_triggered,
            "rare_drop": rare_drop,
        },
        "new_milestones": new_milestones,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
    }


@slots_router.post("/double")
async def post_slots_double_up(
    payload: DoubleUpRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)
            dbl = _sanitize_pending_double_up(s_row.get("pending_double_up"), now_utc)

            if payload.action == "collect":
                await conn.execute(
                    "UPDATE slots_user_state SET pending_double_up = NULL, updated_at = $2 WHERE user_id = $1",
                    uid,
                    now_utc,
                )
                s_row["pending_double_up"] = None
                return {
                    "ok": True,
                    "action": "collect",
                    "won": None,
                    "outcome_side": None,
                    "payout_cxp": int(dbl["amount"]) if dbl else 0,
                    "net_delta_cxp": 0,
                    "flips_done": int(dbl["flips_done"]) if dbl else 0,
                    "flips_left": 0,
                    "new_milestones": [],
                    "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
                }

            if not dbl:
                await conn.execute(
                    "UPDATE slots_user_state SET pending_double_up = NULL, updated_at = $2 WHERE user_id = $1",
                    uid,
                    now_utc,
                )
                s_row["pending_double_up"] = None
                raise HTTPException(
                    status_code=400,
                    detail="Double-or-Dust window expired — your spin payout is safely banked!",
                )

            cur_amt = int(dbl["amount"])
            cur_cxp = int(u_row.get("cxp") or 0)
            if cur_cxp < cur_amt:
                await conn.execute(
                    "UPDATE slots_user_state SET pending_double_up = NULL, updated_at = $2 WHERE user_id = $1",
                    uid,
                    now_utc,
                )
                s_row["pending_double_up"] = None
                raise HTTPException(
                    status_code=400,
                    detail="Not enough CXP in balance to risk that payout anymore.",
                )

            won = secrets.randbelow(2) == 1
            other_side = "cyan" if payload.choice == "gold" else "gold"
            outcome_side = payload.choice if won else other_side
            flips_done = int(dbl["flips_done"]) + 1
            flips_left = max(0, int(dbl["flips_left"]) - 1)

            if won:
                new_pot = cur_amt * 2
                next_dbl = (
                    {
                        "amount": new_pot,
                        "initial_amount": int(dbl["initial_amount"]),
                        "flips_done": flips_done,
                        "flips_left": flips_left,
                        "expires_at": (now_utc + timedelta(seconds=DOUBLE_UP_WINDOW_SEC)).isoformat(),
                    }
                    if flips_left > 0
                    else None
                )
                new_biggest = max(int(s_row["biggest_win_cxp"]), new_pot)
                await conn.execute(
                    """
                    UPDATE slots_user_state
                    SET pending_double_up = $2::jsonb,
                        biggest_win_cxp = $3,
                        total_won_cxp = total_won_cxp + $4,
                        total_double_wins = COALESCE(total_double_wins, 0) + 1,
                        updated_at = $5
                    WHERE user_id = $1
                    """,
                    uid,
                    json.dumps(next_dbl) if next_dbl else None,
                    new_biggest,
                    cur_amt,
                    now_utc,
                )
                s_row["pending_double_up"] = next_dbl
                s_row["biggest_win_cxp"] = new_biggest
                s_row["total_won_cxp"] = int(s_row["total_won_cxp"]) + cur_amt
                s_row["total_double_wins"] = int(s_row.get("total_double_wins") or 0) + 1

                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=cur_amt,
                    sub_type="double_up_win",
                    metadata={
                        "bet": cur_amt,
                        "flip_number": flips_done,
                        "choice": payload.choice,
                        "new_pot": new_pot,
                    },
                )
                u_row["cxp"] = new_bal
                payout_out = new_pot
                delta_out = cur_amt
            else:
                await conn.execute(
                    """
                    UPDATE slots_user_state
                    SET pending_double_up = NULL,
                        total_won_cxp = GREATEST(0, total_won_cxp - $2),
                        updated_at = $3
                    WHERE user_id = $1
                    """,
                    uid,
                    cur_amt,
                    now_utc,
                )
                s_row["pending_double_up"] = None
                s_row["total_won_cxp"] = max(0, int(s_row["total_won_cxp"]) - cur_amt)
                flips_left = 0

                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-cur_amt,
                    sub_type="double_up_loss",
                    metadata={
                        "bet": cur_amt,
                        "flip_number": flips_done,
                        "choice": payload.choice,
                    },
                )
                u_row["cxp"] = new_bal
                payout_out = 0
                delta_out = -cur_amt

            # Milestones have been migrated to global Achievements (achievements_engine.py)
            new_milestones: list[dict[str, Any]] = []

    _schedule_slots_achievements(uid, disp)

    return {
        "ok": True,
        "action": "flip",
        "won": won,
        "choice": payload.choice,
        "outcome_side": outcome_side,
        "payout_cxp": payout_out,
        "net_delta_cxp": delta_out,
        "flips_done": flips_done,
        "flips_left": flips_left,
        "new_milestones": new_milestones,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
    }


@slots_router.post("/raid")
async def post_slots_vault_raid(
    payload: VaultRaidPickRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)
    hot_hour_ignited = False
    should_announce_hot_hour = False

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            raid = _parse_json_dict(s_row.get("pending_raid"))
            if not raid or int(raid.get("picks_left", 0)) <= 0:
                raise HTTPException(
                    status_code=400, detail="No active Piggy Vault Raid right now."
                )

            opened_list: list[dict[str, Any]] = list(raid.get("opened") or [])
            opened_indices = {int(x["index"]) for x in opened_list}
            vaults = list(raid["vaults"])
            picks_left = int(raid["picks_left"])

            picked_now: list[dict[str, Any]] = []
            if payload.vault_index == -1:
                remaining = [i for i in range(4) if i not in opened_indices]
                chosen = remaining[:picks_left]
            else:
                if payload.vault_index in opened_indices:
                    raise HTTPException(
                        status_code=400, detail="That Piggy Vault is already smashed!"
                    )
                chosen = [int(payload.vault_index)]

            for idx in chosen:
                v = vaults[idx]
                entry = {"index": idx, "cxp": int(v["cxp"]), "tier": v["tier"]}
                opened_list.append(entry)
                opened_indices.add(idx)
                picked_now.append(entry)
                picks_left -= 1

            total_won = sum(int(x["cxp"]) for x in opened_list)
            raid["opened"] = opened_list
            raid["picks_left"] = picks_left
            raid["total_won"] = total_won

            raid_completed = picks_left <= 0
            unpicked_reveal: list[dict[str, Any]] = []
            if raid_completed:
                for idx in range(4):
                    if idx not in opened_indices:
                        unpicked_reveal.append(
                            {
                                "index": idx,
                                "cxp": int(vaults[idx]["cxp"]),
                                "tier": vaults[idx]["tier"],
                            }
                        )

            new_biggest = max(
                int(s_row["biggest_win_cxp"]),
                total_won if raid_completed else 0,
            )
            added_cxp = total_won if raid_completed else 0

            await conn.execute(
                """
                UPDATE slots_user_state
                SET pending_raid = $2::jsonb,
                    biggest_win_cxp = $3,
                    total_won_cxp = total_won_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                None if raid_completed else json.dumps(raid),
                new_biggest,
                added_cxp,
                now_utc,
            )
            s_row["pending_raid"] = None if raid_completed else raid
            s_row["biggest_win_cxp"] = new_biggest
            s_row["total_won_cxp"] = int(s_row["total_won_cxp"]) + added_cxp

            # Chain-Reaction 15-Minute Community Hot Hour when a Mega Piggy Safe is cracked!
            cracked_mega_safe = raid_completed and any(
                x.get("tier") == "mega" for x in opened_list
            )
            pool_row = await _get_or_init_global_pool(
                conn, now_utc, for_update=cracked_mega_safe
            )
            if cracked_mega_safe:
                hot_hour_ignited = True
                new_hh_until = now_utc + timedelta(minutes=HOT_HOUR_DURATION_MINUTES)
                last_ann = pool_row.get("hot_hour_announced_at")
                if last_ann is None or (
                    now_utc - _ensure_utc(last_ann, now_utc - timedelta(hours=1))
                ).total_seconds() >= HOT_HOUR_ANNOUNCE_COOLDOWN_SEC:
                    should_announce_hot_hour = True
                    ann_ts = now_utc
                else:
                    ann_ts = last_ann

                pool_row["hot_hour_until"] = new_hh_until
                pool_row["hot_hour_triggered_by_id"] = uid
                pool_row["hot_hour_triggered_by_name"] = disp[:120]
                pool_row["hot_hour_announced_at"] = ann_ts
                await conn.execute(
                    """
                    UPDATE slots_progressive_pool
                    SET hot_hour_until = $1,
                        hot_hour_triggered_by_id = $2,
                        hot_hour_triggered_by_name = $3,
                        hot_hour_announced_at = $4,
                        updated_at = $5
                    WHERE id = 1
                    """,
                    new_hh_until,
                    uid,
                    disp[:120],
                    ann_ts,
                    now_utc,
                )

            new_milestones: list[dict[str, Any]] = []
            if raid_completed and total_won > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=total_won,
                    sub_type="vault_raid",
                    metadata={
                        "multiplier": int(raid.get("multiplier", 1)),
                        "payout": total_won,
                        "hot_hour_ignited": hot_hour_ignited,
                    },
                )
                u_row["cxp"] = new_bal

    if hot_hour_ignited:
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_hot_hour",
            summary=(
                f"{disp} cracked a Mega Piggy Safe (+{total_won:,} CXP) and ignited a "
                f"15-minute Symm Slots Hot Hour across symm.city!"
            ),
            metadata={"payout_cxp": total_won, "duration_minutes": HOT_HOUR_DURATION_MINUTES},
            importance=5,
        )
        if should_announce_hot_hour:
            schedule_group_announcement(
                announce_slots_hot_hour(
                    uid,
                    disp,
                    raid_payout_cxp=total_won,
                    duration_minutes=HOT_HOUR_DURATION_MINUTES,
                )
            )
    elif raid_completed and total_won >= 5000:
        r_bet = int(raid.get("bet_per_spin", LOCKED_BET_PER_SPIN))
        r_mult = int(raid.get("multiplier", 1))
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_vault_raid",
            summary=f"{disp} smashed the Symm Slots Piggy Vaults for +{total_won:,} CXP ({r_bet:,} CXP × {r_mult}×)!",
            metadata={"payout_cxp": total_won, "bet_per_spin": r_bet, "multiplier": r_mult},
            importance=4,
        )
        schedule_group_announcement(
            announce_slots_jackpot_or_megawin(
                uid,
                disp,
                is_jackpot=False,
                payout_cxp=total_won,
                bet_per_spin=r_bet,
                multiplier=r_mult,
                is_raid=True,
            )
        )
    if raid_completed:
        _schedule_slots_achievements(uid, disp)

    return {
        "ok": True,
        "picked": picked_now,
        "raid_completed": raid_completed,
        "total_raid_cxp": total_won,
        "hot_hour_ignited": hot_hour_ignited,
        "missed_safes": unpicked_reveal,
        "new_milestones": new_milestones,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
    }


@slots_router.post("/upgrade")
async def buy_slots_upgrade(
    payload: SlotUpgradeRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    track_def = UPGRADE_TRACKS.get(payload.track)
    if not track_def:
        raise HTTPException(status_code=400, detail="Unknown upgrade track.")

    col_map = {
        "regen": "regen_level",
        "bank": "bank_level",
        "juice": "juice_level",
        "luck": "luck_level",
        "raid": "raid_level",
        "radar": "radar_level",
    }
    col_name = col_map[payload.track]

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, snap = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            cur_lvl = int(snap[col_name])
            tiers = track_def["tiers"]
            if cur_lvl + 1 >= len(tiers):
                raise HTTPException(status_code=400, detail="This upgrade is already MAXED!")

            next_tier = tiers[cur_lvl + 1]
            cost = int(next_tier["cost"])
            cur_cxp = int(u_row.get("cxp") or 0)
            if cur_cxp < cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                )

            bonus_spins = 0
            if payload.track == "bank":
                old_cap = int(tiers[cur_lvl]["capacity"])
                new_cap = int(next_tier["capacity"])
                bonus_spins = max(0, new_cap - old_cap)

            new_spins = int(snap["spins"]) + bonus_spins

            await conn.execute(
                f"""
                UPDATE slots_user_state
                SET {col_name} = $2,
                    spins = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                cur_lvl + 1,
                new_spins,
                cost,
                now_utc,
            )
            s_row[col_name] = cur_lvl + 1
            s_row["spins"] = new_spins
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + cost

            new_bal = await _apply_slots_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=-cost,
                sub_type="upgrade_buy",
                metadata={
                    "track": payload.track,
                    "new_level": cur_lvl + 1,
                    "tier_name": next_tier["name"],
                    "bonus_spins": bonus_spins,
                },
            )
            u_row["cxp"] = new_bal
            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    return {
        "ok": True,
        "upgraded_track": payload.track,
        "new_level": cur_lvl + 1,
        "tier_name": next_tier["name"],
        "cost_cxp": cost,
        "bonus_spins": bonus_spins,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
        "leaderboard": leaderboard,
    }


@slots_router.post("/daily-drop")
async def claim_daily_spin_drop(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)
    today_utc = now_utc.date()

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, snap = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            if s_row.get("daily_drop_date") == today_utc:
                raise HTTPException(
                    status_code=400,
                    detail="You already claimed today's Daily Spin Drop! Come back after 00:00 UTC.",
                )

            bonus_spins = _get_daily_drop_spins(uid, today_utc)
            new_spins = int(snap["spins"]) + bonus_spins
            new_anchor = (
                now_utc if new_spins >= snap["bank_capacity"] else snap["last_regen_at"]
            )

            await conn.execute(
                """
                UPDATE slots_user_state
                SET spins = $2,
                    last_regen_at = $3,
                    daily_drop_date = $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                new_spins,
                new_anchor,
                today_utc,
                now_utc,
            )
            s_row["spins"] = new_spins
            s_row["last_regen_at"] = new_anchor
            s_row["daily_drop_date"] = today_utc
            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

    return {
        "ok": True,
        "spins_added": bonus_spins,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
    }


@slots_router.post("/skin")
async def buy_or_equip_cabinet_skin(
    payload: EquipSkinRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    skin = SKIN_BY_KEY.get(payload.skin_key)
    if not skin:
        raise HTTPException(status_code=400, detail="Unknown cabinet skin.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            unlocked = list(s_row.get("unlocked_skins") or ["vegas_gold"])
            already_owned = payload.skin_key in unlocked
            if not already_owned and skin.get("reel_drop_only"):
                raise HTTPException(
                    status_code=400,
                    detail="This exclusive cabinet skin cannot be bought — win it as a rare Reel Drop!",
                )
            cost = 0 if already_owned else int(skin["cost"])

            if not already_owned:
                cur_cxp = int(u_row.get("cxp") or 0)
                if cur_cxp < cost:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                    )
                unlocked.append(payload.skin_key)

            await conn.execute(
                """
                UPDATE slots_user_state
                SET unlocked_skins = $2::text[],
                    equipped_skin = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                unlocked,
                payload.skin_key,
                cost,
                now_utc,
            )
            s_row["unlocked_skins"] = unlocked
            s_row["equipped_skin"] = payload.skin_key
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + cost

            if cost > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-cost,
                    sub_type="skin_buy",
                    metadata={"skin_key": payload.skin_key},
                )
                u_row["cxp"] = new_bal

            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    _schedule_slots_achievements(uid, disp)
    return {
        "ok": True,
        "purchased": not already_owned,
        "cost_cxp": cost,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
        "leaderboard": leaderboard,
    }


@slots_router.post("/reel-theme")
async def buy_or_equip_reel_theme(
    payload: EquipReelThemeRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    theme = REEL_THEME_BY_KEY.get(payload.theme_key)
    if not theme:
        raise HTTPException(status_code=400, detail="Unknown reel art theme.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            unlocked = list(s_row.get("unlocked_reel_themes") or ["arcade_gloss"])
            already_owned = payload.theme_key in unlocked
            cost = 0 if already_owned else int(theme["cost"])

            if not already_owned:
                cur_cxp = int(u_row.get("cxp") or 0)
                if cur_cxp < cost:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                    )
                unlocked.append(payload.theme_key)

            await conn.execute(
                """
                UPDATE slots_user_state
                SET unlocked_reel_themes = $2::text[],
                    equipped_reel_theme = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                unlocked,
                payload.theme_key,
                cost,
                now_utc,
            )
            s_row["unlocked_reel_themes"] = unlocked
            s_row["equipped_reel_theme"] = payload.theme_key
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + cost

            if cost > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-cost,
                    sub_type="reel_theme_buy",
                    metadata={"theme_key": payload.theme_key},
                )
                u_row["cxp"] = new_bal

            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    _schedule_slots_achievements(uid, disp)
    return {
        "ok": True,
        "purchased": not already_owned,
        "cost_cxp": cost,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
        "leaderboard": leaderboard,
    }


@slots_router.post("/sfx")
async def buy_or_equip_sfx_pack(
    payload: EquipSfxRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    pack = SFX_PACK_BY_KEY.get(payload.sfx_key)
    if not pack:
        raise HTTPException(status_code=400, detail="Unknown sound effects pack.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            unlocked = list(s_row.get("unlocked_sfx") or ["arcade_synth"])
            already_owned = payload.sfx_key in unlocked
            cost = 0 if already_owned else int(pack["cost"])

            if not already_owned:
                cur_cxp = int(u_row.get("cxp") or 0)
                if cur_cxp < cost:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                    )
                unlocked.append(payload.sfx_key)

            await conn.execute(
                """
                UPDATE slots_user_state
                SET unlocked_sfx = $2::text[],
                    equipped_sfx = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                unlocked,
                payload.sfx_key,
                cost,
                now_utc,
            )
            s_row["unlocked_sfx"] = unlocked
            s_row["equipped_sfx"] = payload.sfx_key
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + cost

            if cost > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-cost,
                    sub_type="sfx_pack_buy",
                    metadata={"sfx_key": payload.sfx_key},
                )
                u_row["cxp"] = new_bal

            pool_row = await _get_or_init_global_pool(conn, now_utc, for_update=False)

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    _schedule_slots_achievements(uid, disp)
    return {
        "ok": True,
        "purchased": not already_owned,
        "cost_cxp": cost,
        "state": _serialize_slots_state(u_row, s_row, now_utc, pool_row),
        "leaderboard": leaderboard,
    }
