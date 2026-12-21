"""
Monte Carlo RTP & Variance Verification Script for Symm Slots (`backend/slots_api.py`).

Simulates the full stateful Symm Slots state machine directly against `slots_api.py`:
  - Base 3x3 / 5-payline reels + Prism Wilds + Stacked Wilds + Near-Miss Sticky Respins
  - 0-100% Dry-Streak Pity Surge Meter (Raid / Fever / Stacked Wild + stake-scaled chest)
  - Mode-Shift Fever Overdrive Rounds (8-12 free spins stepping 2x -> 3x -> 5x -> 10x)
  - 3-Hammer Piggy Vault Raids (4 safes / 3 picks)
  - 1.5%-skimmed Progressive Community Pot (+ seed amortization)

Usage:
  cd backend && python verify_slots_monte_carlo.py --spins 50000
"""

from __future__ import annotations

import argparse
import math
import random
from typing import Any

from slots_api import (
    FEVER_MAX_EXTRA_SPINS,
    FEVER_MULT_LADDER,
    LOCKED_BET_PER_SPIN,
    PROGRESSIVE_SEED_CXP,
    PROGRESSIVE_SKIM_RATE,
    UPGRADE_TRACKS,
    VOLATILITY_PROFILES,
    SlotProfileKey,
    _execute_slot_spin_math,
    _generate_pending_raid,
)


