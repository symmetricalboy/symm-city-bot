"""
Authoritative Symm Triad 3x3 Tactical Card Game Engine (Best-of-3 Rounds),
12 Game Rule Modifiers, Story Opponent Builder, & NPC Duelist AI.
"""

from __future__ import annotations
from collections import deque
import copy
import random
from typing import Any

from triad_catalog import CARDS_BY_KEY, CARDS_BY_RARITY, STORY_STAGE_BY_KEY

ANOMALY_DEFINITIONS: dict[str, dict[str, Any]] = {
    "pure_board": {
        "key": "pure_board",
        "name": "Pure Symmetry Board",
        "short": "Classic Grid • Axis Resonance Active",
        "description": "No tile hazards — pure directional numbers, Axis Resonance, and Symmetry Flips across Best-of-3 rounds.",
        "weight": 18.0,
    },
    "nexus_overcharge": {
        "key": "nexus_overcharge",
        "name": "Nexus Overcharge",
        "short": "+1 All Edges on Center",
        "description": "Any card placed on the glowing Center Nexus (middle tile) gains +1 to all four edges (up to A).",
        "weight": 20.0,
    },
    "mirror_inversion": {
        "key": "mirror_inversion",
        "name": "Mirror Inversion",
        "short": "Corners ↖↘ Invert Ranks",
        "description": "Top-Left and Bottom-Right corners are inverted (⇅): captures involving an ⇅ tile flip when your edge is LOWER!",
        "weight": 12.0,
    },
    "crystalline_lock": {
        "key": "crystalline_lock",
        "name": "Crystalline Lock",
        "short": "Center Locks After 1st Flip",
        "description": "The first time a card on the Center Nexus is flipped, it crystallizes and cannot be flipped again that round.",
        "weight": 10.0,
    },
    "reverse_order": {
        "key": "reverse_order",
        "name": "Reverse Hierarchy",
        "short": "Lower Ranks Beat Higher Everywhere",
        "description": "All rank comparisons across the entire 3×3 board are inverted — lower numbers capture higher numbers (1 beats A)!",
        "weight": 7.0,
    },
    "fallen_ace": {
        "key": "fallen_ace",
        "name": "Fallen Ace",
        "short": "Rank 1 Slays Rank A",
        "description": "Standard high-beats-low captures apply, with one deadly twist: an edge of 1 captures an adjacent A (10)!",
        "weight": 9.0,
    },
    "plus_harmony": {
        "key": "plus_harmony",
        "name": "Plus Harmony",
        "short": "2+ Equal Edge Sums Flip + Combo",
        "description": "If 2+ touching edges share the exact same sum (Your Edge + Neighbor Edge), matching rival cards flip and trigger a Ripple Combo!",
        "weight": 10.0,
    },
    "corner_fortress": {
        "key": "corner_fortress",
        "name": "Corner Bastions",
        "short": "+2 All Edges on 4 Corners",
        "description": "Cards placed in any of the four corner tiles gain +2 to all four edges (up to A).",
        "weight": 8.0,
    },
    "ascension_flux": {
        "key": "ascension_flux",
        "name": "Theme Ascension",
        "short": "+1 Per Same-Theme Card on Board",
        "description": "Cards on the board gain +1 to all edges (up to A) for each other card sharing their Theme currently on the board!",
        "weight": 8.0,
    },
    "fog_of_war": {
        "key": "fog_of_war",
        "name": "Closed Hand (Fog of War)",
        "short": "Opponent's Hand Hidden",
        "description": "Your opponent's unplayed hand cards remain concealed face-down until placed onto the grid.",
        "weight": 6.0,
    },
    "cross_lock": {
        "key": "cross_lock",
        "name": "Cardinal Seal",
        "short": "Edge Centers Lock After 1st Flip",
        "description": "Cards on the 4 cardinal edge tiles (Top, Left, Right, Bottom centers) lock permanently after their first flip.",
        "weight": 6.0,
    },
    "chaos_roulette": {
        "key": "chaos_roulette",
        "name": "Chaos Anomaly Shift",
        "short": "New Random Rule Every Round",
        "description": "Every round of the Best-of-3 series rolls a brand-new active Board Anomaly!",
        "weight": 6.0,
    },
}

