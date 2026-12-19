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

// =====================================================================
// CXP ANALYTICS, MULTI-USER HISTORY COMPARISON & LEADERBOARD TYPES
// =====================================================================

export type CxpCategoryKey =
  | 'message'
  | 'reaction'
  | 'gamble'
  | 'steal'
  | 'trivia'
  | 'triad'
  | 'clicker'
  | 'give'
  | 'admin_give'
  | 'legacy'
  | 'other'

export type CxpTimeframeKey =
  | '24h'
  | '7d'
  | '30d'
  | '90d'
  | 'today'
  | 'week'
  | 'month'
  | 'year'
  | 'contest'
  | 'all'
  | 'custom'

export type CxpLeaderboardMetric =
  | 'auto'
  | 'total_balance'
  | 'net_change'
  | 'gained'
  | 'lost'
  | 'activity_count'

export interface CxpDirectoryMember {
  user_id: number
  display_name: string
  username?: string | null
  is_admin: boolean
  total_cxp: number
  level: number
}

export interface CxpLeaderboardRow {
  rank: number
  user_id: number
  display_name: string
  username?: string | null
  is_admin: boolean
  level: number
  total_cxp: number
  period_net: number
  period_gained: number
  period_lost: number
  event_count: number
  metric_value: number
  by_category_net: Partial<Record<CxpCategoryKey, number>>
  by_category_gained: Partial<Record<CxpCategoryKey, number>>
}

export interface CxpLeaderboardPayload {
  ok: boolean
  window_label: string
  window_start?: string | null
  window_end: string
  effective_metric: Exclude<CxpLeaderboardMetric, 'auto'>
  category: 'all' | CxpCategoryKey
  include_admins: boolean
  sort_dir: 'asc' | 'desc'
  contest: {
    active: boolean
    start_date?: string | null
    end_date?: string | null
    label?: string | null
  }
  totals: {
    ranked_members: number
    total_community_cxp: number
    period_total_gained: number
    period_total_lost: number
    period_events: number
    by_category: Record<
      CxpCategoryKey,
      { net: number; gained: number; lost: number; count: number }
    >
  }
  my_entry: CxpLeaderboardRow | null
  entries: CxpLeaderboardRow[]
  directory: CxpDirectoryMember[]
}

export interface CxpCategoryDetail {
  net: number
  gained: number
  lost: number
  count: number
  wins?: number
  losses?: number
  pushes?: number
  draws?: number
  wagered?: number
  best_win?: number
  stole_count?: number
  robbed_count?: number
  blocked_count?: number
  defended_count?: number
  questions_asked?: number
  wrong_guesses?: number
  packs?: number
  sent_count?: number
  received_count?: number
}

export interface CxpUserHistorySeries {
  user: {
    user_id: number
    display_name: string
    username?: string | null
    is_admin: boolean
    current_cxp: number
    level: number
  }
  summary: {
    start_balance: number
    end_balance: number
    net_change: number
    pct_change: number
    high_balance: number
    high_ts: number
    low_balance: number
    low_ts: number
    event_count: number
  }
  trajectory: Array<{ t: number; b: number; d: number }>
  daily_series: Array<{
    date: string
    net: number
    gained: number
    lost: number
    by_cat: Partial<Record<CxpCategoryKey, number>>
  }>
  categories: Record<CxpCategoryKey, CxpCategoryDetail>
}

export interface CxpHistoryPayload {
  ok: boolean
  window_label: string
  min_ts: number
  max_ts: number
  contest_active: boolean
  series: CxpUserHistorySeries[]
}

// -------------------------------------------------------------------
// CXP CLICKER TYPES
// -------------------------------------------------------------------
export type ClickerUpgradeTrackKey =
  | 'click'
  | 'auto'
  | 'bank'
  | 'luck'
  | 'capacitor'

export interface ClickerUpgradeTier {
  level: number
  name: string
  value: number
  regen_sec?: number
  cost: number
}

export interface ClickerUpgradeTrackDef {
  key: ClickerUpgradeTrackKey
  name: string
  icon: string
  unit: string
  description: string
  tiers: ClickerUpgradeTier[]
}

export interface ClickerColorwayDef {
  key: string
  name: string
  cost: number
  badge: string
  top_grad: string
  rim_color: string
  glow_color: string
  text_color: string
  tagline: string
}

export interface ClickerParticleDef {
  key: string
  name: string
  cost: number
  icon: string
  tagline: string
}

export interface ClickerSfxDef {
  key: string
  name: string
  cost: number
  icon: string
  tagline: string
}

export interface ClickerTitleDef {
  key: string
  label: string
  cost: number
}

export interface ClickerMilestoneDef {
  key: string
  name: string
  icon: string
  desc: string
  reward_cxp: number
}

export interface ClickerPlayerState {
  user_id: number
  cxp: number
  level: number
  click_level: number
  auto_level: number
  bank_level: number
  luck_level: number
  capacitor_level: number
  tap_power: number
  auto_per_min: number
  bank_capacity: number
  bank_stored: number
  bank_stored_exact: number
  crit_pct: number
  energy: number
  max_energy: number
  regen_sec: number
  total_taps: number
  total_crits: number
  total_orbs: number
  total_tap_cxp: number
  total_bank_cxp: number
  total_spent_cxp: number
  equipped_colorway: string
  unlocked_colorways: string[]
  equipped_particle: string
  unlocked_particles: string[]
  equipped_sfx: string
  unlocked_sfx: string[]
  equipped_title: string
  unlocked_titles: string[]
  claimed_milestones: string[]
  server_ts: number
}

export interface ClickerLeaderboardEntry {
  rank: number
  user_id: number
  display_name: string
  total_taps: number
  total_crits: number
  total_earned_cxp: number
  click_level: number
  auto_level: number
  equipped_colorway: string
  equipped_title: string
  colorways_owned: number
  level: number
}

export interface ClickerCatalog {
  upgrades: Record<ClickerUpgradeTrackKey, ClickerUpgradeTrackDef>
  colorways: ClickerColorwayDef[]
  particles: ClickerParticleDef[]
  sfx: ClickerSfxDef[]
  titles: ClickerTitleDef[]
  milestones: ClickerMilestoneDef[]
}

export interface ClickerBootstrapPayload {
  ok: boolean
  state: ClickerPlayerState
  catalog: ClickerCatalog
  leaderboard: ClickerLeaderboardEntry[]
}
