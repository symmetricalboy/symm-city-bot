export type CardTheme = 'GEOMETRY' | 'SYNTH' | 'ARCADE' | 'CYBER' | 'LORE'
export type SymmetryType = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'DUAL' | 'PURE'
export type AnomalyKey =
  | 'nexus_overcharge'
  | 'pure_board'
  | 'mirror_inversion'
  | 'crystalline_lock'

export interface CatalogCard {
  card_number: number
  card_key: string
  name: string
  theme: CardTheme
  rarity: number
  top: number
  right: number
  bottom: number
  left: number
  stat_sum: number
  symmetry_type: SymmetryType
  glyph: string
  hue_a: number
  hue_b: number
  flavor_text: string
}

export interface OwnedCard {
  instance_id: number
  card_key: string
  is_foil: boolean
  acquired_via: string
  stolen_from_user_id?: number | null
  stolen_from_name?: string | null
  stolen_from_username?: string | null
  stolen_count: number
  created_at?: string
}

export interface HydratedHandCard {
  instance_id: number
  card_key: string
  card_number: number
  name: string
  theme: CardTheme
  rarity: number
  top: number
  right: number
  bottom: number
  left: number
  stat_sum: number
  symmetry_type: SymmetryType
  glyph: string
  hue_a: number
  hue_b: number
  is_foil: boolean
}

export interface EffectiveEdges {
  top: number
  right: number
  bottom: number
  left: number
  resonance_axes: string[]
  nexus_boost: boolean
}

export interface BoardCell {
  card: HydratedHandCard
  owner: 'A' | 'B'
  placed_by: 'A' | 'B'
  effective: EffectiveEdges
  locked: boolean
}

export interface MoveEvent {
  type: 'placed' | 'symmetry_flip' | 'basic_flip' | 'combo_flip'
  row: number
  col: number
  from_row?: number
  from_col?: number
  side?: 'A' | 'B'
  new_owner?: 'A' | 'B'
  inverted?: boolean
  locked?: boolean
  resonance_axes?: string[]
  nexus_boost?: boolean
}

export interface MatchState {
  anomaly: AnomalyKey
  round_number: number
  first_side: 'A' | 'B'
  turn_side: 'A' | 'B' | null
  turn_index: number
  total_turns_played: number
  board: (BoardCell | null)[][]
  hands: {
    A: HydratedHandCard[]
    B: HydratedHandCard[]
  }
  original_hands?: {
    A: HydratedHandCard[]
    B: HydratedHandCard[]
  }
  scores: {
    A: number
    B: number
  }
  last_move?: {
    round: number
    turn_index: number
    side: 'A' | 'B'
    row: number
    col: number
    card: HydratedHandCard
    events: MoveEvent[]
    triggered_overtime?: boolean
  } | null
  outcome?: {
    winner_side: 'A' | 'B' | null
    is_draw: boolean
    forfeited_by?: 'A' | 'B'
    final_scores: { A: number; B: number }
  } | null
  stolen_card?: HydratedHandCard | null
}

export interface TriadMatch {
  id: number
  mode: 'pvp' | 'practice'
  npc_difficulty?: 'casual' | 'tactician' | 'architect' | null
  challenger_id: number
  challenger_name: string
  opponent_id?: number | null
  opponent_name?: string | null
  target_opponent_id?: number | null
  status: 'open' | 'active' | 'claiming' | 'completed' | 'cancelled' | 'expired'
  anomaly: AnomalyKey
  match_state: MatchState
  winner_id?: number | null
  is_draw: boolean
  stolen_card_instance_id?: number | null
  stolen_card_key?: string | null
  challenger_cxp_delta: number
  opponent_cxp_delta: number
  group_message_id?: number | null
  turn_deadline_at?: string | null
  claim_deadline_at?: string | null
  created_at: string
  completed_at?: string | null
  server_now?: string
}

export interface PackDefinition {
  pack_type: 'street' | 'harmonic' | 'vault'
  name: string
  cost_cxp: number
  card_count: number
  description: string
  pity_threshold?: number
}

export interface AnomalyDefinition {
  key: AnomalyKey
  name: string
  short: string
  description: string
}

export interface UserStats {
  user_id: number
  starter_claimed: boolean
  deck_card_ids: number[]
  pvp_wins: number
  pvp_losses: number
  pvp_draws: number
  practice_wins: number
  practice_losses: number
  practice_draws: number
  cards_stolen: number
  cards_lost: number
  packs_opened: number
  vault_pity: number
}

export interface LeaderboardEntry {
  user_id: number
  display_name: string
  username?: string | null
  cxp: number
  pvp_wins: number
  pvp_losses: number
  pvp_draws: number
  practice_wins: number
  cards_stolen: number
  cards_lost: number
  packs_opened: number
  unique_cards: number
  total_cards: number
}

export interface BootstrapPayload {
  ok: boolean
  bot_username: string
  catalog: CatalogCard[]
  packs: PackDefinition[]
  anomalies: Record<AnomalyKey, AnomalyDefinition>
  scrap_values: Record<string, number>
  profile: {
    user: {
      user_id: number
      display_name?: string | null
      username?: string | null
      cxp: number
    }
    level: number
    stats: UserStats
    deck_card_ids: number[]
    cards: OwnedCard[]
    just_granted_starter: boolean
  }
  active_match: TriadMatch | null
  open_matches: TriadMatch[]
  leaderboard: LeaderboardEntry[]
}