NON_CHAOS_ANOMALY_KEYS: list[str] = [
    k for k in ANOMALY_DEFINITIONS.keys() if k != "chaos_roulette"
]

INVERSION_COORDS = {(0, 0), (2, 2)}
CORNER_COORDS = {(0, 0), (0, 2), (2, 0), (2, 2)}
CARDINAL_EDGE_COORDS = {(0, 1), (1, 0), (1, 2), (2, 1)}

# Directions: (dr, dc, my_edge_key, neighbor_opposite_edge_key)
DIRECTIONS: tuple[tuple[int, int, str, str], ...] = (
    (-1, 0, "top", "bottom"),
    (0, 1, "right", "left"),
    (1, 0, "bottom", "top"),
    (0, -1, "left", "right"),
)

# Calibrated CXP Rewards across Symm Triad modes
PVP_WIN_BASE_CXP = 1500
PVP_WIN_MARGIN_BONUS_CXP = 180   # +180 per final round margin point
PVP_SWEEP_BONUS_CXP = 300        # +300 bonus for a 2-0 round sweep (typical PvP win: 1,680 - 2,800 CXP)
PVP_LOSS_COMPLETED_CXP = 400     # Runner-up reward for completing a full Best-of-3 duel (0 on forfeit)
PVP_DRAW_CXP = 900               # True Symmetry Draw after Decider round
PVP_EARLY_FORFEIT_WINNER_CXP = 200
PVP_DAILY_PAIR_REWARD_CAP = 3
PRACTICE_DAILY_REWARD_CAP = 20

PRACTICE_REWARDS_BY_DIFFICULTY: dict[str, dict[str, int]] = {
    "casual": {"win": 240, "draw": 120, "loss": 40},
    "tactician": {"win": 380, "draw": 190, "loss": 65},
    "architect": {"win": 550, "draw": 275, "loss": 95},
}


def roll_board_anomaly(
    rng: random.Random | None = None,
    *,
    exclude_chaos: bool = False,
) -> str:
    r = rng or random
    keys = NON_CHAOS_ANOMALY_KEYS if exclude_chaos else list(ANOMALY_DEFINITIONS.keys())
    weights = [ANOMALY_DEFINITIONS[k]["weight"] for k in keys]
    return r.choices(keys, weights=weights, k=1)[0]


def resolve_round_active_anomaly(
    match_anomaly: str,
    rng: random.Random | None = None,
    previous_active: str | None = None,
) -> str:
    if match_anomaly != "chaos_roulette":
        return match_anomaly if match_anomaly in ANOMALY_DEFINITIONS else "pure_board"
    r = rng or random
    pool = [k for k in NON_CHAOS_ANOMALY_KEYS if k != previous_active] or NON_CHAOS_ANOMALY_KEYS
    return r.choice(pool)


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
        "series": cat.get("series", 1),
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


def build_story_hand(stage_key: str) -> list[dict[str, Any]]:
    """Build the preset 5-card opponent deck for a Story Campaign stage."""
    stage = STORY_STAGE_BY_KEY.get(stage_key)
    if not stage:
        raise ValueError(f"Unknown story stage: {stage_key}")
    foils = set(stage.get("foil_indices") or [])
    hand: list[dict[str, Any]] = []
    for idx, c_key in enumerate(stage["deck"][:5]):
        hand.append(
            hydrate_hand_card(
                instance_id=-(idx + 1),
                card_key=c_key,
                is_foil=(idx in foils),
            )
        )
    return hand


