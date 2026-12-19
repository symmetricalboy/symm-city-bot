"""
Authoritative Symm Triad 3x3 Tactical Card Game Engine & NPC Duelist AI.

Implements:
  - 3x3 grid, 5-card open hands, coin flip (First Player plays 5, Second Player plays 4 + 1 unplayed point = 10 total)
  - Basic orthogonal capture (Edge > Neighbor Edge, or Edge < Neighbor Edge on Mirror Inversion corners)
  - Unique Spin 1: Symmetry Flip (Mirror Match on 2+ adjacent touching edges == Neighbor Edges) + BFS Ripple Combo!
  - Unique Spin 2: Single Symmetric Board Anomaly per match:
      • nexus_overcharge (40%): Center tile (1,1) grants +1 to all 4 edges (max A=10)
      • pure_board       (25%): Unmodified classic 3x3 tactical board
      • mirror_inversion (20%): Diagonal corners (0,0) & (2,2) invert comparisons (lower beats higher!)
      • crystalline_lock (15%): Center tile (1,1) locks permanently after being flipped once
  - Unique Spin 3: Intrinsic Axis Resonance:
      • Horizontal-symmetry cards (printed Left == Right) get +1 Left & +1 Right in center column (col == 1)
      • Vertical-symmetry cards (printed Top == Bottom) get +1 Top & +1 Bottom in center row (row == 1)
  - 5-5 Tie-Breaker: 1-round "Sudden Symmetry" overtime using currently controlled 5 cards (swapping first turn),
    settling as a True Symmetry Draw if Round 2 also finishes 5-5.
  - Solo Practice NPC AI ("casual", "tactician", "architect").
"""

from __future__ import annotations
from collections import deque
import copy
import random
from typing import Any

from triad_catalog import CARDS_BY_KEY, CARDS_BY_RARITY

ANOMALY_DEFINITIONS: dict[str, dict[str, Any]] = {
    "nexus_overcharge": {
        "key": "nexus_overcharge",
        "name": "Nexus Overcharge",
        "short": "+1 All Edges on Center",
        "description": "Any card placed on the glowing Center Nexus (middle tile) gains +1 to all four edges (up to A).",
        "weight": 40.0,
    },
    "pure_board": {
        "key": "pure_board",
        "name": "Pure Symmetry Board",
        "short": "Classic Grid • Axis Resonance Active",
        "description": "No tile hazards — pure directional numbers, Axis Resonance, and Symmetry Flips.",
        "weight": 25.0,
    },
    "mirror_inversion": {
        "key": "mirror_inversion",
        "name": "Mirror Inversion",
        "short": "Corners ↖↘ Invert Ranks",
        "description": "Top-Left and Bottom-Right corners are inverted (⇅): captures involving an ⇅ tile flip when your edge is LOWER!",
        "weight": 20.0,
    },
    "crystalline_lock": {
        "key": "crystalline_lock",
        "name": "Crystalline Lock",
        "short": "Center Locks After 1st Flip",
        "description": "The first time a card on the Center Nexus is flipped, it crystallizes and cannot be flipped again.",
        "weight": 15.0,
    },
}

INVERSION_COORDS = {(0, 0), (2, 2)}

# Directions: (dr, dc, my_edge_key, neighbor_opposite_edge_key)
DIRECTIONS: tuple[tuple[int, int, str, str], ...] = (
    (-1, 0, "top", "bottom"),
    (0, 1, "right", "left"),
    (1, 0, "bottom", "top"),
    (0, -1, "left", "right"),
)

# CXP Rewards (no daily or pairwise tapering!)
PVP_WIN_BASE_CXP = 1000
PVP_WIN_MARGIN_BONUS_CXP = 100   # e.g. 6-4 -> +1,200; 7-3 -> +1,400; 10-0 -> +2,000
PVP_LOSS_COMPLETED_CXP = 350     # granted when match completes (or >= 5 turns played before forfeit)
PVP_DRAW_CXP = 600               # 5-5 after Sudden Symmetry Round 2
PVP_EARLY_FORFEIT_WINNER_CXP = 400

