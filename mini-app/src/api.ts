import type {
  AchievementsHubPayload,
  AnomalyKey,
  AppBackgroundDef,
  AppThemeDef,
  BootstrapPayload,
  BuildAttackEdge,
  BuildBudgetDeptKey,
  BuildCityState,
  BuildRaidResult,
  BuildStatePayload,
  CitizenTitleDef,
  CitizenTitlesPayload,
  ClickerBootstrapPayload,
  ClickerLeaderboardEntry,
  ClickerMilestoneDef,
  ClickerPlayerState,
  ClickerUpgradeTrackKey,
  CxpActivityPayload,
  CxpCategoryKey,
  CxpHistoryPayload,
  CxpLeaderboardMetric,
  CxpLeaderboardPayload,
  DonateCheckoutPayload,
  DonateStatusPayload,
  DonateVerifyPayload,
  GameLeaderboardsPayload,
  GiftShopBootstrapPayload,
  MemoryExplorePayload,
  MemoryItemDetailPayload,
  OwnedCard,
  OwnedCurioItem,
  PackTypeKey,
  QuizShowStatePayload,
  SlotBootstrapPayload,
  SlotLeaderboardEntry,
  SlotMilestoneDef,
  SlotPlayerState,
  SlotProfileKey,
  SlotSpinOutcome,
  SlotUpgradeTrackKey,
  SocialMemberSummary,
  StealBootstrapPayload,
  StealConsumableKey,
  StealExecutionResult,
  StealLeaderboardEntry,
  StealPlayerState,
  StealTargetMember,
  StealUpgradeTrackKey,
  TriadMatch,
  TriadStoryBonusCardInfo,
  TriadStoryChapter,
  UserProfilePayload,
  UserStats,
} from './types'
import {
  clearStoredWebSession,
  getStoredWebSession,
} from './webAuth'

const DEFAULT_BACKEND_URL = 'https://symm-city-bot-production.up.railway.app'

export const API_BASE_URL: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_BACKEND_URL
).replace(/\/+$/, '')

export function getTelegramInitData(): string {
  const tgInit = window.Telegram?.WebApp?.initData
  if (tgInit && tgInit.length > 0) return tgInit
  const webSess = getStoredWebSession()
  if (webSess && webSess.length > 0) return webSess
  const params = new URLSearchParams(window.location.search)
  return params.get('dev_auth') || ''
}

export function extractRequestedMatchId(): number | null {
  const params = new URLSearchParams(window.location.search)
  const qMatch = params.get('match')
  if (qMatch && /^\d+$/.test(qMatch)) {
    return Number(qMatch)
  }
  const startParam =
    window.Telegram?.WebApp?.initDataUnsafe?.start_param ||
    params.get('tgWebAppStartParam') ||
    params.get('startapp') ||
    ''
  const m = /^(?:match|triad)_(\d+)$/i.exec(startParam.trim())
  if (m) return Number(m[1])
  return null
}

export function extractStartParam(): string {
  const params = new URLSearchParams(window.location.search)
  return (
    window.Telegram?.WebApp?.initDataUnsafe?.start_param ||
    params.get('tgWebAppStartParam') ||
    params.get('startapp') ||
    ''
  )
    .trim()
    .toLowerCase()
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const initData = getTelegramInitData()
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(initData ? { 'X-Telegram-Init-Data': initData } : {}),
      ...(options.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (
      res.status === 401 &&
      initData.startsWith('websess:') &&
      !(window.Telegram?.WebApp?.initData)
    ) {
      clearStoredWebSession()
    }
    const msg =
      typeof data?.detail === 'string'
        ? data.detail
        : `Request failed (${res.status})`
    throw new Error(msg)
  }
  return data as T
}

export interface WebAuthLoginResponse {
  ok: boolean
  session_token: string
  user: {
    user_id: number
    display_name: string
    username?: string | null
    picture?: string | null
  }
}

