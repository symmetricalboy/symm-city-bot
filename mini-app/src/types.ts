export type CardTheme = 'GEOMETRY' | 'SYNTH' | 'ARCADE' | 'CYBER' | 'LORE'
export type SymmetryType = 'NONE' | 'HORIZONTAL' | 'VERTICAL' | 'DUAL' | 'PURE'
export type AnomalyKey =
  | 'pure_board'
  | 'nexus_overcharge'
  | 'mirror_inversion'
  | 'crystalline_lock'
  | 'reverse_order'
  | 'fallen_ace'
  | 'plus_harmony'
  | 'corner_fortress'
  | 'ascension_flux'
  | 'fog_of_war'
  | 'cross_lock'
  | 'chaos_roulette'

export interface CatalogCard {
  card_number: number
  card_key: string
  name: string
  theme: CardTheme
  rarity: number
  series?: number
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
  series?: number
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
  ascension_boost?: number
}

export interface BoardCell {
  card: HydratedHandCard
  owner: 'A' | 'B'
  placed_by: 'A' | 'B'
  effective: EffectiveEdges
  locked: boolean
}

export interface MoveEvent {
  type: 'placed' | 'symmetry_flip' | 'plus_flip' | 'basic_flip' | 'combo_flip'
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
  ascension_boost?: number
}

export interface RoundTransitionSummary {
  completed_round: number
  round_winner: 'A' | 'B' | null
  round_scores: { A: number; B: number }
  next_round: number
  next_anomaly: AnomalyKey
  round_wins: { A: number; B: number }
}

export interface TriadPlayerCosmetics {
  board_skin: string
  deck_color: string
}

export interface TriadStoryBonusCardInfo {
  instance_id?: number
  card_key: string
  is_foil: boolean
  name: string
  rarity: number
  glyph: string
}

export interface MatchState {
  anomaly: AnomalyKey
  active_anomaly?: AnomalyKey
  best_of?: number
  target_round_wins?: number
  round_number: number
  round_wins?: { A: number; B: number }
  series_points?: { A: number; B: number }
  round_history?: Array<{
    round_number: number
    anomaly: AnomalyKey
    scores: { A: number; B: number }
    winner_side: 'A' | 'B' | null
  }>
  cosmetics?: {
    A?: TriadPlayerCosmetics
    B?: TriadPlayerCosmetics
  }
  story_meta?: {
    stage_key: string
    chapter_num: number
    chapter_title: string
    stage_num: number
    title: string
    opponent_name: string
    avatar: string
    is_boss: boolean
    intro: string
    first_clear_cxp: number
    replay_cxp: number
    was_already_cleared: boolean
    chapter_play_bonus_cards?: TriadStoryBonusCardInfo[]
  }
  story_rewards?: {
    first_clear?: boolean
    stage_card?: TriadStoryBonusCardInfo | null
    chapter_completed?: {
      chapter_num: number
      chapter_title: string
      bonus_cxp: number
      bonus_cards: TriadStoryBonusCardInfo[]
      is_final_chapter?: boolean
    } | null
  }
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
    round_transition?: RoundTransitionSummary
  } | null
  outcome?: {
    winner_side: 'A' | 'B' | null
    is_draw: boolean
    forfeited_by?: 'A' | 'B'
    final_scores: { A: number; B: number }
    round_wins?: { A: number; B: number }
    series_points?: { A: number; B: number }
  } | null
  stolen_card?: HydratedHandCard | null
}

