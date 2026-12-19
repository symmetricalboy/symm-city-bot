import type {
  BootstrapPayload,
  ClickerBootstrapPayload,
  ClickerLeaderboardEntry,
  ClickerMilestoneDef,
  ClickerPlayerState,
  ClickerUpgradeTrackKey,
  CxpCategoryKey,
  CxpHistoryPayload,
  CxpLeaderboardMetric,
  CxpLeaderboardPayload,
  OwnedCard,
  SlotBootstrapPayload,
  SlotLeaderboardEntry,
  SlotMilestoneDef,
  SlotPlayerState,
  SlotSpinOutcome,
  SlotUpgradeTrackKey,
  TriadMatch,
} from './types'

const DEFAULT_BACKEND_URL = 'https://symm-city-bot-production.up.railway.app'

export const API_BASE_URL: string = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_BACKEND_URL
).replace(/\/+$/, '')

export function getTelegramInitData(): string {
  const tgInit = window.Telegram?.WebApp?.initData
  if (tgInit && tgInit.length > 0) return tgInit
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
    const msg =
      typeof data?.detail === 'string'
        ? data.detail
        : `Request failed (${res.status})`
    throw new Error(msg)
  }
  return data as T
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

  saveDeck: (cardInstanceIds: number[]) =>
    requestJson<{ ok: boolean; deck_card_ids: number[] }>('/api/triad/deck', {
      method: 'PUT',
      body: JSON.stringify({ card_instance_ids: cardInstanceIds }),
    }),

  buyPack: (packType: 'street' | 'harmonic' | 'vault') =>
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
      consumed_ids: number[]
      created_cards: OwnedCard[]
      deck_card_ids: number[]
    }>('/api/triad/cards/fuse', {
      method: 'POST',
      body: JSON.stringify({ card_key: cardKey }),
    }),

  createMatch: (opts: {
    mode: 'pvp' | 'practice'
    npcDifficulty?: 'casual' | 'tactician' | 'architect'
    postToGroup?: boolean
  }) =>
    requestJson<{
      ok: boolean
      posted_to_group?: boolean
      resumed_existing?: boolean
      match: TriadMatch
    }>('/api/triad/matches/create', {
      method: 'POST',
      body: JSON.stringify({
        mode: opts.mode,
        npc_difficulty: opts.npcDifficulty ?? 'tactician',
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

  joinMatch: (matchId: number) =>
    requestJson<{ ok: boolean; match: TriadMatch }>(
      `/api/triad/matches/${matchId}/join`,
      { method: 'POST' },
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

  spin: (multiplier: number) =>
    requestJson<{
      ok: boolean
      spin: SlotSpinOutcome
      new_milestones: SlotMilestoneDef[]
      state: SlotPlayerState
    }>('/api/slots/spin', {
      method: 'POST',
      body: JSON.stringify({ multiplier }),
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

  buySpins: (packKey: 'sip_10' | 'sixpack_30' | 'barrel_75') =>
    requestJson<{
      ok: boolean
      pack_key: string
      pack_name: string
      spins_added: number
      cost_cxp: number
      state: SlotPlayerState
    }>('/api/slots/buy-spins', {
      method: 'POST',
      body: JSON.stringify({ pack_key: packKey }),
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