PRACTICE_REWARDS_BY_DIFFICULTY: dict[str, dict[str, int]] = {
    "casual": {"win": 120, "draw": 60, "loss": 40},
    "tactician": {"win": 175, "draw": 85, "loss": 50},
    "architect": {"win": 250, "draw": 110, "loss": 65},
}


def roll_board_anomaly(rng: random.Random | None = None) -> str:
    r = rng or random
    keys = list(ANOMALY_DEFINITIONS.keys())
    weights = [ANOMALY_DEFINITIONS[k]["weight"] for k in keys]
    return r.choices(keys, weights=weights, k=1)[0]


def hydrate_hand_card(instance_id: int, card_key: str, is_foil: bool = False) -> dict[str, Any]:
    """Serialize a player's owned card instance into a match hand card object."""
    cat = CARDS_BY_KEY[card_key]
    return {
        "instance_id": int(instance_id),
        "card_key": card_key,
        "card_number": cat["card_number"],
        "name": cat["name"],
        "theme": cat["theme"],
        "rarity": cat["rarity"],
        "top": cat["top"],
        "right": cat["right"],
        "bottom": cat["bottom"],
        "left": cat["left"],
        "stat_sum": cat["stat_sum"],
        "symmetry_type": cat["symmetry_type"],
        "glyph": cat["glyph"],
        "hue_a": cat["hue_a"],
        "hue_b": cat["hue_b"],
        "is_foil": bool(is_foil),
    }


def build_npc_hand(difficulty: str, rng: random.Random | None = None) -> list[dict[str, Any]]:
    """Build a balanced 5-card NPC deck tailored to the chosen practice difficulty."""
    r = rng or random
    if difficulty == "casual":
        tiers = [1, 1, 1, 2, 2]
    elif difficulty == "architect":
        tiers = [3, 3, 4, 4, 5]
    else:
        tiers = [2, 2, 3, 3, 4]

    used_keys: set[str] = set()
    hand: list[dict[str, Any]] = []
    for idx, tier in enumerate(tiers):
        pool = [c for c in CARDS_BY_RARITY[tier] if c["card_key"] not in used_keys]
        picked = r.choice(pool) if pool else r.choice(CARDS_BY_RARITY[tier])
        used_keys.add(picked["card_key"])
        hand.append(
            hydrate_hand_card(
                instance_id=-(idx + 1),
                card_key=picked["card_key"],
                is_foil=(tier >= 4 and r.random() < 0.35),
            )
        )
    return hand


def compute_effective_edges(
    card: dict[str, Any],
    row: int,
    col: int,
    anomaly: str,
) -> dict[str, Any]:
    """
    Compute effective `(top, right, bottom, left)` for `card` at `(row, col)` under `anomaly`,
    applying Intrinsic Axis Resonance and Nexus Overcharge (capped at 10).
    """
    t = int(card["top"])
    ri = int(card["right"])
    b = int(card["bottom"])
    le = int(card["left"])

    resonance_axes: list[str] = []
    # Intrinsic Horizontal Symmetry (printed Left == Right) on center vertical column (col == 1)
    if int(card["left"]) == int(card["right"]) and col == 1:
        le = min(10, le + 1)
        ri = min(10, ri + 1)
        resonance_axes.append("H")
    # Intrinsic Vertical Symmetry (printed Top == Bottom) on center horizontal row (row == 1)
    if int(card["top"]) == int(card["bottom"]) and row == 1:
        t = min(10, t + 1)
        b = min(10, b + 1)
        resonance_axes.append("V")

    nexus_boost = False
    if anomaly == "nexus_overcharge" and row == 1 and col == 1:
        t = min(10, t + 1)
        ri = min(10, ri + 1)
        b = min(10, b + 1)
        le = min(10, le + 1)
        nexus_boost = True

    return {
        "top": t,
        "right": ri,
        "bottom": b,
        "left": le,
        "resonance_axes": resonance_axes,
        "nexus_boost": nexus_boost,
    }