def _count_same_theme_others(
    board: list[list[dict[str, Any] | None]] | None,
    theme: str,
    exclude_coord: tuple[int, int],
) -> int:
    if not board:
        return 0
    cnt = 0
    for r_idx in range(3):
        for c_idx in range(3):
            if (r_idx, c_idx) == exclude_coord:
                continue
            cell = board[r_idx][c_idx]
            if cell is not None and (cell.get("card") or {}).get("theme") == theme:
                cnt += 1
    return cnt


def compute_effective_edges(
    card: dict[str, Any],
    row: int,
    col: int,
    anomaly: str,
    board: list[list[dict[str, Any] | None]] | None = None,
) -> dict[str, Any]:
    """
    Compute effective `(top, right, bottom, left)` for `card` at `(row, col)` under `anomaly`,
    applying Intrinsic Axis Resonance, Nexus Overcharge, Corner Bastions, and Theme Ascension (capped at 10).
    """
    t = int(card["top"])
    ri = int(card["right"])
    b = int(card["bottom"])
    le = int(card["left"])

    resonance_axes: list[str] = []
    if int(card["left"]) == int(card["right"]) and col == 1:
        le = min(10, le + 1)
        ri = min(10, ri + 1)
        resonance_axes.append("H")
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
    elif anomaly == "corner_fortress" and (row, col) in CORNER_COORDS:
        t = min(10, t + 2)
        ri = min(10, ri + 2)
        b = min(10, b + 2)
        le = min(10, le + 2)
        nexus_boost = True

    ascension_boost = 0
    if anomaly == "ascension_flux" and board is not None:
        ascension_boost = _count_same_theme_others(
            board, str(card.get("theme") or ""), (row, col)
        )
        if ascension_boost > 0:
            t = min(10, t + ascension_boost)
            ri = min(10, ri + ascension_boost)
            b = min(10, b + ascension_boost)
            le = min(10, le + ascension_boost)

    return {
        "top": t,
        "right": ri,
        "bottom": b,
        "left": le,
        "resonance_axes": resonance_axes,
        "nexus_boost": nexus_boost,
        "ascension_boost": ascension_boost,
    }


def _refresh_board_effective_edges(board: list[list[dict[str, Any] | None]], active_anomaly: str) -> None:
    if active_anomaly != "ascension_flux":
        return
    for r_idx in range(3):
        for c_idx in range(3):
            cell = board[r_idx][c_idx]
            if cell is not None:
                cell["effective"] = compute_effective_edges(
                    cell["card"], r_idx, c_idx, active_anomaly, board=board
                )