export const authApi = {
  config: () =>
    requestJson<{
      ok: boolean
      oidc_enabled: boolean
      client_id: string | null
      authorization_endpoint: string
      scopes: string[]
      chat_url: string
    }>('/api/auth/config'),

  loginWithIdToken: (idToken: string, expectedNonce?: string) =>
    requestJson<WebAuthLoginResponse>('/api/auth/oidc/id-token', {
      method: 'POST',
      body: JSON.stringify({
        id_token: idToken,
        expected_nonce: expectedNonce ?? null,
      }),
    }),

  exchangeCode: (opts: {
    code: string
    redirectUri: string
    codeVerifier?: string
    expectedNonce?: string
  }) =>
    requestJson<WebAuthLoginResponse>('/api/auth/oidc/exchange', {
      method: 'POST',
      body: JSON.stringify({
        code: opts.code,
        redirect_uri: opts.redirectUri,
        code_verifier: opts.codeVerifier ?? null,
        expected_nonce: opts.expectedNonce ?? null,
      }),
    }),
}

export const triadApi = {
  bootstrap: () => requestJson<BootstrapPayload>('/api/triad/bootstrap'),

  lobby: () =>
    requestJson<{
      ok: boolean
      cxp: number
      active_match: TriadMatch | null
      open_matches: TriadMatch[]
      leaderboard: BootstrapPayload['leaderboard']
    }>('/api/triad/lobby'),

  story: () =>
    requestJson<{
      ok: boolean
      story_chapters: TriadStoryChapter[]
    }>('/api/triad/story'),

  cosmetic: (kind: 'board' | 'deck', itemKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      kind: 'board' | 'deck'
      item_key: string
      cost_cxp: number
      new_cxp: number
      stats: UserStats
    }>('/api/triad/cosmetics', {
      method: 'POST',
      body: JSON.stringify({ kind, item_key: itemKey }),
    }),

  saveDeck: (cardInstanceIds: number[]) =>
    requestJson<{ ok: boolean; deck_card_ids: number[] }>('/api/triad/deck', {
      method: 'PUT',
      body: JSON.stringify({ card_instance_ids: cardInstanceIds }),
    }),

  buyPack: (packType: PackTypeKey) =>
    requestJson<{
      ok: boolean
      pack_type: string
      cost_cxp: number
      new_cxp: number
      vault_pity: number
      pulled_cards: OwnedCard[]
    }>('/api/triad/packs/buy', {
      method: 'POST',
      body: JSON.stringify({ pack_type: packType }),
    }),

  scrapCard: (cardInstanceId: number) =>
    requestJson<{
      ok: boolean
      scrapped_instance_id: number
      refund_cxp: number
      new_cxp: number
      deck_card_ids: number[]
    }>('/api/triad/cards/scrap', {
      method: 'POST',
      body: JSON.stringify({ card_instance_id: cardInstanceId }),
    }),

  fuseCard: (cardKey: string) =>
    requestJson<{
      ok: boolean
      fee_cxp?: number
      new_cxp?: number
      consumed_ids: number[]
      created_cards: OwnedCard[]
      deck_card_ids: number[]
    }>('/api/triad/cards/fuse', {
      method: 'POST',
      body: JSON.stringify({ card_key: cardKey }),
    }),

  createMatch: (opts: {
    mode: 'pvp' | 'practice' | 'story'
    cardInstanceIds: number[]
    npcDifficulty?: 'casual' | 'tactician' | 'architect'
    anomaly?: AnomalyKey | 'random' | null
    storyStageKey?: string | null
    postToGroup?: boolean
  }) =>
    requestJson<{
      ok: boolean
      posted_to_group?: boolean
      resumed_existing?: boolean
      chapter_play_bonus_cards?: TriadStoryBonusCardInfo[]
      match: TriadMatch
    }>('/api/triad/matches/create', {
      method: 'POST',
      body: JSON.stringify({
        mode: opts.mode,
        card_instance_ids: opts.cardInstanceIds,
        npc_difficulty: opts.npcDifficulty ?? 'tactician',
        anomaly: opts.anomaly ?? null,
        story_stage_key: opts.storyStageKey ?? null,
        post_to_group: Boolean(opts.postToGroup),
      }),
    }),

  postInviteToGroup: (matchId: number) =>
    requestJson<{ ok: boolean; posted_to_group?: boolean }>(
      `/api/triad/matches/${matchId}/post-invite`,
      { method: 'POST' },
    ),

  cancelMatch: (matchId: number) =>
    requestJson<{ ok: boolean }>(`/api/triad/matches/${matchId}/cancel`, {
      method: 'POST',
    }),

  joinMatch: (matchId: number, cardInstanceIds: number[]) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ card_instance_ids: cardInstanceIds }),
      },
    ),

  getMatch: (matchId: number) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}`,
    ),

  playMove: (matchId: number, cardInstanceId: number, row: number, col: number) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}/move`,
      {
        method: 'POST',
        body: JSON.stringify({
          card_instance_id: cardInstanceId,
          row,
          col,
        }),
      },
    ),

  claimTrophy: (matchId: number, cardInstanceId: number) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}/claim`,
      {
        method: 'POST',
        body: JSON.stringify({ card_instance_id: cardInstanceId }),
      },
    ),

  forfeitMatch: (matchId: number) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}/forfeit`,
      { method: 'POST' },
    ),
}