def create_initial_match_state(
    hand_a: list[dict[str, Any]],
    hand_b: list[dict[str, Any]],
    *,
    anomaly: str | None = None,
    first_side: str | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """Initialize a fresh Round-1 match state dictionary (`board`, `hands`, `original_hands`, scores)."""
    if len(hand_a) != 5 or len(hand_b) != 5:
        raise ValueError("Both players must have exactly 5 cards.")
    r = rng or random
    chosen_anomaly = anomaly or roll_board_anomaly(r)
    starter = first_side if first_side in ("A", "B") else r.choice(["A", "B"])

    return {
        "anomaly": chosen_anomaly,
        "round_number": 1,
        "first_side": starter,
        "turn_side": starter,
        "turn_index": 0,  # 0..8 within current round
        "total_turns_played": 0,
        "board": [[None for _ in range(3)] for _ in range(3)],
        "hands": {
            "A": copy.deepcopy(hand_a),
            "B": copy.deepcopy(hand_b),
        },
        "original_hands": {
            "A": copy.deepcopy(hand_a),
            "B": copy.deepcopy(hand_b),
        },
        "scores": {"A": 5, "B": 5},
        "last_move": None,
        "round_history": [],
    }


def compute_scores(state: dict[str, Any]) -> dict[str, int]:
    """Return `{"A": score_a, "B": score_b}` (board cards + remaining unplayed hand cards == 10)."""
    a_cnt = len(state["hands"]["A"])
    b_cnt = len(state["hands"]["B"])
    for row in state["board"]:
        for cell in row:
            if cell is not None:
                if cell["owner"] == "A":
                    a_cnt += 1
                else:
                    b_cnt += 1
    return {"A": a_cnt, "B": b_cnt}


def _does_basic_capture(
    attacker_val: int,
    defender_val: int,
    attacker_coord: tuple[int, int],
    defender_coord: tuple[int, int],
    anomaly: str,
) -> tuple[bool, bool]:
    """Return `(captured, used_inversion)` comparing `attacker_val` vs `defender_val`."""
    inverted = anomaly == "mirror_inversion" and (
        attacker_coord in INVERSION_COORDS or defender_coord in INVERSION_COORDS
    )
    if inverted:
        return attacker_val < defender_val, True
    return attacker_val > defender_val, False


def apply_move(
    state_in: dict[str, Any],
    side: str,
    hand_card_instance_id: int,
    row: int,
    col: int,
) -> dict[str, Any]:
    """
    Validate and apply `side` ('A' or 'B') placing `hand_card_instance_id` at `(row, col)`.
    Returns updated `state` (deep-copied so callers can safely simulate moves for AI / previews!).
    """
    if side not in ("A", "B"):
        raise ValueError("Invalid player side.")
    if state_in["turn_side"] != side:
        raise ValueError("It is not your turn.")
    if not (0 <= row <= 2 and 0 <= col <= 2):
        raise ValueError("Board coordinates out of range.")
    if state_in["board"][row][col] is not None:
        raise ValueError("That tile is already occupied.")

    state = copy.deepcopy(state_in)
    hand = state["hands"][side]
    card_idx = next(
        (i for i, c in enumerate(hand) if int(c["instance_id"]) == int(hand_card_instance_id)),
        None,
    )
    if card_idx is None:
        raise ValueError("Selected card is not in your current hand.")

    placed_card = hand.pop(card_idx)
    anomaly = state["anomaly"]
    eff = compute_effective_edges(placed_card, row, col, anomaly)

    cell_obj = {
        "card": placed_card,
        "owner": side,
        "placed_by": side,
        "effective": eff,
        "locked": False,
    }
    state["board"][row][col] = cell_obj

    events: list[dict[str, Any]] = [
        {
            "type": "placed",
            "row": row,
            "col": col,
            "side": side,
            "card_key": placed_card["card_key"],
            "resonance_axes": eff["resonance_axes"],
            "nexus_boost": eff["nexus_boost"],
        }
    ]

    opp_side = "B" if side == "A" else "A"
    board = state["board"]

    # 1. Check Symmetry Flip (Mirror Match: 2+ adjacent touching sides have equal effective ranks)
    equal_neighbors: list[tuple[int, int]] = []
    for dr, dc, my_e, nb_e in DIRECTIONS:
        nr, nc = row + dr, col + dc
        if 0 <= nr <= 2 and 0 <= nc <= 2 and board[nr][nc] is not None:
            nb_cell = board[nr][nc]
            if eff[my_e] == nb_cell["effective"][nb_e]:
                equal_neighbors.append((nr, nc))

    flipped_coords: set[tuple[int, int]] = set()
    combo_queue: deque[tuple[int, int]] = deque()

    if len(equal_neighbors) >= 2:
        flippable_opp_matches = [
            (nr, nc)
            for (nr, nc) in equal_neighbors
            if board[nr][nc]["owner"] == opp_side and not board[nr][nc].get("locked", False)
        ]
        if flippable_opp_matches:
            for nr, nc in flippable_opp_matches:
                nb_cell = board[nr][nc]
                nb_cell["owner"] = side
                locked_now = False
                if anomaly == "crystalline_lock" and (nr, nc) == (1, 1):
                    nb_cell["locked"] = True
                    locked_now = True
                flipped_coords.add((nr, nc))
                combo_queue.append((nr, nc))
                events.append(
                    {
                        "type": "symmetry_flip",
                        "from_row": row,
                        "from_col": col,
                        "row": nr,
                        "col": nc,
                        "new_owner": side,
                        "locked": locked_now,
                    }
                )

    # 2. Basic Captures from the newly placed card
    for dr, dc, my_e, nb_e in DIRECTIONS:
        nr, nc = row + dr, col + dc
        if 0 <= nr <= 2 and 0 <= nc <= 2 and board[nr][nc] is not None:
            if (nr, nc) in flipped_coords:
                continue
            nb_cell = board[nr][nc]
            if nb_cell["owner"] != opp_side or nb_cell.get("locked", False):
                continue
            captured, used_inv = _does_basic_capture(
                eff[my_e],
                nb_cell["effective"][nb_e],
                (row, col),
                (nr, nc),
                anomaly,
            )
            if captured:
                nb_cell["owner"] = side
                locked_now = False
                if anomaly == "crystalline_lock" and (nr, nc) == (1, 1):
                    nb_cell["locked"] = True
                    locked_now = True
                flipped_coords.add((nr, nc))
                events.append(
                    {
                        "type": "basic_flip",
                        "from_row": row,
                        "from_col": col,
                        "row": nr,
                        "col": nc,
                        "new_owner": side,
                        "inverted": used_inv,
                        "locked": locked_now,
                    }
                )

    # 3. Ripple Combo BFS (triggered ONLY by cards flipped via Symmetry Flip!)
    while combo_queue:
        cr, cc = combo_queue.popleft()
        src_cell = board[cr][cc]
        src_eff = src_cell["effective"]
        for dr, dc, my_e, nb_e in DIRECTIONS:
            nr, nc = cr + dr, cc + dc
            if 0 <= nr <= 2 and 0 <= nc <= 2 and board[nr][nc] is not None:
                nb_cell = board[nr][nc]
                if nb_cell["owner"] != opp_side or nb_cell.get("locked", False):
                    continue
                captured, used_inv = _does_basic_capture(
                    src_eff[my_e],
                    nb_cell["effective"][nb_e],
                    (cr, cc),
                    (nr, nc),
                    anomaly,
                )
                if captured:
                    nb_cell["owner"] = side
                    locked_now = False
                    if anomaly == "crystalline_lock" and (nr, nc) == (1, 1):
                        nb_cell["locked"] = True
                        locked_now = True
                    flipped_coords.add((nr, nc))
                    combo_queue.append((nr, nc))
                    events.append(
                        {
                            "type": "combo_flip",
                            "from_row": cr,
                            "from_col": cc,
                            "row": nr,
                            "col": nc,
                            "new_owner": side,
                            "inverted": used_inv,
                            "locked": locked_now,
                        }
                    )

    state["turn_index"] += 1
    state["total_turns_played"] = int(state.get("total_turns_played", 0)) + 1
    state["scores"] = compute_scores(state)
    state["last_move"] = {
        "round": state["round_number"],
        "turn_index": state["turn_index"],
        "side": side,
        "row": row,
        "col": col,
        "card": placed_card,
        "events": events,
    }

    # Check if all 9 tiles are now filled!
    if state["turn_index"] >= 9:
        sc_a = state["scores"]["A"]
        sc_b = state["scores"]["B"]
        state["round_history"].append(
            {
                "round_number": state["round_number"],
                "scores": {"A": sc_a, "B": sc_b},
            }
        )
        if sc_a == sc_b and state["round_number"] == 1:
            # Trigger Round 2: Sudden Symmetry Overtime!
            ot_hand_a: list[dict[str, Any]] = list(state["hands"]["A"])
            ot_hand_b: list[dict[str, Any]] = list(state["hands"]["B"])
            for r_idx in range(3):
                for c_idx in range(3):
                    c_obj = board[r_idx][c_idx]
                    if c_obj is not None:
                        if c_obj["owner"] == "A":
                            ot_hand_a.append(c_obj["card"])
                        else:
                            ot_hand_b.append(c_obj["card"])

            new_first = "B" if state["first_side"] == "A" else "A"
            state["round_number"] = 2
            state["first_side"] = new_first
            state["turn_side"] = new_first
            state["turn_index"] = 0
            state["board"] = [[None for _ in range(3)] for _ in range(3)]
            state["hands"] = {"A": ot_hand_a, "B": ot_hand_b}
            state["scores"] = {"A": 5, "B": 5}
            state["last_move"]["triggered_overtime"] = True
            state["outcome"] = None
        else:
            if sc_a > sc_b:
                winner_side = "A"
            elif sc_b > sc_a:
                winner_side = "B"
            else:
                winner_side = None
            state["turn_side"] = None
            state["outcome"] = {
                "winner_side": winner_side,
                "is_draw": winner_side is None,
                "final_scores": {"A": sc_a, "B": sc_b},
            }
    else:
        state["turn_side"] = opp_side
        state["outcome"] = None

    return state


def compute_pvp_cxp_rewards(
    final_scores: dict[str, int],
    winner_side: str | None,
    *,
    early_forfeit_by: str | None = None,
    total_turns_played: int = 9,
) -> dict[str, int]:
    """
    Compute CXP earned by Side A and Side B for a PvP match.
    No daily or same-opponent tapering — completed games always grant full hefty rewards!
    """
    if winner_side is None:
        return {"A": PVP_DRAW_CXP, "B": PVP_DRAW_CXP}

    loser_side = "B" if winner_side == "A" else "A"
    if early_forfeit_by is not None and total_turns_played < 5:
        return {
            winner_side: PVP_EARLY_FORFEIT_WINNER_CXP,
            loser_side: 0,
        }

    margin = max(1, abs(int(final_scores[winner_side]) - int(final_scores[loser_side])))
    win_cxp = PVP_WIN_BASE_CXP + PVP_WIN_MARGIN_BONUS_CXP * margin
    return {
        winner_side: win_cxp,
        loser_side: PVP_LOSS_COMPLETED_CXP,
    }


def compute_practice_cxp_reward(
    winner_side: str | None,
    human_side: str,
    difficulty: str,
    *,
    forfeited_early: bool = False,
) -> int:
    """Compute CXP awarded to the human player for completing a Solo Practice match."""
    if forfeited_early:
        return 0
    table = PRACTICE_REWARDS_BY_DIFFICULTY.get(
        difficulty, PRACTICE_REWARDS_BY_DIFFICULTY["tactician"]
    )
    if winner_side is None:
        return table["draw"]
    if winner_side == human_side:
        return table["win"]
    return table["loss"]


def pick_best_trophy_card(loser_original_hand: list[dict[str, Any]]) -> dict[str, Any]:
    """Fallback auto-pick if winner disconnects during the Trophy Claim timer."""
    return max(
        loser_original_hand,
        key=lambda c: (int(c.get("rarity", 0)), int(c.get("is_foil", False)), int(c.get("stat_sum", 0))),
    )


def choose_npc_move(
    state: dict[str, Any],
    npc_side: str,
    difficulty: str = "tactician",
    rng: random.Random | None = None,
) -> tuple[int, int, int]:
    """
    Choose `(hand_card_instance_id, row, col)` for the NPC Duelist.
    Evaluates flips, Symmetry Combos, exposed open-edge safety, and (on 'architect') 1-ply opponent counterplay.
    """
    r = rng or random
    hand = state["hands"][npc_side]
    empty_cells = [
        (ri, ci)
        for ri in range(3)
        for ci in range(3)
        if state["board"][ri][ci] is None
    ]
    if not hand or not empty_cells:
        raise ValueError("No valid NPC moves remaining.")

    opp_side = "B" if npc_side == "A" else "A"
    anomaly = state["anomaly"]

    candidates: list[tuple[float, int, int, int, dict[str, Any]]] = []
    for card in hand:
        cid = int(card["instance_id"])
        for ri, ci in empty_cells:
            sim_state = apply_move(state, npc_side, cid, ri, ci)
            score_diff = sim_state["scores"][npc_side] - sim_state["scores"][opp_side]

            # Evaluate open-edge safety (don't expose weak sides toward empty cells, unless inverted corner!)
            placed_cell = sim_state["board"][ri][ci]
            exposure_bonus = 0.0
            if placed_cell is not None:
                eff = placed_cell["effective"]
                inverted_here = anomaly == "mirror_inversion" and (ri, ci) in INVERSION_COORDS
                for dr, dc, my_e, _ in DIRECTIONS:
                    nr, nc = ri + dr, ci + dc
                    if 0 <= nr <= 2 and 0 <= nc <= 2 and sim_state["board"][nr][nc] is None:
                        val = eff[my_e]
                        inv_pair = inverted_here or (
                            anomaly == "mirror_inversion" and (nr, nc) in INVERSION_COORDS
                        )
                        exposure_bonus += (11 - val) * 0.14 if inv_pair else val * 0.14

            # Slight bonus for triggering Symmetry Flip combos or claiming a Crystalline Lock / Nexus center
            evs = sim_state["last_move"]["events"]
            sym_bonus = 0.45 if any(e["type"] == "symmetry_flip" for e in evs) else 0.0
            center_bonus = 0.25 if (ri, ci) == (1, 1) and anomaly in ("nexus_overcharge", "crystalline_lock") else 0.0

            val_score = score_diff * 2.5 + exposure_bonus + sym_bonus + center_bonus
            candidates.append((val_score, cid, ri, ci, sim_state))

    candidates.sort(key=lambda x: x[0], reverse=True)

    if difficulty == "casual":
        top_slice = candidates[: min(6, len(candidates))]
        picked = r.choice(top_slice)
        return picked[1], picked[2], picked[3]

    if difficulty == "architect" and len(empty_cells) >= 2:
        # 1-ply minimax over top 6 candidate moves against the human's open hand!
        best_tuple = candidates[0]
        best_minimax = -999.0
        for base_val, cid, ri, ci, sim_state in candidates[:6]:
            if (
                sim_state.get("outcome") is not None
                or sim_state["last_move"].get("triggered_overtime")
                or sim_state["turn_side"] != opp_side
            ):
                mm_val = base_val + (5.0 if sim_state.get("outcome") and sim_state["outcome"].get("winner_side") == npc_side else 0.0)
            else:
                opp_hand = sim_state["hands"][opp_side]
                rem_empty = [
                    (rr, cc)
                    for rr in range(3)
                    for cc in range(3)
                    if sim_state["board"][rr][cc] is None
                ]
                worst_reply = 999.0
                for o_card in opp_hand:
                    for rr, cc in rem_empty:
                        rep_state = apply_move(
                            sim_state, opp_side, int(o_card["instance_id"]), rr, cc
                        )
                        diff_after = (
                            rep_state["scores"][npc_side] - rep_state["scores"][opp_side]
                        )
                        if diff_after < worst_reply:
                            worst_reply = diff_after
                mm_val = worst_reply * 2.4 + base_val * 0.35 + r.uniform(-0.08, 0.08)
            if mm_val > best_minimax:
                best_minimax = mm_val
                best_tuple = (base_val, cid, ri, ci, sim_state)
        return best_tuple[1], best_tuple[2], best_tuple[3]

    # "tactician": pick among top 2 moves with slight tie-break jitter
    top_two = [c for c in candidates[:2] if candidates[0][0] - c[0] <= 0.65]
    picked = r.choice(top_two)
    return picked[1], picked[2], picked[3]
