"""
FastAPI Backend for Symm Slots (`/api/slots/*`) in the symm.city Telegram Mini App.

Game & Economy Design (Coin Master / Boinkers inspired):
  - Zero CXP cost per spin: every 1x spin evaluates payouts on a 100 CXP base stake!
  - Multi-Spin gears (1x, 2x, 3x, 5x, 10x, 25x) spend N spins at once to multiply all CXP
    payouts, Free Spin capsules, Piggy Vault Raid prizes, and Hype Frenzy progress by Nx.
  - Passive Spin Generator drops batches of spins on a timer up to Spin Bank capacity
    (starting at +5 Spins every 20m / 30 max bank, upgradable to +12 Spins every 12m / 175 bank).
    Earned, daily, and purchased spins overflow freely above the passive bank cap.
  - 8 custom illustrated symbol keys (no plain emoji reels), including +SPINS Energy Capsules
    and 3-of-a-kind Piggy Vault Safes that launch an interactive 3-Hammer Vault Smash bonus.
  - Balanced EV (~66 CXP/spin at Lv.0 -> ~103 CXP/spin at Lv.5 MAX) stays strictly below
    Thirsty Spin Pack prices (118-135 CXP/spin) so infinite-CXP arbitrage is impossible.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import random
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from database import db
from group_announcer import (
    announce_slots_jackpot_or_megawin,
    schedule_group_announcement,
)
from handlers.cxp import calculate_level
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

slots_router = APIRouter(prefix="/api/slots", tags=["symm_slots"])

BASE_SPIN_STAKE = 100
DEFAULT_BET_PER_SPIN = 100
MIN_BET_PER_SPIN = 1
MAX_BET_PER_SPIN = 100000
BET_OPTIONS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]
MULTI_SPIN_OPTIONS = [1, 2, 3, 5, 10, 25]

# Spending more spins in a single turn boosts alignment odds, high-tier luck, and multi-line hits!
MULTI_SPIN_ODDS_BONUS: dict[int, dict[str, Any]] = {
    1: {"align_bonus": 0.00, "luck_bonus": 0.00, "double_bonus": 0.00, "display_pct": 0},
    2: {"align_bonus": 0.04, "luck_bonus": 0.08, "double_bonus": 0.03, "display_pct": 4},
    3: {"align_bonus": 0.08, "luck_bonus": 0.16, "double_bonus": 0.06, "display_pct": 8},
    5: {"align_bonus": 0.13, "luck_bonus": 0.26, "double_bonus": 0.10, "display_pct": 13},
    10: {"align_bonus": 0.19, "luck_bonus": 0.38, "double_bonus": 0.14, "display_pct": 19},
    25: {"align_bonus": 0.26, "luck_bonus": 0.55, "double_bonus": 0.20, "display_pct": 26},
}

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
        "three_mult": 1.45,
        "pair_mult": 0.35,
        "special": None,
        "desc": "Glossy twin cyber-cherries. Pays 1.45× bet on 3-of-a-kind or 0.35× on left pair.",
    },
    {
        "index": 1,
        "key": "coin",
        "name": "Symm Bullion",
        "tier": "common",
        "accent": "#fbbf24",
        "three_mult": 2.0,
        "pair_mult": 0.42,
        "special": None,
        "desc": "24K stamped CXP bullion coin. Pays 2.0× bet on 3-of-a-kind or 0.42× on left pair.",
    },
    {
        "index": 2,
        "key": "clover",
        "name": "Symmetry Clover",
        "tier": "uncommon",
        "accent": "#34d399",
        "three_mult": 2.9,
        "pair_mult": 0.48,
        "special": None,
        "desc": "Four-leaf emerald neon clover. Pays 2.9× bet on 3-of-a-kind or 0.48× on left pair.",
    },
    {
        "index": 3,
        "key": "bell",
        "name": "Golden Chime",
        "tier": "uncommon",
        "accent": "#f59e0b",
        "three_mult": 4.6,
        "pair_mult": 0.58,
        "special": None,
        "desc": "Polished arcade liberty bell. Pays 4.6× bet on 3-of-a-kind or 0.58× on left pair.",
    },
    {
        "index": 4,
        "key": "energy",
        "name": "Spin Capsule",
        "tier": "special",
        "accent": "#22d3ee",
        "three_mult": 1.35,
        "pair_mult": 0.42,
        "special": "free_spins",
        "free_spins_base": 3,
        "desc": "3-in-a-row awards +3× Multi FREE SPINS (overflows bank!) + 1.35× bet, or 0.42× on pair.",
    },
    {
        "index": 5,
        "key": "vault",
        "name": "Piggy Vault",
        "tier": "special",
        "accent": "#f472b6",
        "three_mult": 1.35,
        "pair_mult": 0.48,
        "special": "vault_raid",
        "desc": "3-in-a-row triggers the 3-Hammer Piggy Vault Smash Bonus + 1.35× bet (0.48× on pair)!",
    },
    {
        "index": 6,
        "key": "diamond",
        "name": "Prism Diamond",
        "tier": "rare",
        "accent": "#a78bfa",
        "three_mult": 9.5,
        "pair_mult": 0.78,
        "special": None,
        "desc": "Holographic cut symmetry gem (9.5× bet on 3-of-a-kind, 0.78× on pair) + Reel 3 tease!",
    },
    {
        "index": 7,
        "key": "seven",
        "name": "Triple-7 Jackpot",
        "tier": "jackpot",
        "accent": "#ef4444",
        "three_mult": 22.0,
        "pair_mult": 1.25,
        "special": "jackpot",
        "desc": "22× your total wager (1.25× on pair)! Blazing Vegas neon jackpot emblem.",
    },
]

TEASE_SYMBOL_INDICES = {4, 5, 6, 7}

PAYLINE_DEFS: list[dict[str, Any]] = [
    {"index": 0, "name": "Middle Row", "coords": [(0, 1), (1, 1), (2, 1)], "color": "#fbbf24"},
    {"index": 1, "name": "Top Row", "coords": [(0, 0), (1, 0), (2, 0)], "color": "#22d3ee"},
    {"index": 2, "name": "Bottom Row", "coords": [(0, 2), (1, 2), (2, 2)], "color": "#34d399"},
    {"index": 3, "name": "Diagonal ↘", "coords": [(0, 0), (1, 1), (2, 2)], "color": "#f472b6"},
    {"index": 4, "name": "Diagonal ↗", "coords": [(0, 2), (1, 1), (2, 0)], "color": "#c084fc"},
]

SLOT_WEIGHTS_BASE = [23.5, 21.0, 16.5, 12.5, 9.5, 8.8, 5.0, 3.2]
SLOT_WEIGHTS_MAX = [19.0, 18.5, 16.0, 13.5, 11.0, 10.5, 7.0, 4.5]
SLOT_ALIGN_WEIGHTS = [19.0, 18.5, 15.0, 11.5, 13.5, 14.0, 5.5, 3.0]

# ---------------------------------------------------------------------------
# 5 UPGRADE TRACKS (Spin Generator, Spin Bank, Reel Juice, Luck, Vault Amp)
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
            {"level": 1, "name": "Neon Alternator", "spins": 6, "interval_min": 18, "value_label": "+6 / 18m", "cost": 1200},
            {"level": 2, "name": "Turbo Flywheel", "spins": 7, "interval_min": 16, "value_label": "+7 / 16m", "cost": 3500},
            {"level": 3, "name": "Plasma Injector", "spins": 8, "interval_min": 15, "value_label": "+8 / 15m", "cost": 9000},
            {"level": 4, "name": "Harmonic Cyclotron", "spins": 10, "interval_min": 14, "value_label": "+10 / 14m", "cost": 22000},
            {"level": 5, "name": "Symmetry Reactor", "spins": 12, "interval_min": 12, "value_label": "+12 / 12m", "cost": 50000},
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
            {"level": 1, "name": "Arcade Token Tube", "capacity": 45, "value_label": "45 Spins", "cost": 1000},
            {"level": 2, "name": "Velvet Coin Pouch", "capacity": 65, "value_label": "65 Spins", "cost": 3000},
            {"level": 3, "name": "Chrome Hopper", "capacity": 90, "value_label": "90 Spins", "cost": 8000},
            {"level": 4, "name": "Executive Safe", "capacity": 125, "value_label": "125 Spins", "cost": 20000},
            {"level": 5, "name": "Symmetry Megavault", "capacity": 175, "value_label": "175 Spins", "cost": 45000},
        ],
    },
    "juice": {
        "key": "juice",
        "name": "Reel Juice Multiplier",
        "icon": "💰",
        "unit": "Payline Boost",
        "description": "Supercharges your wagered CXP payout value on every winning payline.",
        "tiers": [
            {"level": 0, "name": "Standard Paytable", "mult": 1.00, "value_label": "1.00× Payouts", "cost": 0},
            {"level": 1, "name": "Overvolted Solenoids", "mult": 1.03, "value_label": "+3% Payouts", "cost": 1100},
            {"level": 2, "name": "Gold-Plated Contacts", "mult": 1.06, "value_label": "+6% Payouts", "cost": 3200},
            {"level": 3, "name": "High-Limit Chip", "mult": 1.09, "value_label": "+9% Payouts", "cost": 8500},
            {"level": 4, "name": "VIP Pit Boss Key", "mult": 1.12, "value_label": "+12% Payouts", "cost": 21000},
            {"level": 5, "name": "Pure Symmetry Overdrive", "mult": 1.15, "value_label": "+15% Payouts", "cost": 48000},
        ],
    },
    "luck": {
        "key": "luck",
        "name": "High-Roller Luck",
        "icon": "🍀",
        "unit": "Reel Odds",
        "description": "Weights reels toward 777s, Diamonds, Spin Capsules & Piggy Vault alignments.",
        "tiers": [
            {"level": 0, "name": "Factory Reel Strips", "align_chance": 0.160, "luck_ratio": 0.0, "value_label": "Boosted Base", "cost": 0},
            {"level": 1, "name": "Weighted Stoppers", "align_chance": 0.180, "luck_ratio": 0.2, "value_label": "Tier I Luck", "cost": 950},
            {"level": 2, "name": "Magnetic Payline", "align_chance": 0.200, "luck_ratio": 0.4, "value_label": "Tier II Luck", "cost": 2800},
            {"level": 3, "name": "Quantum RNG Seed", "align_chance": 0.220, "luck_ratio": 0.6, "value_label": "Tier III Luck", "cost": 7500},
            {"level": 4, "name": "Harmonic Synchronizer", "align_chance": 0.240, "luck_ratio": 0.8, "value_label": "Tier IV Luck", "cost": 18500},
            {"level": 5, "name": "Miracle Alignment Core", "align_chance": 0.270, "luck_ratio": 1.0, "value_label": "MAX Luck", "cost": 42000},
        ],
    },
    "raid": {
        "key": "raid",
        "name": "Vault Heist & Hype Amp",
        "icon": "🔨",
        "unit": "Bonus Mult",
        "description": "Multiplies CXP cracked from Piggy Vault Raids & Hype Frenzy Chests!",
        "tiers": [
            {"level": 0, "name": "Rubber Mallet", "mult": 1.00, "value_label": "1.00× Bonus", "cost": 0},
            {"level": 1, "name": "Brass Sledge", "mult": 1.10, "value_label": "1.10× Bonus", "cost": 900},
            {"level": 2, "name": "Neon Crowbar", "mult": 1.22, "value_label": "1.22× Bonus", "cost": 2600},
            {"level": 3, "name": "Hydraulic Breacher", "mult": 1.34, "value_label": "1.34× Bonus", "cost": 7000},
            {"level": 4, "name": "Thermal Lance", "mult": 1.46, "value_label": "1.46× Bonus", "cost": 17500},
            {"level": 5, "name": "Diamond Megahammer", "mult": 1.60, "value_label": "1.60× Bonus", "cost": 40000},
        ],
    },
}

# ---------------------------------------------------------------------------
# THIRSTY SPIN REFILL PACKS, HYPE FRENZY STAGES, CABINET SKINS, & MILESTONES
# ---------------------------------------------------------------------------

SPIN_PACKS: list[dict[str, Any]] = [
    {
        "key": "sip_10",
        "name": "Quick Thirst Sip",
        "spins": 10,
        "cost_cxp": 1350,
        "badge": "🥤",
        "tagline": "+10 Instant Spins (stacks above your bank limit!).",
    },
    {
        "key": "sixpack_30",
        "name": "Neon Six-Pack",
        "spins": 30,
        "cost_cxp": 3750,
        "badge": "⚡",
        "popular": True,
        "tagline": "+30 Instant Spins — perfect for 3× & 5× Multi-Spin runs!",
    },
    {
        "key": "barrel_75",
        "name": "High-Roller Barrel",
        "spins": 75,
        "cost_cxp": 8850,
        "badge": "🛢️",
        "tagline": "+75 Instant Spins — best per-spin rate for 10× & 25× blitzes!",
    },
]

SPIN_PACK_BY_KEY = {p["key"]: p for p in SPIN_PACKS}

HYPE_STAGES: list[dict[str, Any]] = [
    {"stage": 0, "name": "Bronze Hype Crate", "target": 75, "base_cxp": 120, "free_spins": 2},
    {"stage": 1, "name": "Neon Spin Capsule", "target": 110, "base_cxp": 150, "free_spins": 4},
    {"stage": 2, "name": "Bullion Fever Chest", "target": 150, "base_cxp": 300, "free_spins": 3},
    {"stage": 3, "name": "Symmetry Mega Vault", "target": 200, "base_cxp": 480, "free_spins": 6},
]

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
    },
]

SKIN_BY_KEY = {s["key"]: s for s in CABINET_SKINS}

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
        "desc": "Win 2,500+ CXP in a single spin or Vault Raid",
        "reward_cxp": 450,
        "reward_spins": 8,
    },
]


# ---------------------------------------------------------------------------
# REQUEST SCHEMAS
# ---------------------------------------------------------------------------

class SlotSpinRequest(BaseModel):
    multiplier: int = Field(default=1, ge=1, le=25)
    bet_per_spin: int = Field(default=DEFAULT_BET_PER_SPIN, ge=MIN_BET_PER_SPIN, le=MAX_BET_PER_SPIN)


class VaultRaidPickRequest(BaseModel):
    vault_index: int = Field(ge=-1, le=3)


class SlotUpgradeRequest(BaseModel):
    track: Literal["regen", "bank", "juice", "luck", "raid"]


class BuySpinsRequest(BaseModel):
    pack_key: Literal["sip_10", "sixpack_30", "barrel_75"]


class EquipSkinRequest(BaseModel):
    skin_key: str = Field(min_length=1, max_length=48)


# ---------------------------------------------------------------------------
# INTERNAL HELPERS
# ---------------------------------------------------------------------------

def _ensure_utc(dt_val: datetime | None, fallback: datetime) -> datetime:
    if dt_val is None:
        return fallback
    if dt_val.tzinfo is None:
        return dt_val.replace(tzinfo=timezone.utc)
    return dt_val.astimezone(timezone.utc)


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

    regen_tier = UPGRADE_TRACKS["regen"]["tiers"][regen_lvl]
    bank_tier = UPGRADE_TRACKS["bank"]["tiers"][bank_lvl]
    juice_tier = UPGRADE_TRACKS["juice"]["tiers"][juice_lvl]
    luck_tier = UPGRADE_TRACKS["luck"]["tiers"][luck_lvl]
    raid_tier = UPGRADE_TRACKS["raid"]["tiers"][raid_lvl]

    return {
        "regen_level": regen_lvl,
        "bank_level": bank_lvl,
        "juice_level": juice_lvl,
        "luck_level": luck_lvl,
        "raid_level": raid_lvl,
        "regen_batch": int(regen_tier["spins"]),
        "regen_interval_min": int(regen_tier["interval_min"]),
        "regen_interval_sec": int(regen_tier["interval_min"]) * 60,
        "bank_capacity": int(bank_tier["capacity"]),
        "juice_mult": float(juice_tier["mult"]),
        "align_chance": float(luck_tier["align_chance"]),
        "luck_ratio": float(luck_tier["luck_ratio"]),
        "raid_mult": float(raid_tier["mult"]),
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
                metadata=metadata,
            )
        return bal

    new_cxp = await conn.fetchval(
        """
        UPDATE users
        SET cxp = cxp + $2
        WHERE user_id = $1
        RETURNING cxp
        """,
        user_id,
        delta_cxp,
    )
    balance_after = int(new_cxp or 0)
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
        delta_cxp,
    )

    await db._record_cxp_history_in_tx(
        conn,
        user_id=user_id,
        delta_cxp=delta_cxp,
        balance_after=balance_after,
        category="gamble",
        sub_type=sub_type,
        metadata=metadata,
    )
    return balance_after


def _parse_pending_raid(raw_val: Any) -> dict[str, Any] | None:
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
        "bet_per_spin": int(raid_obj.get("bet_per_spin", DEFAULT_BET_PER_SPIN)),
        "picks_left": int(raid_obj.get("picks_left", 0)),
        "total_won": int(raid_obj.get("total_won", 0)),
        "safes": slots_view,
    }


def _build_hype_info(s_row: dict[str, Any], raid_mult: float) -> dict[str, Any]:
    stage_idx = int(s_row.get("hype_stage") or 0)
    template = HYPE_STAGES[stage_idx % len(HYPE_STAGES)]
    reward_cxp = int(round(template["base_cxp"] * raid_mult))
    return {
        "stage_number": stage_idx + 1,
        "chest_name": template["name"],
        "points": int(s_row.get("hype_points") or 0),
        "target": int(template["target"]),
        "reward_cxp": reward_cxp,
        "reward_spins": int(template["free_spins"]),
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


def _serialize_slots_state(
    u_row: dict[str, Any],
    s_row: dict[str, Any],
    now_utc: datetime,
) -> dict[str, Any]:
    snap = _compute_regen_snapshot(s_row, now_utc)
    cxp_val = int(u_row.get("cxp") or 0)
    today_utc = now_utc.date()
    daily_claimed = s_row.get("daily_drop_date") == today_utc
    pending_raid = _parse_pending_raid(s_row.get("pending_raid"))

    return {
        "user_id": int(u_row["user_id"]),
        "cxp": cxp_val,
        "level": calculate_level(max(0, cxp_val)),
        "spins": snap["spins"],
        "bank_capacity": snap["bank_capacity"],
        "regen_batch": snap["regen_batch"],
        "regen_interval_min": snap["regen_interval_min"],
        "regen_interval_sec": snap["regen_interval_sec"],
        "next_drop_sec": snap["next_drop_sec"],
        "base_spin_cxp": int(s_row.get("last_bet_cxp") or DEFAULT_BET_PER_SPIN),
        "last_bet_cxp": int(s_row.get("last_bet_cxp") or DEFAULT_BET_PER_SPIN),
        "biggest_bet_cxp": int(s_row.get("biggest_bet_cxp") or 0),
        "max_multi_used": int(s_row.get("max_multi_used") or 1),
        "effective_spin_cxp": int(round(int(s_row.get("last_bet_cxp") or DEFAULT_BET_PER_SPIN) * snap["juice_mult"])),
        "juice_mult": snap["juice_mult"],
        "raid_mult": snap["raid_mult"],
        "regen_level": snap["regen_level"],
        "bank_level": snap["bank_level"],
        "juice_level": snap["juice_level"],
        "luck_level": snap["luck_level"],
        "raid_level": snap["raid_level"],
        "hype": _build_hype_info(s_row, snap["raid_mult"]),
        "pending_raid": _sanitize_pending_raid_for_client(pending_raid),
        "daily_drop_available": not daily_claimed,
        "equipped_skin": s_row["equipped_skin"],
        "unlocked_skins": list(s_row.get("unlocked_skins") or ["vegas_gold"]),
        "claimed_milestones": list(s_row.get("claimed_milestones") or []),
        "total_pulls": int(s_row["total_pulls"]),
        "total_spins_spent": int(s_row["total_spins_spent"]),
        "total_wins": int(s_row["total_wins"]),
        "total_jackpots": int(s_row["total_jackpots"]),
        "total_raids": int(s_row["total_raids"]),
        "biggest_win_cxp": int(s_row["biggest_win_cxp"]),
        "total_won_cxp": int(s_row["total_won_cxp"]),
        "total_spent_cxp": int(s_row["total_spent_cxp"]),
        "server_ts": int(now_utc.timestamp() * 1000),
    }


def _execute_slot_spin_math(
    multiplier: int,
    bet_per_spin: int,
    juice_mult: float,
    luck_ratio: float,
    align_chance: float,
) -> dict[str, Any]:
    multi_bonus = MULTI_SPIN_ODDS_BONUS.get(
        int(multiplier),
        {"align_bonus": 0.0, "luck_bonus": 0.0, "double_bonus": 0.0, "display_pct": 0},
    )
    eff_luck_ratio = min(1.30, luck_ratio + float(multi_bonus["luck_bonus"]))
    eff_align_chance = min(0.75, align_chance + float(multi_bonus["align_bonus"]))
    double_line_chance = min(
        0.55,
        0.12 + 0.05 * eff_luck_ratio + float(multi_bonus["double_bonus"]),
    )

    weights = [
        max(3.5, base + (high - base) * eff_luck_ratio)
        for base, high in zip(SLOT_WEIGHTS_BASE, SLOT_WEIGHTS_MAX)
    ]

    # Spin 3 reels x 3 rows; prevent confusing vertical 3-identical-in-one-column stacks
    reels: list[list[int]] = []
    for _ in range(3):
        while True:
            col = random.choices(range(len(SLOT_SYMBOLS_CATALOG)), weights=weights, k=3)
            if not (col[0] == col[1] == col[2]):
                reels.append(col)
                break

    # Alignment luck across any 1 (or 2) of the 5 paylines — boosted by Multi-Spin & Luck upgrades
    if random.random() < eff_align_chance:
        num_lines = 2 if random.random() < double_line_chance else 1
        sym = random.choices(
            range(len(SLOT_SYMBOLS_CATALOG)), weights=SLOT_ALIGN_WEIGHTS, k=1
        )[0]
        chosen_lines = random.sample(PAYLINE_DEFS, k=num_lines)
        forced_cells = {(c, r) for pdef in chosen_lines for c, r in pdef["coords"]}
        for c, r in forced_cells:
            reels[c][r] = sym
        for c in range(3):
            if reels[c][0] == reels[c][1] == reels[c][2]:
                off_rows = [r for r in range(3) if (c, r) not in forced_cells]
                if off_rows:
                    r_off = random.choice(off_rows)
                    alt_syms = [s for s in range(len(SLOT_SYMBOLS_CATALOG)) if s != sym]
                    alt_weights = [weights[s] for s in alt_syms]
                    reels[c][r_off] = random.choices(alt_syms, weights=alt_weights, k=1)[0]

    # grid[row][col] of symbol keys & indices
    grid_indices = [[reels[col][row] for col in range(3)] for row in range(3)]
    grid_keys = [
        [SLOT_SYMBOLS_CATALOG[idx]["key"] for idx in row] for row in grid_indices
    ]

    stake_cxp = bet_per_spin * multiplier * juice_mult
    winning_lines: list[dict[str, Any]] = []
    total_mult = 0.0
    free_spins_won = 0
    triggers_raid = False
    jackpots_hit = 0
    reel3_tease = False
    hype_gained = multiplier  # +1 hype per spin spent

    for pdef in PAYLINE_DEFS:
        coords = pdef["coords"]
        s0 = reels[coords[0][0]][coords[0][1]]
        s1 = reels[coords[1][0]][coords[1][1]]
        s2 = reels[coords[2][0]][coords[2][1]]

        if s0 == s1 and s0 in TEASE_SYMBOL_INDICES:
            reel3_tease = True

        sym_info = SLOT_SYMBOLS_CATALOG[s0]
        if s0 == s1 == s2:
            line_mult = float(sym_info["three_mult"])
            line_cxp = max(1, int(round(stake_cxp * line_mult)))
            line_fs = (
                int(sym_info.get("free_spins_base", 0)) * multiplier
                if sym_info["special"] == "free_spins"
                else 0
            )
            is_raid = sym_info["special"] == "vault_raid"
            if is_raid:
                triggers_raid = True
            if sym_info["special"] == "jackpot":
                jackpots_hit += 1

            total_mult += line_mult
            free_spins_won += line_fs
            hype_gained += 4 * multiplier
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
                    "free_spins": line_fs,
                    "triggers_raid": is_raid,
                }
            )
        elif s0 == s1 and float(sym_info["pair_mult"]) > 0:
            pair_mult = float(sym_info["pair_mult"])
            line_cxp = max(1, int(round(stake_cxp * pair_mult)))
            total_mult += pair_mult
            hype_gained += 1 * multiplier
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
                    "free_spins": 0,
                    "triggers_raid": False,
                }
            )

    payout_cxp = sum(int(w["cxp_payout"]) for w in winning_lines)
    total_mult = round(total_mult, 3)

    if jackpots_hit > 0 or total_mult >= 14.0:
        win_tier = "jackpot"
    elif triggers_raid:
        win_tier = "raid"
    elif total_mult >= 5.0:
        win_tier = "mega"
    elif total_mult >= 2.0 or free_spins_won > 0:
        win_tier = "big"
    elif payout_cxp > 0:
        win_tier = "win"
    else:
        win_tier = "miss"

    return {
        "grid": grid_keys,
        "winning_lines": winning_lines,
        "total_multiplier": total_mult,
        "payout_cxp": payout_cxp,
        "free_spins_won": free_spins_won,
        "triggers_raid": triggers_raid,
        "jackpots_hit": jackpots_hit,
        "reel3_tease": reel3_tease,
        "hype_gained": hype_gained,
        "win_tier": win_tier,
    }


def _generate_pending_raid(multiplier: int, bet_per_spin: int, raid_mult: float) -> dict[str, Any]:
    """Generate 4 hidden Piggy Vaults scaled by `bet_per_spin * multiplier * raid_mult`."""
    is_mega_board = random.random() < 0.30
    raw_mults = (
        [0.65, 0.95, 1.30, 2.50]
        if is_mega_board
        else [0.65, 0.90, 1.20, 1.65]
    )
    random.shuffle(raw_mults)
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


async def get_user_slots_summary_for_bot(
    user_id: int,
    display_name: str,
    username: str | None = None,
) -> dict[str, Any] | None:
    """Lightweight helper used by Telegram `/slots` & `/gamble` bot commands to display live Spin Bank status."""
    if not db.pool or user_id <= 0:
        return None
    now_utc = datetime.now(timezone.utc)
    try:
        async with db.pool.acquire() as conn:
            async with conn.transaction():
                _, s_row, snap = await _ensure_user_and_slots_row(
                    conn, user_id, display_name, username, now_utc
                )
        return {
            "spins": snap["spins"],
            "bank_capacity": snap["bank_capacity"],
            "regen_batch": snap["regen_batch"],
            "regen_interval_min": snap["regen_interval_min"],
            "next_drop_sec": snap["next_drop_sec"],
            "effective_spin_cxp": int(round(BASE_SPIN_STAKE * snap["juice_mult"])),
            "total_won_cxp": int(s_row["total_won_cxp"]),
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
        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    return {
        "ok": True,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
        "catalog": {
            "symbols": SLOT_SYMBOLS_CATALOG,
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
            "multi_odds_bonuses": {
                str(k): int(v["display_pct"]) for k, v in MULTI_SPIN_ODDS_BONUS.items()
            },
            "bet_options": BET_OPTIONS,
            "min_bet_per_spin": MIN_BET_PER_SPIN,
            "max_bet_per_spin": MAX_BET_PER_SPIN,
            "upgrades": UPGRADE_TRACKS,
            "spin_packs": SPIN_PACKS,
            "skins": CABINET_SKINS,
            "milestones": MILESTONES,
        },
        "leaderboard": leaderboard,
    }


@slots_router.post("/spin")
async def post_slots_spin(
    payload: SlotSpinRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    mult = int(payload.multiplier)
    if mult not in MULTI_SPIN_OPTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid multi-spin multiplier (choose from {MULTI_SPIN_OPTIONS}).",
        )

    bet_per_spin = int(payload.bet_per_spin)
    if bet_per_spin < MIN_BET_PER_SPIN or bet_per_spin > MAX_BET_PER_SPIN:
        raise HTTPException(
            status_code=400,
            detail=f"Bet per spin must be between {MIN_BET_PER_SPIN:,} and {MAX_BET_PER_SPIN:,} CXP.",
        )
    total_bet_cxp = bet_per_spin * mult

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, snap = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )

            existing_raid = _parse_pending_raid(s_row.get("pending_raid"))
            if existing_raid and int(existing_raid.get("picks_left", 0)) > 0:
                raise HTTPException(
                    status_code=400,
                    detail="Smash your open Piggy Vaults first before spinning again!",
                )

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

            bank_cap = snap["bank_capacity"]
            was_at_or_above_cap = cur_spins >= bank_cap

            outcome = _execute_slot_spin_math(
                multiplier=mult,
                bet_per_spin=bet_per_spin,
                juice_mult=snap["juice_mult"],
                luck_ratio=snap["luck_ratio"],
                align_chance=snap["align_chance"],
            )

            # Advance Hype Frenzy Bar & pop any completed Hype Chests!
            hype_pts = int(s_row.get("hype_points") or 0) + int(outcome["hype_gained"])
            hype_stage = int(s_row.get("hype_stage") or 0)
            hype_chests_opened: list[dict[str, Any]] = []
            hype_bonus_cxp = 0
            hype_bonus_spins = 0

            while True:
                tmpl = HYPE_STAGES[hype_stage % len(HYPE_STAGES)]
                target = int(tmpl["target"])
                if hype_pts < target:
                    break
                hype_pts -= target
                c_cxp = int(round(tmpl["base_cxp"] * snap["raid_mult"]))
                c_spins = int(tmpl["free_spins"])
                hype_bonus_cxp += c_cxp
                hype_bonus_spins += c_spins
                hype_chests_opened.append(
                    {
                        "stage_number": hype_stage + 1,
                        "chest_name": tmpl["name"],
                        "cxp": c_cxp,
                        "free_spins": c_spins,
                    }
                )
                hype_stage += 1

            spins_after_spend = cur_spins - mult
            new_spins = spins_after_spend + int(outcome["free_spins_won"]) + hype_bonus_spins

            if new_spins >= bank_cap:
                new_regen_anchor = now_utc
            elif was_at_or_above_cap:
                new_regen_anchor = now_utc
            else:
                new_regen_anchor = snap["last_regen_at"]

            new_pending_raid = (
                _generate_pending_raid(mult, bet_per_spin, snap["raid_mult"])
                if outcome["triggers_raid"]
                else None
            )

            reel_cxp = int(outcome["payout_cxp"])
            net_reel_delta = reel_cxp - total_bet_cxp
            total_immediate_cxp = reel_cxp + hype_bonus_cxp
            is_win = 1 if (reel_cxp > total_bet_cxp or outcome["free_spins_won"] > 0 or outcome["triggers_raid"]) else 0
            new_biggest = max(int(s_row["biggest_win_cxp"]), reel_cxp)
            new_biggest_bet = max(int(s_row.get("biggest_bet_cxp") or 0), total_bet_cxp)
            new_max_multi = max(int(s_row.get("max_multi_used") or 1), mult)

            await conn.execute(
                """
                UPDATE slots_user_state
                SET spins = $2,
                    last_regen_at = $3,
                    hype_points = $4,
                    hype_stage = $5,
                    pending_raid = $6::jsonb,
                    total_pulls = total_pulls + 1,
                    total_spins_spent = total_spins_spent + $7,
                    total_wins = total_wins + $8,
                    total_jackpots = total_jackpots + $9,
                    total_raids = total_raids + $10,
                    biggest_win_cxp = $11,
                    total_won_cxp = total_won_cxp + $12,
                    total_spent_cxp = total_spent_cxp + $13,
                    last_bet_cxp = $14,
                    biggest_bet_cxp = $15,
                    max_multi_used = $16,
                    updated_at = $17
                WHERE user_id = $1
                """,
                uid,
                new_spins,
                new_regen_anchor,
                hype_pts,
                hype_stage,
                json.dumps(new_pending_raid) if new_pending_raid else None,
                mult,
                is_win,
                int(outcome["jackpots_hit"]),
                1 if outcome["triggers_raid"] else 0,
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
            s_row["hype_points"] = hype_pts
            s_row["hype_stage"] = hype_stage
            s_row["pending_raid"] = new_pending_raid
            s_row["total_pulls"] = int(s_row["total_pulls"]) + 1
            s_row["total_spins_spent"] = int(s_row["total_spins_spent"]) + mult
            s_row["total_wins"] = int(s_row["total_wins"]) + is_win
            s_row["total_jackpots"] = int(s_row["total_jackpots"]) + int(outcome["jackpots_hit"])
            s_row["total_raids"] = int(s_row["total_raids"]) + (1 if outcome["triggers_raid"] else 0)
            s_row["biggest_win_cxp"] = new_biggest
            s_row["total_won_cxp"] = int(s_row["total_won_cxp"]) + total_immediate_cxp
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + total_bet_cxp
            s_row["last_bet_cxp"] = bet_per_spin
            s_row["biggest_bet_cxp"] = new_biggest_bet
            s_row["max_multi_used"] = new_max_multi

            if reel_cxp == 0:
                spin_sub = "loss"
            elif net_reel_delta > 0:
                spin_sub = "win"
            elif net_reel_delta < 0:
                spin_sub = "partial"
            else:
                spin_sub = "push"

            new_bal = await _apply_slots_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=net_reel_delta,
                sub_type=spin_sub,
                metadata={
                    "bet_per_spin": bet_per_spin,
                    "bet": total_bet_cxp,
                    "spins": mult,
                    "payout": reel_cxp,
                    "net": net_reel_delta,
                    "multiplier": outcome["total_multiplier"],
                    "winning_lines": len(outcome["winning_lines"]),
                },
                record_zero=True,
            )
            u_row["cxp"] = new_bal

            if hype_bonus_cxp > 0:
                new_bal = await _apply_slots_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=hype_bonus_cxp,
                    sub_type="hype_bonus",
                    metadata={
                        "chests": len(hype_chests_opened),
                        "free_spins": hype_bonus_spins,
                    },
                )
                u_row["cxp"] = new_bal

            new_milestones, ms_bal = await _check_and_award_milestones_in_tx(
                conn, uid, s_row, now_utc
            )
            if ms_bal is not None:
                u_row["cxp"] = ms_bal

    is_jackpot = int(outcome["jackpots_hit"]) > 0
    if is_jackpot or (reel_cxp >= 8000 and reel_cxp > total_bet_cxp):
        await db.log_mini_app_activity(
            domain="slots",
            user_id=uid,
            actor_name=disp,
            event_type="slots_jackpot" if is_jackpot else "slots_megawin",
            summary=(
                f"{disp} hit a {'777 JACKPOT' if is_jackpot else 'Mega Win'} of +{reel_cxp:,} CXP "
                f"on Symm Slots ({bet_per_spin:,} CXP × {mult}× wager)!"
            ),
            metadata={
                "payout_cxp": reel_cxp,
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
            )
        )

    _schedule_slots_achievements(uid, disp)

    return {
        "ok": True,
        "spin": {
            "multiplier": mult,
            "bet_per_spin": bet_per_spin,
            "total_bet_cxp": total_bet_cxp,
            "net_cxp_delta": net_reel_delta + hype_bonus_cxp,
            "stake_value_cxp": int(round(bet_per_spin * mult * snap["juice_mult"])),
            **outcome,
            "hype_chests": hype_chests_opened,
        },
        "new_milestones": new_milestones,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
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

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, _ = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            raid = _parse_pending_raid(s_row.get("pending_raid"))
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
                    },
                )
                u_row["cxp"] = new_bal
                new_milestones, ms_bal = await _check_and_award_milestones_in_tx(
                    conn, uid, s_row, now_utc
                )
                if ms_bal is not None:
                    u_row["cxp"] = ms_bal

    if raid_completed and total_won >= 5000:
        r_bet = int(raid.get("bet_per_spin", DEFAULT_BET_PER_SPIN))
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
        "missed_safes": unpicked_reveal,
        "new_milestones": new_milestones,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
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

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    return {
        "ok": True,
        "upgraded_track": payload.track,
        "new_level": cur_lvl + 1,
        "tier_name": next_tier["name"],
        "cost_cxp": cost,
        "bonus_spins": bonus_spins,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
        "leaderboard": leaderboard,
    }


@slots_router.post("/buy-spins")
async def buy_thirsty_spins(
    payload: BuySpinsRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    pack = SPIN_PACK_BY_KEY.get(payload.pack_key)
    if not pack:
        raise HTTPException(status_code=400, detail="Unknown spin pack.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)
    cost = int(pack["cost_cxp"])
    added_spins = int(pack["spins"])

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, s_row, snap = await _ensure_user_and_slots_row(
                conn, uid, disp, uname, now_utc
            )
            cur_cxp = int(u_row.get("cxp") or 0)
            if cur_cxp < cost:
                raise HTTPException(
                    status_code=400,
                    detail=f"Need {cost:,} CXP for {pack['name']} (you have {cur_cxp:,} CXP).",
                )

            new_spins = int(snap["spins"]) + added_spins
            new_anchor = (
                now_utc if new_spins >= snap["bank_capacity"] else snap["last_regen_at"]
            )

            await conn.execute(
                """
                UPDATE slots_user_state
                SET spins = $2,
                    last_regen_at = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                new_spins,
                new_anchor,
                cost,
                now_utc,
            )
            s_row["spins"] = new_spins
            s_row["last_regen_at"] = new_anchor
            s_row["total_spent_cxp"] = int(s_row["total_spent_cxp"]) + cost

            new_bal = await _apply_slots_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=-cost,
                sub_type="spin_buy",
                metadata={
                    "pack_key": pack["key"],
                    "spins_added": added_spins,
                },
            )
            u_row["cxp"] = new_bal

    return {
        "ok": True,
        "pack_key": pack["key"],
        "pack_name": pack["name"],
        "spins_added": added_spins,
        "cost_cxp": cost,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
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

            bonus_spins = random.choices([8, 10, 12, 15], weights=[25, 40, 25, 10], k=1)[0]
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

    return {
        "ok": True,
        "spins_added": bonus_spins,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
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

        leaderboard = await _fetch_slots_leaderboard(conn, limit=30)

    _schedule_slots_achievements(uid, disp)
    return {
        "ok": True,
        "purchased": not already_owned,
        "cost_cxp": cost,
        "state": _serialize_slots_state(u_row, s_row, now_utc),
        "leaderboard": leaderboard,
    }