export const cxpApi = {
  leaderboard: (opts: {
    timeframe?: string
    startDate?: string
    endDate?: string
    category?: 'all' | CxpCategoryKey
    metric?: CxpLeaderboardMetric
    sortDir?: 'desc' | 'asc'
    includeAdmins?: boolean
    limit?: number
  }) => {
    const q = new URLSearchParams()
    if (opts.timeframe) q.set('timeframe', opts.timeframe)
    if (opts.startDate) q.set('start_date', opts.startDate)
    if (opts.endDate) q.set('end_date', opts.endDate)
    if (opts.category) q.set('category', opts.category)
    if (opts.metric) q.set('metric', opts.metric)
    if (opts.sortDir) q.set('sort_dir', opts.sortDir)
    if (opts.includeAdmins !== undefined) {
      q.set('include_admins', String(opts.includeAdmins))
    }
    if (opts.limit) q.set('limit', String(opts.limit))
    return requestJson<CxpLeaderboardPayload>(`/api/cxp/leaderboard?${q.toString()}`)
  },

  gameLeaderboards: (limit = 35) =>
    requestJson<GameLeaderboardsPayload>(`/api/cxp/game-leaderboards?limit=${limit}`),

  history: (opts: {
    userIds?: number[]
    preset?: 'me_top3' | 'top5' | 'rivals'
    timeframe?: string
    startDate?: string
    endDate?: string
  }) => {
    const q = new URLSearchParams()
    if (opts.preset) q.set('preset', opts.preset)
    else if (opts.userIds && opts.userIds.length > 0) {
      q.set('user_ids', opts.userIds.join(','))
    }
    if (opts.timeframe) q.set('timeframe', opts.timeframe)
    if (opts.startDate) q.set('start_date', opts.startDate)
    if (opts.endDate) q.set('end_date', opts.endDate)
    return requestJson<CxpHistoryPayload>(`/api/cxp/history?${q.toString()}`)
  },

  activity: (opts?: {
    category?: 'all' | CxpCategoryKey
    limit?: number
    offset?: number
  }) => {
    const q = new URLSearchParams()
    if (opts?.category && opts.category !== 'all') q.set('category', opts.category)
    if (opts?.limit) q.set('limit', String(opts.limit))
    if (opts?.offset) q.set('offset', String(opts.offset))
    const qs = q.toString()
    return requestJson<CxpActivityPayload>(
      `/api/cxp/activity${qs ? `?${qs}` : ''}`,
    )
  },
}

