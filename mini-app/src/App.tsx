import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clickerApi,
  connectMatchWebSocket,
  cxpApi,
  extractRequestedMatchId,
  extractStartParam,
  slotsApi,
  triadApi,
} from './api'
import {
  ClickerGameView,
  type ClickerSubTab,
} from './components/ClickerGameView'
import {
  CxpGraphsView,
  type CxpGraphsTab,
  formatCompactCxp,
} from './components/CxpGraphsView'
import {
  CxpLeaderboardView,
  type CxpLeaderboardTab,
} from './components/CxpLeaderboardView'
import { DuelBoardView } from './components/DuelBoardView'
import { SlotSymbolIcon } from './components/SlotSymbolIcon'
import {
  SlotsGameView,
  type SlotsSubTab,
} from './components/SlotsGameView'
import { TriadCardView } from './components/TriadCardView'
import { triggerHaptic } from './telegram'
import { formatRank } from './triadPreview'
import type {
  BootstrapPayload,
  CardTheme,
  CatalogCard,
  ClickerBootstrapPayload,
  CxpDirectoryMember,
  OwnedCard,
  SlotBootstrapPayload,
  TriadMatch,
} from './types'

type AppView =
  | 'home'
  | 'games'
  | 'triad'
  | 'slots'
  | 'clicker'
  | 'graphs'
  | 'leaderboard'
type TriadTab = 'arena' | 'deck' | 'shop' | 'ranks'

const RARITY_LABELS: Record<number, string> = {
  0: 'Recruit',
  1: 'Common',
  2: 'Uncommon',
  3: 'Rare',
  4: 'Epic',
  5: 'Legendary',
}

function getInitialAppView(): AppView {
  const sp = extractStartParam()
  if (
    extractRequestedMatchId() !== null ||
    sp.startsWith('triad') ||
    sp.startsWith('match_')
  ) {
    return 'triad'
  }
  if (
    sp === 'slots' ||
    sp === 'slot' ||
    sp === 'gamble' ||
    sp === 'spin' ||
    sp === 'bet'
  ) {
    return 'slots'
  }
  if (sp === 'clicker' || sp === 'click' || sp === 'button') return 'clicker'
  if (sp === 'games') return 'games'
  if (sp === 'graphs' || sp === 'history' || sp === 'chart') return 'graphs'
  if (sp === 'leaderboard' || sp === 'ranks' || sp === 'lb') return 'leaderboard'
  return 'home'
}