def create_initial_match_state(
    hand_a: list[dict[str, Any]],
    hand_b: list[dict[str, Any]],
    *,
    anomaly: str | None = None,
    first_side: str | None = None,
    rng: random.Random | None = None,
    cosmetics: dict[str, Any] | None = None,
    story_meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Initialize a fresh Best-of-3 Round-1 match state dictionary."""
    if len(hand_a) != 5 or len(hand_b) != 5:
        raise ValueError("Both players must select exactly 5 cards.")
    r = rng or random
    chosen_anomaly = (
        anomaly
        if (anomaly and anomaly in ANOMALY_DEFINITIONS)
        else roll_board_anomaly(r)
    )
    active_anomaly = resolve_round_active_anomaly(chosen_anomaly, r)
    starter = first_side if first_side in ("A", "B") else r.choice(["A", "B"])

    state: dict[str, Any] = {
        "anomaly": chosen_anomaly,
        "active_anomaly": active_anomaly,
        "best_of": 3,
        "target_round_wins": 2,
        "round_number": 1,
        "round_wins": {"A": 0, "B": 0},
        "series_points": {"A": 0, "B": 0},
        "first_side": starter,
        "turn_side": starter,
        "turn_index": 0,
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
    if cosmetics:
        state["cosmetics"] = cosmetics
    if story_meta:
        state["story_meta"] = story_meta
    return state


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


def _should_lock_on_flip(coord: tuple[int, int], active_anomaly: str) -> bool:
    if active_anomaly == "crystalline_lock" and coord == (1, 1):
        return True
    if active_anomaly == "cross_lock" and coord in CARDINAL_EDGE_COORDS:
        return True
    return False


def _does_basic_capture(
    attacker_val: int,
    defender_val: int,
    attacker_coord: tuple[int, int],
    defender_coord: tuple[int, int],
    active_anomaly: str,
) -> tuple[bool, bool]:
    """Return `(captured, used_inversion)` comparing `attacker_val` vs `defender_val`."""
    if active_anomaly == "reverse_order":
        return attacker_val < defender_val, True

    inverted = active_anomaly == "mirror_inversion" and (
        attacker_coord in INVERSION_COORDS or defender_coord in INVERSION_COORDS
    )
    if inverted:
        return attacker_val < defender_val, True

    if active_anomaly == "fallen_ace" and attacker_val == 1 and defender_val == 10:
        return True, False

    return attacker_val > defender_val, False


def apply_move(
    state_in: dict[str, Any],
    side: str,
    hand_card_instance_id: int,
    row: int,
    col: int,
    *,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """
    Validate and apply `side` ('A' or 'B') placing `hand_card_instance_id` at `(row, col)`.
    Handles all 12 modifiers, Ripple Combos, and Best-of-3 round transitions!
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
    active_anomaly = state.get("active_anomaly") or state["anomaly"]
    board = state["board"]

    eff = compute_effective_edges(placed_card, row, col, active_anomaly, board=board)
    cell_obj = {
        "card": placed_card,
        "owner": side,
        "placed_by": side,
        "effective": eff,
        "locked": False,
    }
    board[row][col] = cell_obj

    # Under Theme Ascension, placing a card also boosts existing same-theme cards on the board!
    _refresh_board_effective_edges(board, active_anomaly)
    eff = board[row][col]["effective"]

    events: list[dict[str, Any]] = [
        {
            "type": "placed",
            "row": row,
            "col": col,
            "side": side,
            "card_key": placed_card["card_key"],
            "resonance_axes": eff["resonance_axes"],
            "nexus_boost": eff["nexus_boost"],
            "ascension_boost": eff.get("ascension_boost", 0),
        }
    ]

    opp_side = "B" if side == "A" else "A"

    # 1A. Check Symmetry Flip (Mirror Match: 2+ adjacent touching sides have equal effective ranks)
    equal_neighbors: list[tuple[int, int]] = []
    # 1B. Check Plus Harmony (2+ adjacent touching sides share the same edge sum)
    sum_buckets: dict[int, list[tuple[int, int]]] = {}

    for dr, dc, my_e, nb_e in DIRECTIONS:
        nr, nc = row + dr, col + dc
        if 0 <= nr <= 2 and 0 <= nc <= 2 and board[nr][nc] is not None:
            nb_cell = board[nr][nc]
            my_v = int(eff[my_e])
            nb_v = int(nb_cell["effective"][nb_e])
            if my_v == nb_v:
                equal_neighbors.append((nr, nc))
            if active_anomaly == "plus_harmony":
                sum_buckets.setdefault(my_v + nb_v, []).append((nr, nc))

    special_combo_targets: list[tuple[int, int, str]] = []
    seen_special: set[tuple[int, int]] = set()

    if len(equal_neighbors) >= 2:
        for nr, nc in equal_neighbors:
            if (nr, nc) not in seen_special:
                seen_special.add((nr, nc))
                special_combo_targets.append((nr, nc, "symmetry_flip"))

    if active_anomaly == "plus_harmony":
        for _edge_sum, coords in sum_buckets.items():
            if len(coords) >= 2:
                for nr, nc in coords:
                    if (nr, nc) not in seen_special:
                        seen_special.add((nr, nc))
                        special_combo_targets.append((nr, nc, "plus_flip"))

    flipped_coords: set[tuple[int, int]] = set()
    combo_queue: deque[tuple[int, int]] = deque()

    for nr, nc, ev_type in special_combo_targets:
        if board[nr][nc]["owner"] == opp_side and not board[nr][nc].get("locked", False):
            nb_cell = board[nr][nc]
            nb_cell["owner"] = side
            locked_now = False
            if _should_lock_on_flip((nr, nc), active_anomaly):
                nb_cell["locked"] = True
                locked_now = True
            flipped_coords.add((nr, nc))
            combo_queue.append((nr, nc))
            events.append(
                {
                    "type": ev_type,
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
                int(eff[my_e]),
                int(nb_cell["effective"][nb_e]),
                (row, col),
                (nr, nc),
                active_anomaly,
            )
            if captured:
                nb_cell["owner"] = side
                locked_now = False
                if _should_lock_on_flip((nr, nc), active_anomaly):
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

    # 3. Ripple Combo BFS (triggered by Symmetry Flip or Plus Harmony Flip!)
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
                    int(src_eff[my_e]),
                    int(nb_cell["effective"][nb_e]),
                    (cr, cc),
                    (nr, nc),
                    active_anomaly,
                )
                if captured:
                    nb_cell["owner"] = side
                    locked_now = False
                    if _should_lock_on_flip((nr, nc), active_anomaly):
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

    # Check if all 9 tiles of the current round are now filled!
    if state["turn_index"] >= 9:
        sc_a = int(state["scores"]["A"])
        sc_b = int(state["scores"]["B"])
        cur_round = int(state["round_number"])
        round_wins = state.setdefault("round_wins", {"A": 0, "B": 0})
        series_points = state.setdefault("series_points", {"A": 0, "B": 0})
        target_wins = int(state.get("target_round_wins", 2))

        if sc_a > sc_b:
            r_winner: str | None = "A"
            round_wins["A"] = int(round_wins.get("A", 0)) + 1
        elif sc_b > sc_a:
            r_winner = "B"
            round_wins["B"] = int(round_wins.get("B", 0)) + 1
        else:
            r_winner = None

        series_points["A"] = int(series_points.get("A", 0)) + sc_a
        series_points["B"] = int(series_points.get("B", 0)) + sc_b

        state.setdefault("round_history", []).append(
            {
                "round_number": cur_round,
                "anomaly": active_anomaly,
                "scores": {"A": sc_a, "B": sc_b},
                "winner_side": r_winner,
            }
        )

        rw_a = int(round_wins["A"])
        rw_b = int(round_wins["B"])

        # Determine if Best-of-3 series has concluded or moves to next round
        series_done = False
        match_winner: str | None = None

        if rw_a >= target_wins:
            series_done = True
            match_winner = "A"
        elif rw_b >= target_wins:
            series_done = True
            match_winner = "B"
        elif cur_round >= 3:
            if rw_a > rw_b:
                series_done = True
                match_winner = "A"
            elif rw_b > rw_a:
                series_done = True
                match_winner = "B"
            elif cur_round >= 4:
                # Sudden Symmetry Round 4 also tied 5-5 -> break by cumulative series points or True Draw
                series_done = True
                if series_points["A"] > series_points["B"]:
                    match_winner = "A"
                elif series_points["B"] > series_points["A"]:
                    match_winner = "B"
                else:
                    match_winner = None
            # else cur_round == 3 and rw_a == rw_b -> advance to Round 4 Sudden Symmetry Decider!

        if not series_done:
            next_round = cur_round + 1
            new_first = "B" if state["first_side"] == "A" else "A"
            next_active_anom = resolve_round_active_anomaly(
                state["anomaly"], rng, previous_active=active_anomaly
            )
            orig_a = copy.deepcopy(
                (state.get("original_hands") or {}).get("A") or []
            )
            orig_b = copy.deepcopy(
                (state.get("original_hands") or {}).get("B") or []
            )
            state["round_number"] = next_round
            state["active_anomaly"] = next_active_anom
            state["first_side"] = new_first
            state["turn_side"] = new_first
            state["turn_index"] = 0
            state["board"] = [[None for _ in range(3)] for _ in range(3)]
            state["hands"] = {"A": orig_a, "B": orig_b}
            state["scores"] = {"A": 5, "B": 5}
            state["last_move"]["triggered_overtime"] = next_round == 4
            state["last_move"]["round_transition"] = {
                "completed_round": cur_round,
                "round_winner": r_winner,
                "round_scores": {"A": sc_a, "B": sc_b},
                "next_round": next_round,
                "next_anomaly": next_active_anom,
                "round_wins": copy.deepcopy(round_wins),
            }
            state["outcome"] = None
        else:
            state["turn_side"] = None
            state["outcome"] = {
                "winner_side": match_winner,
                "is_draw": match_winner is None,
                "final_scores": {"A": sc_a, "B": sc_b},
                "round_wins": copy.deepcopy(round_wins),
                "series_points": copy.deepcopy(series_points),
            }
    else:
        state["turn_side"] = opp_side
        state["outcome"] = None

    return state


def compute_pvp_cxp_rewards(
    final_scores: dict[str, int],
    winner_side: str | None,
    *,
    round_wins: dict[str, int] | None = None,
    early_forfeit_by: str | None = None,
    total_turns_played: int = 18,
) -> dict[str, int]:
    """
    Compute hefty CXP earned by Side A and Side B for a Best-of-3 PvP match.
    """
    if winner_side is None:
        return {"A": PVP_DRAW_CXP, "B": PVP_DRAW_CXP}

    loser_side = "B" if winner_side == "A" else "A"
    if early_forfeit_by is not None:
        if total_turns_played < 5:
            return {
                winner_side: PVP_EARLY_FORFEIT_WINNER_CXP if total_turns_played >= 1 else 0,
                loser_side: 0,
            }
        margin = max(1, abs(int(final_scores[winner_side]) - int(final_scores[loser_side])))
        rw = round_wins or {}
        is_sweep = int(rw.get(winner_side, 0)) >= 2 and int(rw.get(loser_side, 0)) == 0
        sweep_bonus = PVP_SWEEP_BONUS_CXP if is_sweep else 0
        win_cxp = PVP_WIN_BASE_CXP + PVP_WIN_MARGIN_BONUS_CXP * margin + sweep_bonus
        return {
            winner_side: win_cxp,
            loser_side: 0,
        }

    margin = max(1, abs(int(final_scores[winner_side]) - int(final_scores[loser_side])))
    rw = round_wins or {}
    is_sweep = int(rw.get(winner_side, 0)) >= 2 and int(rw.get(loser_side, 0)) == 0
    sweep_bonus = PVP_SWEEP_BONUS_CXP if is_sweep else 0
    win_cxp = PVP_WIN_BASE_CXP + PVP_WIN_MARGIN_BONUS_CXP * margin + sweep_bonus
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
    """Compute boosted CXP awarded to the human player for completing a Best-of-3 Solo Practice match."""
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
    Choose `(hand_card_instance_id, row, col)` for the NPC Duelist across all 12 rule modifiers.
    Respects `fog_of_war` (does not inspect human's hidden hand when Closed Hand is active).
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
    active_anomaly = state.get("active_anomaly") or state["anomaly"]
    cur_round = int(state.get("round_number", 1))

    candidates: list[tuple[float, int, int, int, dict[str, Any]]] = []
    for card in hand:
        cid = int(card["instance_id"])
        for ri, ci in empty_cells:
            sim_state = apply_move(state, npc_side, cid, ri, ci)
            if int(sim_state.get("round_number", cur_round)) != cur_round or sim_state.get("outcome") is not None:
                # Round ended on this move — score based on actual round end scores!
                last_hist = (sim_state.get("round_history") or [])[-1]
                score_diff = int(last_hist["scores"][npc_side]) - int(last_hist["scores"][opp_side])
            else:
                score_diff = int(sim_state["scores"][npc_side]) - int(sim_state["scores"][opp_side])

            placed_cell = state["board"][ri][ci]  # None pre-move
            sim_cell = (
                sim_state["board"][ri][ci]
                if int(sim_state.get("round_number", cur_round)) == cur_round
                else None
            )
            exposure_bonus = 0.0
            if sim_cell is not None:
                eff = sim_cell["effective"]
                inverted_here = active_anomaly == "reverse_order" or (
                    active_anomaly == "mirror_inversion" and (ri, ci) in INVERSION_COORDS
                )
                for dr, dc, my_e, _ in DIRECTIONS:
                    nr, nc = ri + dr, ci + dc
                    if 0 <= nr <= 2 and 0 <= nc <= 2 and sim_state["board"][nr][nc] is None:
                        val = int(eff[my_e])
                        inv_pair = inverted_here or (
                            active_anomaly == "mirror_inversion" and (nr, nc) in INVERSION_COORDS
                        )
                        exposure_bonus += (11 - val) * 0.14 if inv_pair else val * 0.14

            evs = sim_state["last_move"]["events"]
            sym_bonus = 0.45 if any(e["type"] in ("symmetry_flip", "plus_flip") for e in evs) else 0.0
            center_bonus = (
                0.28
                if (ri, ci) == (1, 1) and active_anomaly in ("nexus_overcharge", "crystalline_lock")
                else (
                    0.25
                    if (ri, ci) in CORNER_COORDS and active_anomaly == "corner_fortress"
                    else 0.0
                )
            )

            val_score = score_diff * 2.5 + exposure_bonus + sym_bonus + center_bonus
            candidates.append((val_score, cid, ri, ci, sim_state))

    candidates.sort(key=lambda x: x[0], reverse=True)

    if difficulty == "casual":
        top_slice = candidates[: min(6, len(candidates))]
        picked = r.choice(top_slice)
        return picked[1], picked[2], picked[3]

    if (
        difficulty == "architect"
        and len(empty_cells) >= 2
        and active_anomaly != "fog_of_war"
    ):
        best_tuple = candidates[0]
        best_minimax = -999.0
        for base_val, cid, ri, ci, sim_state in candidates[:6]:
            if (
                sim_state.get("outcome") is not None
                or int(sim_state.get("round_number", cur_round)) != cur_round
                or sim_state["turn_side"] != opp_side
            ):
                last_hist = (sim_state.get("round_history") or [None])[-1]
                won_round = bool(last_hist and last_hist.get("winner_side") == npc_side)
                mm_val = base_val + (5.0 if won_round else 0.0)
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
                        if (
                            int(rep_state.get("round_number", cur_round)) != cur_round
                            or rep_state.get("outcome") is not None
                        ):
                            lh = (rep_state.get("round_history") or [])[-1]
                            diff_after = int(lh["scores"][npc_side]) - int(lh["scores"][opp_side])
                        else:
                            diff_after = (
                                int(rep_state["scores"][npc_side])
                                - int(rep_state["scores"][opp_side])
                            )
                        if diff_after < worst_reply:
                            worst_reply = diff_after
                mm_val = worst_reply * 2.4 + base_val * 0.35 + r.uniform(-0.08, 0.08)
            if mm_val > best_minimax:
                best_minimax = mm_val
                best_tuple = (base_val, cid, ri, ci, sim_state)
        return best_tuple[1], best_tuple[2], best_tuple[3]

    top_two = [c for c in candidates[:2] if candidates[0][0] - c[0] <= 0.65]
    picked = r.choice(top_two)
    return picked[1], picked[2], picked[3]