export const clickerApi = {
  state: () => requestJson<ClickerBootstrapPayload>('/api/clicker/state'),

  sync: (opts: { taps: number; feverTaps?: number; orbPops?: number }) =>
    requestJson<{
      ok: boolean
      earned_cxp: number
      accepted_taps: number
      crits_hit: number
      orb_cxp: number
      new_milestones: ClickerMilestoneDef[]
      state: ClickerPlayerState
    }>('/api/clicker/sync', {
      method: 'POST',
      body: JSON.stringify({
        taps: opts.taps,
        fever_taps: opts.feverTaps ?? 0,
        orb_pops: opts.orbPops ?? 0,
      }),
    }),

  collect: () =>
    requestJson<{
      ok: boolean
      collected_cxp: number
      new_milestones: ClickerMilestoneDef[]
      state: ClickerPlayerState
    }>('/api/clicker/collect', {
      method: 'POST',
    }),

  upgrade: (track: ClickerUpgradeTrackKey) =>
    requestJson<{
      ok: boolean
      upgraded_track: ClickerUpgradeTrackKey
      new_level: number
      tier_name: string
      cost_cxp: number
      state: ClickerPlayerState
      leaderboard: ClickerLeaderboardEntry[]
    }>('/api/clicker/upgrade', {
      method: 'POST',
      body: JSON.stringify({ track }),
    }),

  cosmetic: (
    kind: 'colorway' | 'particle' | 'sfx' | 'title',
    itemKey: string,
  ) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      new_milestones: ClickerMilestoneDef[]
      state: ClickerPlayerState
      leaderboard: ClickerLeaderboardEntry[]
    }>('/api/clicker/cosmetic', {
      method: 'POST',
      body: JSON.stringify({ kind, item_key: itemKey }),
    }),
}

export const slotsApi = {
  state: () => requestJson<SlotBootstrapPayload>('/api/slots/state'),

  selectProfile: (profile: SlotProfileKey) =>
    requestJson<{
      ok: boolean
      selected_profile: SlotProfileKey
      state: SlotPlayerState
    }>('/api/slots/profile', {
      method: 'POST',
      body: JSON.stringify({ profile }),
    }),

  spin: (multiplier: number, profile: SlotProfileKey = 'arcade') =>
    requestJson<{
      ok: boolean
      spin: SlotSpinOutcome
      new_milestones: SlotMilestoneDef[]
      state: SlotPlayerState
    }>('/api/slots/spin', {
      method: 'POST',
      body: JSON.stringify({ multiplier, profile }),
    }),

  doubleUp: (
    action: 'flip' | 'collect' = 'flip',
    choice: 'gold' | 'cyan' = 'gold',
  ) =>
    requestJson<{
      ok: boolean
      action: 'flip' | 'collect'
      won: boolean | null
      choice?: 'gold' | 'cyan'
      outcome_side: 'gold' | 'cyan' | null
      payout_cxp: number
      net_delta_cxp: number
      flips_done: number
      flips_left: number
      new_milestones: SlotMilestoneDef[]
      state: SlotPlayerState
    }>('/api/slots/double', {
      method: 'POST',
      body: JSON.stringify({ action, choice }),
    }),

  raid: (vaultIndex: number) =>
    requestJson<{
      ok: boolean
      picked: Array<{
        index: number
        cxp: number
        tier: 'standard' | 'gold' | 'mega'
      }>
      raid_completed: boolean
      total_raid_cxp: number
      hot_hour_ignited: boolean
      missed_safes: Array<{
        index: number
        cxp: number
        tier: 'standard' | 'gold' | 'mega'
      }>
      new_milestones: SlotMilestoneDef[]
      state: SlotPlayerState
    }>('/api/slots/raid', {
      method: 'POST',
      body: JSON.stringify({ vault_index: vaultIndex }),
    }),

  upgrade: (track: SlotUpgradeTrackKey) =>
    requestJson<{
      ok: boolean
      upgraded_track: SlotUpgradeTrackKey
      new_level: number
      tier_name: string
      cost_cxp: number
      bonus_spins: number
      state: SlotPlayerState
      leaderboard: SlotLeaderboardEntry[]
    }>('/api/slots/upgrade', {
      method: 'POST',
      body: JSON.stringify({ track }),
    }),

  dailyDrop: () =>
    requestJson<{
      ok: boolean
      spins_added: number
      state: SlotPlayerState
    }>('/api/slots/daily-drop', {
      method: 'POST',
    }),

  skin: (skinKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      state: SlotPlayerState
      leaderboard: SlotLeaderboardEntry[]
    }>('/api/slots/skin', {
      method: 'POST',
      body: JSON.stringify({ skin_key: skinKey }),
    }),

  reelTheme: (themeKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      state: SlotPlayerState
      leaderboard: SlotLeaderboardEntry[]
    }>('/api/slots/reel-theme', {
      method: 'POST',
      body: JSON.stringify({ theme_key: themeKey }),
    }),

  sfx: (sfxKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      state: SlotPlayerState
      leaderboard: SlotLeaderboardEntry[]
    }>('/api/slots/sfx', {
      method: 'POST',
      body: JSON.stringify({ sfx_key: sfxKey }),
    }),
}

