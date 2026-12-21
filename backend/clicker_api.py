"""
FastAPI Backend for CXP Clicker (`/api/clicker/*`) in the symm.city Telegram Mini App.

Economic design:
  - Starts at +1 CXP per tap of the Big Dumb Button.
  - Sub-linear upgrade curves (+1 -> +6 CXP/tap, 0 -> +18 CXP/min auto-clicker,
    150 -> 7,500 CXP manual-collection bank cap) paired with escalating CXP costs
    and pure decorative CXP sinks (10 Button Colorways, 6 Glitter Particle Packs,
    6 Synth Sound Packs, 7 Button Engravings) prevent runaway CXP inflation.
  - Server-side human tap-rate enforcement, regenerating boosted Capacitor energy,
    and daily uncharged macro ceiling block automated click scripts.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import logging
import math
import random
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from database import db
from handlers.cxp import calculate_level
from triad_api import get_authenticated_user

logger = logging.getLogger(__name__)

clicker_router = APIRouter(prefix="/api/clicker", tags=["cxp_clicker"])

# ---------------------------------------------------------------------------
# BALANCED PROGRESSION TRACKS (Anti-Inflation Curves)
# ---------------------------------------------------------------------------

UPGRADE_TRACKS: dict[str, dict[str, Any]] = {
    "click": {
        "key": "click",
        "name": "Tap Power",
        "icon": "👆",
        "unit": "CXP / tap",
        "description": "Boosts CXP earned on every charged press of the Big Dumb Button.",
        "tiers": [
            {"level": 0, "name": "Stock Plastic Dome", "value": 1, "cost": 0},
            {"level": 1, "name": "Double-Shot Keycap", "value": 2, "cost": 600},
            {"level": 2, "name": "Gold-Plated Microswitch", "value": 3, "cost": 1800},
            {"level": 3, "name": "Hydraulic Thumper", "value": 4, "cost": 5000},
            {"level": 4, "name": "Quantum Solenoid", "value": 5, "cost": 11500},
            {"level": 5, "name": "Pure Symmetry Core", "value": 6, "cost": 20000},
        ],
    },
    "auto": {
        "key": "auto",
        "name": "Auto-Clicker",
        "icon": "🤖",
        "unit": "CXP / min",
        "description": "Automatically drips CXP into your Piggy Bank until the bank fills up.",
        "tiers": [
            {"level": 0, "name": "Manual Thumb Only", "value": 0, "cost": 0},
            {"level": 1, "name": "Drinking Bird", "value": 5, "cost": 500},
            {"level": 2, "name": "Wind-Up Finger", "value": 12, "cost": 1400},
            {"level": 3, "name": "Servo Tapper", "value": 22, "cost": 3500},
            {"level": 4, "name": "Twin Piston Rig", "value": 35, "cost": 8000},
            {"level": 5, "name": "Harmonic Oscillator", "value": 50, "cost": 15000},
            {"level": 6, "name": "Autonomous Thumb Drone", "value": 70, "cost": 22000},
        ],
    },
    "bank": {
        "key": "bank",
        "name": "Piggy Bank Vault",
        "icon": "🏦",
        "unit": "Max CXP",
        "description": "Expands how much auto-clicked CXP your bank can hold before you collect.",
        "tiers": [
            {"level": 0, "name": "Shot Glass", "value": 300, "cost": 0},
            {"level": 1, "name": "Mason Jar", "value": 900, "cost": 450},
            {"level": 2, "name": "Ceramic Piggy", "value": 2200, "cost": 1200},
            {"level": 3, "name": "Steel Lockbox", "value": 4500, "cost": 3000},
            {"level": 4, "name": "Neon Vault", "value": 8000, "cost": 7000},
            {"level": 5, "name": "Titanium Hopper", "value": 11500, "cost": 13000},
            {"level": 6, "name": "Symmetry Treasury", "value": 15000, "cost": 19000},
        ],
    },
    "luck": {
        "key": "luck",
        "name": "Glitter Jackpot Luck",
        "icon": "🍀",
        "unit": "% 3× Crit",
        "description": "Chance for any charged tap to explode into a 3× Critical Glitter Jackpot + bigger Disco Orbs.",
        "tiers": [
            {"level": 0, "name": "Static Spark", "value": 2, "cost": 0},
            {"level": 1, "name": "Four-Leaf Sticker", "value": 5, "cost": 450},
            {"level": 2, "name": "Prismatic Dice", "value": 9, "cost": 1300},
            {"level": 3, "name": "Disco Mirrorball", "value": 14, "cost": 3200},
            {"level": 4, "name": "Serotonin Injector", "value": 20, "cost": 7500},
            {"level": 5, "name": "Pure Dopamine Matrix", "value": 28, "cost": 14500},
        ],
    },
    "capacitor": {
        "key": "capacitor",
        "name": "Glitter Capacitor",
        "icon": "🔋",
        "unit": "Max Charge",
        "description": "Increases boosted tap charge pool, speeds up recharge, & extends Disco Fever!",
        "tiers": [
            {"level": 0, "name": "AAA Battery", "value": 250, "regen_sec": 2.0, "cost": 0},
            {"level": 1, "name": "9-Volt Brick", "value": 400, "regen_sec": 1.8, "cost": 350},
            {"level": 2, "name": "Arcade Power Supply", "value": 600, "regen_sec": 1.6, "cost": 1000},
            {"level": 3, "name": "Neon Transformer", "value": 850, "regen_sec": 1.4, "cost": 2600},
            {"level": 4, "name": "Fusion Cell", "value": 1150, "regen_sec": 1.2, "cost": 6200},
            {"level": 5, "name": "Zero-Point Reactor", "value": 1500, "regen_sec": 1.0, "cost": 12000},
        ],
    },
}

# ---------------------------------------------------------------------------
# PURELY DECORATIVE COSMETIC SINKS (Colorways, Glitter FX, Synth SFX, Titles)
# ---------------------------------------------------------------------------

BUTTON_COLORWAYS: list[dict[str, Any]] = [
    {
        "key": "classic_red",
        "name": "Arcade Emergency Red",
        "cost": 0,
        "badge": "🔴",
        "top_grad": "linear-gradient(145deg, #ff5f6d 0%, #e11d48 58%, #9f1239 100%)",
        "rim_color": "#881337",
        "glow_color": "rgba(244, 63, 94, 0.55)",
        "text_color": "#ffffff",
        "tagline": "Glossy cherry dome screaming to be smashed.",
    },
    {
        "key": "cyber_cyan",
        "name": "symm.city Neon Cyan",
        "cost": 750,
        "badge": "🩵",
        "top_grad": "linear-gradient(145deg, #67e8f9 0%, #06b6d4 56%, #0e7490 100%)",
        "rim_color": "#164e63",
        "glow_color": "rgba(34, 211, 238, 0.58)",
        "text_color": "#042f2e",
        "tagline": "Signature electric cyan from the downtown grid.",
    },
    {
        "key": "bubblegum_pop",
        "name": "Y2K Bubblegum Gloss",
        "cost": 1200,
        "badge": "🩷",
        "top_grad": "linear-gradient(145deg, #fbcfe8 0%, #f472b6 52%, #db2777 100%)",
        "rim_color": "#831843",
        "glow_color": "rgba(244, 114, 182, 0.58)",
        "text_color": "#ffffff",
        "tagline": "Candy-coated hot pink dopamine dispenser.",
    },
    {
        "key": "slime_time",
        "name": "Radioactive Slime",
        "cost": 1800,
        "badge": "🟢",
        "top_grad": "linear-gradient(145deg, #bef264 0%, #22c55e 55%, #15803d 100%)",
        "rim_color": "#3b0764",
        "glow_color": "rgba(74, 222, 128, 0.58)",
        "text_color": "#052e16",
        "tagline": "Toxic UV green dome on an ultraviolet purple base.",
    },
    {
        "key": "vaporwave_sunset",
        "name": "Outrun Sunset '86",
        "cost": 2800,
        "badge": "🌅",
        "top_grad": "linear-gradient(145deg, #fb923c 0%, #ec4899 52%, #7e22ce 100%)",
        "rim_color": "#4c1d95",
        "glow_color": "rgba(236, 72, 153, 0.58)",
        "text_color": "#ffffff",
        "tagline": "1986 horizon gradient straight out of an arcade cabinet.",
    },
    {
        "key": "solid_gold",
        "name": "24K Executive Bullion",
        "cost": 6500,
        "badge": "🪙",
        "top_grad": "linear-gradient(145deg, #fef08a 0%, #f59e0b 52%, #b45309 100%)",
        "rim_color": "#78350f",
        "glow_color": "rgba(251, 191, 36, 0.65)",
        "text_color": "#451a03",
        "tagline": "Mirror-polished gold ingot for distinguished CXP barons.",
    },
    {
        "key": "obsidian_void",
        "name": "Singularity Void",
        "cost": 9500,
        "badge": "⚫",
        "top_grad": "linear-gradient(145deg, #334155 0%, #0f172a 55%, #020617 100%)",
        "rim_color": "#7c3aed",
        "glow_color": "rgba(168, 85, 247, 0.65)",
        "text_color": "#e9d5ff",
        "tagline": "Pitch-black event horizon ringed in plasma violet.",
    },
    {
        "key": "holographic_foil",
        "name": "Prismatic Foil Dome",
        "cost": 16000,
        "badge": "🌈",
        "top_grad": "linear-gradient(135deg, #22d3ee 0%, #a855f7 34%, #ec4899 68%, #facc15 100%)",
        "rim_color": "#312e81",
        "glow_color": "rgba(192, 132, 252, 0.68)",
        "text_color": "#ffffff",
        "tagline": "Iridescent full-spectrum foil finish.",
    },
    {
        "key": "lava_lamp",
        "name": "Molten Magma Core",
        "cost": 18000,
        "badge": "🌋",
        "top_grad": "linear-gradient(145deg, #fde047 0%, #f97316 48%, #dc2626 85%, #450a0a 100%)",
        "rim_color": "#450a0a",
        "glow_color": "rgba(249, 115, 22, 0.7)",
        "text_color": "#ffffff",
        "tagline": "Superheated volcanic dome radiating pure heat.",
    },
    {
        "key": "royal_diamond",
        "name": "25,000-CXP Diamond Flex",
        "cost": 25000,
        "badge": "💎",
        "top_grad": "linear-gradient(145deg, #ffffff 0%, #bae6fd 35%, #818cf8 72%, #38bdf8 100%)",
        "rim_color": "#1e3a8a",
        "glow_color": "rgba(125, 211, 252, 0.82)",
        "text_color": "#0f172a",
        "tagline": "Pure decorative status symbol. Grants zero gameplay advantage.",
    },
]

PARTICLE_PACKS: list[dict[str, Any]] = [
    {
        "key": "classic_glitter",
        "name": "Gold & Cyan Glitter",
        "cost": 0,
        "icon": "✨",
        "tagline": "Shimmering sparkles and neon dust on every tap.",
    },
    {
        "key": "confetti_cannon",
        "name": "Party Confetti Cannon",
        "cost": 900,
        "icon": "🎊",
        "tagline": "Colorful tumbling paper streamers & birthday fanfare.",
    },
    {
        "key": "emoji_rain",
        "name": "CXP Emoji Fountain",
        "cost": 1600,
        "icon": "🚀",
        "tagline": "Fountains of ✨ 💎 🚀 🔥 💰 🎉 flying out of the button!",
    },
    {
        "key": "laser_sparks",
        "name": "Symmetry Vector Sparks",
        "cost": 2500,
        "icon": "💠",
        "tagline": "Crisp neon diamonds, rings, and laser shards.",
    },
    {
        "key": "hearts_stars",
        "name": "Starlight Pop",
        "cost": 4000,
        "icon": "🌟",
        "tagline": "Pastel shooting stars, hearts, and cosmic dust.",
    },
    {
        "key": "royal_fireworks",
        "name": "Grand Finale Fireworks",
        "cost": 12000,
        "icon": "🎆",
        "tagline": "Double-ring pyrotechnic bursts on every single press!",
    },
]

SFX_PACKS: list[dict[str, Any]] = [
    {
        "key": "arcade_pop",
        "name": "Tactile Bubble Pop",
        "cost": 0,
        "icon": "🫧",
        "tagline": "Crisp pitched bubble pop that climbs with your combo.",
    },
    {
        "key": "mech_thock",
        "name": "Lubed Mech Switch",
        "cost": 800,
        "icon": "⌨️",
        "tagline": "Deep, creamy custom mechanical keyboard THOCK.",
    },
    {
        "key": "coin_ching",
        "name": "8-Bit Coin Register",
        "cost": 1500,
        "icon": "🪙",
        "tagline": "Classic two-tone retro arcade coin chime.",
    },
    {
        "key": "synth_chord",
        "name": "Pentatonic Synth Pluck",
        "cost": 2400,
        "icon": "🎹",
        "tagline": "Lush neon synth arpeggio notes as you mash.",
    },
    {
        "key": "rubber_duck",
        "name": "Squeaky Toy",
        "cost": 3500,
        "icon": "🦆",
        "tagline": "Ridiculous pitch-bent rubber squeak on every press.",
    },
    {
        "key": "airhorn_hype",
        "name": "Arena Fanfare Brass",
        "cost": 8500,
        "icon": "🎺",
        "tagline": "Punchy stadium brass hit + celebratory fanfare on crits!",
    },
]

BUTTON_TITLES: list[dict[str, Any]] = [
    {"key": "big_dumb_button", "label": "BIG DUMB BUTTON", "cost": 0},
    {"key": "tap_for_cxp", "label": "TAP FOR +CXP", "cost": 0},
    {"key": "free_dopamine", "label": "FREE DOPAMINE", "cost": 400},
    {"key": "number_go_up", "label": "NUMBER GO UP", "cost": 1000},
    {"key": "do_not_press", "label": "DO NOT PRESS", "cost": 2000},
    {"key": "money_printer", "label": "BRRRRRRRRR", "cost": 5000},
    {"key": "pure_symmetry", "label": "PURE SYMMETRY", "cost": 15000},
]

MILESTONES: list[dict[str, Any]] = [
    {
        "key": "taps_100",
        "name": "Button Curious",
        "icon": "👆",
        "desc": "Tap the Big Dumb Button 100 times",
        "reward_cxp": 25,
    },
    {
        "key": "taps_1000",
        "name": "Thumb Athlete",
        "icon": "💪",
        "desc": "Reach 1,000 lifetime taps",
        "reward_cxp": 75,
    },
    {
        "key": "taps_5000",
        "name": "Carpal Champion",
        "icon": "⚡",
        "desc": "Reach 5,000 lifetime taps",
        "reward_cxp": 175,
    },
    {
        "key": "taps_25000",
        "name": "Grandmaster Masher",
        "icon": "👑",
        "desc": "Reach 25,000 lifetime taps",
        "reward_cxp": 400,
    },
    {
        "key": "crits_50",
        "name": "Glitter Magnet",
        "icon": "✨",
        "desc": "Land 50 Critical Glitter Jackpots",
        "reward_cxp": 100,
    },
    {
        "key": "orbs_15",
        "name": "Disco Catcher",
        "icon": "🌟",
        "desc": "Pop 15 floating Golden Disco Orbs",
        "reward_cxp": 100,
    },
    {
        "key": "bank_1000",
        "name": "Piggy Breaker",
        "icon": "🏦",
        "desc": "Collect 1,000 total CXP from your Auto-Click Bank",
        "reward_cxp": 100,
    },
    {
        "key": "fashionista_4",
        "name": "Button Fashionista",
        "icon": "🎨",
        "desc": "Unlock 4 different Big Dumb Button Colorways",
        "reward_cxp": 150,
    },
]

COLORWAY_BY_KEY = {c["key"]: c for c in BUTTON_COLORWAYS}
PARTICLE_BY_KEY = {p["key"]: p for p in PARTICLE_PACKS}
SFX_BY_KEY = {s["key"]: s for s in SFX_PACKS}
TITLE_BY_KEY = {t["key"]: t for t in BUTTON_TITLES}

DAILY_CHARGED_TAP_LIMIT = 4500
DAILY_UNCHARGED_TAP_LIMIT = 1500


# ---------------------------------------------------------------------------
# REQUEST SCHEMAS
# ---------------------------------------------------------------------------

class TapSyncRequest(BaseModel):
    taps: int = Field(ge=0, le=200)
    fever_taps: int = Field(default=0, ge=0, le=200)
    orb_pops: int = Field(default=0, ge=0, le=3)


class UpgradeBuyRequest(BaseModel):
    track: Literal["click", "auto", "bank", "luck", "capacitor"]


class CosmeticActionRequest(BaseModel):
    kind: Literal["colorway", "particle", "sfx", "title"]
    item_key: str = Field(min_length=1, max_length=48)


# ---------------------------------------------------------------------------
# INTERNAL HELPERS
# ---------------------------------------------------------------------------

def _ensure_utc(dt_val: datetime | None, fallback: datetime) -> datetime:
    if dt_val is None:
        return fallback
    if dt_val.tzinfo is None:
        return dt_val.replace(tzinfo=timezone.utc)
    return dt_val.astimezone(timezone.utc)


def _compute_live_meters(row: dict[str, Any], now_utc: datetime) -> dict[str, Any]:
    click_lvl = min(int(row["click_level"]), len(UPGRADE_TRACKS["click"]["tiers"]) - 1)
    auto_lvl = min(int(row["auto_level"]), len(UPGRADE_TRACKS["auto"]["tiers"]) - 1)
    bank_lvl = min(int(row["bank_level"]), len(UPGRADE_TRACKS["bank"]["tiers"]) - 1)
    luck_lvl = min(int(row["luck_level"]), len(UPGRADE_TRACKS["luck"]["tiers"]) - 1)
    cap_lvl = min(int(row["capacitor_level"]), len(UPGRADE_TRACKS["capacitor"]["tiers"]) - 1)

    tap_power = int(UPGRADE_TRACKS["click"]["tiers"][click_lvl]["value"])
    auto_per_min = int(UPGRADE_TRACKS["auto"]["tiers"][auto_lvl]["value"])
    bank_capacity = int(UPGRADE_TRACKS["bank"]["tiers"][bank_lvl]["value"])
    crit_pct = int(UPGRADE_TRACKS["luck"]["tiers"][luck_lvl]["value"])
    cap_tier = UPGRADE_TRACKS["capacitor"]["tiers"][cap_lvl]
    max_energy = int(cap_tier["value"])
    regen_sec = float(cap_tier["regen_sec"])

    last_energy_at = _ensure_utc(row.get("last_energy_at"), now_utc)
    elapsed_energy = max(0.0, (now_utc - last_energy_at).total_seconds())
    live_energy = min(float(max_energy), float(row["energy"]) + (elapsed_energy / regen_sec))

    last_bank_at = _ensure_utc(row.get("last_bank_at"), now_utc)
    elapsed_bank_min = max(0.0, (now_utc - last_bank_at).total_seconds() / 60.0)
    raw_bank = float(row["bank_carry"]) + (elapsed_bank_min * float(auto_per_min))
    live_bank_float = min(float(bank_capacity), max(0.0, raw_bank)) if auto_per_min > 0 or row["bank_carry"] > 0 else 0.0

    return {
        "click_level": click_lvl,
        "auto_level": auto_lvl,
        "bank_level": bank_lvl,
        "luck_level": luck_lvl,
        "capacitor_level": cap_lvl,
        "tap_power": tap_power,
        "auto_per_min": auto_per_min,
        "bank_capacity": bank_capacity,
        "crit_pct": crit_pct,
        "max_energy": max_energy,
        "regen_sec": regen_sec,
        "live_energy": live_energy,
        "live_bank_float": live_bank_float,
        "live_bank_collectible": int(math.floor(live_bank_float)),
    }


async def _ensure_user_and_clicker_row(
    conn,
    user_id: int,
    display_name: str,
    username: str | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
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
        INSERT INTO clicker_user_state (user_id)
        VALUES ($1)
        ON CONFLICT (user_id) DO NOTHING
        """,
        user_id,
    )
    u_row = await conn.fetchrow("SELECT * FROM users WHERE user_id = $1 FOR UPDATE", user_id)
    c_row = await conn.fetchrow(
        "SELECT * FROM clicker_user_state WHERE user_id = $1 FOR UPDATE",
        user_id,
    )
    return dict(u_row), dict(c_row)