export interface TriadMatch {
  id: number
  mode: 'pvp' | 'practice' | 'story'
  npc_difficulty?: 'casual' | 'tactician' | 'architect' | null
  story_stage_key?: string | null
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

export type PackTypeKey = 'street' | 'bluesky' | 'harmonic' | 'vault'

export interface PackDefinition {
  pack_type: PackTypeKey
  name: string
  cost_cxp: number
  card_count: number
  series_filter?: number | null
  description: string
  pity_threshold?: number
}

export interface AnomalyDefinition {
  key: AnomalyKey
  name: string
  short: string
  description: string
  badge?: string
}

export interface TriadBoardSkinDef {
  key: string
  name: string
  cost: number
  badge: string
  board_bg: string
  tile_bg: string
  border_color: string
  glow_color: string
  accent_color: string
  tagline: string
}

export interface TriadDeckColorDef {
  key: string
  name: string
  cost: number
  badge: string
  primary: string
  border: string
  glow: string
  bg_tint: string
  tagline: string
}

export interface TriadStoryStage {
  stage_key: string
  chapter_num: number
  stage_num: number
  title: string
  opponent_name: string
  avatar: string
  is_boss: boolean
  anomaly: AnomalyKey
  ai_difficulty: 'casual' | 'tactician' | 'architect'
  intro: string
  deck: string[]
  foil_indices: number[]
  first_clear_cxp: number
  replay_cxp: number
  first_clear_card?: TriadStoryBonusCardInfo | null
  unlocked: boolean
  wins: number
  attempts: number
  cleared: boolean
}

export interface TriadStoryChapter {
  chapter_num: number
  key: string
  title: string
  badge: string
  subtitle: string
  description: string
  clear_bonus_cxp: number
  play_bonus_cards: Array<TriadStoryBonusCardInfo | null>
  clear_bonus_cards: Array<TriadStoryBonusCardInfo | null>
  play_bonus_claimed: boolean
  clear_bonus_claimed: boolean
  unlocked: boolean
  completed: boolean
  cleared_count: number
  total_stages: number
  stages: TriadStoryStage[]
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
  story_wins?: number
  story_losses?: number
  cards_stolen: number
  cards_lost: number
  cards_scrapped?: number
  cards_fused?: number
  packs_opened: number
  vault_pity: number
  equipped_board_skin?: string
  unlocked_board_skins?: string[]
  equipped_deck_color?: string
  unlocked_deck_colors?: string[]
}

export interface LeaderboardEntry {
  rank?: number
  level?: number
  user_id: number
  display_name: string
  username?: string | null
  cxp: number
  pvp_wins: number
  pvp_losses: number
  pvp_draws: number
  practice_wins: number
  story_wins?: number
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
  board_skins?: TriadBoardSkinDef[]
  deck_colors?: TriadDeckColorDef[]
  app_themes?: AppThemeDef[]
  equipped_app_theme?: string
  unlocked_app_themes?: string[]
  app_backgrounds?: AppBackgroundDef[]
  equipped_app_bg?: string
  unlocked_app_bgs?: string[]
  story_chapters?: TriadStoryChapter[]
  scrap_values: Record<string, number>
  foil_scrap_mult?: number
  fusion_costs?: Record<string, number>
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
  | 'ai_chat'
  | 'reaction'
  | 'gamble'
  | 'steal'
  | 'trivia'
  | 'triad'
  | 'clicker'
  | 'build'
  | 'curio'
  | 'achievement'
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

export interface GameLeaderboardsPayload {
  ok: boolean
  games: {
    triad: LeaderboardEntry[]
    slots: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      total_won_cxp: number
      biggest_win_cxp: number
      biggest_bet_cxp: number
      total_jackpots: number
      total_raids: number
      total_spins_spent: number
    }>
    clicker: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      total_earned_cxp: number
      total_taps: number
      total_crits: number
      total_orbs: number
    }>
    steal: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      combined_haul_cxp: number
      total_stolen_cxp: number
      steals_succeeded: number
      targeted_steals: number
      traps_triggered: number
      trap_reversed_cxp: number
      shields_triggered: number
    }>
    trivia: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      wins: number
      prize_won_cxp: number
      hosted: number
      fees_cxp: number
    }>
    achievements?: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      unlocked_count: number
      total_achievements: number
      bonus_cxp_earned: number
    }>
    collectors: Array<{
      rank: number
      user_id: number
      display_name: string
      username?: string | null
      level: number
      ach_count: number
      ach_total: number
      ach_cxp: number
      unique_curios: number
      gifts_sent: number
    }>
  }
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

// -------------------------------------------------------------------
// SYMM SLOTS TYPES
// -------------------------------------------------------------------
export type SlotSymbolKey =
  | 'cherry'
  | 'coin'
  | 'clover'
  | 'bell'
  | 'energy'
  | 'vault'
  | 'diamond'
  | 'seven'

export type SlotUpgradeTrackKey =
  | 'regen'
  | 'bank'
  | 'juice'
  | 'luck'
  | 'raid'
  | 'radar'

export type SlotProfileKey = 'steady' | 'arcade' | 'degen'

export type SlotWinTier = 'miss' | 'win' | 'big' | 'mega' | 'raid' | 'jackpot'

export interface SlotSymbolDef {
  index: number
  key: SlotSymbolKey
  name: string
  tier: 'common' | 'uncommon' | 'special' | 'rare' | 'jackpot'
  accent: string
  three_mult: number
  pair_mult: number
  special: 'scatter_fever' | 'vault_raid' | 'wild' | 'jackpot' | null
  free_spins_base?: number
  desc: string
}

export interface SlotVolatilityProfileDef {
  key: SlotProfileKey
  name: string
  subtitle: string
  badge: string
  accent: string
  hit_rate_label: string
  ceiling_label: string
  tagline: string
  whiff_pity_gain: number
  pity_chest_mult: number
  scatter_mult: number
  symbols: SlotSymbolDef[]
}

export interface SlotPaylineDef {
  index: number
  name: string
  color: string
  cells: [number, number][]
}

export interface SlotUpgradeTier {
  level: number
  name: string
  value_label: string
  cost: number
  spins?: number
  interval_min?: number
  capacity?: number
  mult?: number
  luck_ratio?: number
}

export interface SlotUpgradeTrackDef {
  key: SlotUpgradeTrackKey
  name: string
  icon: string
  unit: string
  description: string
  tiers: SlotUpgradeTier[]
}

export interface SlotCabinetSkinDef {
  key: string
  name: string
  cost: number
  badge: string
  frame_grad: string
  accent_color: string
  glow_color: string
  reel_tint: string
  tagline: string
  reel_drop_only?: boolean
}

export type SlotReelThemeKey =
  | 'arcade_gloss'
  | 'cyber_neon'
  | 'retro_pixel'
  | 'stained_glass'
  | 'kawaii_pastel'
  | 'royal_gilded'