export const stealApi = {
  state: () => requestJson<StealBootstrapPayload>('/api/steal/state'),

  upgrade: (track: StealUpgradeTrackKey) =>
    requestJson<{
      ok: boolean
      track: StealUpgradeTrackKey
      new_level: number
      cost_cxp: number
      state: StealPlayerState
      targets: StealTargetMember[]
      leaderboard: StealLeaderboardEntry[]
    }>('/api/steal/upgrade', {
      method: 'POST',
      body: JSON.stringify({ track }),
    }),

  buyItem: (itemKey: StealConsumableKey, quantity = 1) =>
    requestJson<{
      ok: boolean
      item_key: StealConsumableKey
      quantity: number
      cost_cxp: number
      state: StealPlayerState
    }>('/api/steal/buy-item', {
      method: 'POST',
      body: JSON.stringify({ item_key: itemKey, quantity }),
    }),

  execute: (targetUserId: number | null = null) =>
    requestJson<{
      ok: boolean
      result: StealExecutionResult
      state: StealPlayerState
      targets: StealTargetMember[]
      leaderboard: StealLeaderboardEntry[]
    }>('/api/steal/execute', {
      method: 'POST',
      body: JSON.stringify({ target_user_id: targetUserId }),
    }),
}

export const socialApi = {
  shop: () => requestJson<GiftShopBootstrapPayload>('/api/social/shop'),

  buyCurio: (opts: {
    curioKey: string
    colorVariant: string
    recipientUserId?: number | null
    giftMessage?: string | null
  }) =>
    requestJson<{
      ok: boolean
      is_gift: boolean
      recipient_name: string
      new_cxp: number
      curio: OwnedCurioItem
      my_curios: OwnedCurioItem[]
      recent_gifts: OwnedCurioItem[]
    }>('/api/social/shop/buy', {
      method: 'POST',
      body: JSON.stringify({
        curio_key: opts.curioKey,
        color_variant: opts.colorVariant,
        recipient_user_id: opts.recipientUserId ?? null,
        gift_message: opts.giftMessage ?? null,
      }),
    }),

  regiftCurio: (opts: {
    curioInstanceId: number
    recipientUserId: number
    giftMessage?: string | null
  }) =>
    requestJson<{
      ok: boolean
      recipient_name: string
      curio: OwnedCurioItem
      my_curios: OwnedCurioItem[]
      recent_gifts: OwnedCurioItem[]
    }>('/api/social/shop/regift', {
      method: 'POST',
      body: JSON.stringify({
        curio_instance_id: opts.curioInstanceId,
        recipient_user_id: opts.recipientUserId,
        gift_message: opts.giftMessage ?? null,
      }),
    }),

  achievements: () =>
    requestJson<AchievementsHubPayload>('/api/social/achievements'),

  profile: (targetUserId = 0) =>
    requestJson<UserProfilePayload>(`/api/social/profile/${targetUserId}`),

  themes: () =>
    requestJson<{
      ok: boolean
      cxp: number
      equipped_app_theme: string
      unlocked_app_themes: string[]
      themes: AppThemeDef[]
    }>('/api/social/themes'),

  selectTheme: (themeKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      new_cxp: number
      equipped_app_theme: string
      unlocked_app_themes: string[]
      themes: AppThemeDef[]
    }>('/api/social/themes/select', {
      method: 'POST',
      body: JSON.stringify({ theme_key: themeKey }),
    }),

  backgrounds: () =>
    requestJson<{
      ok: boolean
      cxp: number
      equipped_app_bg: string
      unlocked_app_bgs: string[]
      backgrounds: AppBackgroundDef[]
    }>('/api/social/backgrounds'),

  selectBackground: (bgKey: string) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      new_cxp: number
      equipped_app_bg: string
      unlocked_app_bgs: string[]
      backgrounds: AppBackgroundDef[]
    }>('/api/social/backgrounds/select', {
      method: 'POST',
      body: JSON.stringify({ bg_key: bgKey }),
    }),

  citizens: () =>
    requestJson<{
      ok: boolean
      my_user_id: number
      members: SocialMemberSummary[]
    }>('/api/social/citizens'),

  titles: () => requestJson<CitizenTitlesPayload>('/api/social/titles'),

  selectTitle: (titleKey: string | null) =>
    requestJson<{
      ok: boolean
      purchased: boolean
      cost_cxp: number
      new_cxp: number
      equipped_title: string | null
      equipped_title_label: string | null
      unlocked_titles: string[]
      telegram_tag_synced: boolean
      telegram_tag_note?: string | null
      titles: CitizenTitleDef[]
    }>('/api/social/titles/select', {
      method: 'POST',
      body: JSON.stringify({ title_key: titleKey }),
    }),
}