export function App() {
  // -------------------------------------------------------------------
  // ALL HOOKS UNCONDITIONALLY AT TOP OF COMPONENT (NEVER BELOW GUARDS)
  // -------------------------------------------------------------------
  const [boot, setBoot] = useState<BootstrapPayload | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [appView, setAppView] = useState<AppView>(getInitialAppView)
  const [triadTab, setTriadTab] = useState<TriadTab>('arena')
  const [slotsTab, setSlotsTab] = useState<SlotsSubTab>('play')
  const [clickerTab, setClickerTab] = useState<ClickerSubTab>('play')
  const [graphsTab, setGraphsTab] = useState<CxpGraphsTab>('balance')
  const [lbTab, setLbTab] = useState<CxpLeaderboardTab>('podium')
  const [slotsPreview, setSlotsPreview] =
    useState<SlotBootstrapPayload | null>(null)
  const [clickerPreview, setClickerPreview] =
    useState<ClickerBootstrapPayload | null>(null)

  const [currentMatch, setCurrentMatch] = useState<TriadMatch | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [showRules, setShowRules] = useState(false)

  // Shared CXP Comparison & Member Directory State
  const [comparedUserIds, setComparedUserIds] = useState<number[]>([])
  const [cxpDirectory, setCxpDirectory] = useState<CxpDirectoryMember[]>([])
  const [contestActive, setContestActive] = useState(false)

  // Symm Triad Deck & Collection filters
  const [selectedDeckSlot, setSelectedDeckSlot] = useState<number | null>(null)
  const [binderView, setBinderView] = useState<'owned' | 'all'>('owned')
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL')
  const [themeFilter, setThemeFilter] = useState<CardTheme | 'ALL'>('ALL')

  // Modals (<dialog> elements following Modern Web Guidance)
  const [inspectedOwned, setInspectedOwned] = useState<{
    cat: CatalogCard
    instances: OwnedCard[]
  } | null>(null)
  const inspectDialogRef = useRef<HTMLDialogElement | null>(null)

  const [packReveal, setPackReveal] = useState<{
    packName: string
    cards: Array<{ owned: OwnedCard; cat: CatalogCard; revealed: boolean }>
  } | null>(null)
  const packDialogRef = useRef<HTMLDialogElement | null>(null)

  const handledDeepLinkRef = useRef(false)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 3400)
  }, [])

  const navigateTo = useCallback((nextView: AppView) => {
    setAppView((prev) => {
      if (prev !== nextView) {
        try {
          window.history.pushState({ appView: nextView }, '')
        } catch {
          // Ignore in restricted webviews
        }
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
      return nextView
    })
  }, [])

  const navigateBack = useCallback(() => {
    triggerHaptic('select')
    setAppView((cur) => {
      const parent: AppView =
        cur === 'triad' || cur === 'slots' || cur === 'clicker'
          ? 'games'
          : 'home'
      try {
        window.history.replaceState({ appView: parent }, '')
      } catch {
        // Ignore
      }
      window.scrollTo({ top: 0, behavior: 'auto' })
      return parent
    })
  }, [])

  // Sync browser history popstate for OS swipe-back / browser back button
  useEffect(() => {
    try {
      window.history.replaceState({ appView }, '')
    } catch {
      // Ignore
    }
    const onPopState = (ev: PopStateEvent) => {
      const target = ev.state?.appView as AppView | undefined
      if (
        target === 'home' ||
        target === 'games' ||
        target === 'triad' ||
        target === 'slots' ||
        target === 'clicker' ||
        target === 'graphs' ||
        target === 'leaderboard'
      ) {
        setAppView(target)
      } else {
        setAppView('home')
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync Telegram WebApp viewport, theme, & native BackButton
  useEffect(() => {
    const tg = window.Telegram?.WebApp
    if (!tg) return
    tg.ready()
    tg.expand()
    const syncTheme = () => {
      if (tg.colorScheme === 'light' || tg.colorScheme === 'dark') {
        document.documentElement.style.colorScheme = tg.colorScheme
      }
    }
    syncTheme()
    tg.onEvent('themeChanged', syncTheme)
    return () => tg.offEvent('themeChanged', syncTheme)
  }, [])

  useEffect(() => {
    const bb = window.Telegram?.WebApp?.BackButton
    if (!bb) return
    if (appView === 'home') {
      bb.hide()
      return
    }
    bb.show()
    bb.onClick(navigateBack)
    return () => {
      bb.offClick(navigateBack)
    }
  }, [appView, navigateBack])

  // Keep document.title descriptive for active section
  useEffect(() => {
    const titles: Record<AppView, string> = {
      home: 'symm.city Mini App',
      games: 'Games | symm.city',
      triad: 'Symm Triad | symm.city',
      slots: 'Symm Slots | symm.city',
      clicker: 'CXP Clicker | symm.city',
      graphs: 'CXP Graphs | symm.city',
      leaderboard: 'Leaderboards | symm.city',
    }
    document.title = titles[appView]
  }, [appView])

  const handleLiveCxpChange = useCallback((nextCxp: number) => {
    setBoot((prev) =>
      prev
        ? {
            ...prev,
            profile: {
              ...prev.profile,
              user: { ...prev.profile.user, cxp: nextCxp },
            },
          }
        : prev,
    )
  }, [])

  const catalogByKey = useMemo(() => {
    const map = new Map<string, CatalogCard>()
    for (const c of boot?.catalog ?? []) {
      map.set(c.card_key, c)
    }
    return map
  }, [boot?.catalog])

  const refreshBootstrap = useCallback(
    async (preserveCompletedMatch = false) => {
      try {
        const data = await triadApi.bootstrap()
        setBoot(data)
        setLoadErr(null)
        if (data.profile.just_granted_starter) {
          showToast('🎁 Welcome! Claimed your free 8-card Symm Triad Starter Kit!')
        }
        setCurrentMatch((prev) => {
          if (preserveCompletedMatch && prev?.status === 'completed') {
            return prev
          }
          return data.active_match ?? null
        })
        if (
          data.active_match &&
          ['active', 'claiming'].includes(data.active_match.status)
        ) {
          setAppView('triad')
          setTriadTab('arena')
        }
        setComparedUserIds((prev) =>
          prev.length > 0 ? prev : [data.profile.user.user_id],
        )
        return data
      } catch (err) {
        setLoadErr(err instanceof Error ? err.message : 'Could not connect to server.')
        return null
      } finally {
        setLoading(false)
      }
    },
    [showToast],
  )

  useEffect(() => {
    void refreshBootstrap()
    void cxpApi
      .leaderboard({ limit: 120 })
      .then((res) => {
        setCxpDirectory(res.directory)
        setContestActive(res.contest.active)
      })
      .catch(() => {})
  }, [refreshBootstrap])

  useEffect(() => {
    if (appView === 'home' || appView === 'games') {
      void slotsApi
        .state()
        .then((res) => setSlotsPreview(res))
        .catch(() => {})
      void clickerApi
        .state()
        .then((res) => setClickerPreview(res))
        .catch(() => {})
    }
  }, [appView])

  // Handle incoming group-chat deep link (`?match=42` or `start_param=match_42`)
  useEffect(() => {
    if (!boot || handledDeepLinkRef.current) return
    const reqMatchId = extractRequestedMatchId()
    handledDeepLinkRef.current = true
    if (!reqMatchId) return

    void (async () => {
      try {
        setBusyAction(true)
        navigateTo('triad')
        setTriadTab('arena')
        const snap = await triadApi.getMatch(reqMatchId)
        const m = snap.match
        const myId = boot.profile.user.user_id
        if (m.status === 'open' && Number(m.challenger_id) !== Number(myId)) {
          const joined = await triadApi.joinMatch(reqMatchId)
          triggerHaptic('success')
          setCurrentMatch(joined.match)
          showToast(`⚔️ Joined Match #${reqMatchId} vs. ${joined.match.challenger_name}!`)
        } else {
          setCurrentMatch(m)
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Match unavailable.')
      } finally {
        setBusyAction(false)
      }
    })()
  }, [boot, navigateTo, showToast])

  // Subscribe to WebSocket room + fallback 3.5s polling while in an open/active/claiming match
  useEffect(() => {
    if (
      !currentMatch ||
      !['open', 'active', 'claiming'].includes(currentMatch.status)
    ) {
      return
    }
    const mid = currentMatch.id
    const stopWs = connectMatchWebSocket(
      mid,
      (updated) => {
        setCurrentMatch(updated)
        if (updated.status === 'completed') {
          void refreshBootstrap(true)
        }
      },
      () => {
        setCurrentMatch(null)
        void refreshBootstrap()
      },
    )

    const pollId = window.setInterval(async () => {
      try {
        const res = await triadApi.getMatch(mid)
        if (res.match.status === 'cancelled' || res.match.status === 'expired') {
          setCurrentMatch(null)
          void refreshBootstrap()
        } else {
          setCurrentMatch(res.match)
          if (res.match.status === 'completed') {
            void refreshBootstrap(true)
          }
        }
      } catch {
        // Ignore transient poll error
      }
    }, 3500)

    return () => {
      stopWs()
      window.clearInterval(pollId)
    }
  }, [currentMatch?.id, currentMatch?.status, refreshBootstrap])

  // Poll open lobby matches every 8s when idling on Symm Triad Arena tab
  useEffect(() => {
    if (!boot || appView !== 'triad' || triadTab !== 'arena' || currentMatch) {
      return
    }
    const id = window.setInterval(async () => {
      try {
        const lob = await triadApi.lobby()
        setBoot((prev) =>
          prev
            ? {
                ...prev,
                open_matches: lob.open_matches,
                leaderboard: lob.leaderboard,
                profile: {
                  ...prev.profile,
                  user: { ...prev.profile.user, cxp: lob.cxp },
                },
              }
            : prev,
        )
        if (lob.active_match) {
          setCurrentMatch(lob.active_match)
        }
      } catch {
        // Ignore
      }
    }, 8000)
    return () => window.clearInterval(id)
  }, [boot, appView, triadTab, currentMatch])

  // Sync native <dialog> modals
  useEffect(() => {
    const dlg = inspectDialogRef.current
    if (!dlg) return
    if (inspectedOwned) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [inspectedOwned])

  useEffect(() => {
    const dlg = packDialogRef.current
    if (!dlg) return
    if (packReveal) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [packReveal])

  const ownedById = useMemo(() => {
    const map = new Map<number, OwnedCard>()
    for (const c of boot?.profile.cards ?? []) {
      map.set(c.instance_id, c)
    }
    return map
  }, [boot?.profile.cards])

  const groupedOwnedByKey = useMemo(() => {
    const map = new Map<string, OwnedCard[]>()
    for (const c of boot?.profile.cards ?? []) {
      const arr = map.get(c.card_key) ?? []
      arr.push(c)
      map.set(c.card_key, arr)
    }
    return map
  }, [boot?.profile.cards])

  const uniqueCollectibleCount = useMemo(() => {
    let cnt = 0
    for (const key of groupedOwnedByKey.keys()) {
      const cat = catalogByKey.get(key)
      if (cat && cat.rarity >= 1) cnt++
    }
    return cnt
  }, [groupedOwnedByKey, catalogByKey])

  const deckIds = boot?.profile.deck_card_ids ?? []

  const handleDirectoryLoaded = useCallback(
    (dir: CxpDirectoryMember[], isContestActive: boolean) => {
      setCxpDirectory(dir)
      setContestActive(isContestActive)
    },
    [],
  )

  const handleToggleCompareUser = useCallback((uid: number) => {
    setComparedUserIds((prev) => {
      if (prev.includes(uid)) {
        return prev.length <= 1 ? prev : prev.filter((x) => x !== uid)
      }
      return prev.length >= 6 ? prev : [...prev, uid]
    })
  }, [])

  const leadDeckCard = useMemo(() => {
    const cards = boot?.profile.cards ?? []
    const firstId = boot?.profile.deck_card_ids?.[0]
    const ow = firstId ? ownedById.get(firstId) : cards[0]
    const ct = ow ? catalogByKey.get(ow.card_key) : null
    return ow && ct ? { ...ct, is_foil: ow.is_foil } : null
  }, [boot?.profile.deck_card_ids, boot?.profile.cards, ownedById, catalogByKey])

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------

  const handleStartMatch = async (opts: {
    mode: 'pvp' | 'practice'
    npcDifficulty?: 'casual' | 'tactician' | 'architect'
    postToGroup?: boolean
  }) => {
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const res = await triadApi.createMatch(opts)
      setCurrentMatch(res.match)
      if (res.posted_to_group) {
        showToast('📢 Open Duel Invite posted to @symmcity!')
      }
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Failed to start duel.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleJoinOpenMatch = async (matchId: number) => {
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const res = await triadApi.joinMatch(matchId)
      setCurrentMatch(res.match)
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Could not join duel.')
      void refreshBootstrap()
    } finally {
      setBusyAction(false)
    }
  }

  const handleSwapDeckCard = async (newInstanceId: number, explicitSlot?: number) => {
    if (!boot) return
    const cur = [...boot.profile.deck_card_ids]
    if (cur.includes(newInstanceId)) {
      const idx = cur.indexOf(newInstanceId)
      setSelectedDeckSlot(selectedDeckSlot === idx ? null : idx)
      return
    }
    let slot = explicitSlot ?? selectedDeckSlot
    if (slot === null || slot === undefined) {
      let weakestIdx = 4
      let weakestScore = Infinity
      cur.forEach((cid, i) => {
        const ow = ownedById.get(cid)
        const ct = ow ? catalogByKey.get(ow.card_key) : null
        const sc = (ct?.rarity ?? 0) * 100 + (ct?.stat_sum ?? 0)
        if (sc <= weakestScore) {
          weakestScore = sc
          weakestIdx = i
        }
      })
      slot = weakestIdx
    }
    cur[slot] = newInstanceId
    try {
      setBusyAction(true)
      triggerHaptic('select')
      const saved = await triadApi.saveDeck(cur)
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              profile: { ...prev.profile, deck_card_ids: saved.deck_card_ids },
            }
          : prev,
      )
      setSelectedDeckSlot(null)
      showToast('✅ 5-Card Match Deck updated!')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update deck.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleAutoBestDeck = async () => {
    if (!boot) return
    const sorted = [...boot.profile.cards].sort((a, b) => {
      const ca = catalogByKey.get(a.card_key)
      const cb = catalogByKey.get(b.card_key)
      const ra = ca?.rarity ?? 0
      const rb = cb?.rarity ?? 0
      if (rb !== ra) return rb - ra
      const sa = ca?.stat_sum ?? 0
      const sb = cb?.stat_sum ?? 0
      if (sb !== sa) return sb - sa
      return Number(b.is_foil) - Number(a.is_foil)
    })
    const picked: number[] = []
    const seenKeys = new Set<string>()
    for (const c of sorted) {
      if (picked.length >= 5) break
      if (!seenKeys.has(c.card_key)) {
        seenKeys.add(c.card_key)
        picked.push(c.instance_id)
      }
    }
    for (const c of sorted) {
      if (picked.length >= 5) break
      if (!picked.includes(c.instance_id)) picked.push(c.instance_id)
    }
    if (picked.length < 5) return
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const saved = await triadApi.saveDeck(picked)
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              profile: { ...prev.profile, deck_card_ids: saved.deck_card_ids },
            }
          : prev,
      )
      showToast('⚡ Equipped your highest-power 5-card deck!')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not auto-equip deck.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleBuyPack = async (
    packType: 'street' | 'harmonic' | 'vault',
    packName: string,
  ) => {
    try {
      setBusyAction(true)
      triggerHaptic('heavy')
      const res = await triadApi.buyPack(packType)
      const revealCards = res.pulled_cards
        .map((owned) => {
          const cat = catalogByKey.get(owned.card_key)
          return cat ? { owned, cat, revealed: false } : null
        })
        .filter((x): x is { owned: OwnedCard; cat: CatalogCard; revealed: boolean } =>
          Boolean(x),
        )
      setPackReveal({ packName, cards: revealCards })
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Pack purchase failed.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleScrapInstance = async (instanceId: number) => {
    try {
      setBusyAction(true)
      const res = await triadApi.scrapCard(instanceId)
      triggerHaptic('success')
      showToast(`♻️ Scrapped duplicate for +${res.refund_cxp.toLocaleString()} CXP!`)
      setInspectedOwned(null)
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Scrap failed.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleFuseCardKey = async (cardKey: string) => {
    try {
      setBusyAction(true)
      const res = await triadApi.fuseCard(cardKey)
      triggerHaptic('heavy')
      const createdNames = res.created_cards
        .map((c) => {
          const cat = catalogByKey.get(c.card_key)
          return `${cat?.name ?? c.card_key}${c.is_foil ? ' (✨FOIL)' : ''}`
        })
        .join(' + ')
      showToast(`✨ Symmetrized! Forged ${createdNames}!`)
      setInspectedOwned(null)
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Fusion failed.')
    } finally {
      setBusyAction(false)
    }
  }

  // -------------------------------------------------------------------
  // LOADING / AUTH ERROR STATES (NO HOOKS BELOW THIS LINE!)
  // -------------------------------------------------------------------
  if (loading) {
    return (
      <main className="loading-screen">
        <div className="spinner-orb">🏙️</div>
        <p className="muted-copy">Connecting to symm.city...</p>
      </main>
    )
  }

  if (loadErr || !boot) {
    return (
      <main className="loading-screen">
        <section className="panel-card auth-gate-card">
          <div className="logo-big">🏙️</div>
          <h1>symm.city</h1>
          <p className="muted-copy">
            {loadErr ||
              'Launch the symm.city Mini App inside Telegram via @symmcitybot to explore Games, CXP Graphs, and Leaderboards.'}
          </p>
          <a
            className="btn-primary btn-wide"
            href="https://t.me/symmcitybot?startapp"
          >
            🚀 Open in @symmcitybot
          </a>
        </section>
      </main>
    )
  }

  const { profile } = boot
  const myUserId = profile.user.user_id
  const collectibleCatalog = boot.catalog.filter((c) => c.rarity >= 1)

  const filteredBinderCards = collectibleCatalog.filter((cat) => {
    if (binderView === 'owned' && !groupedOwnedByKey.has(cat.card_key)) {
      return false
    }
    if (rarityFilter !== 'ALL' && cat.rarity !== rarityFilter) return false
    if (themeFilter !== 'ALL' && cat.theme !== themeFilter) return false
    return true
  })

  const isInTriad = appView === 'triad'
  const isFullScreenDuel = Boolean(
    isInTriad &&
      currentMatch &&
      triadTab === 'arena' &&
      currentMatch.status !== 'open',
  )

  // Bottom tab bar ONLY shows inside a sub-app ('triad', 'slots', 'clicker', 'graphs', 'leaderboard') and NEVER on 'home' or 'games' menus!
  const hasBottomTabBar =
    !isFullScreenDuel &&
    (appView === 'triad' ||
      appView === 'slots' ||
      appView === 'clicker' ||
      appView === 'graphs' ||
      appView === 'leaderboard')

  const headerTitle =
    appView === 'home'
      ? 'symm.city'
      : appView === 'games'
        ? 'Games'
        : appView === 'triad'
          ? 'Symm Triad'
          : appView === 'slots'
            ? 'Symm Slots'
            : appView === 'clicker'
              ? 'CXP Clicker'
              : appView === 'graphs'
                ? 'CXP Graphs'
                : 'Leaderboards'

  const headerIcon =
    appView === 'home'
      ? '🏙️'
      : appView === 'games'
        ? '🎮'
        : appView === 'triad'
          ? '🃏'
          : appView === 'slots'
            ? '🎰'
            : appView === 'clicker'
              ? '🔘'
              : appView === 'graphs'
                ? '📈'
                : '🏆'

  const isGameSubApp =
    appView === 'triad' || appView === 'slots' || appView === 'clicker'
  const backButtonLabel = isGameSubApp ? '← Games' : '← Home'
  const backButtonAria = isGameSubApp
    ? 'Back to Games menu'
    : 'Back to symm.city Home'

  return (
    <div className={`miniapp-root ${isFullScreenDuel ? 'in-live-duel' : ''}`}>
      {/* Persistent Top Header (hidden during live full-screen duel so 3x3 board fits 100dvh) */}
      {!isFullScreenDuel && (
        <header className="hud-header">
          <div className="hud-identity">
            {appView !== 'home' ? (
              <button
                type="button"
                className="hud-back-btn"
                aria-label={backButtonAria}
                onClick={navigateBack}
              >
                {backButtonLabel}
              </button>
            ) : (
              <span className="hud-logo" aria-hidden="true">
                🏙️
              </span>
            )}
            <div className="hud-title-block">
              <div className="hud-title">
                {appView !== 'home' && (
                  <span aria-hidden="true">{headerIcon} </span>
                )}
                {headerTitle}
              </div>
              <div className="hud-sub">
                {profile.user.display_name || profile.user.username || 'Member'} • Lvl{' '}
                {profile.level}
              </div>
            </div>
          </div>

          <div className="hud-stats">
            {isInTriad && (
              <span className="hud-chip">🃏 {uniqueCollectibleCount}/128</span>
            )}
            <button
              type="button"
              className="hud-cxp-pill hud-cxp-btn"
              onClick={() => {
                triggerHaptic('select')
                navigateTo('graphs')
              }}
            >
              ✨ {profile.user.cxp.toLocaleString()} CXP
            </button>
          </div>
        </header>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}

      {/* 1. LIVE DUEL VIEW (when inside Symm Triad -> Arena with an open/active/completed match) */}
      {isInTriad && currentMatch && triadTab === 'arena' ? (
        <main
          className={`main-scroll-area ${
            isFullScreenDuel ? 'duel-viewport-main' : ''
          }`}
        >
          <DuelBoardView
            match={currentMatch}
            myUserId={myUserId}
            anomalies={boot.anomalies}
            busyAction={busyAction}
            onPlayMove={async (cid, r, c) => {
              try {
                setBusyAction(true)
                const res = await triadApi.playMove(currentMatch.id, cid, r, c)
                setCurrentMatch(res.match)
                if (res.match.status === 'completed') {
                  void refreshBootstrap(true)
                }
              } catch (err) {
                triggerHaptic('error')
                showToast(err instanceof Error ? err.message : 'Invalid move.')
              } finally {
                setBusyAction(false)
              }
            }}
            onClaimTrophy={async (cid) => {
              try {
                setBusyAction(true)
                const res = await triadApi.claimTrophy(currentMatch.id, cid)
                setCurrentMatch(res.match)
                void refreshBootstrap(true)
              } catch (err) {
                triggerHaptic('error')
                showToast(err instanceof Error ? err.message : 'Claim failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onPostInviteToGroup={async () => {
              try {
                setBusyAction(true)
                await triadApi.postInviteToGroup(currentMatch.id)
                setCurrentMatch((m) => (m ? { ...m, group_message_id: 1 } : m))
                showToast('📢 Open Duel Invite posted to @symmcity!')
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : 'Could not post invite.',
                )
              } finally {
                setBusyAction(false)
              }
            }}
            onCancelOpenMatch={async () => {
              try {
                setBusyAction(true)
                await triadApi.cancelMatch(currentMatch.id)
                setCurrentMatch(null)
                void refreshBootstrap()
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Cancel failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onForfeitMatch={async () => {
              try {
                setBusyAction(true)
                const res = await triadApi.forfeitMatch(currentMatch.id)
                setCurrentMatch(res.match)
                if (res.match.status === 'completed') {
                  void refreshBootstrap(true)
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Forfeit failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onExitCompletedMatch={() => {
              setCurrentMatch(null)
              void refreshBootstrap()
            }}
          />
        </main>
      ) : (
        <main
          className={`main-scroll-area ${
            hasBottomTabBar ? '' : 'main-scroll-no-tabs'
          }`}
        >
          {/* Global Active Match Resume Banner whenever browsing outside the active duel board */}
          {currentMatch && currentMatch.status !== 'completed' && (
            <button
              type="button"
              className="resume-duel-banner"
              onClick={() => {
                triggerHaptic('medium')
                navigateTo('triad')
                setTriadTab('arena')
              }}
            >
              ⚔️ Symm Triad Match #{currentMatch.id} is{' '}
              {currentMatch.status.toUpperCase()} — Tap to return to duel!
            </button>
          )}

          {/* ================= ROOT HOME MENU (3 LARGE SECTION CARDS, NO BOTTOM TAB BAR) ================= */}
          {appView === 'home' && (
            <div className="hub-home-grid">
              {/* Large Card 1: GAMES */}
              <article className="hub-section-card hub-card-games">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    🎮
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            navigateTo('games')
                          }}
                        >
                          Games
                        </button>
                      </h2>
                      {boot.open_matches.length > 0 ? (
                        <span className="open-duels-live-pill">
                          ⚔️ {boot.open_matches.length} Open!
                        </span>
                      ) : (
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                    <p className="hub-card-tagline">
                      Community Arcade • Symm Triad, Symm Slots &amp; Clicker
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Duel <strong>@symmcity</strong> members in 3×3{' '}
                  <strong>Symm Triad</strong> battles, rip Multi-Spins &amp; Piggy
                  Vault Raids in <strong>Symm Slots</strong>, or smash the glittery{' '}
                  <strong>CXP Clicker</strong> Big Dumb Button.
                </p>

                <div className="hub-card-chips">
                  <span>🃏 Triad ({uniqueCollectibleCount}/128)</span>
                  <span>
                    🎰 Slots (
                    {slotsPreview
                      ? `${slotsPreview.state.spins} Spins`
                      : 'Free Spins'}
                    )
                  </span>
                  {clickerPreview && clickerPreview.state.bank_stored > 0 ? (
                    <span>
                      🏦 +{clickerPreview.state.bank_stored} Bank Ready
                    </span>
                  ) : (
                    <span>🔘 CXP Clicker</span>
                  )}
                </div>
              </article>

              {/* Large Card 2: CXP GRAPHS */}
              <article className="hub-section-card hub-card-graphs">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    📈
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            navigateTo('graphs')
                          }}
                        >
                          CXP Graphs
                        </button>
                      </h2>
                      <span className="hub-chevron" aria-hidden="true">
                        →
                      </span>
                    </div>
                    <p className="hub-card-tagline">
                      Multi-Member Trajectories &amp; Economy Explorer
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Plot &amp; compare up to 6 members side-by-side across CXP Balance,
                  Head-to-Head Net Races, Daily Activity Bars, and Economy Source
                  breakdowns.
                </p>

                <div className="hub-card-chips">
                  <span>✨ {formatCompactCxp(profile.user.cxp)} CXP</span>
                  <span>🏁 1–6 User Race</span>
                  <span>🧩 10 Sources</span>
                </div>
              </article>

              {/* Large Card 3: LEADERBOARDS */}
              <article className="hub-section-card hub-card-leaderboards">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    🏆
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            navigateTo('leaderboard')
                          }}
                        >
                          Leaderboards
                        </button>
                      </h2>
                      {contestActive ? (
                        <span className="open-duels-live-pill">🏁 Contest Live</span>
                      ) : (
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                    <p className="hub-card-tagline">
                      Podiums, Source Standings &amp; Top Movers
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Explore all-time and seasonal community rankings, filter leaders by
                  chat, slots, heists, trivia, or Symm Triad, and track the biggest
                  climbers.
                </p>

                <div className="hub-card-chips">
                  <span>
                    👥 {cxpDirectory.length > 0 ? `${cxpDirectory.length} Ranked` : 'All Members'}
                  </span>
                  <span>🥇 Podium &amp; Table</span>
                  <span>⚡ Movers</span>
                </div>
              </article>
            </div>
          )}

          {/* ================= GAMES MENU (GAME CHOOSER, NO BOTTOM TAB BAR) ================= */}
          {appView === 'games' && (
            <div className="tab-panel-inner">
              <section className="panel-card hero-duel-card">
                <span className="pill-badge">symm.city Arcade</span>
                <h2 className="section-heading">🎮 Select a Game</h2>
                <p className="muted-copy">
                  Compete with members of <strong>@symmcity</strong>, win CXP rewards,
                  and build your collection.
                </p>

                {/* Flagship Game Card: Symm Triad */}
                <article className="game-launcher-card">
                  <div className="game-launcher-top">
                    {leadDeckCard && (
                      <div className="game-launcher-thumb">
                        <TriadCardView card={leadDeckCard} />
                      </div>
                    )}
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title">🃏 Symm Triad</h3>
                        {boot.open_matches.length > 0 && (
                          <span className="open-duels-live-pill">
                            ⚔️ {boot.open_matches.length} Open!
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        3×3 tactical card duels inspired by Triple Triad. Trigger
                        Symmetry Flips &amp; Ripple Combos, open CXP packs, and steal a
                        card for keeps when you win!
                      </p>
                      <div className="game-launcher-stats">
                        <span>📚 {uniqueCollectibleCount}/128 Cards</span>
                        <span>
                          ⚔️ {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                        </span>
                        <span>🏴‍☠️ {profile.stats.cards_stolen} Stolen</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    onClick={() => {
                      triggerHaptic('medium')
                      setTriadTab('arena')
                      navigateTo('triad')
                    }}
                  >
                    ⚔️ Play Symm Triad
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('deck')
                        navigateTo('triad')
                      }}
                    >
                      🃏 Deck &amp; Binder
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('shop')
                        navigateTo('triad')
                      }}
                    >
                      📦 Pack Shop
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('ranks')
                        navigateTo('triad')
                      }}
                    >
                      🏆 Duelists
                    </button>
                  </div>
                </article>

                {/* Second Game Card: Symm Slots */}
                <article className="game-launcher-card slots-launcher-card">
                  <div className="game-launcher-top">
                    <div
                      className="slots-launcher-mini-reels"
                      aria-hidden="true"
                    >
                      <span className="slots-launcher-mini-cell">
                        <SlotSymbolIcon symbol="seven" />
                      </span>
                      <span className="slots-launcher-mini-cell">
                        <SlotSymbolIcon symbol="vault" />
                      </span>
                      <span className="slots-launcher-mini-cell">
                        <SlotSymbolIcon symbol="diamond" />
                      </span>
                    </div>
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title">🎰 Symm Slots</h3>
                        {slotsPreview && slotsPreview.state.spins > 0 && (
                          <span className="open-duels-live-pill">
                            🎟️ {slotsPreview.state.spins}/
                            {slotsPreview.state.bank_capacity} Spins!
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        Free-bet 100-CXP arcade reels with custom neon icons!
                        Rip 1×–25× Multi-Spins, crack 3-Hammer Piggy Vault
                        Raids, fill Hype Frenzy Chests, and upgrade your Spin
                        Generator &amp; Bank.
                      </p>
                      <div className="game-launcher-stats">
                        <span>
                          ⚡ +{slotsPreview?.state.regen_batch ?? 5}/
                          {slotsPreview?.state.regen_interval_min ?? 20}m
                        </span>
                        <span>
                          💰 {slotsPreview?.state.effective_spin_cxp ?? 100}{' '}
                          CXP/spin
                        </span>
                        <span>
                          🏆 +
                          {(
                            slotsPreview?.state.total_won_cxp ?? 0
                          ).toLocaleString()}{' '}
                          Won
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    onClick={() => {
                      triggerHaptic('medium')
                      setSlotsTab('play')
                      navigateTo('slots')
                    }}
                  >
                    🎰 Spin Symm Slots
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('upgrades')
                        navigateTo('slots')
                      }}
                    >
                      ⚡ Upgrades
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('shop')
                        navigateTo('slots')
                      }}
                    >
                      🎟️ Spin Shop
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('ranks')
                        navigateTo('slots')
                      }}
                    >
                      🏆 High Rollers
                    </button>
                  </div>
                </article>

                {/* Third Game Card: CXP Clicker */}
                <article className="game-launcher-card clicker-launcher-card">
                  <div className="game-launcher-top">
                    {(() => {
                      const cwList = clickerPreview?.catalog.colorways ?? []
                      const eqKey = clickerPreview?.state.equipped_colorway
                      const cw = cwList.find((c) => c.key === eqKey)
                      return (
                        <div className="clicker-launcher-dome-wrap" aria-hidden="true">
                          <span
                            className="clicker-launcher-dome"
                            style={{
                              background:
                                cw?.top_grad ??
                                'linear-gradient(145deg, #ff5f6d 0%, #e11d48 58%, #9f1239 100%)',
                              boxShadow: `0 6px 0 ${cw?.rim_color ?? '#881337'}, 0 0 18px ${
                                cw?.glow_color ?? 'rgba(244, 63, 94, 0.5)'
                              }`,
                            }}
                          >
                            +1
                          </span>
                        </div>
                      )
                    })()}
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title">🔘 CXP Clicker</h3>
                        {clickerPreview && clickerPreview.state.bank_stored > 0 && (
                          <span className="open-duels-live-pill">
                            🏦 +{clickerPreview.state.bank_stored} Ready!
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        Smash a big dumb button for +1 CXP with outrageous glitter &amp;
                        fanfare! Upgrade tap power, collect your Auto-Click Piggy Bank,
                        and unlock 10 button colorways &amp; synth SFX.
                      </p>
                      <div className="game-launcher-stats">
                        <span>
                          👆 +{clickerPreview?.state.tap_power ?? 1} CXP/tap
                        </span>
                        <span>
                          🤖 +{clickerPreview?.state.auto_per_min ?? 0}/min Bank
                        </span>
                        <span>
                          🎯 {(clickerPreview?.state.total_taps ?? 0).toLocaleString()}{' '}
                          Taps
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    onClick={() => {
                      triggerHaptic('medium')
                      setClickerTab('play')
                      navigateTo('clicker')
                    }}
                  >
                    🔘 Smash the Big Dumb Button
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setClickerTab('upgrades')
                        navigateTo('clicker')
                      }}
                    >
                      ⚡ Upgrades
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setClickerTab('style')
                        navigateTo('clicker')
                      }}
                    >
                      🎨 Colorways
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setClickerTab('ranks')
                        navigateTo('clicker')
                      }}
                    >
                      🏆 Clickers
                    </button>
                  </div>
                </article>

                <div className="game-coming-soon-card">
                  <span className="coming-soon-icon" aria-hidden="true">
                    🕹️
                  </span>
                  <div>
                    <strong>More symm.city Games Coming Soon</strong>
                    <p className="tiny-hint">
                      Chat arcade classics (<code>/steal</code> &amp;{' '}
                      <code>/trivia</code>) also report directly into CXP Graphs
                      &amp; Leaderboards!
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ================= SUB-APP 1: SYMM TRIAD (USES ITS OWN 4-TAB BOTTOM BAR) ================= */}
          {isInTriad && (
            <>
              {/* TRIAD TAB 1: ARENA */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-arena"
                hidden={triadTab !== 'arena'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card hero-duel-card">
                    <div className="hero-top-row">
                      <div>
                        <span className="pill-badge">PvP High-Stakes Arena</span>
                        <h2 className="section-heading">Challenge @symmcity</h2>
                      </div>
                      <div className="record-mini">
                        {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                        {profile.stats.pvp_draws ? `-${profile.stats.pvp_draws}D` : ''}
                      </div>
                    </div>
                    <p className="muted-copy">
                      Winner steals <strong>1 card for keeps</strong> from the
                      opponent&apos;s match deck and earns{' '}
                      <strong>+1,200 to +2,000 CXP</strong>{' '}
                      <em>(+350 CXP runner-up reward)</em>!
                    </p>

                    <div className="cta-stack">
                      <button
                        type="button"
                        className="btn-primary btn-wide"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStartMatch({ mode: 'pvp', postToGroup: true })
                        }
                      >
                        📢 Post Open Invite to @symmcity Chat
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-wide"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStartMatch({ mode: 'pvp', postToGroup: false })
                        }
                      >
                        ➕ Create Lobby Invite (In-App Only)
                      </button>
                    </div>
                  </section>

                  {/* Open Community Challenges */}
                  <section className="panel-card">
                    <div className="row-between">
                      <h3 className="sub-heading">
                        ⚔️ Open Duel Invites ({boot.open_matches.length})
                      </h3>
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() => void refreshBootstrap()}
                      >
                        ↻ Refresh
                      </button>
                    </div>

                    {boot.open_matches.length === 0 ? (
                      <p className="empty-hint">
                        No open invites waiting right now — tap{' '}
                        <strong>Post Open Invite</strong> above to rally the chat!
                      </p>
                    ) : (
                      <div className="open-invites-list">
                        {boot.open_matches.map((m) => {
                          const anom = boot.anomalies[m.anomaly]
                          const isMine =
                            Number(m.challenger_id) === Number(myUserId)
                          return (
                            <div key={m.id} className="invite-row-item">
                              <div>
                                <div className="invite-host">
                                  {m.challenger_name}{' '}
                                  <span className="muted-tag">#{m.id}</span>
                                </div>
                                <div className="invite-anom">
                                  🌀 {anom?.name ?? m.anomaly} ({anom?.short})
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn-primary btn-compact"
                                disabled={busyAction}
                                onClick={() =>
                                  isMine
                                    ? setCurrentMatch(m)
                                    : void handleJoinOpenMatch(m.id)
                                }
                              >
                                {isMine ? 'Open' : '⚔️ Accept'}
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>

                  {/* Solo Practice vs. City Bot */}
                  <section className="panel-card">
                    <span className="pill-badge">
                      No Card Loss • Earn Practice CXP
                    </span>
                    <h3 className="sub-heading">🤖 Solo Practice vs. City Bot</h3>
                    <p className="muted-copy">
                      Sharpen your Symmetry Flips anytime without risking your cards,
                      and earn CXP on every completed match:
                    </p>
                    <div className="practice-tier-grid">
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStartMatch({
                            mode: 'practice',
                            npcDifficulty: 'casual',
                          })
                        }
                      >
                        <strong>Cadet Bot</strong>
                        <span>★1–★2 Deck</span>
                        <span className="prac-reward">+120 / +40 CXP</span>
                      </button>
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStartMatch({
                            mode: 'practice',
                            npcDifficulty: 'tactician',
                          })
                        }
                      >
                        <strong>Tactician Bot</strong>
                        <span>★2–★4 Deck</span>
                        <span className="prac-reward">+175 / +50 CXP</span>
                      </button>
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          void handleStartMatch({
                            mode: 'practice',
                            npcDifficulty: 'architect',
                          })
                        }
                      >
                        <strong>Architect Bot</strong>
                        <span>★3–★5 Minimax</span>
                        <span className="prac-reward">+250 / +65 CXP</span>
                      </button>
                    </div>
                  </section>

                  {/* Collapsible Rules Guide */}
                  <section className="panel-card">
                    <button
                      type="button"
                      className="rules-toggle-btn"
                      onClick={() => setShowRules((v) => !v)}
                    >
                      <span>📖 How Symm Triad Works</span>
                      <span>{showRules ? '▲' : '▼'}</span>
                    </button>
                    {showRules && (
                      <ul className="rules-list">
                        <li>
                          <strong>Basic Capture:</strong> Place a card on the 3×3
                          grid. Any adjacent opponent card whose touching number is
                          lower than yours flips to your color (`A` = 10).
                        </li>
                        <li>
                          <strong>✦ Symmetry Flip + Ripple Combo:</strong> If your
                          placed card matches equal numbers (
                          <code>Your Edge == Neighbor Edge</code>) on{' '}
                          <strong>2 or more</strong> touching sides, matching opponent
                          cards flip instantly — and trigger a chain-reaction{' '}
                          <strong>Ripple Combo</strong>!
                        </li>
                        <li>
                          <strong>↔ / ↕ Axis Resonance:</strong> Horizontally
                          symmetric cards (<code>Left == Right</code>) gain{' '}
                          <code>+1</code> Left/Right in the center column; vertically
                          symmetric cards (<code>Top == Bottom</code>) gain{' '}
                          <code>+1</code> Top/Bottom in the center row!
                        </li>
                        <li>
                          <strong>10-Point Score &amp; Overtime:</strong> Second
                          player&apos;s unplayed 5th card counts as 1 point (scores
                          total 10). A <code>5–5</code> tie launches 1 round of{' '}
                          <strong>Sudden Symmetry Overtime</strong>!
                        </li>
                      </ul>
                    )}
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 2: DECK & 128-CARD BINDER */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-deck"
                hidden={triadTab !== 'deck'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <div className="row-between">
                      <div>
                        <h3 className="sub-heading">⚔️ Active 5-Card Match Deck</h3>
                        <p className="tiny-hint">
                          {selectedDeckSlot !== null
                            ? `Tap any owned card below to swap into Slot ${
                                selectedDeckSlot + 1
                              }:`
                            : 'Tap a deck card to view & swap it, or tap Auto-Best 5:'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-compact"
                        disabled={busyAction}
                        onClick={() => void handleAutoBestDeck()}
                      >
                        ⚡ Auto-Best 5
                      </button>
                    </div>

                    {selectedDeckSlot !== null &&
                      (() => {
                        const selInst = ownedById.get(deckIds[selectedDeckSlot])
                        const selCat = selInst
                          ? catalogByKey.get(selInst.card_key)
                          : null
                        if (!selCat) return null
                        return (
                          <div className="selected-card-hero deck-selected-hero">
                            <span className="peek-owner-tag">
                              SLOT {selectedDeckSlot + 1}
                            </span>
                            <span className="selected-card-big-title">
                              {selCat.name}
                            </span>
                            <span
                              className="selected-card-big-stars"
                              aria-hidden="true"
                            >
                              {selCat.rarity > 0 ? '★'.repeat(selCat.rarity) : '◇'}
                            </span>
                          </div>
                        )
                      })()}

                    <div className="active-deck-strip">
                      {deckIds.map((instId, idx) => {
                        const owned = ownedById.get(instId)
                        const cat = owned ? catalogByKey.get(owned.card_key) : null
                        if (!owned || !cat) return null
                        return (
                          <div key={instId} className="deck-slot-cell">
                            <TriadCardView
                              card={{ ...cat, is_foil: owned.is_foil }}
                              selected={selectedDeckSlot === idx}
                              onClick={() => {
                                triggerHaptic('select')
                                setSelectedDeckSlot(
                                  selectedDeckSlot === idx ? null : idx,
                                )
                              }}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </section>

                  <section className="panel-card">
                    <div className="row-between">
                      <h3 className="sub-heading">
                        📚 Card Binder ({uniqueCollectibleCount}/128 Unique •{' '}
                        {profile.cards.length} Owned)
                      </h3>
                      <div className="toggle-pill-group">
                        <button
                          type="button"
                          className={`mini-filter-btn ${
                            binderView === 'owned' ? 'active' : ''
                          }`}
                          onClick={() => setBinderView('owned')}
                        >
                          Owned
                        </button>
                        <button
                          type="button"
                          className={`mini-filter-btn ${
                            binderView === 'all' ? 'active' : ''
                          }`}
                          onClick={() => setBinderView('all')}
                        >
                          All 128
                        </button>
                      </div>
                    </div>

                    <div className="filter-scroll-row">
                      {(['ALL', 5, 4, 3, 2, 1] as const).map((r) => (
                        <button
                          key={String(r)}
                          type="button"
                          className={`mini-filter-btn ${
                            rarityFilter === r ? 'active' : ''
                          }`}
                          onClick={() => setRarityFilter(r)}
                        >
                          {r === 'ALL' ? 'All ★' : `${'★'.repeat(r)}`}
                        </button>
                      ))}
                    </div>

                    <div className="filter-scroll-row">
                      {(
                        [
                          'ALL',
                          'GEOMETRY',
                          'SYNTH',
                          'ARCADE',
                          'CYBER',
                          'LORE',
                        ] as const
                      ).map((th) => (
                        <button
                          key={th}
                          type="button"
                          className={`mini-filter-btn ${
                            themeFilter === th ? 'active' : ''
                          }`}
                          onClick={() => setThemeFilter(th)}
                        >
                          {th === 'ALL' ? 'All Themes' : th}
                        </button>
                      ))}
                    </div>

                    <div className="binder-card-grid">
                      {filteredBinderCards.map((cat) => {
                        const copies = groupedOwnedByKey.get(cat.card_key) ?? []
                        const isOwned = copies.length > 0
                        const hasFoil = copies.some((c) => c.is_foil)
                        const equippedCopy = copies.find((c) =>
                          deckIds.includes(c.instance_id),
                        )

                        if (!isOwned) {
                          return (
                            <div key={cat.card_key} className="unowned-dex-slot">
                              <span className="dex-num">
                                #{String(cat.card_number).padStart(3, '0')}
                              </span>
                              <span className="dex-stars">
                                {'★'.repeat(cat.rarity)}
                              </span>
                              <span className="dex-unknown">???</span>
                              <span className="dex-theme">{cat.theme}</span>
                            </div>
                          )
                        }

                        const swapCandidate =
                          copies.find((c) => !deckIds.includes(c.instance_id)) ??
                          copies[0]

                        return (
                          <div key={cat.card_key} className="binder-grid-cell">
                            <TriadCardView
                              card={{ ...cat, is_foil: hasFoil }}
                              countBadge={copies.length}
                              inDeck={Boolean(equippedCopy)}
                              onClick={() => {
                                if (selectedDeckSlot !== null) {
                                  void handleSwapDeckCard(swapCandidate.instance_id)
                                } else {
                                  triggerHaptic('light')
                                  setInspectedOwned({ cat, instances: copies })
                                }
                              }}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 3: PACK SHOP */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-shop"
                hidden={triadTab !== 'shop'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <span className="pill-badge">
                      128 Season-1 Collectibles • 6–12% Foil Rate
                    </span>
                    <h2 className="section-heading">📦 CXP Card Pack Shop</h2>
                    <p className="muted-copy">
                      Spend CXP to expand your arsenal! Extra duplicates protect your
                      prized cards in PvP or fuse 3-into-1 Prismatic Foil + Rarity
                      Upgrade.
                    </p>

                    <div className="pack-shop-list">
                      {boot.packs.map((p) => {
                        const canAfford = profile.user.cxp >= p.cost_cxp
                        return (
                          <div
                            key={p.pack_type}
                            className={`pack-tier-card pack-${p.pack_type}`}
                          >
                            <div className="pack-visual-icon">
                              {p.pack_type === 'vault'
                                ? '✨'
                                : p.pack_type === 'harmonic'
                                  ? '💠'
                                  : '📦'}
                            </div>
                            <div className="pack-info">
                              <div className="pack-title-row">
                                <h4>{p.name}</h4>
                                <span className="pack-count-pill">
                                  {p.card_count} Cards
                                </span>
                              </div>
                              <p className="pack-desc">{p.description}</p>
                              {p.pack_type === 'vault' && (
                                <div className="pity-meter">
                                  ★5 Pity Counter: {profile.stats.vault_pity}/12
                                  Vaults
                                </div>
                              )}
                              <button
                                type="button"
                                className="btn-primary btn-wide"
                                disabled={busyAction || !canAfford}
                                onClick={() => void handleBuyPack(p.pack_type, p.name)}
                              >
                                {canAfford
                                  ? `Open for ${p.cost_cxp.toLocaleString()} CXP`
                                  : `Need ${p.cost_cxp.toLocaleString()} CXP`}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 4: DUELIST RANKINGS */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-ranks"
                hidden={triadTab !== 'ranks'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <h2 className="section-heading">🏆 Symm Triad Duelists</h2>
                    <p className="muted-copy">
                      Your Stats: <strong>{profile.stats.pvp_wins}W</strong> /{' '}
                      <strong>{profile.stats.pvp_losses}L</strong> •{' '}
                      <strong>{profile.stats.cards_stolen}</strong> Cards Stolen •{' '}
                      <strong>{uniqueCollectibleCount}/128</strong> Dex
                    </p>

                    <div className="leaderboard-list">
                      {boot.leaderboard.map((row, idx) => (
                        <div
                          key={row.user_id}
                          className={`lb-row ${
                            Number(row.user_id) === Number(myUserId) ? 'lb-me' : ''
                          }`}
                        >
                          <span className="lb-rank">
                            {idx === 0
                              ? '🥇'
                              : idx === 1
                                ? '🥈'
                                : idx === 2
                                  ? '🥉'
                                  : `#${idx + 1}`}
                          </span>
                          <div className="lb-user">
                            <div className="lb-name">{row.display_name}</div>
                            <div className="lb-sub">
                              🃏 {row.cards_stolen} stolen • 📚 {row.unique_cards}/128
                              cards
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong>
                              {row.pvp_wins}W-{row.pvp_losses}L
                            </strong>
                            <span>{row.practice_wins} bot W</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            </>
          )}

          {/* ================= SUB-APP 1B: SYMM SLOTS (USES ITS OWN 4-TAB BOTTOM BAR) ================= */}
          {appView === 'slots' && (
            <SlotsGameView
              activePage={slotsTab}
              myUserId={myUserId}
              onLiveCxpChange={handleLiveCxpChange}
              onNavigateSubTab={(tab) => setSlotsTab(tab)}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP 1C: CXP CLICKER (USES ITS OWN 4-TAB BOTTOM BAR) ================= */}
          {appView === 'clicker' && (
            <ClickerGameView
              activePage={clickerTab}
              myUserId={myUserId}
              onLiveCxpChange={handleLiveCxpChange}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP 2: INTERACTIVE CXP GRAPHS (USES ITS OWN 4-TAB BOTTOM BAR) ================= */}
          {appView === 'graphs' && (
            <CxpGraphsView
              activePage={graphsTab}
              myUserId={myUserId}
              comparedUserIds={comparedUserIds}
              onChangeComparedUserIds={setComparedUserIds}
              directory={cxpDirectory}
              contestActive={contestActive}
            />
          )}

          {/* ================= SUB-APP 3: INTERACTIVE CXP LEADERBOARDS (USES ITS OWN 4-TAB BOTTOM BAR) ================= */}
          {appView === 'leaderboard' && (
            <CxpLeaderboardView
              activePage={lbTab}
              myUserId={myUserId}
              comparedUserIds={comparedUserIds}
              onToggleCompareUser={handleToggleCompareUser}
              onOpenCompareGraph={(ids) => {
                if (ids && ids.length > 0) {
                  setComparedUserIds(ids.slice(0, 6))
                }
                if ((ids?.length ?? comparedUserIds.length) >= 2) {
                  setGraphsTab('race')
                }
                navigateTo('graphs')
              }}
              onDirectoryLoaded={handleDirectoryLoaded}
            />
          )}
        </main>
      )}

      {/* ================= DEDICATED PER-SUB-APP BOTTOM TAB BARS ================= */}
      {/* Symm Triad Sub-App Bottom Tab Bar */}
      {appView === 'triad' && !isFullScreenDuel && (
        <nav className="bottom-tabbar-shell" aria-label="Symm Triad sections">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="Symm Triad sections"
          >
            {(
              [
                ['arena', '⚔️', 'Arena'],
                ['deck', '🃏', 'Deck'],
                ['shop', '📦', 'Packs'],
                ['ranks', '🏆', 'Ranks'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`triad-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={triadTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setTriadTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Symm Slots Sub-App Bottom Tab Bar */}
      {appView === 'slots' && (
        <nav className="bottom-tabbar-shell" aria-label="Symm Slots sections">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="Symm Slots sections"
          >
            {(
              [
                ['play', '🎰', 'Machine'],
                ['upgrades', '⚡', 'Upgrades'],
                ['shop', '🎟️', 'Spins'],
                ['ranks', '🏆', 'Rollers'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`slots-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={slotsTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setSlotsTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* CXP Clicker Sub-App Bottom Tab Bar */}
      {appView === 'clicker' && (
        <nav className="bottom-tabbar-shell" aria-label="CXP Clicker sections">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="CXP Clicker sections"
          >
            {(
              [
                ['play', '🔘', 'Clicker'],
                ['upgrades', '⚡', 'Upgrades'],
                ['style', '🎨', 'Style'],
                ['ranks', '🏆', 'Clickers'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`clicker-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={clickerTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setClickerTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* CXP Graphs Sub-App Bottom Tab Bar */}
      {appView === 'graphs' && (
        <nav className="bottom-tabbar-shell" aria-label="CXP Graphs pages">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="CXP Graphs pages"
          >
            {(
              [
                ['balance', '📈', 'Balance'],
                ['race', '🏁', 'Net Race'],
                ['daily', '📊', 'Daily'],
                ['sources', '🧩', 'Sources'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`graphs-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={graphsTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setGraphsTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Leaderboards Sub-App Bottom Tab Bar */}
      {appView === 'leaderboard' && (
        <nav className="bottom-tabbar-shell" aria-label="CXP Leaderboards pages">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="CXP Leaderboards pages"
          >
            {(
              [
                ['podium', '🥇', 'Podium'],
                ['sources', '🧩', 'Sources'],
                ['movers', '⚡', 'Movers'],
                ['table', '📋', 'Table'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`lb-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={lbTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setLbTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Native <dialog> Modal: Card Lore, Provenance, Equip, Fuse & Scrap Inspector */}
      <dialog
        ref={inspectDialogRef}
        className="triad-modal"
        aria-labelledby="inspect-card-title"
        onClose={() => setInspectedOwned(null)}
      >
        {inspectedOwned && (
          <div className="modal-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">
                #{String(inspectedOwned.cat.card_number).padStart(3, '0')} •{' '}
                {RARITY_LABELS[inspectedOwned.cat.rarity]} • {inspectedOwned.cat.theme}
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close card details"
                onClick={() => setInspectedOwned(null)}
              >
                ✕
              </button>
            </div>

            <div className="inspect-card-stage">
              <TriadCardView
                card={{
                  ...inspectedOwned.cat,
                  is_foil: inspectedOwned.instances.some((i) => i.is_foil),
                }}
              />
            </div>

            <h1 id="inspect-card-title" className="modal-heading">
              {inspectedOwned.cat.name}
            </h1>
            <p className="flavor-quote">“{inspectedOwned.cat.flavor_text}”</p>

            <div className="stat-breakdown-row">
              <span>Top {formatRank(inspectedOwned.cat.top)}</span>
              <span>Right {formatRank(inspectedOwned.cat.right)}</span>
              <span>Bottom {formatRank(inspectedOwned.cat.bottom)}</span>
              <span>Left {formatRank(inspectedOwned.cat.left)}</span>
              <span>Power {inspectedOwned.cat.stat_sum}</span>
            </div>

            {inspectedOwned.cat.symmetry_type !== 'NONE' && (
              <div className="resonance-note">
                ✦ <strong>{inspectedOwned.cat.symmetry_type} SYMMETRY:</strong> Gains{' '}
                <code>+1</code> Axis Resonance on matching center lines!
              </div>
            )}

            <div className="copies-list">
              <div className="copies-heading">
                Owned Copies ({inspectedOwned.instances.length}):
              </div>
              {inspectedOwned.instances.map((inst, i) => {
                const isEquipped = deckIds.includes(inst.instance_id)
                const stolenLabel = inst.stolen_from_username
                  ? `@${inst.stolen_from_username}`
                  : inst.stolen_from_name
                return (
                  <div key={inst.instance_id} className="copy-item-row">
                    <div className="copy-meta">
                      <strong>Copy #{i + 1}</strong>
                      {inst.is_foil && <span className="foil-pill">✨ FOIL</span>}
                      {isEquipped && <span className="equipped-tag">In Deck</span>}
                      {stolenLabel && (
                        <span className="stolen-tag">
                          🏴‍☠️ Stolen from {stolenLabel}
                          {inst.stolen_count > 1 ? ` (${inst.stolen_count}×)` : ''}
                        </span>
                      )}
                    </div>
                    <div className="copy-actions">
                      {!isEquipped && (
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          disabled={busyAction}
                          onClick={() => {
                            setInspectedOwned(null)
                            void handleSwapDeckCard(inst.instance_id)
                          }}
                        >
                          Equip
                        </button>
                      )}
                      {inspectedOwned.cat.rarity >= 1 && profile.cards.length > 5 && (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busyAction}
                          onClick={() => void handleScrapInstance(inst.instance_id)}
                        >
                          ♻️ +
                          {Math.round(
                            (boot.scrap_values[String(inspectedOwned.cat.rarity)] ??
                              45) * (inst.is_foil ? 1.5 : 1),
                          )}{' '}
                          CXP
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {inspectedOwned.instances.length >= 3 &&
              inspectedOwned.cat.rarity >= 1 && (
                <button
                  type="button"
                  className="btn-primary btn-wide"
                  disabled={busyAction}
                  onClick={() => void handleFuseCardKey(inspectedOwned.cat.card_key)}
                >
                  ✨ Symmetrize Fuse (3 Copies → Foil + ★
                  {Math.min(5, inspectedOwned.cat.rarity + 1)} Card!)
                </button>
              )}
          </div>
        )}
      </dialog>

      {/* Native <dialog> Modal: Interactive Pack Opening Reveal */}
      <dialog
        ref={packDialogRef}
        className="triad-modal pack-reveal-dialog"
        aria-labelledby="pack-reveal-title"
        onClose={() => setPackReveal(null)}
      >
        {packReveal && (
          <div className="modal-inner">
            <span className="pill-badge gold-pill">✨ Pack Opened!</span>
            <h1 id="pack-reveal-title" className="modal-heading">
              {packReveal.packName}
            </h1>
            <p className="muted-copy">
              Tap each card to flip and reveal your pulls:
            </p>

            <div className="pack-pull-grid">
              {packReveal.cards.map((entry, idx) =>
                entry.revealed ? (
                  <div
                    key={entry.owned.instance_id}
                    className="revealed-card-slot flip-basic"
                  >
                    <TriadCardView
                      card={{ ...entry.cat, is_foil: entry.owned.is_foil }}
                    />
                    <div className="external-card-caption">{entry.cat.name}</div>
                  </div>
                ) : (
                  <button
                    key={entry.owned.instance_id}
                    type="button"
                    className={`card-back-mystery rarity-glow-${entry.cat.rarity}`}
                    onClick={() => {
                      triggerHaptic(entry.cat.rarity >= 4 ? 'heavy' : 'medium')
                      setPackReveal((prev) =>
                        prev
                          ? {
                              ...prev,
                              cards: prev.cards.map((c, j) =>
                                j === idx ? { ...c, revealed: true } : c,
                              ),
                            }
                          : prev,
                      )
                    }}
                  >
                    <span className="mystery-glyph">🏙️</span>
                    <span className="mystery-tap">TAP TO FLIP</span>
                  </button>
                ),
              )}
            </div>

            <div className="cta-stack">
              {packReveal.cards.some((c) => !c.revealed) ? (
                <button
                  type="button"
                  className="btn-secondary btn-wide"
                  onClick={() => {
                    triggerHaptic('heavy')
                    setPackReveal((prev) =>
                      prev
                        ? {
                            ...prev,
                            cards: prev.cards.map((c) => ({
                              ...c,
                              revealed: true,
                            })),
                          }
                        : prev,
                    )
                  }}
                >
                  ✨ Reveal All Cards
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary btn-wide"
                  onClick={() => setPackReveal(null)}
                >
                  🙌 Collect &amp; Continue
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}

export default App