export interface SlotReelThemeDef {
  key: SlotReelThemeKey
  name: string
  cost: number
  badge: string
  accent_color: string
  preview_bg: string
  tagline: string
}

export type SlotSfxKey =
  | 'arcade_synth'
  | 'chiptune_8bit'
  | 'vegas_mech'
  | 'cosmic_lofi'

export interface SlotSfxDef {
  key: SlotSfxKey
  name: string
  cost: number
  badge: string
  accent_color: string
  tagline: string
}

export interface SlotMilestoneDef {
  key: string
  name: string
  icon: string
  desc: string
  reward_cxp: number
  reward_spins: number
}

export interface SlotPityState {
  points: number
  base_target: number
  pct_1x: number
  whiff_gain_pct: number
  micro_gain_pct: number
  base_chest_cxp: number
  chest_mult: number
}

export interface SlotBonusModeState {
  active: boolean
  spins_left: number
  current_mult: number
  locked_spin_multi: number
  palette: 'normal' | 'fever_overdrive'
}

export interface SlotPendingDoubleUpView {
  amount: number
  initial_amount: number
  next_win_amount: number
  flips_done: number
  flips_left: number
  max_flips: number
  remaining_ms: number
  expires_at: string
}

export interface SlotCommunityState {
  pot_cxp: number
  seed_cxp: number
  skim_pct: number
  total_popped_count: number
  last_winner_name: string | null
  last_won_cxp: number
  last_won_at: string | null
  hot_hour_active: boolean
  hot_hour_remaining_sec: number
  hot_hour_boost_pct: number
  hot_hour_triggered_by: string | null
}

export interface SlotRareDropReward {
  kind: 'skin' | 'curio' | 'triad_foil'
  item_key: string
  color_variant?: string
  badge: string
  title: string
  subtitle: string
  announce?: boolean
}

export interface SlotRaidSafeView {
  index: number
  opened: boolean
  cxp: number | null
  tier: 'standard' | 'gold' | 'mega' | null
}

export interface SlotPendingRaidView {
  multiplier: number
  bet_per_spin?: number
  picks_left: number
  total_won: number
  safes: SlotRaidSafeView[]
}

export interface SlotPlayerState {
  user_id: number
  cxp: number
  level: number
  spins: number
  bank_capacity: number
  regen_batch: number
  regen_interval_min: number
  regen_interval_sec: number
  next_drop_sec: number
  base_spin_cxp: number
  biggest_bet_cxp?: number
  max_multi_used?: number
  selected_profile: SlotProfileKey
  effective_spin_cxp: number
  juice_mult: number
  luck_ratio: number
  raid_mult: number
  radar_mult?: number
  radar_dup_guard?: boolean
  regen_level: number
  bank_level: number
  juice_level: number
  luck_level: number
  raid_level: number
  radar_level?: number
  pity: SlotPityState
  bonus_mode: SlotBonusModeState
  pending_double_up: SlotPendingDoubleUpView | null
  pending_raid: SlotPendingRaidView | null
  community: SlotCommunityState
  daily_drop_available: boolean
  daily_drop_spins?: number
  daily_drop_reset_sec?: number
  equipped_skin: string
  unlocked_skins: string[]
  equipped_reel_theme: SlotReelThemeKey
  unlocked_reel_themes: SlotReelThemeKey[]
  equipped_sfx: SlotSfxKey
  unlocked_sfx: SlotSfxKey[]
  claimed_milestones: string[]
  total_pulls: number
  total_spins_spent: number
  total_wins: number
  total_jackpots: number
  total_raids: number
  total_fever_rounds?: number
  total_double_wins?: number
  total_rare_drops?: number
  biggest_win_cxp: number
  total_won_cxp: number
  total_spent_cxp: number
  server_ts: number
}

export interface SlotWinningLine {
  line_index: number
  line_name: string
  color: string
  symbol_key: SlotSymbolKey
  symbol_name: string
  match_count: 2 | 3
  cells: [number, number][]
  multiplier: number
  cxp_payout: number
  wild_assisted?: boolean
  triggers_raid: boolean
}

export interface SlotSpinOutcome {
  profile: SlotProfileKey
  multiplier: number
  bet_per_spin: number
  total_bet_cxp: number
  is_fever_spin: boolean
  fever_extra_spins_won: number
  net_cxp_delta: number
  stake_value_cxp: number
  grid: SlotSymbolKey[][]
  pre_respin_grid: SlotSymbolKey[][] | null
  near_miss_respin: boolean
  stacked_wild_col: number | null
  winning_lines: SlotWinningLine[]
  scatter_count: number
  scatter_cells: [number, number][]
  scatter_payout_cxp: number
  fever_spins_awarded: number
  active_fever_mult: number
  total_multiplier: number
  payout_cxp: number
  triggers_raid: boolean
  jackpots_hit: number
  reel3_tease: boolean
  win_tier: SlotWinTier
  pity_triggered: boolean
  pity_feature: 'vault_raid' | 'fever_spins' | 'stacked_wild' | null
  pity_chest_cxp: number
  pity_gained_pct: number
  progressive_won_cxp: number
  hot_hour_active: boolean
  hot_hour_bonus_spin: number
  symm_tax_triggered: boolean
  rare_drop: SlotRareDropReward | null
}

