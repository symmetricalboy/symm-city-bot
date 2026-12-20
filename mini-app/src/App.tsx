import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  authApi,
  clickerApi,
  connectMatchWebSocket,
  cxpApi,
  extractRequestedMatchId,
  extractStartParam,
  getTelegramInitData,
  memoryApi,
  quizApi,
  slotsApi,
  stealApi,
  triadApi,
} from './api'
import { AchievementsView } from './components/AchievementsView'
import {
  ClickerGameView,
  type ClickerSubTab,
} from './components/ClickerGameView'
import { CommunityDiscoveryBanner } from './components/CommunityDiscoveryBanner'
import {
  CxpGraphsView,
  type CxpGraphsTab,
  formatCompactCxp,
} from './components/CxpGraphsView'
import {
  CxpLeaderboardView,
  type CxpLeaderboardTab,
} from './components/CxpLeaderboardView'
import {
  CyberIcon,
  CyberTokenIcon,
  type CyberIconName,
} from './components/CyberIcon'
import { DuelBoardView } from './components/DuelBoardView'
import {
  GiftShopView,
  type GiftShopSubTab,
} from './components/GiftShopView'
import { MemoryLibraryView } from './components/MemoryLibraryView'
import { ProfileView } from './components/ProfileView'
import { QuizShowView } from './components/QuizShowView'
import { SlotSymbolIcon } from './components/SlotSymbolIcon'
import {
  SlotsGameView,
  type SlotsSubTab,
} from './components/SlotsGameView'
import {
  StealMenuView,
  type StealSubTab,
} from './components/StealMenuView'
import { ThemeStudioModal } from './components/ThemeStudioModal'
import { TriadCardView } from './components/TriadCardView'
import {
  type AppPlatformMode,
  detectPlatformMode,
  hasTelegramClientWrapper,
  initTelegramFullscreenAndSafeAreas,
  openTelegramGroupOrExternal,
  triggerHaptic,
} from './telegram'
import {
  clearStoredWebSession,
  DEFAULT_TELEGRAM_OIDC_CLIENT_ID,
  extractOidcRedirectCallback,
  preloadTelegramOidcScript,
  requestTelegramOidcPopupIdToken,
  setStoredWebSession,
  startTelegramOidcRedirectLogin,
} from './webAuth'
import {
  applyAppThemeToDocument,
  DEFAULT_APP_THEMES,
  MOTION_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from './themes'
import { formatRank } from './triadPreview'
import type {
  AnomalyKey,
  AppThemeDef,
  BootstrapPayload,
  CardTheme,
  CatalogCard,
  ClickerBootstrapPayload,
  CxpDirectoryMember,
  OwnedCard,
  PackTypeKey,
  QuizShowStatePayload,
  SlotBootstrapPayload,
  StealBootstrapPayload,
  TriadDeckColorDef,
  TriadMatch,
  TriadStoryStage,
} from './types'

type AppView =
  | 'home'
  | 'games'
  | 'quiz'
  | 'memories'
  | 'steal'
  | 'shop'
  | 'achievements'
  | 'profile'
  | 'triad'
  | 'slots'
  | 'clicker'
  | 'graphs'
  | 'leaderboard'

type TriadTab = 'arena' | 'story' | 'deck' | 'shop' | 'ranks'

type MatchSetupConfig =
  | {
      kind: 'create'
      mode: 'pvp' | 'practice' | 'story'
      npcDifficulty?: 'casual' | 'tactician' | 'architect'
      postToGroup?: boolean
      storyStage?: TriadStoryStage
    }
  | {
      kind: 'join'
      matchId: number
      challengerName: string
      anomaly: AnomalyKey
    }

const RARITY_LABELS: Record<number, string> = {
  0: 'Recruit',
  1: 'Common',
  2: 'Uncommon',
  3: 'Rare',
  4: 'Epic',
  5: 'Legendary',
}

function getInitialProfileTargetId(): number {
  const sp = extractStartParam()
  const m = /^profile_(\d+)$/i.exec(sp)
  return m ? Number(m[1]) : 0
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
  if (
    sp === 'quiz' ||
    sp === 'quizshow' ||
    sp === 'quiz_show' ||
    sp === 'trivia' ||
    sp === 'question'
  ) {
    return 'quiz'
  }
  if (
    sp === 'memories' ||
    sp === 'memory' ||
    sp === 'library' ||
    sp === 'lore' ||
    sp === 'brain'
  ) {
    return 'memories'
  }
  if (sp === 'steal' || sp === 'heist' || sp === 'traps') return 'steal'
  if (sp === 'shop' || sp === 'curios' || sp === 'gifts' || sp === 'giftshop') {
    return 'shop'
  }
  if (sp === 'achievements' || sp === 'badges' || sp === 'trophies') {
    return 'achievements'
  }
  if (sp === 'profile' || sp.startsWith('profile_')) return 'profile'
  if (sp === 'games') return 'games'
  if (sp === 'graphs' || sp === 'history' || sp === 'chart') return 'graphs'
  if (
    sp === 'leaderboard' ||
    sp === 'ranks' ||
    sp === 'lb' ||
    sp === 'game_lb'
  ) {
    return 'leaderboard'
  }
  return 'home'
}

function getInitialTriadTab(): TriadTab {
  const sp = extractStartParam()
  if (sp === 'triad_story') return 'story'
  if (sp === 'triad_shop') return 'shop'
  if (sp === 'triad_binder' || sp === 'triad_deck') return 'deck'
  return 'arena'
}

export function App() {
  // -------------------------------------------------------------------
  // ALL HOOKS UNCONDITIONALLY AT TOP OF COMPONENT (NEVER BELOW GUARDS)
  // -------------------------------------------------------------------
  const [boot, setBoot] = useState<BootstrapPayload | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [platformMode] = useState<AppPlatformMode>(() => detectPlatformMode())
  const [oidcClientId, setOidcClientId] = useState<string>(
    DEFAULT_TELEGRAM_OIDC_CLIENT_ID,
  )
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const bootInitRanRef = useRef(false)

  const [appView, setAppView] = useState<AppView>(getInitialAppView)
  const [triadTab, setTriadTab] = useState<TriadTab>(getInitialTriadTab)
  const [slotsTab, setSlotsTab] = useState<SlotsSubTab>('play')
  const [clickerTab, setClickerTab] = useState<ClickerSubTab>('play')
  const [stealTab, setStealTab] = useState<StealSubTab>('heist')
  const [shopTab, setShopTab] = useState<GiftShopSubTab>('shop')
  const [memoriesTab, setMemoriesTab] = useState<'archive' | 'dossiers'>(
    'archive',
  )
  const [graphsTab, setGraphsTab] = useState<CxpGraphsTab>('balance')
  const [lbTab, setLbTab] = useState<CxpLeaderboardTab>(() =>
    extractStartParam() === 'game_lb' ? 'games' : 'podium',
  )

  const [slotsPreview, setSlotsPreview] =
    useState<SlotBootstrapPayload | null>(null)
  const [clickerPreview, setClickerPreview] =
    useState<ClickerBootstrapPayload | null>(null)
  const [stealPreview, setStealPreview] =
    useState<StealBootstrapPayload | null>(null)
  const [quizPreview, setQuizPreview] =
    useState<QuizShowStatePayload | null>(null)
  const [memoryStatsPreview, setMemoryStatsPreview] = useState<{
    total_memories: number
    total_dossiers: number
  } | null>(null)
  const [quizOrigin, setQuizOrigin] = useState<'home' | 'games'>('home')

  // 12 Purchasable Cyberpunk App Themes & Motion Pause Control
  const [appThemes, setAppThemes] = useState<AppThemeDef[]>(DEFAULT_APP_THEMES)
  const [equippedTheme, setEquippedTheme] = useState<string>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) || 'cyber_nexus'
    } catch {
      return 'cyber_nexus'
    }
  })
  const [unlockedThemes, setUnlockedThemes] = useState<string[]>([
    'cyber_nexus',
  ])
  const [showThemeStudio, setShowThemeStudio] = useState(false)
  const [motionPaused, setMotionPaused] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MOTION_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  // Cross-view navigation targets (Profile inspection, Gift recipient, Targeted steal)
  const [profileTargetUserId, setProfileTargetUserId] = useState<number>(
    getInitialProfileTargetId,
  )
  const [pendingGiftRecipientId, setPendingGiftRecipientId] = useState<
    number | null
  >(null)
  const [pendingStealTargetId, setPendingStealTargetId] = useState<
    number | null
  >(null)

  const [currentMatch, setCurrentMatch] = useState<TriadMatch | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [showRules, setShowRules] = useState(false)

  // Shared CXP Comparison & Member Directory State
  const [comparedUserIds, setComparedUserIds] = useState<number[]>([])
  const [cxpDirectory, setCxpDirectory] = useState<CxpDirectoryMember[]>([])
  const [contestActive, setContestActive] = useState(false)

  // Symm Triad Binder & Story filters
  const [binderView, setBinderView] = useState<'owned' | 'all'>('owned')
  const [seriesFilter, setSeriesFilter] = useState<'ALL' | 1 | 2>('ALL')
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL')
  const [themeFilter, setThemeFilter] = useState<CardTheme | 'ALL'>('ALL')
  const [selectedChapterNum, setSelectedChapterNum] = useState<number>(1)

  // Mandatory Per-Match 5-Card Selection + Rule Modifier Setup Modal (<dialog>)
  const [matchSetup, setMatchSetup] = useState<MatchSetupConfig | null>(null)
  const [selectedMatchIds, setSelectedMatchIds] = useState<number[]>([])
  const [setupAnomaly, setSetupAnomaly] = useState<AnomalyKey | 'random'>(
    'random',
  )
  const [setupRarityFilter, setSetupRarityFilter] = useState<number | 'ALL'>(
    'ALL',
  )
  const [setupSeriesFilter, setSetupSeriesFilter] = useState<'ALL' | 1 | 2>(
    'ALL',
  )
  const matchSetupDialogRef = useRef<HTMLDialogElement | null>(null)

  // Card Inspector & Pack Opening Modals (<dialog>)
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
    }, 3600)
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

  const openUserProfile = useCallback(
    (uid: number) => {
      triggerHaptic('select')
      setProfileTargetUserId(uid)
      navigateTo('profile')
    },
    [navigateTo],
  )

  const navigateBack = useCallback(() => {
    triggerHaptic('select')
    setAppView((cur) => {
      const parent: AppView =
        cur === 'triad' ||
        cur === 'slots' ||
        cur === 'clicker' ||
        (cur === 'quiz' && quizOrigin === 'games')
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
  }, [quizOrigin])

  // Open Mandatory 5-Card Match Setup Modal — ALWAYS starting with 0 cards preselected!
  const openMatchSetupModal = useCallback((cfg: MatchSetupConfig) => {
    triggerHaptic('medium')
    setSelectedMatchIds([])
    setSetupRarityFilter('ALL')
    setSetupSeriesFilter('ALL')
    if (cfg.kind === 'create' && cfg.storyStage) {
      setSetupAnomaly(cfg.storyStage.anomaly)
    } else if (cfg.kind === 'join') {
      setSetupAnomaly(cfg.anomaly)
    } else {
      setSetupAnomaly('random')
    }
    setMatchSetup(cfg)
  }, [])

  useEffect(() => {
    try {
      window.history.replaceState({ appView }, '')
    } catch {
      // Ignore
    }
    const onPopState = (ev: PopStateEvent) => {
      const target = ev.state?.appView as AppView | undefined
      const valid: AppView[] = [
        'home',
        'games',
        'quiz',
        'memories',
        'steal',
        'shop',
        'achievements',
        'profile',
        'triad',
        'slots',
        'clicker',
        'graphs',
        'leaderboard',
      ]
      if (target && valid.includes(target)) {
        setAppView(target)
      } else {
        setAppView('home')
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    applyAppThemeToDocument(equippedTheme)
    document.documentElement.style.colorScheme = 'dark'
  }, [equippedTheme])

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-motion-paused',
      motionPaused ? 'true' : 'false',
    )
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, motionPaused ? '1' : '0')
    } catch {
      // Ignore storage errors
    }
  }, [motionPaused])

  useEffect(() => {
    document.documentElement.style.colorScheme = 'dark'
    return initTelegramFullscreenAndSafeAreas()
  }, [])

  useEffect(() => {
    if (!hasTelegramClientWrapper()) return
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

  useEffect(() => {
    const titles: Record<AppView, string> = {
      home: 'symm.city Mini App',
      games: 'Games | symm.city',
      quiz: 'Quiz Show | symm.city',
      memories: 'AI Memory Library | symm.city',
      steal: 'Stealing & Vault Defenses | symm.city',
      shop: 'Curio Gift Shop | symm.city',
      achievements: 'Achievements | symm.city',
      profile: 'Citizen Profile | symm.city',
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
        if (data.app_themes && data.app_themes.length > 0) {
          setAppThemes(data.app_themes)
        }
        if (data.equipped_app_theme) {
          setEquippedTheme(data.equipped_app_theme)
          applyAppThemeToDocument(data.equipped_app_theme)
          try {
            localStorage.setItem(THEME_STORAGE_KEY, data.equipped_app_theme)
          } catch {
            // Ignore
          }
        }
        if (data.unlocked_app_themes && data.unlocked_app_themes.length > 0) {
          setUnlockedThemes(data.unlocked_app_themes)
        }
        if (data.profile.just_granted_starter) {
          showToast('Welcome! Claimed your free 8-card Symm Triad Starter Kit!')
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
        setLoadErr(
          err instanceof Error ? err.message : 'Could not connect to server.',
        )
        return null
      } finally {
        setLoading(false)
      }
    },
    [showToast],
  )

  const loadCxpDirectory = useCallback(() => {
    void cxpApi
      .leaderboard({ limit: 120 })
      .then((res) => {
        setCxpDirectory(res.directory)
        setContestActive(res.contest.active)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (bootInitRanRef.current) return
    bootInitRanRef.current = true

    if (platformMode !== 'web') {
      void refreshBootstrap().then((data) => {
        if (data) loadCxpDirectory()
      })
      return
    }

    void (async () => {
      void authApi
        .config()
        .then((cfg) => {
          if (cfg.client_id) setOidcClientId(cfg.client_id)
        })
        .catch(() => {})

      const oidcCallback = extractOidcRedirectCallback()
      if (oidcCallback?.kind === 'error') {
        setAuthError(oidcCallback.message)
      } else if (oidcCallback?.kind === 'code') {
        try {
          const loginRes = await authApi.exchangeCode({
            code: oidcCallback.code,
            redirectUri: oidcCallback.redirectUri,
            codeVerifier: oidcCallback.codeVerifier,
            expectedNonce: oidcCallback.expectedNonce,
          })
          setStoredWebSession(loginRes.session_token)
          setAuthError(null)
        } catch (err) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Telegram sign-in exchange failed.',
          )
        }
      }

      if (!getTelegramInitData()) {
        setBoot(null)
        setLoadErr(null)
        setLoading(false)
        void preloadTelegramOidcScript()
        return
      }

      const data = await refreshBootstrap()
      if (data) {
        loadCxpDirectory()
      } else {
        setLoadErr(null)
        void preloadTelegramOidcScript()
      }
    })()
  }, [loadCxpDirectory, platformMode, refreshBootstrap])

  const handleWebPopupLogin = useCallback(async () => {
    if (window.matchMedia('(max-width: 720px)').matches) {
      setAuthBusy(true)
      setAuthError(null)
      try {
        await startTelegramOidcRedirectLogin(oidcClientId)
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Could not start Telegram login.',
        )
        setAuthBusy(false)
      }
      return
    }

    setAuthBusy(true)
    setAuthError(null)
    try {
      const { idToken, nonce } =
        await requestTelegramOidcPopupIdToken(oidcClientId)
      const res = await authApi.loginWithIdToken(idToken, nonce)
      setStoredWebSession(res.session_token)
      setLoading(true)
      const data = await refreshBootstrap()
      if (data) {
        loadCxpDirectory()
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Telegram login failed.',
      )
    } finally {
      setAuthBusy(false)
    }
  }, [loadCxpDirectory, oidcClientId, refreshBootstrap])

  const handleWebRedirectLogin = useCallback(async () => {
    setAuthBusy(true)
    setAuthError(null)
    try {
      await startTelegramOidcRedirectLogin(oidcClientId)
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Could not start Telegram redirect login.',
      )
      setAuthBusy(false)
    }
  }, [oidcClientId])

  const handleWebLogout = useCallback(() => {
    clearStoredWebSession()
    setBoot(null)
    setCurrentMatch(null)
    setLoadErr(null)
    setAuthError(null)
    void preloadTelegramOidcScript()
  }, [])

  useEffect(() => {
    if (!boot) return
    if (appView === 'home' || appView === 'games') {
      void slotsApi
        .state()
        .then((res) => setSlotsPreview(res))
        .catch(() => {})
      void clickerApi
        .state()
        .then((res) => setClickerPreview(res))
        .catch(() => {})
      void quizApi
        .state()
        .then((res) => setQuizPreview(res))
        .catch(() => {})
      if (appView === 'home') {
        void stealApi
          .state()
          .then((res) => setStealPreview(res))
          .catch(() => {})
        void memoryApi
          .explore({ limit: 1 })
          .then((res) =>
            setMemoryStatsPreview({
              total_memories: res.stats.total_memories,
              total_dossiers: res.stats.total_dossiers,
            }),
          )
          .catch(() => {})
      }
    }
  }, [appView])

  // Handle incoming group-chat deep link (`?match=42`, `start_param=match_42`, or `start_param=triad_invite`)
  useEffect(() => {
    if (!boot || handledDeepLinkRef.current) return
    const reqMatchId = extractRequestedMatchId()
    const sp = extractStartParam()
    handledDeepLinkRef.current = true

    if (sp === 'triad_invite' && !boot.active_match) {
      navigateTo('triad')
      setTriadTab('arena')
      openMatchSetupModal({
        kind: 'create',
        mode: 'pvp',
        postToGroup: true,
      })
      return
    }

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
          openMatchSetupModal({
            kind: 'join',
            matchId: m.id,
            challengerName: m.challenger_name,
            anomaly: m.anomaly,
          })
        } else {
          setCurrentMatch(m)
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Match unavailable.')
      } finally {
        setBusyAction(false)
      }
    })()
  }, [boot, navigateTo, openMatchSetupModal, showToast])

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

  useEffect(() => {
    const dlg = matchSetupDialogRef.current
    if (!dlg) return
    if (matchSetup) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [matchSetup])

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

  const equippedMyDeckColor: TriadDeckColorDef | null = useMemo(() => {
    const key = boot?.profile.stats.equipped_deck_color || 'cyber_cyan'
    return (boot?.deck_colors ?? []).find((d) => d.key === key) ?? null
  }, [boot?.deck_colors, boot?.profile.stats.equipped_deck_color])

  const sortedOwnedForSetup = useMemo(() => {
    const list = [...(boot?.profile.cards ?? [])]
    list.sort((a, b) => {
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
    return list.filter((ow) => {
      const cat = catalogByKey.get(ow.card_key)
      if (!cat) return false
      if (setupRarityFilter !== 'ALL' && cat.rarity !== setupRarityFilter) {
        return false
      }
      const ser = cat.series ?? (cat.card_number > 128 ? 2 : 1)
      if (setupSeriesFilter !== 'ALL' && ser !== setupSeriesFilter) {
        return false
      }
      return true
    })
  }, [
    boot?.profile.cards,
    catalogByKey,
    setupRarityFilter,
    setupSeriesFilter,
  ])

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

  const leadOwnedCard = useMemo(() => {
    const cards = boot?.profile.cards ?? []
    let best: (CatalogCard & { is_foil?: boolean }) | null = null
    let bestScore = -1
    for (const ow of cards) {
      const ct = catalogByKey.get(ow.card_key)
      if (!ct) continue
      const sc = ct.rarity * 100 + ct.stat_sum + (ow.is_foil ? 10 : 0)
      if (sc > bestScore) {
        bestScore = sc
        best = { ...ct, is_foil: ow.is_foil }
      }
    }
    return best
  }, [boot?.profile.cards, catalogByKey])

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------

  const toggleSetupCardSelection = (instanceId: number) => {
    triggerHaptic('select')
    setSelectedMatchIds((prev) => {
      if (prev.includes(instanceId)) {
        return prev.filter((id) => id !== instanceId)
      }
      if (prev.length >= 5) {
        return prev
      }
      return [...prev, instanceId]
    })
  }

  const handleConfirmMatchSetup = async () => {
    if (!matchSetup || selectedMatchIds.length !== 5 || busyAction) return
    try {
      setBusyAction(true)
      triggerHaptic('heavy')
      if (matchSetup.kind === 'create') {
        const res = await triadApi.createMatch({
          mode: matchSetup.mode,
          cardInstanceIds: selectedMatchIds,
          npcDifficulty: matchSetup.npcDifficulty,
          anomaly:
            matchSetup.mode === 'story' && matchSetup.storyStage
              ? matchSetup.storyStage.anomaly
              : setupAnomaly,
          storyStageKey: matchSetup.storyStage?.stage_key ?? null,
          postToGroup: matchSetup.postToGroup,
        })
        setMatchSetup(null)
        setSelectedMatchIds([])
        setCurrentMatch(res.match)
        setTriadTab('arena')
        if (
          res.chapter_play_bonus_cards &&
          res.chapter_play_bonus_cards.length > 0
        ) {
          const names = res.chapter_play_bonus_cards
            .map((c) => `${c.name}${c.is_foil ? ' (FOIL)' : ''}`)
            .join(', ')
          showToast(`Chapter Play Bonus Unlocked: ${names}!`)
          void refreshBootstrap()
        } else if (res.posted_to_group) {
          showToast('Best-of-3 Open Duel Invite posted to @symmcity!')
        }
      } else {
        const res = await triadApi.joinMatch(
          matchSetup.matchId,
          selectedMatchIds,
        )
        setMatchSetup(null)
        setSelectedMatchIds([])
        setCurrentMatch(res.match)
        setTriadTab('arena')
        showToast(
          `Joined Best-of-3 Duel vs. ${res.match.challenger_name}!`,
        )
      }
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Failed to start duel.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleBuyPack = async (packType: PackTypeKey, packName: string) => {
    try {
      setBusyAction(true)
      triggerHaptic('heavy')
      const res = await triadApi.buyPack(packType)
      const revealCards = res.pulled_cards
        .map((owned) => {
          const cat = catalogByKey.get(owned.card_key)
          return cat ? { owned, cat, revealed: false } : null
        })
        .filter(
          (
            x,
          ): x is { owned: OwnedCard; cat: CatalogCard; revealed: boolean } =>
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

  const handleTriadCosmetic = async (
    kind: 'board' | 'deck',
    itemKey: string,
  ) => {
    try {
      setBusyAction(true)
      const res = await triadApi.cosmetic(kind, itemKey)
      triggerHaptic(res.purchased ? 'heavy' : 'select')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                stats: res.stats,
                user: { ...prev.profile.user, cxp: res.new_cxp },
              },
            }
          : prev,
      )
      if (res.purchased) {
        showToast(
          `Unlocked & equipped new ${
            kind === 'board' ? 'Board Skin' : 'Deck Color'
          }!`,
        )
      }
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Cosmetic action failed.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleScrapInstance = async (instanceId: number) => {
    try {
      setBusyAction(true)
      const res = await triadApi.scrapCard(instanceId)
      triggerHaptic('success')
      showToast(
        `Scrapped duplicate for +${res.refund_cxp.toLocaleString()} CXP!`,
      )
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
          return `${cat?.name ?? c.card_key}${c.is_foil ? ' (FOIL)' : ''}`
        })
        .join(' + ')
      showToast(`Symmetrized! Forged ${createdNames}!`)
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
        <div className="cyber-bg-stage" aria-hidden="true">
          <div className="cyber-bg-skyline" />
          <div className="cyber-bg-grid" />
          <div className="cyber-bg-glow-a" />
          <div className="cyber-bg-glow-b" />
          <div className="cyber-bg-scanlines" />
        </div>
        <div className="spinner-orb">
          <CyberIcon name="city-crest" size={64} />
        </div>
        <p className="muted-copy">Connecting to symm.city...</p>
      </main>
    )
  }

  if (loadErr || !boot) {
    if (platformMode === 'web') {
      return (
        <main className="loading-screen">
          <div className="cyber-bg-stage" aria-hidden="true">
            <div className="cyber-bg-skyline" />
            <div className="cyber-bg-grid" />
            <div className="cyber-bg-glow-a" />
            <div className="cyber-bg-glow-b" />
            <div className="cyber-bg-scanlines" />
          </div>
          <div className="auth-gate-stack">
            <CommunityDiscoveryBanner />
            <section className="panel-card auth-gate-card cyber-bracket-card">
              <div className="logo-big">
                <CyberIcon name="city-crest" size={76} />
              </div>
              <div className="web-login-kicker">
                <CyberIcon name="globe" size={13} />
                <span>WEB COMMAND DECK • DESKTOP &amp; MOBILE</span>
              </div>
              <h1>symm.city</h1>
              <p className="muted-copy">
                Sign in with your Telegram account to explore Games, Symm Triad,
                Quiz Show, AI Memory Library, Stealing &amp; Traps, Curio Gift
                Shop, 12 App Themes, Citizen Profiles, CXP Graphs, and
                Leaderboards right in your browser.
              </p>

              {(authError || loadErr) && (
                <div className="web-login-error-box" role="alert">
                  <CyberIcon name="warning" size={16} />
                  <span>{authError || loadErr}</span>
                </div>
              )}

              <div className="web-login-actions">
                <button
                  type="button"
                  className="btn-primary btn-wide btn-with-icon telegram-oidc-btn"
                  disabled={authBusy}
                  onClick={() => void handleWebPopupLogin()}
                >
                  <CyberIcon name="telegram-portal" size={20} />
                  <span>
                    {authBusy
                      ? 'Connecting to Telegram...'
                      : 'Log in with Telegram'}
                  </span>
                </button>

                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
                  disabled={authBusy}
                  onClick={() => void handleWebRedirectLogin()}
                >
                  <CyberIcon name="key" size={15} />
                  <span>Continue via Full-Page Redirect</span>
                </button>

                <a
                  className="btn-ghost btn-wide btn-with-icon web-open-tg-link"
                  href="https://t.me/symmcitybot?startapp"
                >
                  <CyberIcon name="play" size={15} />
                  <span>Or open Mini App inside @symmcitybot</span>
                </a>
              </div>
            </section>
          </div>
        </main>
      )
    }

    return (
      <main className="loading-screen">
        <div className="cyber-bg-stage" aria-hidden="true">
          <div className="cyber-bg-skyline" />
          <div className="cyber-bg-grid" />
          <div className="cyber-bg-glow-a" />
          <div className="cyber-bg-glow-b" />
          <div className="cyber-bg-scanlines" />
        </div>
        <div className="auth-gate-stack">
          <CommunityDiscoveryBanner />
          <section className="panel-card auth-gate-card cyber-bracket-card">
            <div className="logo-big">
              <CyberIcon name="city-crest" size={76} />
            </div>
            <h1>symm.city</h1>
            <p className="muted-copy">
              {loadErr ||
                'Launch the symm.city Mini App inside Telegram via @symmcitybot or sign in on the web at symm.city.'}
            </p>
            <div className="web-login-actions">
              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                onClick={() => {
                  setLoading(true)
                  void refreshBootstrap()
                }}
              >
                <CyberIcon name="refresh" size={16} />
                <span>Retry Connection</span>
              </button>
              <a
                className="btn-secondary btn-wide btn-with-icon"
                href="https://t.me/symmcitybot?startapp"
              >
                <CyberIcon name="play" size={16} />
                <span>Open in @symmcitybot</span>
              </a>
            </div>
          </section>
        </div>
      </main>
    )
  }

  const { profile } = boot
  const myUserId = profile.user.user_id
  const collectibleCatalog = boot.catalog.filter((c) => c.rarity >= 1)
  const totalCollectibleCount = collectibleCatalog.length || 256
  const storyChapters = boot.story_chapters ?? []
  const activeStoryChapter =
    storyChapters.find((c) => c.chapter_num === selectedChapterNum) ??
    storyChapters[0] ??
    null
  const totalStoryCleared = storyChapters.reduce(
    (acc, ch) => acc + ch.cleared_count,
    0,
  )

  const filteredBinderCards = collectibleCatalog.filter((cat) => {
    if (binderView === 'owned' && !groupedOwnedByKey.has(cat.card_key)) {
      return false
    }
    const ser = cat.series ?? (cat.card_number > 128 ? 2 : 1)
    if (seriesFilter !== 'ALL' && ser !== seriesFilter) return false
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

  const hasBottomTabBar =
    !isFullScreenDuel &&
    (appView === 'triad' ||
      appView === 'slots' ||
      appView === 'clicker' ||
      appView === 'steal' ||
      appView === 'shop' ||
      appView === 'memories' ||
      appView === 'graphs' ||
      appView === 'leaderboard')

  const headerMetaMap: Record<
    AppView,
    { title: string; icon: CyberIconName }
  > = {
    home: { title: 'symm.city', icon: 'city-crest' },
    games: { title: 'Games', icon: 'games' },
    quiz: { title: 'Quiz Show', icon: 'quiz' },
    memories: { title: 'AI Memory Library', icon: 'memories' },
    steal: { title: 'Stealing & Traps', icon: 'steal' },
    shop: { title: 'Curio Gift Shop', icon: 'shop' },
    achievements: { title: 'Achievements', icon: 'achievements' },
    profile: { title: 'Citizen Profile', icon: 'profile' },
    triad: { title: 'Symm Triad', icon: 'triad' },
    slots: { title: 'Symm Slots', icon: 'slots' },
    clicker: { title: 'CXP Clicker', icon: 'clicker' },
    graphs: { title: 'CXP Graphs', icon: 'graphs' },
    leaderboard: { title: 'Leaderboards', icon: 'leaderboards' },
  }
  const { title: headerTitle, icon: headerIcon } = headerMetaMap[appView]

  const isGameSubApp =
    appView === 'triad' ||
    appView === 'slots' ||
    appView === 'clicker' ||
    (appView === 'quiz' && quizOrigin === 'games')
  const backButtonText = isGameSubApp ? 'Games' : 'Home'
  const backButtonAria = isGameSubApp
    ? 'Back to Games menu'
    : 'Back to symm.city Home'

  const activeThemeDef =
    appThemes.find((t) => t.key === equippedTheme) ?? DEFAULT_APP_THEMES[0]

  const anomalyEntries = Object.values(boot.anomalies)

  const desktopSubTabItems: Array<{
    key: string
    icon: CyberIconName
    label: string
    active: boolean
    onSelect: () => void
  }> = !isFullScreenDuel
    ? appView === 'triad'
      ? [
          {
            key: 'arena',
            icon: 'crossed-swords',
            label: 'Arena',
            active: triadTab === 'arena',
            onSelect: () => setTriadTab('arena'),
          },
          {
            key: 'story',
            icon: 'book',
            label: 'Story',
            active: triadTab === 'story',
            onSelect: () => setTriadTab('story'),
          },
          {
            key: 'deck',
            icon: 'binder',
            label: 'Binder',
            active: triadTab === 'deck',
            onSelect: () => setTriadTab('deck'),
          },
          {
            key: 'shop',
            icon: 'packs',
            label: 'Shop',
            active: triadTab === 'shop',
            onSelect: () => setTriadTab('shop'),
          },
          {
            key: 'ranks',
            icon: 'trophy',
            label: 'Ranks',
            active: triadTab === 'ranks',
            onSelect: () => setTriadTab('ranks'),
          },
        ]
      : appView === 'slots'
        ? [
            {
              key: 'play',
              icon: 'slots',
              label: 'Machine',
              active: slotsTab === 'play',
              onSelect: () => setSlotsTab('play'),
            },
            {
              key: 'upgrades',
              icon: 'bolt',
              label: 'Upgrades',
              active: slotsTab === 'upgrades',
              onSelect: () => setSlotsTab('upgrades'),
            },
            {
              key: 'shop',
              icon: 'ticket',
              label: 'Spins',
              active: slotsTab === 'shop',
              onSelect: () => setSlotsTab('shop'),
            },
            {
              key: 'ranks',
              icon: 'trophy',
              label: 'Rollers',
              active: slotsTab === 'ranks',
              onSelect: () => setSlotsTab('ranks'),
            },
          ]
        : appView === 'clicker'
          ? [
              {
                key: 'play',
                icon: 'clicker',
                label: 'Clicker',
                active: clickerTab === 'play',
                onSelect: () => setClickerTab('play'),
              },
              {
                key: 'upgrades',
                icon: 'bolt',
                label: 'Upgrades',
                active: clickerTab === 'upgrades',
                onSelect: () => setClickerTab('upgrades'),
              },
              {
                key: 'style',
                icon: 'palette',
                label: 'Style',
                active: clickerTab === 'style',
                onSelect: () => setClickerTab('style'),
              },
              {
                key: 'ranks',
                icon: 'trophy',
                label: 'Clickers',
                active: clickerTab === 'ranks',
                onSelect: () => setClickerTab('ranks'),
              },
            ]
          : appView === 'steal'
            ? [
                {
                  key: 'heist',
                  icon: 'stealth',
                  label: 'Heist',
                  active: stealTab === 'heist',
                  onSelect: () => setStealTab('heist'),
                },
                {
                  key: 'upgrades',
                  icon: 'bolt',
                  label: 'Upgrades',
                  active: stealTab === 'upgrades',
                  onSelect: () => setStealTab('upgrades'),
                },
                {
                  key: 'defenses',
                  icon: 'shield',
                  label: 'Defenses',
                  active: stealTab === 'defenses',
                  onSelect: () => setStealTab('defenses'),
                },
                {
                  key: 'ranks',
                  icon: 'trophy',
                  label: 'Thieves',
                  active: stealTab === 'ranks',
                  onSelect: () => setStealTab('ranks'),
                },
              ]
            : appView === 'shop'
              ? [
                  {
                    key: 'shop',
                    icon: 'gift',
                    label: 'Boutique',
                    active: shopTab === 'shop',
                    onSelect: () => setShopTab('shop'),
                  },
                  {
                    key: 'shelf',
                    icon: 'diamond',
                    label: 'My Shelf',
                    active: shopTab === 'shelf',
                    onSelect: () => setShopTab('shelf'),
                  },
                  {
                    key: 'feed',
                    icon: 'heart',
                    label: 'Gift Feed',
                    active: shopTab === 'feed',
                    onSelect: () => setShopTab('feed'),
                  },
                ]
              : appView === 'memories'
                ? [
                    {
                      key: 'archive',
                      icon: 'memories',
                      label: 'Memories',
                      active: memoriesTab === 'archive',
                      onSelect: () => setMemoriesTab('archive'),
                    },
                    {
                      key: 'dossiers',
                      icon: 'dossiers',
                      label: 'Citizen Dossiers',
                      active: memoriesTab === 'dossiers',
                      onSelect: () => setMemoriesTab('dossiers'),
                    },
                  ]
                : appView === 'graphs'
                  ? [
                      {
                        key: 'balance',
                        icon: 'chart-up',
                        label: 'Balance',
                        active: graphsTab === 'balance',
                        onSelect: () => setGraphsTab('balance'),
                      },
                      {
                        key: 'race',
                        icon: 'trophy',
                        label: 'Net Race',
                        active: graphsTab === 'race',
                        onSelect: () => setGraphsTab('race'),
                      },
                      {
                        key: 'daily',
                        icon: 'graphs',
                        label: 'Daily',
                        active: graphsTab === 'daily',
                        onSelect: () => setGraphsTab('daily'),
                      },
                      {
                        key: 'sources',
                        icon: 'diamond',
                        label: 'Sources',
                        active: graphsTab === 'sources',
                        onSelect: () => setGraphsTab('sources'),
                      },
                    ]
                  : appView === 'leaderboard'
                    ? [
                        {
                          key: 'podium',
                          icon: 'rank-1',
                          label: 'Podium',
                          active: lbTab === 'podium',
                          onSelect: () => setLbTab('podium'),
                        },
                        {
                          key: 'games',
                          icon: 'games',
                          label: 'Games',
                          active: lbTab === 'games',
                          onSelect: () => setLbTab('games'),
                        },
                        {
                          key: 'sources',
                          icon: 'diamond',
                          label: 'Sources',
                          active: lbTab === 'sources',
                          onSelect: () => setLbTab('sources'),
                        },
                        {
                          key: 'movers',
                          icon: 'bolt',
                          label: 'Movers',
                          active: lbTab === 'movers',
                          onSelect: () => setLbTab('movers'),
                        },
                        {
                          key: 'table',
                          icon: 'table',
                          label: 'Table',
                          active: lbTab === 'table',
                          onSelect: () => setLbTab('table'),
                        },
                      ]
                    : []
    : []

  return (
    <div className={`miniapp-root ${isFullScreenDuel ? 'in-live-duel' : ''}`}>
      {/* Cyberpunk Animated Backdrop Layer */}
      <div className="cyber-bg-stage" aria-hidden="true">
        <div className="cyber-bg-skyline" />
        <div className="cyber-bg-grid" />
        <div className="cyber-bg-glow-a" />
        <div className="cyber-bg-glow-b" />
        <div className="cyber-bg-scanlines" />
      </div>

      {/* Fullscreen Desktop Command Rail (visible >= 960px) */}
      <aside className="desktop-nav-rail" aria-label="Primary navigation">
        <button
          type="button"
          className="desktop-brand-card"
          onClick={() => {
            triggerHaptic('select')
            navigateTo('home')
          }}
        >
          <CyberIcon name="city-crest" size={38} />
          <div className="desktop-brand-copy">
            <strong>symm.city</strong>
            <span>
              {profile.user.display_name || profile.user.username || 'Citizen'} •
              Lvl {profile.level}
            </span>
          </div>
        </button>

        <nav className="desktop-rail-menu" aria-label="Mini App sections">
          <div className="desktop-rail-group-label">COMMAND HUB</div>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'home' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('home')
            }}
          >
            <CyberIcon name="home" size={18} />
            <span>Home Hub</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'memories' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('memories')
            }}
          >
            <CyberIcon name="memories" size={18} />
            <span>AI Memory Library</span>
            {memoryStatsPreview && (
              <span className="desktop-rail-badge">
                {memoryStatsPreview.total_memories}
              </span>
            )}
          </button>

          <div className="desktop-rail-group-label">ARCADE &amp; STAGE</div>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'games' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('games')
            }}
          >
            <CyberIcon name="games" size={18} />
            <span>Games Arcade</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link is-sub-link"
            aria-current={appView === 'triad' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setTriadTab('arena')
              navigateTo('triad')
            }}
          >
            <CyberIcon name="triad" size={17} />
            <span>Symm Triad</span>
            {boot.open_matches.length > 0 && (
              <span className="desktop-rail-badge live">
                {boot.open_matches.length} Open
              </span>
            )}
          </button>
          <button
            type="button"
            className="desktop-rail-link is-sub-link"
            aria-current={appView === 'quiz' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setQuizOrigin('home')
              navigateTo('quiz')
            }}
          >
            <CyberIcon name="quiz" size={17} />
            <span>Quiz Show</span>
            {quizPreview?.active_question && (
              <span className="desktop-rail-badge live">LIVE</span>
            )}
          </button>
          <button
            type="button"
            className="desktop-rail-link is-sub-link"
            aria-current={appView === 'slots' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setSlotsTab('play')
              navigateTo('slots')
            }}
          >
            <CyberIcon name="slots" size={17} />
            <span>Symm Slots</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link is-sub-link"
            aria-current={appView === 'clicker' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setClickerTab('play')
              navigateTo('clicker')
            }}
          >
            <CyberIcon name="clicker" size={17} />
            <span>CXP Clicker</span>
          </button>

          <div className="desktop-rail-group-label">CITY &amp; ECONOMY</div>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'steal' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setStealTab('heist')
              navigateTo('steal')
            }}
          >
            <CyberIcon name="steal" size={18} />
            <span>Stealing &amp; Traps</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'shop' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setShopTab('shop')
              navigateTo('shop')
            }}
          >
            <CyberIcon name="shop" size={18} />
            <span>Curio Gift Shop</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'achievements' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('achievements')
            }}
          >
            <CyberIcon name="achievements" size={18} />
            <span>Achievements</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'profile' ? 'page' : undefined}
            onClick={() => openUserProfile(myUserId)}
          >
            <CyberIcon name="profile" size={18} />
            <span>Citizen Profiles</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'leaderboard' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('leaderboard')
            }}
          >
            <CyberIcon name="leaderboards" size={18} />
            <span>Leaderboards</span>
          </button>
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'graphs' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('graphs')
            }}
          >
            <CyberIcon name="graphs" size={18} />
            <span>CXP Graphs</span>
          </button>
        </nav>

        <div className="desktop-rail-footer">
          <button
            type="button"
            className="desktop-rail-theme-btn btn-with-icon"
            onClick={() => {
              triggerHaptic('select')
              setShowThemeStudio(true)
            }}
          >
            <CyberIcon name="themes" size={17} />
            <span>Theme: {activeThemeDef.name}</span>
          </button>
          <a
            href="https://t.me/symmcity"
            target="_blank"
            rel="noopener noreferrer"
            className="desktop-rail-chat-link"
            onClick={(e) => {
              if (hasTelegramClientWrapper()) {
                e.preventDefault()
                triggerHaptic('select')
                openTelegramGroupOrExternal('https://t.me/symmcity')
              }
            }}
          >
            <CyberIcon name="telegram-portal" size={18} />
            <span>@symmcity • symm.city/chat</span>
          </a>
          {platformMode === 'web' && (
            <button
              type="button"
              className="desktop-rail-theme-btn btn-with-icon"
              onClick={handleWebLogout}
            >
              <CyberIcon name="lock" size={16} />
              <span>Sign Out of Web</span>
            </button>
          )}
        </div>
      </aside>

      <div className="miniapp-workspace-col">
      {/* Persistent Top Header */}
      {!isFullScreenDuel && (
        <header className="hud-header">
          <div className="hud-identity">
            {appView !== 'home' ? (
              <button
                type="button"
                className="hud-back-btn btn-with-icon"
                aria-label={backButtonAria}
                onClick={navigateBack}
              >
                <CyberIcon name="back" size={14} />
                <span>{backButtonText}</span>
              </button>
            ) : (
              <span className="hud-logo" aria-hidden="true">
                <CyberIcon name="city-crest" size={30} />
              </span>
            )}
            <div className="hud-title-block">
              <div className="hud-title icon-inline-row">
                {appView !== 'home' && <CyberIcon name={headerIcon} size={18} />}
                <span>{headerTitle}</span>
              </div>
              <div className="hud-sub">
                {profile.user.display_name || profile.user.username || 'Member'} • Lvl{' '}
                {profile.level}
              </div>
            </div>
          </div>

          {desktopSubTabItems.length > 0 && (
            <nav
              className="desktop-subtab-strip"
              aria-label={`${headerTitle} sections`}
            >
              {desktopSubTabItems.map((st) => (
                <button
                  key={st.key}
                  type="button"
                  aria-pressed={st.active}
                  className={`desktop-subtab-btn btn-with-icon ${
                    st.active ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    st.onSelect()
                  }}
                >
                  <CyberIcon name={st.icon} size={15} />
                  <span>{st.label}</span>
                </button>
              ))}
            </nav>
          )}

          <div className="hud-stats">
            {platformMode === 'tg-desktop' && (
              <button
                type="button"
                className="hud-chip hud-profile-pill-btn btn-with-icon"
                onClick={() => {
                  triggerHaptic('select')
                  openTelegramGroupOrExternal('https://symm.city')
                }}
                aria-label="Open widescreen web app at symm.city"
                title="Open symm.city in your browser for Widescreen Desktop & Mobile views"
              >
                <CyberIcon name="external-link" size={14} />
                <span>Web</span>
              </button>
            )}
            <button
              type="button"
              className="hud-chip hud-profile-pill-btn btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                setShowThemeStudio(true)
              }}
              aria-label="Open App Theme Studio"
              title="Customize App Theme (12 Colorways)"
            >
              <CyberIcon name="themes" size={15} />
              <span>Theme</span>
            </button>
            {isInTriad ? (
              <span className="hud-chip icon-inline-row">
                <CyberIcon name="triad" size={15} />
                <span>
                  {uniqueCollectibleCount}/{totalCollectibleCount}
                </span>
              </span>
            ) : (
              <button
                type="button"
                className="hud-chip hud-profile-pill-btn btn-with-icon"
                onClick={() => openUserProfile(myUserId)}
                aria-label="Open your Citizen Profile"
              >
                <CyberIcon name="profile" size={15} />
                <span>Profile</span>
              </button>
            )}
            <button
              type="button"
              className="hud-cxp-pill hud-cxp-btn btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                navigateTo('graphs')
              }}
            >
              <CyberIcon name="cxp-coin" size={16} />
              <span>{profile.user.cxp.toLocaleString()} CXP</span>
            </button>
            {platformMode === 'web' && (
              <button
                type="button"
                className="hud-chip hud-profile-pill-btn hud-mobile-logout-btn btn-with-icon"
                onClick={handleWebLogout}
                aria-label="Sign out of symm.city web session"
                title="Sign out of web session"
              >
                <CyberIcon name="lock" size={14} />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}

      {/* 1. LIVE DUEL VIEW */}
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
            boardSkins={boot.board_skins}
            deckColors={boot.deck_colors}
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
                showToast('Open Duel Invite posted to @symmcity!')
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
              const wasStory = currentMatch.mode === 'story'
              setCurrentMatch(null)
              if (wasStory) {
                setTriadTab('story')
              }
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
          {/* Global Active Match Resume Banner */}
          {currentMatch && currentMatch.status !== 'completed' && (
            <button
              type="button"
              className="resume-duel-banner btn-with-icon"
              onClick={() => {
                triggerHaptic('medium')
                navigateTo('triad')
                setTriadTab('arena')
              }}
            >
              <CyberIcon name="crossed-swords" size={17} />
              <span>
                Symm Triad Match #{currentMatch.id} is{' '}
                {currentMatch.status.toUpperCase()} — Tap to return to Best-of-3 duel!
              </span>
            </button>
          )}

          {/* ================= ROOT HOME MENU ================= */}
          {appView === 'home' && (
            <div className="hub-home-grid cyber-view-enter">
              {/* Top Community Discovery Banner (links to t.me/symmcity & mentions symm.city) */}
              <CommunityDiscoveryBanner />

              {/* Hero Welcome Card */}
              <section className="cyber-hero-card home-cyber-hero">
                <img
                  src="/assets/bg-cyber-city.webp"
                  alt=""
                  width={960}
                  height={540}
                  decoding="async"
                  className="cyber-hero-img"
                />
                <div className="cyber-hero-overlay">
                  <div className="cyber-hero-top-row">
                    <span className="quiz-status-pill live">
                      <CyberIcon name="sparkle" size={13} />
                      <span>SYMM.CITY NEXUS</span>
                    </span>
                    <button
                      type="button"
                      className="ghost-btn btn-with-icon tiny-btn"
                      onClick={() => {
                        triggerHaptic('select')
                        setShowThemeStudio(true)
                      }}
                    >
                      <CyberIcon name="themes" size={15} />
                      <span>{activeThemeDef.name}</span>
                    </button>
                  </div>
                  <div className="cyber-hero-title-row">
                    <CyberIcon
                      name="city-crest"
                      size={46}
                      className="cyber-hero-emblem"
                    />
                    <div>
                      <div className="cyber-kicker">
                        CITIZEN COMMAND DECK • 12 NEON COLORWAYS
                      </div>
                      <h1 className="cyber-hero-title">symm.city Hub</h1>
                      <p className="cyber-hero-sub">
                        Games, Live Quiz Show, Vault Heists, Curio Boutique &amp;
                        Economy Telemetry
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* Card 1: GAMES */}
              <article className="hub-section-card hub-card-games cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="games" size={38} />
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
                          Games Arcade
                        </button>
                      </h2>
                      {boot.open_matches.length > 0 ? (
                        <span className="open-duels-live-pill icon-inline-row">
                          <CyberIcon name="crossed-swords" size={13} />
                          <span>{boot.open_matches.length} Open!</span>
                        </span>
                      ) : (
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                    <p className="hub-card-tagline">
                      Symm Triad (256 Cards + Story), Wagered Slots, Clicker &amp; Quiz
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Battle in Best-of-3 <strong>Symm Triad</strong> PvP &amp; 6-Chapter
                  Story Mode, wager CXP on <strong>Symm Slots</strong>, or smash the{' '}
                  <strong>CXP Clicker</strong> Big Dumb Button.
                </p>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="triad" size={14} />
                    <span>
                      Triad ({uniqueCollectibleCount}/{totalCollectibleCount})
                    </span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="book" size={14} />
                    <span>Story ({totalStoryCleared}/24)</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="slots" size={14} />
                    <span>
                      Slots (
                      {slotsPreview
                        ? `${slotsPreview.state.spins} Spins`
                        : 'Wagered Spins'}
                      )
                    </span>
                  </span>
                </div>
              </article>

              {/* Card 2: QUIZ SHOW (DUAL CHAT + MINI APP STAGE) */}
              <article className="hub-section-card hub-card-quiz cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="quiz" size={38} />
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            setQuizOrigin('home')
                            navigateTo('quiz')
                          }}
                        >
                          Quiz Show
                        </button>
                      </h2>
                      {quizPreview?.active_question ? (
                        <span className="open-duels-live-pill icon-inline-row">
                          <CyberIcon name="broadcast" size={13} />
                          <span>
                            LIVE •{' '}
                            {quizPreview.active_question.prize_cxp.toLocaleString()}{' '}
                            CXP
                          </span>
                        </span>
                      ) : (
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                    <p className="hub-card-tagline">
                      Live Group + Mini App Trivia • 24h Timer • Queue Manager
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Host CXP bounty questions or buzz in with guesses from both{' '}
                  <strong>@symmcity</strong> chat (<code>/quiz</code>) and here! Track
                  your exact <strong>queue position</strong>, cancel queued entries,
                  and see revealed answers.
                </p>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="mic" size={14} />
                    <span>
                      {quizPreview?.active_question ? '1 Active Stage' : 'Stage Open'}
                    </span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="queue" size={14} />
                    <span>{quizPreview?.total_queued ?? 0} in Queue</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="clock" size={14} />
                    <span>24h Expiration</span>
                  </span>
                </div>
              </article>

              {/* Card 2B: AI MEMORY LIBRARY (EXPLORE WHAT THE CHATBOT KNOWS) */}
              <article className="hub-section-card hub-card-memories cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="memories" size={38} />
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            setMemoriesTab('archive')
                            navigateTo('memories')
                          }}
                        >
                          AI Memory Library
                        </button>
                      </h2>
                      <span className="open-duels-live-pill icon-inline-row">
                        <CyberIcon name="bot" size={13} />
                        <span>
                          {memoryStatsPreview
                            ? `${memoryStatsPreview.total_memories} Entries`
                            : 'Neural DB'}
                        </span>
                      </span>
                    </div>
                    <p className="hub-card-tagline">
                      Explore &amp; Search Everything @symmcitybot Knows
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Read through the AI chatbot&apos;s long-term brain: inside
                  jokes, Bluesky chronicles, software builds, hot takes, and
                  living Citizen Dossiers across 7 searchable shelves!
                </p>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="memories" size={14} />
                    <span>7 Lore Shelves</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="dossiers" size={14} />
                    <span>
                      {memoryStatsPreview?.total_dossiers ?? 14} Citizen Dossiers
                    </span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="search" size={14} />
                    <span>Instant Search</span>
                  </span>
                </div>
              </article>

              {/* Card 3: STEALING & VAULT DEFENSES (MAIN PAGE MENU) */}
              <article className="hub-section-card hub-card-steal cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="steal" size={38} />
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            setStealTab('heist')
                            navigateTo('steal')
                          }}
                        >
                          Stealing &amp; Traps
                        </button>
                      </h2>
                      <span className="hub-chevron" aria-hidden="true">
                        →
                      </span>
                    </div>
                    <p className="hub-card-tagline">
                      Heist Upgrades, Shields, 50% Dampeners &amp; Reversal Traps
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Upgrade your max heist up to <strong>200 CXP</strong>, raise your
                  floor to <strong>50 CXP</strong>, cut cooldowns to{' '}
                  <strong>30m</strong>, arm <strong>Uno-Reverse Traps</strong>, or
                  run <strong>50-CXP Targeted Steals</strong>!
                </p>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="cxp-coin" size={14} />
                    <span>
                      {stealPreview?.state.min_steal ?? 25}–
                      {stealPreview?.state.max_steal ?? 100} CXP
                    </span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="reversal-trap" size={14} />
                    <span>{stealPreview?.state.traps ?? 0} Traps</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="aegis-shield" size={14} />
                    <span>{stealPreview?.state.single_shields ?? 0} Shields</span>
                  </span>
                </div>
              </article>

              {/* Card 4: CURIO GIFT SHOP */}
              <article className="hub-section-card hub-card-shop cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="shop" size={38} />
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            setShopTab('shop')
                            navigateTo('shop')
                          }}
                        >
                          Curio Gift Shop
                        </button>
                      </h2>
                      <span className="hub-chevron" aria-hidden="true">
                        →
                      </span>
                    </div>
                    <p className="hub-card-tagline">
                      64 Collectibles × 8 Neon Color Variants • Member Gifting
                    </p>
                  </div>
                </header>

                <p className="hub-card-desc">
                  Browse 64 curios from 75 CXP pocket charms to 250K CXP mythic
                  singularities, customize their colorway, and gift them to{' '}
                  <strong>@symmcity</strong> friends!
                </p>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="diamond" size={14} />
                    <span>64 Objects</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="palette" size={14} />
                    <span>8 Colorways</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="heart" size={14} />
                    <span>Live Chat Announcements</span>
                  </span>
                </div>
              </article>

              {/* Card 5: ACHIEVEMENTS & CITIZEN PROFILES (2-UP COMPACT HUB ROW) */}
              <div className="hub-two-col-row">
                <article className="hub-section-card hub-mini-card cyber-bracket-card">
                  <header className="hub-card-header">
                    <span className="hub-card-orb" aria-hidden="true">
                      <CyberIcon name="achievements" size={34} />
                    </span>
                    <div className="hub-card-heading-wrap">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            navigateTo('achievements')
                          }}
                        >
                          Achievements
                        </button>
                      </h2>
                      <p className="hub-card-tagline">
                        109 Badges Across 10 Categories
                      </p>
                    </div>
                  </header>
                </article>

                <article className="hub-section-card hub-mini-card cyber-bracket-card">
                  <header className="hub-card-header">
                    <span className="hub-card-orb" aria-hidden="true">
                      <CyberIcon name="profile" size={34} />
                    </span>
                    <div className="hub-card-heading-wrap">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => openUserProfile(myUserId)}
                        >
                          Profiles
                        </button>
                      </h2>
                      <p className="hub-card-tagline">
                        Stats, Curio Cabinets &amp; Activity
                      </p>
                    </div>
                  </header>
                </article>
              </div>

              {/* Card 6: APP THEME STUDIO (12 PURCHASABLE COLORWAYS) */}
              <article className="hub-section-card hub-card-themes cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="themes" size={38} />
                  </span>
                  <div className="hub-card-heading-wrap">
                    <div className="row-between">
                      <h2 className="hub-card-title">
                        <button
                          type="button"
                          className="hub-stretched-btn"
                          onClick={() => {
                            triggerHaptic('medium')
                            setShowThemeStudio(true)
                          }}
                        >
                          App Theme Studio
                        </button>
                      </h2>
                      <span className="open-duels-live-pill icon-inline-row">
                        <CyberIcon name="palette" size={13} />
                        <span>
                          {unlockedThemes.length}/{appThemes.length} Unlocked
                        </span>
                      </span>
                    </div>
                    <p className="hub-card-tagline">
                      12 Purchasable Cyberpunk Colorways • Live Preview • Active:{' '}
                      {activeThemeDef.name}
                    </p>
                  </div>
                </header>
              </article>

              {/* Card 7: LEADERBOARDS (WITH ALL-GAMES SUB-TAB) */}
              <article className="hub-section-card hub-card-leaderboards cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="leaderboards" size={38} />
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
                        <span className="open-duels-live-pill icon-inline-row">
                          <CyberIcon name="trophy" size={13} />
                          <span>Contest Live</span>
                        </span>
                      ) : (
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      )}
                    </div>
                    <p className="hub-card-tagline">
                      Overall Standings, All-Games Sub-Tab &amp; Top Movers
                    </p>
                  </div>
                </header>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="rank-1" size={14} />
                    <span>CXP Podium</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="games" size={14} />
                    <span>All 6 Game Boards</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="bolt" size={14} />
                    <span>Movers</span>
                  </span>
                </div>
              </article>

              {/* Card 8: CXP GRAPHS */}
              <article className="hub-section-card hub-card-graphs cyber-bracket-card">
                <header className="hub-card-header">
                  <span className="hub-card-orb" aria-hidden="true">
                    <CyberIcon name="graphs" size={38} />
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
                      Multi-Member Trajectories &amp; 12-Source Economy Explorer
                    </p>
                  </div>
                </header>

                <div className="hub-card-chips">
                  <span className="icon-inline-row">
                    <CyberIcon name="cxp-coin" size={14} />
                    <span>{formatCompactCxp(profile.user.cxp)} CXP</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="chart-up" size={14} />
                    <span>1–6 User Race</span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="diamond" size={14} />
                    <span>12 Sources</span>
                  </span>
                </div>
              </article>
            </div>
          )}

          {/* ================= GAMES MENU ================= */}
          {appView === 'games' && (
            <div className="tab-panel-inner cyber-view-enter">
              <section className="cyber-hero-card">
                <img
                  src="/assets/banner-arcade.webp"
                  alt=""
                  width={960}
                  height={540}
                  decoding="async"
                  className="cyber-hero-img"
                />
                <div className="cyber-hero-overlay">
                  <div className="cyber-hero-title-row">
                    <CyberIcon
                      name="games"
                      size={44}
                      className="cyber-hero-emblem"
                    />
                    <div>
                      <div className="cyber-kicker">SYMM.CITY NEON ARCADE</div>
                      <h2 className="cyber-hero-title">Select a Game</h2>
                      <p className="cyber-hero-sub">
                        Compete with <strong>@symmcity</strong>, win boosted CXP
                        rewards, unlock achievements, and expand your collection.
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              <section className="panel-card hero-duel-card cyber-bracket-card games-arcade-grid">
                {/* Flagship Game Card: Symm Triad */}
                <article className="game-launcher-card">
                  <div className="game-launcher-top">
                    {leadOwnedCard && (
                      <div className="game-launcher-thumb">
                        <TriadCardView
                          card={leadOwnedCard}
                          deckColor={equippedMyDeckColor}
                        />
                      </div>
                    )}
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="triad" size={22} />
                          <span>Symm Triad</span>
                        </h3>
                        {boot.open_matches.length > 0 && (
                          <span className="open-duels-live-pill icon-inline-row">
                            <CyberIcon name="crossed-swords" size={13} />
                            <span>{boot.open_matches.length} Open!</span>
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        Best-of-3 tactical 3×3 card duels with 256 cards, 12 rule
                        modifiers, board &amp; deck cosmetics, and a 6-Chapter Story
                        Campaign that awards bonus cards!
                      </p>
                      <div className="game-launcher-stats">
                        <span className="icon-inline-row">
                          <CyberIcon name="binder" size={14} />
                          <span>
                            {uniqueCollectibleCount}/{totalCollectibleCount} Cards
                          </span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="book" size={14} />
                          <span>{totalStoryCleared}/24 Story</span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="crossed-swords" size={14} />
                          <span>
                            {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide btn-with-icon"
                    onClick={() => {
                      triggerHaptic('medium')
                      setTriadTab('arena')
                      navigateTo('triad')
                    }}
                  >
                    <CyberIcon name="crossed-swords" size={16} />
                    <span>Play Symm Triad</span>
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('story')
                        navigateTo('triad')
                      }}
                    >
                      <CyberIcon name="book" size={14} />
                      <span>Story Mode</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('deck')
                        navigateTo('triad')
                      }}
                    >
                      <CyberIcon name="binder" size={14} />
                      <span>256 Binder</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setTriadTab('shop')
                        navigateTo('triad')
                      }}
                    >
                      <CyberIcon name="palette" size={14} />
                      <span>Packs &amp; Style</span>
                    </button>
                  </div>
                </article>

                {/* Second Game Card: Quiz Show */}
                <article className="game-launcher-card">
                  <div className="game-launcher-top">
                    <div
                      className="clicker-launcher-dome-wrap"
                      aria-hidden="true"
                    >
                      <CyberIcon name="quiz" size={56} />
                    </div>
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="quiz" size={22} />
                          <span>Quiz Show</span>
                        </h3>
                        {quizPreview?.active_question && (
                          <span className="open-duels-live-pill icon-inline-row">
                            <CyberIcon name="broadcast" size={13} />
                            <span>
                              {quizPreview.active_question.prize_cxp.toLocaleString()}{' '}
                              CXP Live!
                            </span>
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        Dual-channel CXP Quiz Show synced between{' '}
                        <strong>@symmcity</strong> chat and the Mini App! Host bounty
                        questions, buzz in with answers, inspect your queue slot, or
                        cancel queued questions anytime.
                      </p>
                      <div className="game-launcher-stats">
                        <span className="icon-inline-row">
                          <CyberIcon name="mic" size={14} />
                          <span>
                            {quizPreview?.active_question
                              ? `${quizPreview.active_question.guess_cost} CXP/guess`
                              : 'Stage Ready'}
                          </span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="queue" size={14} />
                          <span>{quizPreview?.total_queued ?? 0} Queued</span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="clock" size={14} />
                          <span>24h Auto-Reveal</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide btn-with-icon"
                    onClick={() => {
                      triggerHaptic('medium')
                      setQuizOrigin('games')
                      navigateTo('quiz')
                    }}
                  >
                    <CyberIcon name="quiz" size={17} />
                    <span>Enter Quiz Show Stage</span>
                  </button>
                </article>

                {/* Third Game Card: Symm Slots */}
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
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="slots" size={22} />
                          <span>Symm Slots</span>
                        </h3>
                        {slotsPreview && slotsPreview.state.spins > 0 && (
                          <span className="open-duels-live-pill icon-inline-row">
                            <CyberIcon name="ticket" size={13} />
                            <span>
                              {slotsPreview.state.spins}/
                              {slotsPreview.state.bank_capacity} Spins!
                            </span>
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        High-stakes wagered neon reels! Pick your CXP bet per spin
                        (10–10K+ CXP), rip 1×–25× Multi-Spins, crack 3-Hammer Piggy
                        Vault Raids, and broadcast jackpots to chat!
                      </p>
                      <div className="game-launcher-stats">
                        <span className="icon-inline-row">
                          <CyberIcon name="bolt" size={14} />
                          <span>
                            +{slotsPreview?.state.regen_batch ?? 5}/
                            {slotsPreview?.state.regen_interval_min ?? 20}m
                          </span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="cxp-coin" size={14} />
                          <span>
                            Bet {slotsPreview?.state.last_bet_cxp ?? 100} CXP/spin
                          </span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="trophy" size={14} />
                          <span>
                            +
                            {(
                              slotsPreview?.state.total_won_cxp ?? 0
                            ).toLocaleString()}{' '}
                            Won
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide btn-with-icon"
                    onClick={() => {
                      triggerHaptic('medium')
                      setSlotsTab('play')
                      navigateTo('slots')
                    }}
                  >
                    <CyberIcon name="slots" size={17} />
                    <span>Spin Symm Slots</span>
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('upgrades')
                        navigateTo('slots')
                      }}
                    >
                      <CyberIcon name="bolt" size={14} />
                      <span>Upgrades</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('shop')
                        navigateTo('slots')
                      }}
                    >
                      <CyberIcon name="ticket" size={14} />
                      <span>Spin Shop</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        setSlotsTab('ranks')
                        navigateTo('slots')
                      }}
                    >
                      <CyberIcon name="trophy" size={14} />
                      <span>High Rollers</span>
                    </button>
                  </div>
                </article>

                {/* Fourth Game Card: CXP Clicker */}
                <article className="game-launcher-card clicker-launcher-card">
                  <div className="game-launcher-top">
                    {(() => {
                      const cwList = clickerPreview?.catalog.colorways ?? []
                      const eqKey = clickerPreview?.state.equipped_colorway
                      const cw = cwList.find((c) => c.key === eqKey)
                      return (
                        <div
                          className="clicker-launcher-dome-wrap"
                          aria-hidden="true"
                        >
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
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="clicker" size={22} />
                          <span>CXP Clicker</span>
                        </h3>
                        {clickerPreview &&
                          clickerPreview.state.bank_stored > 0 && (
                            <span className="open-duels-live-pill icon-inline-row">
                              <CyberIcon name="bank" size={13} />
                              <span>+{clickerPreview.state.bank_stored} Ready!</span>
                            </span>
                          )}
                      </div>
                      <p className="game-launcher-desc">
                        Smash a big dumb button for CXP with outrageous cyber
                        particles &amp; fanfare! Upgrade tap power, collect your
                        Auto-Click Piggy Bank, and unlock 10 button colorways.
                      </p>
                      <div className="game-launcher-stats">
                        <span className="icon-inline-row">
                          <CyberIcon name="bolt" size={14} />
                          <span>+{clickerPreview?.state.tap_power ?? 1} CXP/tap</span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="bot" size={14} />
                          <span>
                            +{clickerPreview?.state.auto_per_min ?? 0}/min Bank
                          </span>
                        </span>
                        <span className="icon-inline-row">
                          <CyberIcon name="crosshair" size={14} />
                          <span>
                            {(
                              clickerPreview?.state.total_taps ?? 0
                            ).toLocaleString()}{' '}
                            Taps
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide btn-with-icon"
                    onClick={() => {
                      triggerHaptic('medium')
                      setClickerTab('play')
                      navigateTo('clicker')
                    }}
                  >
                    <CyberIcon name="clicker" size={17} />
                    <span>Smash the Big Dumb Button</span>
                  </button>
                </article>
              </section>
            </div>
          )}

          {/* ================= SUB-APP: QUIZ SHOW ================= */}
          {appView === 'quiz' && (
            <QuizShowView
              onBack={navigateBack}
              onCxpSync={handleLiveCxpChange}
              onOpenProfile={openUserProfile}
            />
          )}

          {/* ================= SUB-APP: AI MEMORY LIBRARY ================= */}
          {appView === 'memories' && (
            <MemoryLibraryView
              activeTab={memoriesTab}
              onChangeTab={setMemoriesTab}
              onOpenProfile={openUserProfile}
            />
          )}

          {/* ================= SUB-APP: SYMM TRIAD ================= */}
          {isInTriad && (
            <>
              {/* TRIAD TAB 1: ARENA */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-arena"
                hidden={triadTab !== 'arena'}
              >
                <div className="tab-panel-inner triad-arena-desktop-grid">
                  <section className="panel-card hero-duel-card">
                    <div className="hero-top-row">
                      <div>
                        <span className="pill-badge">
                          Best-of-3 PvP Arena • Choose Rule &amp; 5 Cards
                        </span>
                        <h2 className="section-heading">Challenge @symmcity</h2>
                      </div>
                      <div className="record-mini">
                        {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                        {profile.stats.pvp_draws
                          ? `-${profile.stats.pvp_draws}D`
                          : ''}
                      </div>
                    </div>
                    <p className="muted-copy">
                      Pick your <strong>5 match cards</strong> and{' '}
                      <strong>Rule Modifier</strong>! Best-of-3 winner steals{' '}
                      <strong>1 card for keeps</strong> and earns{' '}
                      <strong>+2,650 to +5,400 CXP</strong>{' '}
                      <em>(+950 CXP runner-up reward)</em>!
                    </p>

                    <div className="cta-stack">
                      <button
                        type="button"
                        className="btn-primary btn-wide btn-with-icon"
                        disabled={busyAction}
                        onClick={() =>
                          openMatchSetupModal({
                            kind: 'create',
                            mode: 'pvp',
                            postToGroup: true,
                          })
                        }
                      >
                        <CyberIcon name="broadcast" size={16} />
                        <span>Pick 5 Cards &amp; Post Open Invite to Chat</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-wide btn-with-icon"
                        disabled={busyAction}
                        onClick={() =>
                          openMatchSetupModal({
                            kind: 'create',
                            mode: 'pvp',
                            postToGroup: false,
                          })
                        }
                      >
                        <CyberIcon name="crossed-swords" size={16} />
                        <span>Create In-App Lobby Invite</span>
                      </button>
                    </div>
                  </section>

                  {/* Open Community Challenges */}
                  <section className="panel-card">
                    <div className="row-between">
                      <h3 className="sub-heading icon-inline-row">
                        <CyberIcon name="crossed-swords" size={17} />
                        <span>
                          Open Best-of-3 Invites ({boot.open_matches.length})
                        </span>
                      </h3>
                      <button
                        type="button"
                        className="btn-text btn-with-icon"
                        onClick={() => void refreshBootstrap()}
                      >
                        <CyberIcon name="refresh" size={14} />
                        <span>Refresh</span>
                      </button>
                    </div>

                    {boot.open_matches.length === 0 ? (
                      <p className="empty-hint">
                        No open invites waiting right now — tap{' '}
                        <strong>Pick 5 Cards &amp; Post Open Invite</strong> above
                        to rally the chat!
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
                                  <span className="muted-tag">#{m.id} • Bo3</span>
                                </div>
                                <div className="invite-anom icon-inline-row">
                                  <CyberIcon name="vortex" size={13} />
                                  <span>
                                    {anom?.name ?? m.anomaly} ({anom?.short})
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn-primary btn-compact btn-with-icon"
                                disabled={busyAction}
                                onClick={() =>
                                  isMine
                                    ? setCurrentMatch(m)
                                    : openMatchSetupModal({
                                        kind: 'join',
                                        matchId: m.id,
                                        challengerName: m.challenger_name,
                                        anomaly: m.anomaly,
                                      })
                                }
                              >
                                {!isMine && (
                                  <CyberIcon name="crossed-swords" size={14} />
                                )}
                                <span>
                                  {isMine ? 'Open' : 'Pick 5 & Accept'}
                                </span>
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>

                  {/* Story Campaign Quick Banner */}
                  <section className="panel-card">
                    <div className="row-between">
                      <div>
                        <span className="pill-badge gold-pill-inline">
                          6 Chapters • 24 Preset Battles • Bonus Card Drops
                        </span>
                        <h3 className="sub-heading icon-inline-row">
                          <CyberIcon name="book" size={17} />
                          <span>
                            Single-Player Story Campaign ({totalStoryCleared}/24)
                          </span>
                        </h3>
                      </div>
                    </div>
                    <p className="muted-copy">
                      Conquer sequential chapter battles with preset rule modifiers
                      and boss decks to earn big CXP and exclusive bonus cards!
                    </p>
                    <button
                      type="button"
                      className="btn-primary btn-wide btn-with-icon"
                      onClick={() => {
                        triggerHaptic('medium')
                        setTriadTab('story')
                      }}
                    >
                      <CyberIcon name="book" size={16} />
                      <span>Enter Story Campaign</span>
                    </button>
                  </section>

                  {/* Solo Practice vs. City Bot */}
                  <section className="panel-card">
                    <span className="pill-badge">
                      Best of 3 • Zero Card Risk • Boosted Practice CXP
                    </span>
                    <h3 className="sub-heading icon-inline-row">
                      <CyberIcon name="bot" size={17} />
                      <span>Solo Practice vs. City Bot</span>
                    </h3>
                    <p className="muted-copy">
                      Test any 5 cards and any of the 12 rule modifiers against
                      City Bot:
                    </p>
                    <div className="practice-tier-grid">
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          openMatchSetupModal({
                            kind: 'create',
                            mode: 'practice',
                            npcDifficulty: 'casual',
                          })
                        }
                      >
                        <strong>Cadet Bot</strong>
                        <span>★1–★2 Deck</span>
                        <span className="prac-reward">+360 / +125 CXP</span>
                      </button>
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          openMatchSetupModal({
                            kind: 'create',
                            mode: 'practice',
                            npcDifficulty: 'tactician',
                          })
                        }
                      >
                        <strong>Tactician Bot</strong>
                        <span>★2–★4 Deck</span>
                        <span className="prac-reward">+560 / +190 CXP</span>
                      </button>
                      <button
                        type="button"
                        className="practice-card-btn"
                        disabled={busyAction}
                        onClick={() =>
                          openMatchSetupModal({
                            kind: 'create',
                            mode: 'practice',
                            npcDifficulty: 'architect',
                          })
                        }
                      >
                        <strong>Architect Bot</strong>
                        <span>★3–★5 Minimax</span>
                        <span className="prac-reward">+860 / +275 CXP</span>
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
                      <span className="icon-inline-row">
                        <CyberIcon name="book" size={16} />
                        <span>How Best-of-3 Symm Triad &amp; 12 Rules Work</span>
                      </span>
                      <span>{showRules ? '▲' : '▼'}</span>
                    </button>
                    {showRules && (
                      <ul className="rules-list">
                        <li>
                          <strong>Best of 3 Series:</strong> First duelist to win{' '}
                          <strong>2 rounds</strong> wins the match! Your 5 selected
                          cards refresh each round, and starting turn alternates. A
                          tied series after Round 3 triggers a{' '}
                          <strong>Round 4 Sudden Symmetry Decider</strong>!
                        </li>
                        <li>
                          <strong>Per-Match 5-Card Draft:</strong> Every match
                          prompts you to hand-pick the exact 5 cards you want to
                          bring for that opponent &amp; rule modifier.
                        </li>
                        <li>
                          <strong>✦ Symmetry Flip &amp; Plus Harmony:</strong>{' '}
                          Matching equal edge ranks on 2+ sides (or equal edge sums
                          under <em>Plus Harmony</em>) flips matching rival cards
                          and chains a <strong>Ripple Combo</strong>!
                        </li>
                        <li>
                          <strong>12 Rule Modifiers:</strong> Choose from Pure
                          Board, Nexus Overcharge, Mirror Inversion, Crystalline
                          Lock, Reverse Hierarchy, Fallen Ace, Plus Harmony, Corner
                          Bastions, Theme Ascension, Fog of War, Cardinal Seal, or
                          Chaos Anomaly Shift!
                        </li>
                      </ul>
                    )}
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 2: 6-CHAPTER STORY CAMPAIGN */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-story"
                hidden={triadTab !== 'story'}
              >
                <div className="tab-panel-inner">
                  <section className="cyber-hero-card">
                    <img
                      src="/assets/banner-triad-story.webp"
                      alt=""
                      width={960}
                      height={540}
                      decoding="async"
                      className="cyber-hero-img"
                    />
                    <div className="cyber-hero-overlay">
                      <div className="cyber-hero-title-row">
                        <CyberIcon
                          name="triad"
                          size={44}
                          className="cyber-hero-emblem"
                        />
                        <div>
                          <div className="cyber-kicker">
                            SEQUENTIAL PROGRESSION • {totalStoryCleared}/24 CLEARED
                          </div>
                          <h2 className="cyber-hero-title">
                            Symm Triad Story Campaign
                          </h2>
                          <p className="cyber-hero-sub">
                            6 Chapters of preset rule modifiers, boss decks, Play
                            Bonus cards, and Chapter Clear Foil cards!
                          </p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="panel-card">
                    <p className="muted-copy">
                      Complete each battle in order to unlock the next! Playing a
                      chapter awards <strong>instant Play Bonus Cards</strong>, and
                      clearing all 4 stages grants massive CXP +{' '}
                      <strong>Chapter Clear Foil Cards</strong>!
                    </p>

                    {/* Chapter Selector Strip */}
                    <div
                      className="filter-scroll-row"
                      role="tablist"
                      aria-label="Story chapters"
                    >
                      {storyChapters.map((ch) => (
                        <button
                          key={ch.chapter_num}
                          type="button"
                          role="tab"
                          aria-selected={
                            activeStoryChapter?.chapter_num === ch.chapter_num
                          }
                          className={`mini-filter-btn btn-with-icon ${
                            activeStoryChapter?.chapter_num === ch.chapter_num
                              ? 'active'
                              : ''
                          }`}
                          onClick={() => {
                            triggerHaptic('select')
                            setSelectedChapterNum(ch.chapter_num)
                          }}
                        >
                          {ch.completed ? (
                            <CyberIcon name="check" size={14} />
                          ) : ch.unlocked ? (
                            <CyberTokenIcon
                              token={ch.badge}
                              fallback="book"
                              size={14}
                            />
                          ) : (
                            <CyberIcon name="lock" size={14} />
                          )}
                          <span>
                            Ch.{ch.chapter_num} ({ch.cleared_count}/
                            {ch.total_stages})
                          </span>
                        </button>
                      ))}
                    </div>

                    {activeStoryChapter && (
                      <div className="story-chapter-detail">
                        <div className="story-chapter-banner">
                          <div className="row-between">
                            <div>
                              <span className="pill-badge">
                                Chapter {activeStoryChapter.chapter_num} •{' '}
                                {activeStoryChapter.subtitle}
                              </span>
                              <h3 className="sub-heading icon-inline-row">
                                <CyberTokenIcon
                                  token={activeStoryChapter.badge}
                                  fallback="book"
                                  size={18}
                                />
                                <span>{activeStoryChapter.title}</span>
                              </h3>
                            </div>
                            {activeStoryChapter.completed && (
                              <span className="open-duels-live-pill icon-inline-row">
                                <CyberIcon name="trophy" size={13} />
                                <span>CLEARED</span>
                              </span>
                            )}
                          </div>
                          <p className="tiny-hint">
                            {activeStoryChapter.description}
                          </p>

                          <div className="story-chapter-rewards-box">
                            <div>
                              <strong className="icon-inline-row">
                                <CyberIcon name="gift" size={14} />
                                <span>Play Chapter Bonus:</span>
                              </strong>{' '}
                              {activeStoryChapter.play_bonus_cards
                                .filter(Boolean)
                                .map(
                                  (c) =>
                                    `${c!.name} (★${c!.rarity}${
                                      c!.is_foil ? ' FOIL' : ''
                                    })`,
                                )
                                .join(' + ')}{' '}
                              <span
                                className={
                                  activeStoryChapter.play_bonus_claimed
                                    ? 'pos-txt'
                                    : 'muted-tag'
                                }
                              >
                                {activeStoryChapter.play_bonus_claimed
                                  ? '✓ Claimed'
                                  : '(Granted on 1st battle!)'}
                              </span>
                            </div>
                            <div>
                              <strong className="icon-inline-row">
                                <CyberIcon name="crown" size={14} />
                                <span>Chapter Clear Bonus:</span>
                              </strong>{' '}
                              +
                              {activeStoryChapter.clear_bonus_cxp.toLocaleString()}{' '}
                              CXP +{' '}
                              {activeStoryChapter.clear_bonus_cards
                                .filter(Boolean)
                                .map(
                                  (c) =>
                                    `${c!.name} (★${c!.rarity}${
                                      c!.is_foil ? ' FOIL' : ''
                                    })`,
                                )
                                .join(' + ')}{' '}
                              <span
                                className={
                                  activeStoryChapter.clear_bonus_claimed
                                    ? 'pos-txt'
                                    : 'muted-tag'
                                }
                              >
                                {activeStoryChapter.clear_bonus_claimed
                                  ? '✓ Claimed'
                                  : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="story-stages-list">
                          {activeStoryChapter.stages.map((st) => {
                            const stAnom = boot.anomalies[st.anomaly]
                            return (
                              <article
                                key={st.stage_key}
                                className={`story-stage-card ${
                                  st.cleared
                                    ? 'is-cleared'
                                    : st.unlocked
                                      ? 'is-unlocked'
                                      : 'is-locked'
                                } ${st.is_boss ? 'is-boss-stage' : ''}`}
                              >
                                <div className="row-between">
                                  <div className="story-stage-head">
                                    <span
                                      className="story-avatar-orb"
                                      aria-hidden="true"
                                    >
                                      {st.unlocked ? (
                                        <CyberTokenIcon
                                          token={st.avatar}
                                          fallback="bot"
                                          size={22}
                                        />
                                      ) : (
                                        <CyberIcon name="lock" size={19} />
                                      )}
                                    </span>
                                    <div>
                                      <div className="story-stage-title-row">
                                        <strong>
                                          {st.chapter_num}-{st.stage_num}:{' '}
                                          {st.title}
                                        </strong>
                                        {st.is_boss && (
                                          <span className="popular-ribbon">
                                            BOSS
                                          </span>
                                        )}
                                        {st.cleared && (
                                          <span className="pos-txt">
                                            ✓ {st.wins}W
                                          </span>
                                        )}
                                      </div>
                                      <div className="tiny-hint icon-inline-row">
                                        <span>
                                          vs. <strong>{st.opponent_name}</strong> •
                                        </span>
                                        <CyberIcon name="vortex" size={13} />
                                        <span>
                                          {stAnom?.name ?? st.anomaly} (
                                          {stAnom?.short})
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                <p className="story-intro-quote">“{st.intro}”</p>

                                <div className="row-between">
                                  <span className="tiny-hint">
                                    {st.cleared
                                      ? `Replay Win: +${st.replay_cxp.toLocaleString()} CXP`
                                      : `First Clear: +${st.first_clear_cxp.toLocaleString()} CXP`}
                                    {st.first_clear_card && !st.cleared
                                      ? ` + Card: ${st.first_clear_card.name}${
                                          st.first_clear_card.is_foil
                                            ? ' (FOIL)'
                                            : ''
                                        }`
                                      : ''}
                                  </span>

                                  <button
                                    type="button"
                                    className={`${
                                      st.unlocked
                                        ? 'btn-primary btn-compact'
                                        : 'btn-secondary btn-compact'
                                    } btn-with-icon`}
                                    disabled={!st.unlocked || busyAction}
                                    onClick={() =>
                                      openMatchSetupModal({
                                        kind: 'create',
                                        mode: 'story',
                                        storyStage: st,
                                      })
                                    }
                                  >
                                    <CyberIcon
                                      name={
                                        !st.unlocked
                                          ? 'lock'
                                          : 'crossed-swords'
                                      }
                                      size={14}
                                    />
                                    <span>
                                      {!st.unlocked
                                        ? 'Locked'
                                        : st.cleared
                                          ? 'Replay Bo3'
                                          : 'Pick 5 & Battle'}
                                    </span>
                                  </button>
                                </div>
                              </article>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 3: 256-CARD COLLECTION BINDER */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-deck"
                hidden={triadTab !== 'deck'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <div className="row-between">
                      <div>
                        <h3 className="sub-heading icon-inline-row">
                          <CyberIcon name="binder" size={18} />
                          <span>
                            Card Binder ({uniqueCollectibleCount}/
                            {totalCollectibleCount} Unique • {profile.cards.length}{' '}
                            Owned)
                          </span>
                        </h3>
                        <p className="tiny-hint">
                          Tap any owned card to inspect lore, scrap duplicates for
                          boosted CXP, or Symmetrize-Fuse 3 copies! (You choose
                          your 5 play cards fresh before every match.)
                        </p>
                      </div>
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
                          All {totalCollectibleCount}
                        </button>
                      </div>
                    </div>

                    {/* Season 1 / Season 2 Bluesky Filter */}
                    <div className="filter-scroll-row">
                      {(
                        [
                          ['ALL', `All ${totalCollectibleCount}`, 'cards'],
                          [1, 'S1 Origins (#1–128)', 'city-crest'],
                          [2, 'S2 Bluesky (#129–256)', 'sparkle'],
                        ] as const
                      ).map(([sKey, sLbl, sIcon]) => (
                        <button
                          key={String(sKey)}
                          type="button"
                          className={`mini-filter-btn btn-with-icon ${
                            seriesFilter === sKey ? 'active' : ''
                          }`}
                          onClick={() => setSeriesFilter(sKey)}
                        >
                          <CyberIcon name={sIcon} size={13} />
                          <span>{sLbl}</span>
                        </button>
                      ))}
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

                        return (
                          <div key={cat.card_key} className="binder-grid-cell">
                            <TriadCardView
                              card={{ ...cat, is_foil: hasFoil }}
                              countBadge={copies.length}
                              deckColor={equippedMyDeckColor}
                              onClick={() => {
                                triggerHaptic('light')
                                setInspectedOwned({ cat, instances: copies })
                              }}
                            />
                          </div>
                        )
                      })}
                    </div>
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 4: PACK SHOP + BOARD & DECK COSMETICS */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-shop"
                hidden={triadTab !== 'shop'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <span className="pill-badge">
                      256 Collectibles (Season 1 + Season 2 Bluesky)
                    </span>
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="packs" size={20} />
                      <span>CXP Card Pack Shop</span>
                    </h2>
                    <p className="muted-copy">
                      Expand your 256-card arsenal! Scrapping duplicates now pays
                      boosted CXP (up to <strong>7,800 CXP</strong> for ★5 Foil),
                      or fuse 3 copies into a Foil + Rarity Upgrade!
                    </p>

                    <div className="pack-shop-list">
                      {boot.packs.map((p) => {
                        const canAfford = profile.user.cxp >= p.cost_cxp
                        const packArt: CyberIconName =
                          p.pack_type === 'vault'
                            ? 'pack-vault'
                            : p.pack_type === 'bluesky'
                              ? 'pack-bluesky'
                              : p.pack_type === 'harmonic'
                                ? 'pack-harmonic'
                                : 'pack-street'
                        return (
                          <div
                            key={p.pack_type}
                            className={`pack-tier-card pack-${p.pack_type}`}
                          >
                            <div className="pack-visual-icon">
                              <CyberIcon name={packArt} size={58} />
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
                                  ★5 Pity Counter: {profile.stats.vault_pity}/
                                  {p.pity_threshold ?? 10} Vaults
                                </div>
                              )}
                              <button
                                type="button"
                                className="btn-primary btn-wide"
                                disabled={busyAction || !canAfford}
                                onClick={() =>
                                  void handleBuyPack(p.pack_type, p.name)
                                }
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

                  {/* COSMETIC BOARD SKINS */}
                  <section className="panel-card">
                    <span className="pill-badge">3×3 Arena Surface Customization</span>
                    <h3 className="sub-heading icon-inline-row">
                      <CyberIcon name="palette" size={18} />
                      <span>Cosmetic Board Skins</span>
                    </h3>
                    <div className="cosmetic-grid">
                      {(boot.board_skins ?? []).map((bs) => {
                        const unlockedList =
                          profile.stats.unlocked_board_skins ?? ['obsidian_nexus']
                        const owned =
                          bs.cost === 0 || unlockedList.includes(bs.key)
                        const equipped =
                          (profile.stats.equipped_board_skin ||
                            'obsidian_nexus') === bs.key
                        const canAfford = profile.user.cxp >= bs.cost

                        return (
                          <article
                            key={bs.key}
                            className={`cosmetic-item-card ${
                              equipped ? 'is-equipped' : ''
                            }`}
                          >
                            <div className="cosmetic-preview-row">
                              <span
                                className="mini-button-swatch"
                                style={{
                                  background: bs.board_bg,
                                  border: `2px solid ${bs.border_color}`,
                                  boxShadow: `0 0 12px ${bs.glow_color}`,
                                }}
                                aria-hidden="true"
                              />
                              <div className="cosmetic-meta">
                                <strong className="icon-inline-row">
                                  <CyberTokenIcon
                                    token={bs.badge}
                                    fallback="palette"
                                    size={15}
                                  />
                                  <span>{bs.name}</span>
                                </strong>
                                <span className="tiny-hint">{bs.tagline}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className={
                                equipped
                                  ? 'btn-secondary btn-compact'
                                  : 'btn-primary btn-compact'
                              }
                              disabled={
                                busyAction || equipped || (!owned && !canAfford)
                              }
                              onClick={() =>
                                void handleTriadCosmetic('board', bs.key)
                              }
                            >
                              {equipped
                                ? '✓ Equipped'
                                : owned
                                  ? 'Equip'
                                  : canAfford
                                    ? `Unlock (${bs.cost.toLocaleString()} CXP)`
                                    : `Need ${bs.cost.toLocaleString()} CXP`}
                            </button>
                          </article>
                        )
                      })}
                    </div>
                  </section>

                  {/* COSMETIC DECK & CARD COLORS */}
                  <section className="panel-card">
                    <span className="pill-badge">
                      Customizes Your Card Trim in Duels &amp; Binder
                    </span>
                    <h3 className="sub-heading icon-inline-row">
                      <CyberIcon name="sparkle" size={18} />
                      <span>Deck &amp; Card Colors</span>
                    </h3>
                    <div className="cosmetic-grid">
                      {(boot.deck_colors ?? []).map((dc) => {
                        const unlockedList =
                          profile.stats.unlocked_deck_colors ?? ['cyber_cyan']
                        const owned =
                          dc.cost === 0 || unlockedList.includes(dc.key)
                        const equipped =
                          (profile.stats.equipped_deck_color || 'cyber_cyan') ===
                          dc.key
                        const canAfford = profile.user.cxp >= dc.cost

                        return (
                          <article
                            key={dc.key}
                            className={`cosmetic-item-card ${
                              equipped ? 'is-equipped' : ''
                            }`}
                          >
                            <div className="cosmetic-preview-row">
                              <span
                                className="mini-button-swatch"
                                style={{
                                  background: dc.bg_tint,
                                  border: `2px solid ${dc.border}`,
                                  boxShadow: `0 0 12px ${dc.glow}`,
                                }}
                                aria-hidden="true"
                              />
                              <div className="cosmetic-meta">
                                <strong className="icon-inline-row">
                                  <CyberTokenIcon
                                    token={dc.badge}
                                    fallback="sparkle"
                                    size={15}
                                  />
                                  <span>{dc.name}</span>
                                </strong>
                                <span className="tiny-hint">{dc.tagline}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className={
                                equipped
                                  ? 'btn-secondary btn-compact'
                                  : 'btn-primary btn-compact'
                              }
                              disabled={
                                busyAction || equipped || (!owned && !canAfford)
                              }
                              onClick={() =>
                                void handleTriadCosmetic('deck', dc.key)
                              }
                            >
                              {equipped
                                ? '✓ Equipped'
                                : owned
                                  ? 'Equip'
                                  : canAfford
                                    ? `Unlock (${dc.cost.toLocaleString()} CXP)`
                                    : `Need ${dc.cost.toLocaleString()} CXP`}
                            </button>
                          </article>
                        )
                      })}
                    </div>
                  </section>
                </div>
              </div>

              {/* TRIAD TAB 5: DUELIST RANKINGS */}
              <div
                role="tabpanel"
                aria-labelledby="triad-tab-ranks"
                hidden={triadTab !== 'ranks'}
              >
                <div className="tab-panel-inner">
                  <section className="panel-card">
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="trophy" size={20} />
                      <span>Symm Triad Duelists</span>
                    </h2>
                    <p className="muted-copy">
                      Your Stats: <strong>{profile.stats.pvp_wins}W</strong> /{' '}
                      <strong>{profile.stats.pvp_losses}L</strong> •{' '}
                      <strong>{totalStoryCleared}/24</strong> Story •{' '}
                      <strong>{profile.stats.cards_stolen}</strong> Stolen •{' '}
                      <strong>
                        {uniqueCollectibleCount}/{totalCollectibleCount}
                      </strong>{' '}
                      Dex
                    </p>

                    <div className="leaderboard-list">
                      {boot.leaderboard.map((row, idx) => (
                        <div
                          key={row.user_id}
                          className={`lb-row ${
                            Number(row.user_id) === Number(myUserId)
                              ? 'lb-me'
                              : ''
                          }`}
                        >
                          <span className="lb-rank">
                            {idx === 0 ? (
                              <CyberIcon name="rank-1" size={20} />
                            ) : idx === 1 ? (
                              <CyberIcon name="rank-2" size={20} />
                            ) : idx === 2 ? (
                              <CyberIcon name="rank-3" size={20} />
                            ) : (
                              `#${idx + 1}`
                            )}
                          </span>
                          <div className="lb-user">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => openUserProfile(row.user_id)}
                              >
                                {row.display_name}
                              </button>
                            </div>
                            <div className="lb-sub icon-inline-row">
                              <CyberIcon name="cards" size={13} />
                              <span>{row.cards_stolen} stolen •</span>
                              <CyberIcon name="binder" size={13} />
                              <span>
                                {row.unique_cards}/{totalCollectibleCount} cards
                              </span>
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

          {/* ================= SUB-APP: SYMM SLOTS ================= */}
          {appView === 'slots' && (
            <SlotsGameView
              activePage={slotsTab}
              myUserId={myUserId}
              onLiveCxpChange={handleLiveCxpChange}
              onNavigateSubTab={(tab) => setSlotsTab(tab)}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP: CXP CLICKER ================= */}
          {appView === 'clicker' && (
            <ClickerGameView
              activePage={clickerTab}
              myUserId={myUserId}
              onLiveCxpChange={handleLiveCxpChange}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP: STEALING & VAULT DEFENSES ================= */}
          {appView === 'steal' && (
            <StealMenuView
              activePage={stealTab}
              myUserId={myUserId}
              initialTargetUserId={pendingStealTargetId}
              onClearInitialTarget={() => setPendingStealTargetId(null)}
              onLiveCxpChange={handleLiveCxpChange}
              onOpenProfile={openUserProfile}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP: CURIO GIFT SHOP ================= */}
          {appView === 'shop' && (
            <GiftShopView
              activePage={shopTab}
              myUserId={myUserId}
              initialRecipientUserId={pendingGiftRecipientId}
              onClearInitialRecipient={() => setPendingGiftRecipientId(null)}
              onLiveCxpChange={handleLiveCxpChange}
              onOpenProfile={openUserProfile}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP: CENTRAL ACHIEVEMENTS HUB ================= */}
          {appView === 'achievements' && (
            <AchievementsView
              myUserId={myUserId}
              onLiveCxpChange={handleLiveCxpChange}
              onOpenProfile={openUserProfile}
              onShowToast={showToast}
            />
          )}

          {/* ================= SUB-APP: CITIZEN USER PROFILES ================= */}
          {appView === 'profile' && (
            <ProfileView
              myUserId={myUserId}
              targetUserId={profileTargetUserId || myUserId}
              onSelectTargetUser={(uid) => setProfileTargetUserId(uid)}
              onSendCurioGift={(recipientUid) => {
                setPendingGiftRecipientId(recipientUid)
                setShopTab('shop')
                navigateTo('shop')
              }}
              onTargetedSteal={(targetUid) => {
                setPendingStealTargetId(targetUid)
                setStealTab('heist')
                navigateTo('steal')
              }}
              onCompareGraph={(ids) => {
                setComparedUserIds(ids.slice(0, 6))
                if (ids.length >= 2) setGraphsTab('race')
                navigateTo('graphs')
              }}
            />
          )}

          {/* ================= SUB-APP: INTERACTIVE CXP GRAPHS ================= */}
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

          {/* ================= SUB-APP: INTERACTIVE CXP LEADERBOARDS ================= */}
          {appView === 'leaderboard' && (
            <CxpLeaderboardView
              activePage={lbTab}
              myUserId={myUserId}
              comparedUserIds={comparedUserIds}
              onToggleCompareUser={handleToggleCompareUser}
              onOpenProfile={openUserProfile}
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
      </div>

      {/* ================= DEDICATED PER-SUB-APP BOTTOM TAB BARS (MOBILE) ================= */}
      {appView === 'memories' && (
        <nav
          className="bottom-tabbar-shell"
          aria-label="AI Memory Library sections"
        >
          <div
            className="bottom-tablist bottom-tablist-2"
            role="tablist"
            aria-label="AI Memory Library sections"
          >
            {(
              [
                ['archive', 'memories', 'Memory Archive'],
                ['dossiers', 'dossiers', 'Citizen Dossiers'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`memories-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={memoriesTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setMemoriesTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
      {appView === 'triad' && !isFullScreenDuel && (
        <nav className="bottom-tabbar-shell" aria-label="Symm Triad sections">
          <div
            className="bottom-tablist bottom-tablist-5"
            role="tablist"
            aria-label="Symm Triad sections"
          >
            {(
              [
                ['arena', 'crossed-swords', 'Arena'],
                ['story', 'book', 'Story'],
                ['deck', 'binder', 'Binder'],
                ['shop', 'packs', 'Shop'],
                ['ranks', 'trophy', 'Ranks'],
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
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'slots' && (
        <nav className="bottom-tabbar-shell" aria-label="Symm Slots sections">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="Symm Slots sections"
          >
            {(
              [
                ['play', 'slots', 'Machine'],
                ['upgrades', 'bolt', 'Upgrades'],
                ['shop', 'ticket', 'Spins'],
                ['ranks', 'trophy', 'Rollers'],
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
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'clicker' && (
        <nav className="bottom-tabbar-shell" aria-label="CXP Clicker sections">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="CXP Clicker sections"
          >
            {(
              [
                ['play', 'clicker', 'Clicker'],
                ['upgrades', 'bolt', 'Upgrades'],
                ['style', 'palette', 'Style'],
                ['ranks', 'trophy', 'Clickers'],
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
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'steal' && (
        <nav
          className="bottom-tabbar-shell"
          aria-label="Stealing and defenses sections"
        >
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="Stealing and defenses sections"
          >
            {(
              [
                ['heist', 'stealth', 'Heist'],
                ['upgrades', 'bolt', 'Upgrades'],
                ['defenses', 'shield', 'Defenses'],
                ['ranks', 'trophy', 'Thieves'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`steal-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={stealTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setStealTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'shop' && (
        <nav className="bottom-tabbar-shell" aria-label="Curio Gift Shop tabs">
          <div
            className="bottom-tablist bottom-tablist-3"
            role="tablist"
            aria-label="Curio Gift Shop tabs"
          >
            {(
              [
                ['shop', 'gift', 'Boutique'],
                ['shelf', 'diamond', 'My Shelf'],
                ['feed', 'heart', 'Gift Feed'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`shop-tab-${key}`}
                type="button"
                role="tab"
                aria-selected={shopTab === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setShopTab(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'graphs' && (
        <nav className="bottom-tabbar-shell" aria-label="CXP Graphs pages">
          <div
            className="bottom-tablist"
            role="tablist"
            aria-label="CXP Graphs pages"
          >
            {(
              [
                ['balance', 'chart-up', 'Balance'],
                ['race', 'trophy', 'Net Race'],
                ['daily', 'graphs', 'Daily'],
                ['sources', 'diamond', 'Sources'],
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
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {appView === 'leaderboard' && (
        <nav
          className="bottom-tabbar-shell"
          aria-label="CXP Leaderboards pages"
        >
          <div
            className="bottom-tablist bottom-tablist-5"
            role="tablist"
            aria-label="CXP Leaderboards pages"
          >
            {(
              [
                ['podium', 'rank-1', 'Podium'],
                ['games', 'games', 'Games'],
                ['sources', 'diamond', 'Sources'],
                ['movers', 'bolt', 'Movers'],
                ['table', 'table', 'Table'],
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
                  <CyberIcon name={icon} size={19} />
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* ================= NATIVE <dialog>: MANDATORY PER-MATCH 5-CARD DRAFT & RULE MODIFIER SETUP ================= */}
      <dialog
        ref={matchSetupDialogRef}
        className="triad-modal match-setup-dialog"
        aria-labelledby="match-setup-heading"
        onClose={() => {
          if (!busyAction) {
            setMatchSetup(null)
            setSelectedMatchIds([])
          }
        }}
      >
        {matchSetup && (
          <div className="modal-inner slots-paytable-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">
                Best of 3 Rounds • Select 5 Cards Every Match
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Cancel match setup"
                disabled={busyAction}
                onClick={() => {
                  setMatchSetup(null)
                  setSelectedMatchIds([])
                }}
              >
                ✕
              </button>
            </div>

            <h1
              id="match-setup-heading"
              className="modal-heading icon-inline-row"
              style={{ justifyContent: 'center' }}
            >
              {matchSetup.kind === 'join' ? (
                <>
                  <CyberIcon name="crossed-swords" size={20} />
                  <span>Accept {matchSetup.challengerName}&apos;s Duel</span>
                </>
              ) : matchSetup.mode === 'story' && matchSetup.storyStage ? (
                <>
                  <CyberTokenIcon
                    token={matchSetup.storyStage.avatar}
                    fallback="bot"
                    size={20}
                  />
                  <span>{matchSetup.storyStage.title}</span>
                </>
              ) : matchSetup.mode === 'practice' ? (
                <>
                  <CyberIcon name="bot" size={20} />
                  <span>
                    Practice Bo3 (
                    {(matchSetup.npcDifficulty || 'tactician').toUpperCase()})
                  </span>
                </>
              ) : matchSetup.postToGroup ? (
                <>
                  <CyberIcon name="broadcast" size={20} />
                  <span>Open PvP Invite Setup</span>
                </>
              ) : (
                <>
                  <CyberIcon name="crossed-swords" size={20} />
                  <span>In-App PvP Duel Setup</span>
                </>
              )}
            </h1>

            {/* Rule Modifier Selector (selectable for Open PvP & Practice; preset shown for Join & Story) */}
            {matchSetup.kind === 'create' &&
            (matchSetup.mode === 'pvp' || matchSetup.mode === 'practice') ? (
              <div className="control-group-block">
                <span className="control-group-label">
                  Choose Game Rule Modifier:
                </span>
                <div className="filter-scroll-row">
                  <button
                    type="button"
                    className={`mini-filter-btn btn-with-icon ${
                      setupAnomaly === 'random' ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setSetupAnomaly('random')
                    }}
                  >
                    <CyberIcon name="dice" size={14} />
                    <span>Random Modifier</span>
                  </button>
                  {anomalyEntries.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      className={`mini-filter-btn btn-with-icon ${
                        setupAnomaly === a.key ? 'active' : ''
                      }`}
                      onClick={() => {
                        triggerHaptic('select')
                        setSetupAnomaly(a.key)
                      }}
                    >
                      <CyberIcon name="vortex" size={14} />
                      <span>{a.name}</span>
                    </button>
                  ))}
                </div>
                <p className="tiny-hint">
                  {setupAnomaly === 'random'
                    ? 'Rolls one of the 12 Symm Triad rule modifiers when the match starts.'
                    : `${boot.anomalies[setupAnomaly]?.name}: ${boot.anomalies[setupAnomaly]?.description}`}
                </p>
              </div>
            ) : (
              <div className="resonance-note icon-inline-row">
                <CyberIcon name="vortex" size={15} />
                <span>
                  <strong>
                    Preset Rule:{' '}
                    {boot.anomalies[setupAnomaly as AnomalyKey]?.name ??
                      setupAnomaly}
                  </strong>{' '}
                  —{' '}
                  {boot.anomalies[setupAnomaly as AnomalyKey]?.description ??
                    '3×3 Best-of-3 Tactical Duel'}
                </span>
              </div>
            )}

            {/* 5 Selected Hand Slots */}
            <div className="control-group-block">
              <div className="row-between">
                <span className="control-group-label">
                  Tap 5 Cards for This Match ({selectedMatchIds.length} / 5):
                </span>
                {selectedMatchIds.length > 0 && (
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => setSelectedMatchIds([])}
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="active-deck-strip">
                {[0, 1, 2, 3, 4].map((slotIdx) => {
                  const instId = selectedMatchIds[slotIdx]
                  const ow = instId ? ownedById.get(instId) : null
                  const cat = ow ? catalogByKey.get(ow.card_key) : null
                  if (!ow || !cat) {
                    return (
                      <div key={`empty-${slotIdx}`} className="hand-empty-slot">
                        <span className="tiny-hint">#{slotIdx + 1}</span>
                      </div>
                    )
                  }
                  return (
                    <div key={instId} className="deck-slot-cell">
                      <TriadCardView
                        card={{ ...cat, is_foil: ow.is_foil }}
                        deckColor={equippedMyDeckColor}
                        onClick={() => toggleSetupCardSelection(instId)}
                      />
                    </div>
                  )
                })}
              </div>
            </div>

            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              disabled={selectedMatchIds.length !== 5 || busyAction}
              onClick={() => void handleConfirmMatchSetup()}
            >
              {selectedMatchIds.length === 5 && !busyAction && (
                <CyberIcon name="crossed-swords" size={16} />
              )}
              <span>
                {selectedMatchIds.length < 5
                  ? `Select ${5 - selectedMatchIds.length} More ${
                      5 - selectedMatchIds.length === 1 ? 'Card' : 'Cards'
                    } (${selectedMatchIds.length}/5)`
                  : busyAction
                    ? 'Starting Best-of-3 Duel...'
                    : 'Lock In 5 Cards & Start Best-of-3!'}
              </span>
            </button>

            {/* Filterable Owned Card Pool */}
            <div className="filter-scroll-row">
              {(['ALL', 5, 4, 3, 2, 1, 0] as const).map((r) => (
                <button
                  key={String(r)}
                  type="button"
                  className={`mini-filter-btn ${
                    setupRarityFilter === r ? 'active' : ''
                  }`}
                  onClick={() => setSetupRarityFilter(r)}
                >
                  {r === 'ALL'
                    ? 'All ★'
                    : r === 0
                      ? '◇ Recruit'
                      : '★'.repeat(r)}
                </button>
              ))}
              {(['ALL', 1, 2] as const).map((s) => (
                <button
                  key={`ser-${s}`}
                  type="button"
                  className={`mini-filter-btn ${
                    setupSeriesFilter === s ? 'active' : ''
                  }`}
                  onClick={() => setSetupSeriesFilter(s)}
                >
                  {s === 'ALL' ? 'S1+S2' : `S${s}`}
                </button>
              ))}
            </div>

            <div className="setup-card-pool-grid">
              {sortedOwnedForSetup.map((ow) => {
                const cat = catalogByKey.get(ow.card_key)
                if (!cat) return null
                const pickIdx = selectedMatchIds.indexOf(ow.instance_id)
                const isPicked = pickIdx !== -1
                return (
                  <div key={ow.instance_id} className="setup-pool-cell">
                    <TriadCardView
                      card={{ ...cat, is_foil: ow.is_foil }}
                      selected={isPicked}
                      deckColor={equippedMyDeckColor}
                      disabled={
                        !isPicked && selectedMatchIds.length >= 5
                      }
                      onClick={() => toggleSetupCardSelection(ow.instance_id)}
                    />
                    <div className="setup-pool-caption">
                      {isPicked ? `#${pickIdx + 1} ✓ ` : ''}
                      {cat.name}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </dialog>

      {/* Native <dialog> Modal: Card Lore, Provenance, Fuse & Scrap Inspector */}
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
                #{String(inspectedOwned.cat.card_number).padStart(3, '0')} • S
                {inspectedOwned.cat.series ??
                  (inspectedOwned.cat.card_number > 128 ? 2 : 1)}{' '}
                • {RARITY_LABELS[inspectedOwned.cat.rarity]} •{' '}
                {inspectedOwned.cat.theme}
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
                deckColor={equippedMyDeckColor}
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
                ✦ <strong>{inspectedOwned.cat.symmetry_type} SYMMETRY:</strong>{' '}
                Gains <code>+1</code> Axis Resonance on matching center lines!
              </div>
            )}

            <div className="copies-list">
              <div className="copies-heading">
                Owned Copies ({inspectedOwned.instances.length}):
              </div>
              {inspectedOwned.instances.map((inst, i) => {
                const stolenLabel = inst.stolen_from_username
                  ? `@${inst.stolen_from_username}`
                  : inst.stolen_from_name
                return (
                  <div key={inst.instance_id} className="copy-item-row">
                    <div className="copy-meta">
                      <strong>Copy #{i + 1}</strong>
                      {inst.is_foil && <span className="foil-pill">FOIL</span>}
                      {stolenLabel && (
                        <span className="stolen-tag icon-inline-row">
                          <CyberIcon name="stealth" size={13} />
                          <span>
                            Stolen from {stolenLabel}
                            {inst.stolen_count > 1
                              ? ` (${inst.stolen_count}×)`
                              : ''}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="copy-actions">
                      {inspectedOwned.cat.rarity >= 1 &&
                        profile.cards.length > 5 && (
                          <button
                            type="button"
                            className="btn-ghost btn-xs btn-with-icon"
                            disabled={busyAction}
                            onClick={() =>
                              void handleScrapInstance(inst.instance_id)
                            }
                          >
                            <CyberIcon name="recycle" size={13} />
                            <span>
                              +
                              {Math.round(
                                (boot.scrap_values[
                                  String(inspectedOwned.cat.rarity)
                                ] ?? 95) * (inst.is_foil ? 1.5 : 1),
                              ).toLocaleString()}{' '}
                              CXP
                            </span>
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
                  className="btn-primary btn-wide btn-with-icon"
                  disabled={busyAction}
                  onClick={() =>
                    void handleFuseCardKey(inspectedOwned.cat.card_key)
                  }
                >
                  <CyberIcon name="fusion" size={16} />
                  <span>
                    Symmetrize Fuse (3 Copies → Foil + ★
                    {Math.min(5, inspectedOwned.cat.rarity + 1)} Card!)
                  </span>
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
            <span className="pill-badge gold-pill icon-inline-row">
              <CyberIcon name="sparkle" size={13} />
              <span>Pack Opened!</span>
            </span>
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
                      deckColor={equippedMyDeckColor}
                    />
                    <div className="external-card-caption">{entry.cat.name}</div>
                  </div>
                ) : (
                  <button
                    key={entry.owned.instance_id}
                    type="button"
                    className={`card-back-mystery rarity-glow-${entry.cat.rarity}`}
                    onClick={() => {
                      triggerHaptic(
                        entry.cat.rarity >= 4 ? 'heavy' : 'medium',
                      )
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
                    <span className="mystery-glyph">
                      <CyberIcon name="city-crest" size={38} />
                    </span>
                    <span className="mystery-tap">TAP TO FLIP</span>
                  </button>
                ),
              )}
            </div>

            <div className="pack-modal-footer">
              {packReveal.cards.some((c) => !c.revealed) ? (
                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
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
                  <CyberIcon name="bolt" size={16} />
                  <span>Flip All Cards</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary btn-wide btn-with-icon"
                  onClick={() => setPackReveal(null)}
                >
                  <CyberIcon name="check" size={16} />
                  <span>Collect Cards</span>
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>

      {/* Native <dialog> Modal: 12 Purchasable App Themes Studio */}
      <ThemeStudioModal
        open={showThemeStudio}
        onClose={() => setShowThemeStudio(false)}
        cxp={profile.user.cxp}
        themes={appThemes}
        equippedTheme={equippedTheme}
        unlockedThemes={unlockedThemes}
        motionPaused={motionPaused}
        onToggleMotionPaused={() => setMotionPaused((p) => !p)}
        onThemeUpdated={({
          equippedTheme: nextEquipped,
          unlockedThemes: nextUnlocked,
          newCxp,
        }) => {
          setEquippedTheme(nextEquipped)
          setUnlockedThemes(nextUnlocked)
          handleLiveCxpChange(newCxp)
        }}
      />
    </div>
  )
}