export const donateApi = {
  status: () => requestJson<DonateStatusPayload>('/api/donate/status'),

  checkout: (amountUsd: number, returnOrigin?: string) =>
    requestJson<DonateCheckoutPayload>('/api/donate/checkout', {
      method: 'POST',
      body: JSON.stringify({
        amount_usd: amountUsd,
        return_origin: returnOrigin ?? window.location.origin,
      }),
    }),

  verify: (sessionId: string) =>
    requestJson<DonateVerifyPayload>('/api/donate/verify', {
      method: 'POST',
      body: JSON.stringify({ session_id: sessionId }),
    }),
}

export const quizApi = {
  state: () => requestJson<QuizShowStatePayload>('/api/quiz/state'),

  create: (opts: {
    questionText: string
    answerText: string
    prizeCxp: number
    guessCost: number
  }) =>
    requestJson<{
      ok: boolean
      became_active: boolean
      queue_position: number
      remaining_cxp: number
      state: QuizShowStatePayload
    }>('/api/quiz/create', {
      method: 'POST',
      body: JSON.stringify({
        question_text: opts.questionText,
        answer_text: opts.answerText,
        prize_cxp: opts.prizeCxp,
        guess_cost: opts.guessCost,
      }),
    }),

  answer: (guess: string) =>
    requestJson<{
      ok: boolean
      correct: boolean
      guess_cost: number
      prize_cxp: number
      collected_cxp: number
      guess_count: number
      matched_answer?: string | null
      accepted_answers?: string[] | null
      new_cxp: number
      state: QuizShowStatePayload
    }>('/api/quiz/answer', {
      method: 'POST',
      body: JSON.stringify({ guess }),
    }),

    cancel: (questionId?: number | null) =>
      requestJson<{
        ok: boolean
        was_active: boolean
        prize_returned: number
        collected_paid: number
        revealed_answers: string[]
        state: QuizShowStatePayload
      }>('/api/quiz/cancel', {
        method: 'POST',
        body: JSON.stringify({
          question_id: questionId ?? null,
        }),
      }),
}