export interface SlotLeaderboardEntry {
  rank: number
  user_id: number
  display_name: string
  total_pulls: number
  total_spins_spent: number
  total_wins: number
  total_jackpots: number
  total_raids: number
  biggest_win_cxp: number
  total_won_cxp: number
  equipped_skin: string
  level: number
}

export interface SlotCatalog {
  locked_bet_per_spin: number
  symbols: SlotSymbolDef[]
  profiles: Record<SlotProfileKey, SlotVolatilityProfileDef>
  fever_mult_ladder: number[]
  paylines: SlotPaylineDef[]
  multi_options: number[]
  upgrades: Record<SlotUpgradeTrackKey, SlotUpgradeTrackDef>
  skins: SlotCabinetSkinDef[]
  reel_themes: SlotReelThemeDef[]
  sfx_packs: SlotSfxDef[]
  milestones: SlotMilestoneDef[]
}

export interface SlotBootstrapPayload {
  ok: boolean
  state: SlotPlayerState
  catalog: SlotCatalog
  leaderboard: SlotLeaderboardEntry[]
}

// -------------------------------------------------------------------
// STEALING, VAULT DEFENSES & TRAPS TYPES
// -------------------------------------------------------------------
export type StealUpgradeTrackKey = 'max_steal' | 'min_steal' | 'cooldown'

export type StealConsumableKey =
  | 'single_shield'
  | 'trap'
  | 'half_shield_6h'
  | 'half_shield_24h'
  | 'half_shield_72h'

export interface StealUpgradeTrackDef {
  key: StealUpgradeTrackKey
  name: string
  icon: string
  max_level: number
  base_value: number
  step_value: number
  unit: string
  description: string
  costs: number[]
}

export interface StealConsumableDef {
  key: StealConsumableKey
  name: string
  icon: string
  kind: 'single_shield' | 'trap' | 'half_shield'
  hours?: number
  cost_cxp: number
  max_stack?: number
  badge: string
  description: string
}

export interface StealPlayerState {
  user_id: number
  cxp: number
  level: number
  max_steal_level: number
  min_steal_level: number
  cooldown_level: number
  min_steal: number
  max_steal: number
  cooldown_minutes: number
  cooldown_seconds: number
  remaining_cooldown_sec: number
  single_shields: number
  traps: number
  half_shield_active: boolean
  half_shield_remaining_sec: number
  half_shield_until: string | null
  steals_succeeded: number
  steals_failed: number
  targeted_steals: number
  total_stolen_cxp: number
  total_lost_to_thieves_cxp: number
  shields_triggered: number
  half_shields_triggered: number
  traps_triggered: number
  trap_reversed_cxp: number
  total_spent_upgrades_cxp: number
  server_ts: number
}

export interface StealTargetMember {
  user_id: number
  display_name: string
  username?: string | null
  cxp: number
  level: number
}

export interface StealLeaderboardEntry {
  rank: number
  user_id: number
  display_name: string
  username?: string | null
  level: number
  steals_succeeded: number
  targeted_steals: number
  total_stolen_cxp: number
  shields_triggered: number
  traps_triggered: number
  trap_reversed_cxp: number
  min_steal: number
  max_steal: number
  cooldown_minutes: number
}

export interface StealExecutionResult {
  outcome: 'stolen' | 'half_shielded' | 'shielded' | 'trapped'
  targeted: boolean
  fee_paid_cxp: number
  target_user_id: number
  target_name: string
  stolen_amount: number
  reversed_amount: number
  protected_amount: number
  desired_amount: number
  capped: boolean
}

export interface StealBootstrapPayload {
  ok: boolean
  state: StealPlayerState
  catalog: {
    target_fee_cxp: number
    upgrades: Record<StealUpgradeTrackKey, StealUpgradeTrackDef>
    consumables: StealConsumableDef[]
  }
  targets: StealTargetMember[]
  leaderboard: StealLeaderboardEntry[]
  recent_events: Array<{
    id: number
    summary: string
    event_type: string
    created_at: string | null
  }>
}

// -------------------------------------------------------------------
// CURIO GIFT SHOP, ACHIEVEMENTS HUB & USER PROFILES TYPES
// -------------------------------------------------------------------
export interface CurioCatalogItem {
  number: number
  shape_id: number
  key: string
  name: string
  icon: string
  tier: string
  tier_label: string
  tier_order: number
  price_cxp: number
  description: string
}

export interface CurioColorVariant {
  key: string
  label: string
  badge: string
  hex: string
  secondary: string
  glow: string
  bg_tint: string
}

export interface CurioTierDef {
  key?: string
  order: number
  label: string
  badge?: string
  accent?: string
}

export interface OwnedCurioItem {
  instance_id: number
  owner_user_id: number
  curio_key: string
  shape_id: number
  number: number
  name: string
  icon: string
  tier: string
  tier_label: string
  tier_order: number
  price_cxp: number
  description: string
  color_variant: string
  color_label: string
  color_badge: string
  color_hex: string
  color_secondary: string
  color_glow: string
  color_bg: string
  purchased_by_user_id: number
  gifted_by_user_id: number | null
  gifted_by_name: string | null
  recipient_name?: string
  gift_message: string | null
  acquired_at: string
  gifted_at: string | null
}