async def _apply_cxp_delta_in_tx(
    conn,
    user_id: int,
    delta_cxp: int,
    sub_type: str,
    metadata: dict[str, Any] | None = None,
    coalesce_recent_taps: bool = False,
) -> int:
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

    if applied_delta == 0:
        return balance_after

    if coalesce_recent_taps and sub_type == "tap_batch":
        # If the user's most recent cxp_history event is also a clicker tap_batch within 3 minutes,
        # coalesce into that trailing row so balance_after - delta_cxp stays 100% invariant
        # without flooding cxp_history with dozens of micro-rows per minute!
        latest = await conn.fetchrow(
            """
            SELECT id, category, sub_type, delta_cxp, metadata, created_at
            FROM cxp_history
            WHERE user_id = $1
            ORDER BY id DESC
            LIMIT 1
            """,
            user_id,
        )
        now_utc = datetime.now(timezone.utc)
        if (
            latest
            and latest["category"] == "clicker"
            and latest["sub_type"] == "tap_batch"
            and (now_utc - _ensure_utc(latest["created_at"], now_utc)) <= timedelta(minutes=3)
        ):
            prev_meta = {}
            if latest["metadata"]:
                try:
                    prev_meta = (
                        latest["metadata"]
                        if isinstance(latest["metadata"], dict)
                        else json.loads(latest["metadata"])
                    )
                except Exception:
                    prev_meta = {}
            merged_meta = {
                "taps": int(prev_meta.get("taps", 0)) + int((metadata or {}).get("taps", 0)),
                "crits": int(prev_meta.get("crits", 0)) + int((metadata or {}).get("crits", 0)),
                "orbs": int(prev_meta.get("orbs", 0)) + int((metadata or {}).get("orbs", 0)),
            }
            await conn.execute(
                """
                UPDATE cxp_history
                SET delta_cxp = delta_cxp + $2,
                    balance_after = $3,
                    metadata = $4::jsonb,
                    created_at = CURRENT_TIMESTAMP
                WHERE id = $1
                """,
                latest["id"],
                delta_cxp,
                balance_after,
                json.dumps(merged_meta),
            )
            return balance_after

    await db._record_cxp_history_in_tx(
        conn,
        user_id=user_id,
        delta_cxp=delta_cxp,
        balance_after=balance_after,
        category="clicker",
        sub_type=sub_type,
        metadata=metadata,
    )
    return balance_after