export const buildApi = {
  state: () => requestJson<BuildStatePayload>('/api/build/state'),

  rename: (cityName: string) =>
    requestJson<{ ok: boolean; city_name: string }>('/api/build/rename', {
      method: 'POST',
      body: JSON.stringify({ city_name: cityName }),
    }),

  unlockDistrict: (slot: number) =>
    requestJson<{
      ok: boolean
      slot: number
      district_name: string
      state: BuildStatePayload
    }>('/api/build/unlock-district', {
      method: 'POST',
      body: JSON.stringify({ slot }),
    }),

  construct: (slot: number, r: number, c: number, buildingKey: string) =>
    requestJson<{
      ok: boolean
      cost_alloy: number
      state: BuildStatePayload
    }>('/api/build/construct', {
      method: 'POST',
      body: JSON.stringify({ slot, r, c, building_key: buildingKey }),
    }),

  upgrade: (slot: number, r: number, c: number) =>
    requestJson<{ ok: boolean; new_level: number; state: BuildStatePayload }>(
      '/api/build/upgrade',
      {
        method: 'POST',
        body: JSON.stringify({ slot, r, c }),
      },
    ),

  togglePower: (slot: number, r: number, c: number) =>
    requestJson<{ ok: boolean; powered: boolean; state: BuildStatePayload }>(
      '/api/build/toggle-power',
      {
        method: 'POST',
        body: JSON.stringify({ slot, r, c }),
      },
    ),

  move: (
    slot: number,
    fromR: number,
    fromC: number,
    toR: number,
    toC: number,
  ) =>
    requestJson<{ ok: boolean; state: BuildStatePayload }>('/api/build/move', {
      method: 'POST',
      body: JSON.stringify({
        slot,
        from_r: fromR,
        from_c: fromC,
        to_r: toR,
        to_c: toC,
      }),
    }),

  demolish: (slot: number, r: number, c: number) =>
    requestJson<{
      ok: boolean
      refund_alloy: number
      state: BuildStatePayload
    }>('/api/build/demolish', {
      method: 'POST',
      body: JSON.stringify({ slot, r, c }),
    }),

  repair: (opts: {
    slot?: number
    r?: number
    c?: number
    repairAll?: boolean
  }) =>
    requestJson<{
      ok: boolean
      repaired_count: number
      alloy_spent: number
      state: BuildStatePayload
    }>('/api/build/repair', {
      method: 'POST',
      body: JSON.stringify({
        slot: opts.slot ?? null,
        r: opts.r ?? null,
        c: opts.c ?? null,
        repair_all: Boolean(opts.repairAll),
      }),
    }),

  harvest: () =>
    requestJson<{
      ok: boolean
      harvested_cxp: number
      state: BuildStatePayload
    }>('/api/build/harvest', { method: 'POST' }),

  setOrdinance: (ordinanceKey: string) =>
    requestJson<{
      ok: boolean
      ordinance: string
      state: BuildStatePayload
    }>('/api/build/ordinance', {
      method: 'POST',
      body: JSON.stringify({ ordinance_key: ordinanceKey }),
    }),

  setBudget: (budget: Record<BuildBudgetDeptKey, number>) =>
    requestJson<{
      ok: boolean
      budget: Record<BuildBudgetDeptKey, number>
      state: BuildStatePayload
    }>('/api/build/budget', {
      method: 'POST',
      body: JSON.stringify({ budget }),
    }),

  setCharter: (slot: number, charterKey: string) =>
    requestJson<{
      ok: boolean
      slot: number
      charter: string
      state: BuildStatePayload
    }>('/api/build/charter', {
      method: 'POST',
      body: JSON.stringify({ slot, charter_key: charterKey }),
    }),

  resolvePetition: (petitionId: string, choiceId: string) =>
    requestJson<{
      ok: boolean
      summary: string
      state: BuildStatePayload
    }>('/api/build/petition', {
      method: 'POST',
      body: JSON.stringify({ petition_id: petitionId, choice_id: choiceId }),
    }),

  research: (buildingKey: string) =>
    requestJson<{
      ok: boolean
      building_name: string
      state: BuildStatePayload
    }>('/api/build/research', {
      method: 'POST',
      body: JSON.stringify({ building_key: buildingKey }),
    }),

  claimRndGrant: (grantKey: string) =>
    requestJson<{
      ok: boolean
      grant_name: string
      state: BuildStatePayload
    }>('/api/build/rnd-grant', {
      method: 'POST',
      body: JSON.stringify({ grant_key: grantKey }),
    }),

  scout: (targetUserId: number) =>
    requestJson<{ display_name: string; city: BuildCityState }>(
      `/api/build/scout/${targetUserId}`,
    ),

  raid: (opts: {
    targetUserId: number
    slot: number
    attackEdge: BuildAttackEdge
    squads: Array<{ squad_key: string; lane: number }>
    orbital?: { power_key: string; r: number; c: number } | null
  }) =>
    requestJson<{
      ok: boolean
      defender_name: string
      district_slot: number
      fuel_spent: number
      result: BuildRaidResult
      state: BuildStatePayload
    }>('/api/build/raid', {
      method: 'POST',
      body: JSON.stringify({
        target_user_id: opts.targetUserId,
        slot: opts.slot,
        attack_edge: opts.attackEdge,
        squads: opts.squads,
        orbital: opts.orbital ?? null,
      }),
    }),

  selectCosmetic: (kind: 'biome' | 'core', itemKey: string) =>
    requestJson<{ ok: boolean; purchased: boolean; state: BuildStatePayload }>(
      '/api/build/cosmetic',
      {
        method: 'POST',
        body: JSON.stringify({ kind, item_key: itemKey }),
      },
    ),
}