export interface SocialMemberSummary {
  rank: number
  user_id: number
  display_name: string
  username?: string | null
  cxp: number
  level: number
  title: string
  custom_title?: string | null
}

export interface GiftShopBootstrapPayload {
  ok: boolean
  cxp: number
  level: number
  catalog: {
    curios: CurioCatalogItem[]
    colors: CurioColorVariant[]
    tiers: CurioTierDef[]
  }
  my_curios: OwnedCurioItem[]
  members: SocialMemberSummary[]
  recent_gifts: OwnedCurioItem[]
}

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'diamond' | 'mythic'

export interface AchievementItem {
  key: string
  category: string
  name: string
  icon: string
  tier: AchievementTier
  target: number
  current: number
  progress_pct: number
  reward_cxp: number
  desc: string
  unlocked: boolean
  unlocked_at?: string | null
}

export interface AchievementCategorySummary {
  key: string
  name: string
  label?: string
  icon: string
  unlocked: number
  total: number
  earned_cxp: number
  possible_cxp: number
}

export interface AchievementsHubPayload {
  ok: boolean
  cxp: number
  newly_unlocked: Array<{
    key: string
    name: string
    icon: string
    tier: AchievementTier
    reward_cxp: number
  }>
  summary: {
    unlocked_count: number
    total_count: number
    completion_pct: number
    earned_cxp: number
    possible_cxp: number
  }
  categories: AchievementCategorySummary[]
  achievements: AchievementItem[]
  leaderboard: Array<{
    rank: number
    user_id: number
    display_name: string
    username?: string | null
    level: number
    unlocked_count: number
    total_achievements: number
    bonus_cxp_earned: number
  }>
}

export interface UserProfileDossier {
  has_dossier: boolean
  canonical_name: string
  known_aliases: string[]
  bio_summary: string
  personality_and_style: string
  interests: string[]
  notable_facts: string[]
  memory_count: number
  updated_at?: string | null
}

export interface UserProfilePayload {
  ok: boolean
  is_self: boolean
  profile: {
    user_id: number
    display_name: string
    username?: string | null
    is_admin: boolean
    cxp: number
    peak_cxp: number
    level: number
    title: string
    rank: number
    location?: string | null
    timezone?: string | null
    bio_summary: string
    interests: string[]
    equipped_app_theme?: string
    equipped_app_theme_name?: string
    equipped_app_bg?: string
    equipped_app_bg_name?: string
    equipped_title?: string | null
    equipped_title_label?: string | null
    level_title?: string
  }
  dossier?: UserProfileDossier
  stats: {
    chat: {
      messages_sent: number
      pos_reactions_received: number
      pos_reactions_given: number
      give_sent_count: number
      give_sent_cxp: number
      ai_asks: number
      ai_images_generated: number
      translations: number
    }
    triad: {
      initialized: boolean
      pvp_wins: number
      pvp_losses: number
      pvp_draws: number
      story_wins: number
      story_chapters_cleared: number
      story_stages_cleared: number
      practice_wins: number
      cards_stolen: number
      cards_lost: number
      unique_cards: number
      total_cards: number
      catalog_total: number
      packs_opened: number
      cards_fused: number
      equipped_board_skin: string
      equipped_deck_color: string
    }
    slots: {
      total_pulls: number
      total_spins_spent: number
      total_wins: number
      total_jackpots: number
      total_raids: number
      biggest_win_cxp: number
      biggest_bet_cxp: number
      total_won_cxp: number
      equipped_skin: string
    }
    clicker: {
      total_taps: number
      total_crits: number
      total_orbs: number
      total_earned_cxp: number
      equipped_colorway: string
    }
    steal: {
      steals_succeeded: number
      steals_failed: number
      targeted_steals: number
      total_stolen_cxp: number
      shields_triggered: number
      half_shields_triggered: number
      traps_triggered: number
      trap_reversed_cxp: number
      min_steal: number
      max_steal: number
      cooldown_minutes: number
    }
    trivia: {
      questions_hosted: number
      questions_won: number
      max_prize_won: number
      fees_collected: number
    }
  }
  achievements: {
    unlocked_count: number
    total_count: number
    completion_pct: number
    bonus_cxp_earned: number
    possible_cxp?: number
    categories?: AchievementCategorySummary[]
    items?: AchievementItem[]
    unlocked: Array<{
      key: string
      category: string
      name: string
      icon: string
      tier: AchievementTier
      tier_rank: number
      reward_cxp: number
      desc: string
      unlocked_at: string
    }>
    in_progress: Array<{
      key: string
      category: string
      name: string
      icon: string
      tier: AchievementTier
      current: number
      target: number
      progress_pct: number
      reward_cxp: number
      desc: string
    }>
  }
  curios: {
    total_owned: number
    unique_owned: number
    catalog_total: number
    total_value_cxp: number
    gifts_sent_count: number
    gifts_received_count: number
    items: OwnedCurioItem[]
  }
  recent_activity: Array<{
    id: string
    domain: string
    event_type: string
    summary: string
    created_at: string
  }>
  members: SocialMemberSummary[]
}