async def _check_and_award_milestones_in_tx(
    conn,
    user_id: int,
    c_row: dict[str, Any],
) -> tuple[list[dict[str, Any]], int | None]:
    claimed = set(c_row.get("claimed_milestones") or [])
    newly_unlocked: list[dict[str, Any]] = []

    checks = {
        "taps_100": int(c_row["total_taps"]) >= 100,
        "taps_1000": int(c_row["total_taps"]) >= 1000,
        "taps_5000": int(c_row["total_taps"]) >= 5000,
        "taps_25000": int(c_row["total_taps"]) >= 25000,
        "crits_50": int(c_row["total_crits"]) >= 50,
        "orbs_15": int(c_row["total_orbs"]) >= 15,
        "bank_1000": int(c_row["total_bank_cxp"]) >= 1000,
        "fashionista_4": len(c_row.get("unlocked_colorways") or []) >= 4,
    }

    bonus_total = 0
    for m in MILESTONES:
        mk = m["key"]
        if mk not in claimed and checks.get(mk, False):
            claimed.add(mk)
            newly_unlocked.append(m)
            bonus_total += int(m["reward_cxp"])

    if not newly_unlocked:
        return [], None

    claimed_list = sorted(claimed)
    await conn.execute(
        """
        UPDATE clicker_user_state
        SET claimed_milestones = $2::text[],
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = $1
        """,
        user_id,
        claimed_list,
    )
    c_row["claimed_milestones"] = claimed_list

    new_bal = None
    if bonus_total > 0:
        new_bal = await _apply_cxp_delta_in_tx(
            conn,
            user_id=user_id,
            delta_cxp=bonus_total,
            sub_type="milestone_bonus",
            metadata={"milestones": [m["key"] for m in newly_unlocked]},
        )
    return newly_unlocked, new_bal