def simulate_profile(
    profile_key: SlotProfileKey,
    upgrade_level: int,
    paid_spins: int = 50_000,
    mult: int = 1,
) -> dict[str, Any]:
    prof = VOLATILITY_PROFILES[profile_key]
    juice_mult = float(UPGRADE_TRACKS["juice"]["tiers"][upgrade_level]["mult"])
    luck_ratio = float(UPGRADE_TRACKS["luck"]["tiers"][upgrade_level]["luck_ratio"])
    raid_mult = float(UPGRADE_TRACKS["raid"]["tiers"][upgrade_level]["mult"])

    total_wagered = 0
    base_return = 0
    fever_return = 0
    raid_return = 0
    pity_chest_return = 0
    prog_return = 0
    pot_cxp = PROGRESSIVE_SEED_CXP

    dry_pts = 0
    hits = 0
    jackpot_hits = 0
    fever_rounds = 0
    raid_rounds = 0
    pity_breaches = 0
    max_cycle_mult = 0.0
    cycle_mults: list[float] = []

    for _ in range(paid_spins):
        wager = LOCKED_BET_PER_SPIN * mult
        total_wagered += wager
        pot_cxp += max(3, int(round(wager * PROGRESSIVE_SKIM_RATE)))

        pity_feature = None
        cycle_cxp = 0
        if dry_pts >= 100 * mult:
            dry_pts -= 100 * mult
            pity_breaches += 1
            pity_feature = random.choices(
                ["vault_raid", "fever_spins", "stacked_wild"],
                weights=[55, 12, 33],
                k=1,
            )[0]
            chest = max(25, int(round(prof["pity_chest_mult"] * wager * raid_mult)))
            pity_chest_return += chest
            cycle_cxp += chest

        out = _execute_slot_spin_math(
            profile_key=profile_key,
            multiplier=mult,
            bet_per_spin=LOCKED_BET_PER_SPIN,
            juice_mult=juice_mult,
            luck_ratio=luck_ratio,
            fever_mult=1,
            in_fever=False,
            forced_pity_feature=pity_feature,  # type: ignore[arg-type]
        )
        reel_cxp = int(out["payout_cxp"])
        base_return += reel_cxp
        cycle_cxp += reel_cxp

        if reel_cxp > 0 or out["triggers_raid"] or int(out["fever_spins_awarded"]) > 0:
            hits += 1
        jackpot_hits += int(out["jackpots_hit"])

        if int(out["jackpots_hit"]) > 0:
            cond_p = min(0.95, float(prof["progressive_jp_cond_prob"]) * mult)
            if random.random() < cond_p:
                prog_return += pot_cxp
                cycle_cxp += pot_cxp
                pot_cxp = PROGRESSIVE_SEED_CXP

        if out["triggers_raid"]:
            raid_rounds += 1
            raid_obj = _generate_pending_raid(mult, LOCKED_BET_PER_SPIN, raid_mult)
            picked = random.sample(raid_obj["vaults"], k=3)
            rp = sum(int(v["cxp"]) for v in picked)
            raid_return += rp
            cycle_cxp += rp

        if pity_feature is None:
            if (
                out["triggers_raid"]
                or int(out["fever_spins_awarded"]) > 0
                or int(out["jackpots_hit"]) > 0
                or out["stacked_wild_col"] is not None
            ):
                dry_pts = 0
            elif reel_cxp == 0:
                dry_pts += int(prof["whiff_pity_gain"]) * mult
            elif reel_cxp < wager:
                dry_pts += int(prof["micro_pity_gain"]) * mult

        if int(out["fever_spins_awarded"]) > 0:
            fever_rounds += 1
            f_left = int(out["fever_spins_awarded"])
            f_extra = 0
            f_mult = FEVER_MULT_LADDER[0]
            while f_left > 0:
                f_left -= 1
                fout = _execute_slot_spin_math(
                    profile_key=profile_key,
                    multiplier=mult,
                    bet_per_spin=LOCKED_BET_PER_SPIN,
                    juice_mult=juice_mult,
                    luck_ratio=luck_ratio,
                    fever_mult=f_mult,
                    in_fever=True,
                )
                fc = int(fout["payout_cxp"])
                fever_return += fc
                cycle_cxp += fc
                jackpot_hits += int(fout["jackpots_hit"])
                if int(fout["scatter_count"]) >= 3 and f_extra < FEVER_MAX_EXTRA_SPINS:
                    f_left += 2
                    f_extra += 2
                if fc > 0:
                    idx = FEVER_MULT_LADDER.index(f_mult)
                    f_mult = FEVER_MULT_LADDER[min(len(FEVER_MULT_LADDER) - 1, idx + 1)]
                else:
                    f_mult = FEVER_MULT_LADDER[0]

        cm = cycle_cxp / wager
        if cm > max_cycle_mult:
            max_cycle_mult = cm
        cycle_mults.append(cm)

    mean_rtp = sum(cycle_mults) / len(cycle_mults)
    std_mult = math.sqrt(sum((x - mean_rtp) ** 2 for x in cycle_mults) / len(cycle_mults))

    return {
        "profile": profile_key,
        "level": upgrade_level,
        "total_rtp_pct": round(mean_rtp * 100, 2),
        "base_rtp_pct": round(base_return / total_wagered * 100, 2),
        "fever_rtp_pct": round(fever_return / total_wagered * 100, 2),
        "raid_rtp_pct": round(raid_return / total_wagered * 100, 2),
        "pity_rtp_pct": round(pity_chest_return / total_wagered * 100, 2),
        "prog_rtp_pct": round(prog_return / total_wagered * 100, 2),
        "hit_rate_pct": round(hits / paid_spins * 100, 2),
        "std_dev_mult": round(std_mult, 2),
        "max_hit_mult": round(max_cycle_mult, 1),
        "fever_1_in": round(paid_spins / max(1, fever_rounds), 1),
        "raid_1_in": round(paid_spins / max(1, raid_rounds), 1),
        "pity_1_in": round(paid_spins / max(1, pity_breaches), 1),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify Symm Slots RTP via Monte Carlo.")
    parser.add_argument("--spins", type=int, default=50_000)
    args = parser.parse_args()

    upgrade_cost_sum = sum(
        int(t["cost"])
        for tr in UPGRADE_TRACKS.values()
        for t in tr["tiers"]
    )
    print(f"Total 5-Track Upgrade Cost: {upgrade_cost_sum:,} CXP")
    for pk in ("steady", "arcade", "degen"):
        for lvl in (0, 5):
            stats = simulate_profile(pk, lvl, paid_spins=args.spins)
            print(stats)


if __name__ == "__main__":
    main()