export type AppThemeKey =
  | 'cyber_nexus'
  | 'phosphor_00ff00'
  | 'neon_shibuya'
  | 'synthwave_84'
  | 'arasaka_crimson'
  | 'atproto_azure'
  | 'golden_bullion'
  | 'acid_overdrive'
  | 'cryo_chrome'
  | 'ultraviolet_void'
  | 'bio_luminescence'
  | 'prismatic_singularity'

export interface AppThemeDef {
  key: AppThemeKey | string
  name: string
  tagline: string
  cost_cxp: number
  tier: 'standard' | 'common' | 'rare' | 'epic' | 'legendary' | 'mythic'
  preview: {
    bg: string
    card: string
    primary: string
    secondary: string
    gold: string
  }
}

export interface QuizActiveQuestion {
  id: number
  asker_id: number
  asker_name: string
  asker_username?: string | null
  question_text: string
  prize_cxp: number
  guess_cost: number
  collected_cxp: number
  guess_count: number
  activated_at?: string | null
  expires_at?: string | null
  remaining_seconds: number
  is_mine: boolean
  my_accepted_answers?: string[] | null
}

export interface QuizMyQueuedQuestion {
  id: number
  queue_position: number
  question_text: string
  prize_cxp: number
  guess_cost: number
  accepted_answers: string[]
  created_at?: string | null
}

export interface QuizQueueLineupItem {
  id: number
  queue_position: number
  asker_id: number
  asker_name: string
  asker_username?: string | null
  prize_cxp: number
  guess_cost: number
  is_mine: boolean
  question_text?: string | null
  created_at?: string | null
}

export interface QuizHistoryItem {
  id: number
  status: 'answered' | 'cancelled' | 'expired'
  asker_id: number
  asker_name: string
  question_text: string
  prize_cxp: number
  guess_cost: number
  collected_cxp: number
  guess_count: number
  winner_id?: number | null
  winner_name?: string | null
  winning_answer?: string | null
  revealed_answers: string[]
  closed_at?: string | null
}

export interface QuizLeaderboardEntry {
  rank: number
  user_id: number
  display_name: string
  username?: string | null
  cxp: number
  questions_won: number
  prize_cxp_won: number
  questions_hosted: number
  fees_collected_cxp: number
}

export interface QuizShowStatePayload {
  user: {
    user_id: number
    display_name: string
    username?: string | null
    cxp: number
    level: number
    is_admin: boolean
  }
  active_question: QuizActiveQuestion | null
  total_queued: number
  my_queued_questions: QuizMyQueuedQuestion[]
  queue_lineup: QuizQueueLineupItem[]
  recent_history: QuizHistoryItem[]
  leaderboard: QuizLeaderboardEntry[]
}

export type MemoryShelfKey =
  | 'all'
  | 'community_lore'
  | 'projects_tech'
  | 'citizen_facts'
  | 'interests_hobbies'
  | 'tastes_opinions'
  | 'chronicles_events'
  | 'social_vibes'

export interface MemoryShelfInfo {
  key: MemoryShelfKey | string
  label: string
  tagline: string
  icon: string
  count: number
}

export interface MemorySubjectChip {
  subject_name: string
  subject_user_id: number | null
  scope: string
  count: number
}

export interface MemoryDossierItem {
  user_id: number
  display_name: string
  canonical_name: string
  username: string | null
  known_aliases: string[]
  bio_summary: string
  personality_and_style: string
  interests: string[]
  notable_facts: string[]
  memory_count: number
  updated_at?: string | null
}

export interface MemoryDocumentItem {
  id: number
  scope: 'COMMUNITY' | 'USER' | string
  category: string
  category_label: string
  shelf: MemoryShelfKey | string
  shelf_label: string
  shelf_icon: string
  subject_user_id: number | null
  subject_name: string
  title: string
  summary: string
  content: string
  importance_score: number
  keywords: string[]
  match_score?: number | null
  created_at?: string | null
  updated_at?: string | null
}

export interface MemoryCitizenFilterItem {
  user_id: number
  display_name: string
  username: string | null
  memory_count: number
}

export interface MemoryExplorePayload {
  ok: boolean
  query: string
  shelf: string
  scope: string
  sort: string
  total_matching: number
  stats: {
    total_memories: number
    community_memories: number
    citizen_memories: number
    total_dossiers?: number
    total_keywords: number
  }
  shelves: MemoryShelfInfo[]
  subjects: MemorySubjectChip[]
  citizens?: MemoryCitizenFilterItem[]
  dossiers?: MemoryDossierItem[]
  items: MemoryDocumentItem[]
}

export interface MemoryItemDetailPayload {
  ok: boolean
  item: MemoryDocumentItem
  related: MemoryDocumentItem[]
}

export interface CitizenTitleDef {
  key: string
  label: string
  tier: 'starter' | 'common' | 'rare' | 'epic' | 'mythic'
  cost_cxp: number
  tagline: string
}

export interface CitizenTitlesPayload {
  ok: boolean
  cxp: number
  equipped_title: string | null
  equipped_title_label: string | null
  unlocked_titles: string[]
  titles: CitizenTitleDef[]
}