export const memoryApi = {
  explore: (opts?: {
    q?: string
    shelf?: string
    scope?: string
    subjectUserId?: number | null
    subjectName?: string | null
    sort?: 'featured' | 'recent' | 'alpha' | 'random'
    limit?: number
    offset?: number
  }) => {
    const params = new URLSearchParams()
    if (opts?.q) params.set('q', opts.q)
    if (opts?.shelf) params.set('shelf', opts.shelf)
    if (opts?.scope) params.set('scope', opts.scope)
    if (opts?.subjectUserId !== undefined && opts.subjectUserId !== null) {
      params.set('subject_user_id', String(opts.subjectUserId))
    } else if (opts?.subjectName) {
      params.set('subject_name', opts.subjectName)
    }
    if (opts?.sort) params.set('sort', opts.sort)
    if (opts?.limit) params.set('limit', String(opts.limit))
    if (opts?.offset) params.set('offset', String(opts.offset))
    const qs = params.toString()
    return requestJson<MemoryExplorePayload>(
      `/api/memories/explore${qs ? `?${qs}` : ''}`,
    )
  },

  item: (docId: number) =>
    requestJson<MemoryItemDetailPayload>(`/api/memories/item/${docId}`),
}

export function connectMatchWebSocket(
  matchId: number,
  onMatchUpdate: (match: TriadMatch) => void,
  onCancelled: () => void,
): () => void {
  const wsBase = API_BASE_URL.replace(/^http/i, 'ws')
  const initData = encodeURIComponent(getTelegramInitData())
  const url = `${wsBase}/api/triad/ws/matches/${matchId}?init_data=${initData}`

  let closed = false
  let ws: WebSocket | null = null
  let pingTimer: number | null = null
  let reconnectTimer: number | null = null

  const open = () => {
    if (closed) return
    ws = new WebSocket(url)
    ws.onopen = () => {
      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send('ping')
        }
      }, 20_000)
    }
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.type === 'match_updated' && msg.match) {
          onMatchUpdate(msg.match as TriadMatch)
        } else if (msg.type === 'match_cancelled') {
          onCancelled()
        }
      } catch {
        // Ignore malformed frame
      }
    }
    ws.onclose = () => {
      if (pingTimer) window.clearInterval(pingTimer)
      if (!closed) {
        reconnectTimer = window.setTimeout(open, 2500)
      }
    }
  }

  open()
  return () => {
    closed = true
    if (pingTimer) window.clearInterval(pingTimer)
    if (reconnectTimer) window.clearTimeout(reconnectTimer)
    if (ws) ws.close()
  }
}