async def _fetch_clicker_leaderboard(conn, limit: int = 30) -> list[dict[str, Any]]:
    rows = await conn.fetch(
        """
        SELECT c.user_id,
               c.total_taps,
               c.total_crits,
               c.total_tap_cxp,
               c.total_bank_cxp,
               c.click_level,
               c.auto_level,
               c.equipped_colorway,
               c.equipped_title,
               array_length(c.unlocked_colorways, 1) AS colorways_owned,
               u.display_name,
               u.username,
               u.cxp
        FROM clicker_user_state c
        JOIN users u ON u.user_id = c.user_id
        WHERE c.total_taps > 0 OR c.total_bank_cxp > 0
        ORDER BY c.total_taps DESC, (c.total_tap_cxp + c.total_bank_cxp) DESC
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
                "total_taps": int(r["total_taps"]),
                "total_crits": int(r["total_crits"]),
                "total_earned_cxp": int(r["total_tap_cxp"]) + int(r["total_bank_cxp"]),
                "click_level": int(r["click_level"]),
                "auto_level": int(r["auto_level"]),
                "equipped_colorway": r["equipped_colorway"],
                "equipped_title": r["equipped_title"],
                "colorways_owned": int(r["colorways_owned"] or 1),
                "level": calculate_level(max(0, int(r["cxp"] or 0))),
            }
        )
    return out


def _serialize_player_state(
    u_row: dict[str, Any],
    c_row: dict[str, Any],
    now_utc: datetime,
) -> dict[str, Any]:
    meters = _compute_live_meters(c_row, now_utc)
    cxp_val = int(u_row.get("cxp") or 0)
    return {
        "user_id": int(u_row["user_id"]),
        "cxp": cxp_val,
        "level": calculate_level(max(0, cxp_val)),
        "click_level": meters["click_level"],
        "auto_level": meters["auto_level"],
        "bank_level": meters["bank_level"],
        "luck_level": meters["luck_level"],
        "capacitor_level": meters["capacitor_level"],
        "tap_power": meters["tap_power"],
        "auto_per_min": meters["auto_per_min"],
        "bank_capacity": meters["bank_capacity"],
        "bank_stored": meters["live_bank_collectible"],
        "bank_stored_exact": round(meters["live_bank_float"], 3),
        "crit_pct": meters["crit_pct"],
        "energy": round(meters["live_energy"], 2),
        "max_energy": meters["max_energy"],
        "regen_sec": meters["regen_sec"],
        "total_taps": int(c_row["total_taps"]),
        "total_crits": int(c_row["total_crits"]),
        "total_orbs": int(c_row["total_orbs"]),
        "total_tap_cxp": int(c_row["total_tap_cxp"]),
        "total_bank_cxp": int(c_row["total_bank_cxp"]),
        "total_spent_cxp": int(c_row["total_spent_cxp"]),
        "equipped_colorway": c_row["equipped_colorway"],
        "unlocked_colorways": list(c_row["unlocked_colorways"] or ["classic_red"]),
        "equipped_particle": c_row["equipped_particle"],
        "unlocked_particles": list(c_row["unlocked_particles"] or ["classic_glitter"]),
        "equipped_sfx": c_row["equipped_sfx"],
        "unlocked_sfx": list(c_row["unlocked_sfx"] or ["arcade_pop"]),
        "equipped_title": c_row["equipped_title"],
        "unlocked_titles": list(
            c_row["unlocked_titles"] or ["tap_for_cxp", "big_dumb_button"]
        ),
        "claimed_milestones": list(c_row["claimed_milestones"] or []),
        "server_ts": int(now_utc.timestamp() * 1000),
    }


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


# ---------------------------------------------------------------------------
# FASTAPI ENDPOINTS
# ---------------------------------------------------------------------------

@clicker_router.get("/state")
async def get_clicker_state(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, c_row = await _ensure_user_and_clicker_row(conn, uid, disp, uname)
        leaderboard = await _fetch_clicker_leaderboard(conn, limit=30)

    return {
        "ok": True,
        "state": _serialize_player_state(u_row, c_row, now_utc),
        "catalog": {
            "upgrades": UPGRADE_TRACKS,
            "colorways": BUTTON_COLORWAYS,
            "particles": PARTICLE_PACKS,
            "sfx": SFX_PACKS,
            "titles": BUTTON_TITLES,
            "milestones": MILESTONES,
        },
        "leaderboard": leaderboard,
    }


@clicker_router.post("/sync")
async def sync_clicker_taps(
    payload: TapSyncRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)
    today_utc = now_utc.date()

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, c_row = await _ensure_user_and_clicker_row(conn, uid, disp, uname)
            meters = _compute_live_meters(c_row, now_utc)

            # Enforce human tap-rate ceiling (~7.5 taps/sec, no rapid-fire cushion exploit)
            last_sync = c_row.get("last_tap_sync_at")
            if last_sync is None:
                max_allowed_taps = 22
            else:
                elapsed = max(0.0, (now_utc - _ensure_utc(last_sync, now_utc)).total_seconds())
                if elapsed < 0.45:
                    max_allowed_taps = max(1, int(elapsed * 8.0))
                else:
                    capped_window = min(elapsed, 16.0)
                    max_allowed_taps = int(capped_window * 7.5) + 2

            accepted_taps = min(int(payload.taps), max_allowed_taps)
            available_charges = int(math.floor(meters["live_energy"]))

            # Reset daily tap counters on new UTC day
            prev_day = c_row.get("daily_uncharged_date")
            daily_charged = (
                int(c_row.get("daily_charged_taps") or 0)
                if prev_day == today_utc
                else 0
            )
            daily_uncharged = (
                int(c_row.get("daily_uncharged_taps") or 0)
                if prev_day == today_utc
                else 0
            )

            charged_taps = min(
                accepted_taps,
                available_charges,
                max(0, DAILY_CHARGED_TAP_LIMIT - daily_charged),
            )
            uncharged_taps = max(0, accepted_taps - charged_taps)
            allowed_uncharged = max(
                0,
                min(uncharged_taps, DAILY_UNCHARGED_TAP_LIMIT - daily_uncharged),
            )
            effective_taps = charged_taps + allowed_uncharged

            # Server-authoritative CXP math (crits & fever bonus apply to charged taps)
            tap_power = meters["tap_power"]
            crit_prob = meters["crit_pct"] / 100.0
            crits_hit = 0
            earned_cxp = 0

            for _ in range(charged_taps):
                if random.random() < crit_prob:
                    crits_hit += 1
                    earned_cxp += tap_power * 3
                else:
                    earned_cxp += tap_power

            # Fever overdrive grants +1 extra CXP per charged fever tap (capped to realistic 35% uptime)
            max_fever_taps = int(math.ceil(charged_taps * 0.35))
            accepted_fever = min(int(payload.fever_taps), max_fever_taps)
            earned_cxp += accepted_fever

            # Uncharged human taps always give the classic +1 CXP!
            earned_cxp += allowed_uncharged

            # Validate floating Golden Disco Orb pop (at most 1 every 20 seconds)
            orb_awarded = 0
            orb_cxp = 0
            if payload.orb_pops > 0:
                last_orb = c_row.get("last_orb_at")
                can_pop = (
                    last_orb is None
                    or (now_utc - _ensure_utc(last_orb, now_utc)).total_seconds() >= 20.0
                )
                if can_pop:
                    orb_awarded = 1
                    orb_cxp = 15 + (meters["luck_level"] * 5)
                    earned_cxp += orb_cxp

            new_energy = max(0.0, meters["live_energy"] - float(charged_taps))

            await conn.execute(
                """
                UPDATE clicker_user_state
                SET energy = $2,
                    last_energy_at = $3,
                    last_tap_sync_at = $3,
                    last_orb_at = CASE WHEN $4 > 0 THEN $3 ELSE last_orb_at END,
                    daily_uncharged_date = $5,
                    daily_uncharged_taps = $6,
                    daily_charged_taps = $10,
                    total_taps = total_taps + $7,
                    total_crits = total_crits + $8,
                    total_orbs = total_orbs + $4,
                    total_tap_cxp = total_tap_cxp + $9,
                    updated_at = $3
                WHERE user_id = $1
                """,
                uid,
                new_energy,
                now_utc,
                orb_awarded,
                today_utc,
                daily_uncharged + allowed_uncharged,
                effective_taps,
                crits_hit,
                earned_cxp,
                daily_charged + charged_taps,
            )

            c_row["energy"] = new_energy
            c_row["last_energy_at"] = now_utc
            c_row["total_taps"] = int(c_row["total_taps"]) + effective_taps
            c_row["total_crits"] = int(c_row["total_crits"]) + crits_hit
            c_row["total_orbs"] = int(c_row["total_orbs"]) + orb_awarded
            c_row["total_tap_cxp"] = int(c_row["total_tap_cxp"]) + earned_cxp

            if earned_cxp > 0:
                new_bal = await _apply_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=earned_cxp,
                    sub_type="tap_batch",
                    metadata={
                        "taps": effective_taps,
                        "crits": crits_hit,
                        "orbs": orb_awarded,
                    },
                    coalesce_recent_taps=True,
                )
                u_row["cxp"] = new_bal

            new_milestones, ms_bal = await _check_and_award_milestones_in_tx(
                conn, uid, c_row
            )
            if ms_bal is not None:
                u_row["cxp"] = ms_bal

    if new_milestones or orb_awarded > 0 or int(c_row["total_taps"]) >= 100:
        try:
            from achievements_engine import schedule_achievement_check

            schedule_achievement_check(uid, disp)
        except Exception:
            pass

    return {
        "ok": True,
        "earned_cxp": earned_cxp,
        "accepted_taps": effective_taps,
        "crits_hit": crits_hit,
        "orb_cxp": orb_cxp,
        "new_milestones": new_milestones,
        "state": _serialize_player_state(u_row, c_row, now_utc),
    }


@clicker_router.post("/collect")
async def collect_clicker_bank(auth_user: dict = Depends(get_authenticated_user)):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, c_row = await _ensure_user_and_clicker_row(conn, uid, disp, uname)
            meters = _compute_live_meters(c_row, now_utc)
            collectible = meters["live_bank_collectible"]
            if collectible <= 0:
                raise HTTPException(
                    status_code=400,
                    detail="Your Piggy Bank doesn't have any CXP ready to collect yet!",
                )

            # Preserve sub-1 CXP fractional progress unless the bank had hit capacity
            was_full = meters["live_bank_float"] >= float(meters["bank_capacity"])
            remainder = 0.0 if was_full else max(0.0, meters["live_bank_float"] - collectible)

            await conn.execute(
                """
                UPDATE clicker_user_state
                SET bank_carry = $2,
                    last_bank_at = $3,
                    total_bank_cxp = total_bank_cxp + $4,
                    updated_at = $3
                WHERE user_id = $1
                """,
                uid,
                remainder,
                now_utc,
                collectible,
            )
            c_row["bank_carry"] = remainder
            c_row["last_bank_at"] = now_utc
            c_row["total_bank_cxp"] = int(c_row["total_bank_cxp"]) + collectible

            new_bal = await _apply_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=collectible,
                sub_type="bank_collect",
                metadata={"bank_capacity": meters["bank_capacity"]},
            )
            u_row["cxp"] = new_bal

            new_milestones, ms_bal = await _check_and_award_milestones_in_tx(
                conn, uid, c_row
            )
            if ms_bal is not None:
                u_row["cxp"] = ms_bal

    try:
        from achievements_engine import schedule_achievement_check

        schedule_achievement_check(uid, disp)
    except Exception:
        pass

    return {
        "ok": True,
        "collected_cxp": collectible,
        "new_milestones": new_milestones,
        "state": _serialize_player_state(u_row, c_row, now_utc),
    }


@clicker_router.post("/upgrade")
async def buy_clicker_upgrade(
    payload: UpgradeBuyRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    track_def = UPGRADE_TRACKS.get(payload.track)
    if not track_def:
        raise HTTPException(status_code=400, detail="Unknown upgrade track.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    col_map = {
        "click": "click_level",
        "auto": "auto_level",
        "bank": "bank_level",
        "luck": "luck_level",
        "capacitor": "capacitor_level",
    }
    col_name = col_map[payload.track]

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, c_row = await _ensure_user_and_clicker_row(conn, uid, disp, uname)
            meters = _compute_live_meters(c_row, now_utc)
            cur_lvl = int(meters[col_name])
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

            # Snapshot live bank_carry & live_energy at the OLD rates before upgrading!
            snap_bank = meters["live_bank_float"]
            snap_energy = (
                float(next_tier["value"])
                if payload.track == "capacitor"
                else meters["live_energy"]
            )

            await conn.execute(
                f"""
                UPDATE clicker_user_state
                SET {col_name} = $2,
                    bank_carry = $3,
                    last_bank_at = $4,
                    energy = $5,
                    last_energy_at = $4,
                    total_spent_cxp = total_spent_cxp + $6,
                    updated_at = $4
                WHERE user_id = $1
                """,
                uid,
                cur_lvl + 1,
                snap_bank,
                now_utc,
                snap_energy,
                cost,
            )
            c_row[col_name] = cur_lvl + 1
            c_row["bank_carry"] = snap_bank
            c_row["last_bank_at"] = now_utc
            c_row["energy"] = snap_energy
            c_row["last_energy_at"] = now_utc
            c_row["total_spent_cxp"] = int(c_row["total_spent_cxp"]) + cost

            new_bal = await _apply_cxp_delta_in_tx(
                conn,
                user_id=uid,
                delta_cxp=-cost,
                sub_type="upgrade_buy",
                metadata={
                    "track": payload.track,
                    "new_level": cur_lvl + 1,
                    "tier_name": next_tier["name"],
                },
            )
            u_row["cxp"] = new_bal

        leaderboard = await _fetch_clicker_leaderboard(conn, limit=30)

    try:
        from achievements_engine import schedule_achievement_check

        schedule_achievement_check(uid, disp)
    except Exception:
        pass

    return {
        "ok": True,
        "upgraded_track": payload.track,
        "new_level": cur_lvl + 1,
        "tier_name": next_tier["name"],
        "cost_cxp": cost,
        "state": _serialize_player_state(u_row, c_row, now_utc),
        "leaderboard": leaderboard,
    }


@clicker_router.post("/cosmetic")
async def buy_or_equip_cosmetic(
    payload: CosmeticActionRequest,
    auth_user: dict = Depends(get_authenticated_user),
):
    if not db.pool:
        raise HTTPException(status_code=503, detail="Database unavailable.")

    registry_map = {
        "colorway": (COLORWAY_BY_KEY, "unlocked_colorways", "equipped_colorway"),
        "particle": (PARTICLE_BY_KEY, "unlocked_particles", "equipped_particle"),
        "sfx": (SFX_BY_KEY, "unlocked_sfx", "equipped_sfx"),
        "title": (TITLE_BY_KEY, "unlocked_titles", "equipped_title"),
    }
    reg, unlocked_col, equipped_col = registry_map[payload.kind]
    item = reg.get(payload.item_key)
    if not item:
        raise HTTPException(status_code=400, detail="Unknown cosmetic item.")

    uid, disp, uname = _extract_auth_identity(auth_user)
    now_utc = datetime.now(timezone.utc)

    async with db.pool.acquire() as conn:
        async with conn.transaction():
            u_row, c_row = await _ensure_user_and_clicker_row(conn, uid, disp, uname)
            unlocked_list = list(c_row.get(unlocked_col) or [])
            already_owned = payload.item_key in unlocked_list
            cost = 0 if already_owned else int(item["cost"])

            if not already_owned:
                cur_cxp = int(u_row.get("cxp") or 0)
                if cur_cxp < cost:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Need {cost:,} CXP (you have {cur_cxp:,} CXP).",
                    )
                unlocked_list.append(payload.item_key)

            await conn.execute(
                f"""
                UPDATE clicker_user_state
                SET {unlocked_col} = $2::text[],
                    {equipped_col} = $3,
                    total_spent_cxp = total_spent_cxp + $4,
                    updated_at = $5
                WHERE user_id = $1
                """,
                uid,
                unlocked_list,
                payload.item_key,
                cost,
                now_utc,
            )
            c_row[unlocked_col] = unlocked_list
            c_row[equipped_col] = payload.item_key
            c_row["total_spent_cxp"] = int(c_row["total_spent_cxp"]) + cost

            if cost > 0:
                new_bal = await _apply_cxp_delta_in_tx(
                    conn,
                    user_id=uid,
                    delta_cxp=-cost,
                    sub_type="cosmetic_buy",
                    metadata={"kind": payload.kind, "item_key": payload.item_key},
                )
                u_row["cxp"] = new_bal

            new_milestones, ms_bal = await _check_and_award_milestones_in_tx(
                conn, uid, c_row
            )
            if ms_bal is not None:
                u_row["cxp"] = ms_bal

        leaderboard = await _fetch_clicker_leaderboard(conn, limit=30)

    try:
        from achievements_engine import schedule_achievement_check

        schedule_achievement_check(uid, disp)
    except Exception:
        pass

    return {
        "ok": True,
        "purchased": not already_owned,
        "cost_cxp": cost,
        "new_milestones": new_milestones,
        "state": _serialize_player_state(u_row, c_row, now_utc),
        "leaderboard": leaderboard,
    }