export interface CxpActivityItem {
  id: number
  delta_cxp: number
  balance_after: number
  category: CxpCategoryKey
  sub_type: string | null
  counterparty_id: number | null
  counterparty_name: string | null
  summary: string
  created_at: string
}

export interface CxpActivityPayload {
  ok: boolean
  cxp: number
  total_count: number
  category: string
  items: CxpActivityItem[]
}

// =========================================================================
// BUILD (RTS / CITY-BUILDER) TYPES
// =========================================================================

export interface AppBackgroundDef {
  key: string
  name: string
  tagline: string
  cost_cxp: number
  tier: string
  accent: string
}

export type BuildCategoryKey =
  | 'residential'
  | 'food'
  | 'power'
  | 'civic'
  | 'commercial'
  | 'industry'
  | 'science'
  | 'defense'

export type BuildBudgetDeptKey =
  | 'utilities'
  | 'welfare'
  | 'research'
  | 'defense'

export type BuildAttackEdge = 'north' | 'south' | 'west' | 'east'

export interface BuildBuildingDef {
  key: string
  name: string
  category: BuildCategoryKey
  size: 1 | 2
  starter: boolean
  research_tier: number
  research_data_cost: number
  requires_research: string | null
  alloy_cost: number
  power_delta: number
  food_delta: number
  base_pop: number
  max_citizen_tier: number
  cxp_per_hr: number
  alloy_per_hr: number
  data_per_hr: number
  fuel_per_hr: number
  pollution: number
  clean_air_radius: number
  provides_transit: boolean
  provides_service: boolean
  provides_culture: boolean
  vault_bonus: number
  max_hp: number
  turret_dps: number
  turret_range: number
  turret_slow: number
  shield_dome: boolean
  accent: string
  rule_tag: string
  tagline: string
}

export interface BuildMetropolisDistrictMeta {
  slot: number
  row: number
  col: number
  key: string
  name: string
  terrain: string
  starter: boolean
  unlock_alloy_cost: number
  min_pop_to_unlock: number
  bonuses: Record<string, number>
  trait_label: string
  accent: string
  is_perimeter: boolean
}

export interface BuildDistrictCharterDef {
  key: string
  name: string
  effect_label: string
  accent: string
}

export interface BuildOrdinanceDef {
  key: string
  name: string
  effect_label: string
  tagline: string
  mods: Record<string, number | boolean>
  accent: string
}

export interface BuildBudgetDeptDef {
  key: BuildBudgetDeptKey
  name: string
  per_chip_label: string
  accent: string
}

export interface BuildCityCondition {
  key: string
  name: string
  desc: string
  mods: Record<string, number>
  tip: string
  accent: string
  remaining_seconds: number
}

export interface BuildPetitionChoice {
  id: string
  label: string
  summary: string
  reward: Record<string, number | string>
}

export interface BuildPetitionItem {
  instance_id: string
  key: string
  title: string
  prompt: string
  accent: string
  choices: BuildPetitionChoice[]
}

export interface BuildRndGrantDef {
  key: string
  name: string
  data_cost: number
  effect_label: string
  accent: string
}

export interface BuildRaidSquadDef {
  key: string
  name: string
  fuel_cost: number
  hp: number
  speed: number
  bldg_damage: number
  emp_radius: number
  splash?: boolean
  loot_mult: number
  icon: string
  accent: string
  role: string
  tagline: string
}

export interface BuildRaidOrbitalDef {
  key: string
  name: string
  fuel_cost: number
  accent: string
  tagline: string
}

export interface BuildBiomeDef {
  key: string
  name: string
  cost_cxp: number
  tier: string
  bg: string
  grid_line: string
  accent: string
  tagline: string
}

export interface BuildCoreSkinDef {
  key: string
  name: string
  cost_cxp: number
  tier: string
  accent: string
  glow: string
  tagline: string
}

export interface BuildTile {
  r: number
  c: number
  type: string
  size: number
  level: number
  hp: number
  max_hp_value: number
  powered: boolean
  citizen_tier: number
  population: number
  is_polluted: boolean
  has_transit: boolean
  has_service: boolean
  has_culture: boolean
  is_symmetric: boolean
  is_quad_symmetric: boolean
  cxp_per_hr: number
  alloy_per_hr: number
  data_per_hr: number
  fuel_per_hr: number
  turret_dps: number
  repair_cost_alloy: number
  upgrade_cost_alloy: number
}

export interface BuildDistrictState extends BuildMetropolisDistrictMeta {
  unlocked: boolean
  charter: string
  tiles: BuildTile[]
  building_count: number
  damaged_count: number
  repair_alloy_cost: number
  symmetry_pct: number
  quad_symmetry_pct: number
  population: number
  cxp_per_hr: number
  alloy_per_hr: number
  data_per_hr: number
  fuel_per_hr: number
  defense_rating: number
  turret_mult: number
}

export interface BuildCityState {
  user_id: number
  city_name: string
  alloy: number
  data_pts: number
  fuel: number
  vault_cxp: number
  equipped_biome: string
  unlocked_biomes: string[]
  equipped_core: string
  unlocked_cores: string[]
  unlocked_blueprints: string[]
  petitions: BuildPetitionItem[]
  shield_seconds_remaining: number
  raid_cooldown_seconds: number
  raid_wins: number
  raid_losses: number
  defenses_won: number
  total_cxp_harvested: number
  total_cxp_looted: number
  districts: BuildDistrictState[]
  unlocked_districts_count: number
  capitol_bastion_active: boolean
  intact_perimeter_count: number
  ordinance: string
  budget: Record<BuildBudgetDeptKey, number>
  budget_total_chips: number
  budget_used_chips: number
  condition: BuildCityCondition
  active_buffs: Record<string, number>
  power_supply: number
  power_demand: number
  power_net: number
  power_ratio_pct: number
  food_supply: number
  food_demand: number
  food_net: number
  food_tax_mult_pct: number
  population: number
  cxp_per_hr: number
  alloy_per_hr: number
  data_per_hr: number
  fuel_per_hr: number
  vault_cap_cxp: number
  alloy_cap: number
  data_cap: number
  fuel_cap: number
  symmetry_pct: number
  quad_symmetry_pct: number
  building_count: number
  damaged_count: number
  total_repair_alloy: number
  repair_discount_pct: number
  defense_power: number
  prosperity_score: number
  district_level: number
  vault_shield_frac: number
}

export interface BuildRaidTarget {
  user_id: number
  display_name: string
  username?: string | null
  city_name: string
  district_level: number
  unlocked_districts_count: number
  prosperity_score: number
  defense_power: number
  symmetry_pct: number
  est_vault_cxp: number
  est_alloy: number
  est_data: number
  equipped_biome: string
  shield_seconds_remaining: number
}

export interface BuildRaidWave {
  wave: number
  title: string
  detail: string
}

export interface BuildDamagedStructure {
  r: number
  c: number
  type: string
  name: string
  hp_before: number
  hp_after: number
  hp_lost: number
}

export interface BuildRaidFrameDrone {
  id: number
  key: string
  icon: string
  accent: string
  r: number
  c: number
  hp: number
  max_hp: number
  alive: boolean
}

export interface BuildRaidFrameLaser {
  from_r: number
  from_c: number
  to_r: number
  to_c: number
  color: string
}

export interface BuildRaidFrameBurst {
  r: number
  c: number
  kind: string
  label: string
}

export interface BuildRaidFrame {
  tick: number
  drones: BuildRaidFrameDrone[]
  lasers: BuildRaidFrameLaser[]
  bursts: BuildRaidFrameBurst[]
  shields_up: boolean
  tile_hps: Record<string, number>
}

export interface BuildRaidResult {
  attacker_won: boolean
  attack_edge?: BuildAttackEdge
  attacker_power: number
  defender_power: number
  cxp_looted: number
  victory_bonus_cxp: number
  alloy_looted: number
  data_looted?: number
  salvage_alloy: number
  tiles_breached?: number
  drones_downed?: number
  damaged_structures?: BuildDamagedStructure[]
  frames?: BuildRaidFrame[]
  waves: BuildRaidWave[]
}

export interface BuildRaidLog {
  id: number
  attacker_id: number
  defender_id: number
  attacker_name: string
  defender_name: string
  attacker_power: number
  defender_power: number
  attacker_won: boolean
  cxp_looted: number
  victory_bonus_cxp: number
  alloy_looted: number
  salvage_alloy: number
  waves: BuildRaidWave[]
  created_at: string
}

export interface BuildStatePayload {
  user: {
    user_id: number
    display_name: string
    cxp: number
  }
  city: BuildCityState
  catalog: {
    grid_rows: number
    grid_cols: number
    max_building_level: number
    metropolis_districts: BuildMetropolisDistrictMeta[]
    district_charters: BuildDistrictCharterDef[]
    categories: Array<{ key: BuildCategoryKey; label: string; accent: string }>
    buildings: BuildBuildingDef[]
    ordinances: BuildOrdinanceDef[]
    budget_departments: BuildBudgetDeptDef[]
    rnd_grants: BuildRndGrantDef[]
    raid_squads: BuildRaidSquadDef[]
    raid_orbitals: BuildRaidOrbitalDef[]
    biomes: BuildBiomeDef[]
    core_skins: BuildCoreSkinDef[]
  }
  raid_targets: BuildRaidTarget[]
  raid_logs: BuildRaidLog[]
}

export interface DonationHistoryItem {
  session_id: string
  amount_usd: number
  cxp_reward: number
  livemode: boolean
  completed_at: string | null
}

export interface DonateStatusPayload {
  ok: boolean
  configured: boolean
  livemode: boolean
  publishable_key: string
  cxp_per_dollar: number
  min_usd: number
  max_usd: number
  total_usd: number
  total_cxp: number
  donation_count: number
  recent: DonationHistoryItem[]
}

export interface DonateCheckoutPayload {
  ok: boolean
  session_id: string
  checkout_url: string
  amount_usd: number
  cxp_reward: number
  livemode: boolean
}

export interface DonateVerifyPayload {
  ok: boolean
  paid: boolean
  already_completed: boolean
  status: string
  amount_usd: number
  cxp_reward: number
  new_cxp: number | null
}
