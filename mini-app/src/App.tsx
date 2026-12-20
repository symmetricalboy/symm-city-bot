import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  authApi,
  connectMatchWebSocket,
  cxpApi,
  extractRequestedMatchId,
  extractStartParam,
  getTelegramInitData,
  triadApi,
} from './api'
import {
  ClickerGameView,
  type ClickerSubTab,
} from './components/ClickerGameView'
import { CommunityDiscoveryBanner } from './components/CommunityDiscoveryBanner'
import {
  CxpGraphsView,
  type CxpGraphsTab,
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
import {
  MemoryLibraryView,
  type MemoryUserFilterPreset,
} from './components/MemoryLibraryView'
import {
  ProfileView,
  type ProfileSectionTab,
} from './components/ProfileView'
import {
  QuizShowView,
  type QuizTab,
} from './components/QuizShowView'
import { SlotSymbolIcon } from './components/SlotSymbolIcon'
import {
  SlotsGameView,
  type SlotsSubTab,
} from './components/SlotsGameView'
import {
  StealMenuView,
  type StealSubTab,
} from './components/StealMenuView'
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
  CxpDirectoryMember,
  OwnedCard,
  PackTypeKey,
  TriadDeckColorDef,
  TriadMatch,
  TriadStoryStage,
} from './types'

type AppView =
  | 'home'
  | 'games'
  | 'shop'
  | 'stats'
  | 'memories'
  | 'profile'
  | 'triad'
  | 'quiz'
  | 'slots'
  | 'clicker'
  | 'steal'

type TriadTab = 'arena' | 'story' | 'deck' | 'shop'
type StatsSubTab = 'leaderboards' | 'history'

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

const VIEW_DEPTH: Record<AppView, number> = {
  home: 0,
  games: 1,
  shop: 1,
  stats: 1,
  memories: 1,
  profile: 1,
  triad: 2,
  quiz: 2,
  slots: 2,
  clicker: 2,
  steal: 2,
}

type StartViewTransitionDoc = Document & {
  startViewTransition?: (
    arg:
      | (() => void)
      | {
          update: () => void
          types?: string[]
        },
  ) => unknown
}

function runDirectionalTransition(
  direction: 'forward' | 'backward',
  motionPaused: boolean,
  applyUpdate: () => void,
) {
  if (
    motionPaused ||
    typeof document === 'undefined' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    applyUpdate()
    return
  }
  const doc = document as StartViewTransitionDoc
  if (typeof doc.startViewTransition !== 'function') {
    applyUpdate()
    return
  }
  try {
    doc.startViewTransition({
      update: () => {
        flushSync(applyUpdate)
      },
      types: [direction],
    })
  } catch {
    try {
      doc.startViewTransition(() => {
        flushSync(applyUpdate)
      })
    } catch {
      applyUpdate()
    }
  }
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
  if (sp === 'steal' || sp === 'heist' || sp === 'traps') return 'steal'
  if (
    sp === 'memories' ||
    sp === 'memory' ||
    sp === 'library' ||
    sp === 'lore' ||
    sp === 'brain'
  ) {
    return 'memories'
  }
  if (sp === 'shop' || sp === 'curios' || sp === 'gifts' || sp === 'giftshop') {
    return 'shop'
  }
  if (
    sp === 'profile' ||
    sp.startsWith('profile_') ||
    sp === 'achievements' ||
    sp === 'badges' ||
    sp === 'trophies' ||
    sp === 'themes'
  ) {
    return 'profile'
  }
  if (sp === 'games') return 'games'
  if (
    sp === 'stats' ||
    sp === 'graphs' ||
    sp === 'history' ||
    sp === 'chart' ||
    sp === 'leaderboard' ||
    sp === 'ranks' ||
    sp === 'lb' ||
    sp === 'game_lb'
  ) {
    return 'stats'
  }
  return 'home'
}

function getInitialStatsTab(): StatsSubTab {
  const sp = extractStartParam()
  if (sp === 'graphs' || sp === 'history' || sp === 'chart') {
    return 'history'
  }
  return 'leaderboards'
}

function getInitialProfileTab(): ProfileSectionTab {
  const sp = extractStartParam()
  if (sp === 'achievements' || sp === 'badges' || sp === 'trophies') {
    return 'achievements'
  }
  if (sp === 'themes') {
    return 'theme'
  }
  return 'dossier'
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
  const appViewRef = useRef<AppView>(appView)
  appViewRef.current = appView

  const [triadTab, setTriadTab] = useState<TriadTab>(getInitialTriadTab)
  const [triadPlayMode, setTriadPlayMode] = useState<'pvp' | 'practice'>('pvp')
  const [triadShopSection, setTriadShopSection] = useState<'packs' | 'style'>(
    'packs',
  )
  const [quizTab, setQuizTab] = useState<QuizTab>('stage')
  const [slotsTab, setSlotsTab] = useState<SlotsSubTab>('play')
  const [clickerTab, setClickerTab] = useState<ClickerSubTab>('play')
  const [stealTab, setStealTab] = useState<StealSubTab>('heist')
  const [shopTab, setShopTab] = useState<GiftShopSubTab>('shop')
  const [statsTab, setStatsTab] = useState<StatsSubTab>(getInitialStatsTab)
  const [graphsTab, setGraphsTab] = useState<CxpGraphsTab>('balance')
  const [lbTab] = useState<CxpLeaderboardTab>(() =>
    extractStartParam() === 'game_lb' ? 'games' : 'podium',
  )
  const [profileTab, setProfileTab] =
    useState<ProfileSectionTab>(getInitialProfileTab)

  // 12 Purchasable Cyberpunk App & Profile Themes + Motion Pause Control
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
  const [profileDisplayTheme, setProfileDisplayTheme] = useState<string | null>(
    null,
  )
  const [motionPaused, setMotionPaused] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MOTION_STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  // Cross-view navigation targets (Profile inspection, Memory user filter, Gift recipient, Targeted steal)
  const [profileTargetUserId, setProfileTargetUserId] = useState<number>(
    getInitialProfileTargetId,
  )
  const [memoryUserFilter, setMemoryUserFilter] =
    useState<MemoryUserFilterPreset | null>(null)
  const [pendingGiftRecipientId, setPendingGiftRecipientId] = useState<
    number | null
  >(null)
  const [pendingStealTargetId, setPendingStealTargetId] = useState<
    number | null
  >(null)

  const [currentMatch, setCurrentMatch] = useState<TriadMatch | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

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

  const navigateTo = useCallback(
    (nextView: AppView) => {
      const prev = appViewRef.current
      if (prev === nextView) return
      const direction: 'forward' | 'backward' =
        VIEW_DEPTH[nextView] >= VIEW_DEPTH[prev] ? 'forward' : 'backward'
      runDirectionalTransition(direction, motionPaused, () => {
        setAppView(nextView)
      })
      try {
        window.history.pushState({ appView: nextView }, '')
      } catch {
        // Ignore in restricted webviews
      }
      window.scrollTo({ top: 0, behavior: 'auto' })
    },
    [motionPaused],
  )

  const openUserProfile = useCallback(
    (uid: number, section: ProfileSectionTab = 'dossier') => {
      triggerHaptic('select')
      setProfileTargetUserId(uid)
      setProfileTab(section)
      if (appViewRef.current !== 'profile') {
        navigateTo('profile')
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    },
    [navigateTo],
  )

  const navigateBack = useCallback(() => {
    triggerHaptic('select')
    const cur = appViewRef.current
    const parent: AppView =
      cur === 'triad' ||
      cur === 'quiz' ||
      cur === 'slots' ||
      cur === 'clicker' ||
      cur === 'steal'
        ? 'games'
        : 'home'
    if (cur === parent) return
    runDirectionalTransition('backward', motionPaused, () => {
      setAppView(parent)
    })
    try {
      window.history.replaceState({ appView: parent }, '')
    } catch {
      // Ignore
    }
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [motionPaused])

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
        'shop',
        'stats',
        'memories',
        'profile',
        'triad',
        'quiz',
        'slots',
        'clicker',
        'steal',
      ]
      const next = target && valid.includes(target) ? target : 'home'
      setAppView(next)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Apply the viewed Citizen's chosen App & Profile Theme while on their profile;
  // revert to the viewer's own equipped theme everywhere else.
  const effectiveDocumentTheme =
    appView === 'profile' && profileDisplayTheme
      ? profileDisplayTheme
      : equippedTheme

  useEffect(() => {
    applyAppThemeToDocument(effectiveDocumentTheme)
    document.documentElement.style.colorScheme = 'dark'
  }, [effectiveDocumentTheme])

  useEffect(() => {
    if (appView !== 'profile') {
      setProfileDisplayTheme(null)
    }
  }, [appView])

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
      home: 'symm.city',
      games: 'Games | symm.city',
      shop: 'Curio Gift Shop | symm.city',
      stats: 'CXP Statistics | symm.city',
      memories: 'AI Memory Library | symm.city',
      profile: 'Citizen Profile | symm.city',
      triad: 'Symm Triad | symm.city',
      quiz: 'Quiz Show | symm.city',
      slots: 'Symm Slots | symm.city',
      clicker: 'CXP Clicker | symm.city',
      steal: 'CXP Heists | symm.city',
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

  // Handle incoming group-chat deep link (`?match=42`, `start_param=match_42`, or `start_param=triad_invite`)
  useEffect(() => {
    if (!boot || handledDeepLinkRef.current) return
    const reqMatchId = extractRequestedMatchId()
    const sp = extractStartParam()
    handledDeepLinkRef.current = true

    if (sp === 'triad_invite' && !boot.active_match) {
      navigateTo('triad')
      setTriadTab('arena')
      setTriadPlayMode('pvp')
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

  // Poll open lobby matches every 8s when idling on Symm Triad Play tab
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
                Sign in with your Telegram account to explore Games, Curio Gift
                Shop, CXP Statistics, AI Memory Library, and Citizen Profiles
                right in your browser.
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

  const activeBinderFilterCount =
    (seriesFilter !== 'ALL' ? 1 : 0) +
    (rarityFilter !== 'ALL' ? 1 : 0) +
    (themeFilter !== 'ALL' ? 1 : 0)

  const isInTriad = appView === 'triad'
  const isFullScreenDuel = Boolean(
    isInTriad &&
      currentMatch &&
      triadTab === 'arena' &&
      currentMatch.status !== 'open',
  )

  const isGameSubApp =
    appView === 'triad' ||
    appView === 'quiz' ||
    appView === 'slots' ||
    appView === 'clicker' ||
    appView === 'steal'

  const viewingOwnProfile =
    !profileTargetUserId || Number(profileTargetUserId) === Number(myUserId)

  const headerMetaMap: Record<
    AppView,
    { title: string; icon: CyberIconName }
  > = {
    home: { title: 'symm.city', icon: 'city-crest' },
    games: { title: 'Games', icon: 'games' },
    shop: { title: 'Curio Gift Shop', icon: 'shop' },
    stats: { title: 'CXP Statistics', icon: 'graphs' },
    memories: { title: 'AI Memory Library', icon: 'memories' },
    profile: { title: 'Citizen Profile', icon: 'profile' },
    triad: { title: 'Symm Triad', icon: 'triad' },
    quiz: { title: 'Quiz Show', icon: 'quiz' },
    slots: { title: 'Symm Slots', icon: 'slots' },
    clicker: { title: 'CXP Clicker', icon: 'clicker' },
    steal: { title: 'CXP Heists', icon: 'steal' },
  }
  const { title: headerTitle, icon: headerIcon } = headerMetaMap[appView]

  const backButtonText = isGameSubApp ? 'Games' : 'Home'
  const backButtonAria = isGameSubApp
    ? 'Back to Games menu'
    : 'Back to symm.city Home'

  const anomalyEntries = Object.values(boot.anomalies)

  // Single unified Sub-App Tab Bar model (rendered ONCE: top bar on desktop, bottom bar on mobile)
  const subAppTabItems: Array<{
    key: string
    id: string
    icon: CyberIconName
    label: string
    active: boolean
    onSelect: () => void
  }> = !isFullScreenDuel
    ? appView === 'stats'
      ? [
          {
            key: 'leaderboards',
            id: 'stats-tab-leaderboards',
            icon: 'leaderboards',
            label: 'Leaderboards',
            active: statsTab === 'leaderboards',
            onSelect: () => setStatsTab('leaderboards'),
          },
          {
            key: 'history',
            id: 'stats-tab-history',
            icon: 'graphs',
            label: 'CXP History',
            active: statsTab === 'history',
            onSelect: () => setStatsTab('history'),
          },
        ]
      : appView === 'profile'
        ? [
            {
              key: 'dossier',
              id: 'profile-tab-dossier',
              icon: 'dossiers',
              label: 'Dossier',
              active: profileTab === 'dossier',
              onSelect: () => setProfileTab('dossier'),
            },
            {
              key: 'achievements',
              id: 'profile-tab-achievements',
              icon: 'achievements',
              label: 'Achievements',
              active: profileTab === 'achievements',
              onSelect: () => setProfileTab('achievements'),
            },
            {
              key: 'inventory',
              id: 'profile-tab-inventory',
              icon: 'shop',
              label: 'Inventory',
              active: profileTab === 'inventory',
              onSelect: () => setProfileTab('inventory'),
            },
            ...(viewingOwnProfile
              ? [
                  {
                    key: 'theme',
                    id: 'profile-tab-theme',
                    icon: 'themes' as CyberIconName,
                    label: 'Theme',
                    active: profileTab === 'theme',
                    onSelect: () => setProfileTab('theme'),
                  },
                ]
              : []),
          ]
        : appView === 'shop'
          ? [
              {
                key: 'shop',
                id: 'shop-tab-shop',
                icon: 'gift',
                label: 'Boutique',
                active: shopTab === 'shop',
                onSelect: () => setShopTab('shop'),
              },
              {
                key: 'feed',
                id: 'shop-tab-feed',
                icon: 'heart',
                label: 'Gift Feed',
                active: shopTab === 'feed',
                onSelect: () => setShopTab('feed'),
              },
            ]
          : appView === 'triad'
            ? [
                {
                  key: 'arena',
                  id: 'triad-tab-arena',
                  icon: 'crossed-swords',
                  label: 'Play',
                  active: triadTab === 'arena',
                  onSelect: () => setTriadTab('arena'),
                },
                {
                  key: 'story',
                  id: 'triad-tab-story',
                  icon: 'book',
                  label: 'Story',
                  active: triadTab === 'story',
                  onSelect: () => setTriadTab('story'),
                },
                {
                  key: 'deck',
                  id: 'triad-tab-deck',
                  icon: 'binder',
                  label: 'Cards',
                  active: triadTab === 'deck',
                  onSelect: () => setTriadTab('deck'),
                },
                {
                  key: 'shop',
                  id: 'triad-tab-shop',
                  icon: 'packs',
                  label: 'Shop',
                  active: triadTab === 'shop',
                  onSelect: () => setTriadTab('shop'),
                },
              ]
            : appView === 'quiz'
              ? [
                  {
                    key: 'stage',
                    id: 'quiz-tab-stage',
                    icon: 'mic',
                    label: 'Stage',
                    active: quizTab === 'stage',
                    onSelect: () => setQuizTab('stage'),
                  },
                  {
                    key: 'host',
                    id: 'quiz-tab-host',
                    icon: 'sparkle',
                    label: 'Ask Question',
                    active: quizTab === 'host',
                    onSelect: () => setQuizTab('host'),
                  },
                  {
                    key: 'queue',
                    id: 'quiz-tab-queue',
                    icon: 'queue',
                    label: 'Queue',
                    active: quizTab === 'queue',
                    onSelect: () => setQuizTab('queue'),
                  },
                ]
              : appView === 'slots'
                ? [
                    {
                      key: 'play',
                      id: 'slots-tab-play',
                      icon: 'slots',
                      label: 'Machine',
                      active: slotsTab === 'play',
                      onSelect: () => setSlotsTab('play'),
                    },
                    {
                      key: 'upgrades',
                      id: 'slots-tab-upgrades',
                      icon: 'bolt',
                      label: 'Upgrades',
                      active: slotsTab === 'upgrades',
                      onSelect: () => setSlotsTab('upgrades'),
                    },
                    {
                      key: 'shop',
                      id: 'slots-tab-shop',
                      icon: 'palette',
                      label: 'Daily & Style',
                      active: slotsTab === 'shop',
                      onSelect: () => setSlotsTab('shop'),
                    },
                  ]
                : appView === 'clicker'
                  ? [
                      {
                        key: 'play',
                        id: 'clicker-tab-play',
                        icon: 'clicker',
                        label: 'Button',
                        active: clickerTab === 'play',
                        onSelect: () => setClickerTab('play'),
                      },
                      {
                        key: 'upgrades',
                        id: 'clicker-tab-upgrades',
                        icon: 'bolt',
                        label: 'Upgrades',
                        active: clickerTab === 'upgrades',
                        onSelect: () => setClickerTab('upgrades'),
                      },
                      {
                        key: 'style',
                        id: 'clicker-tab-style',
                        icon: 'palette',
                        label: 'Customize',
                        active: clickerTab === 'style',
                        onSelect: () => setClickerTab('style'),
                      },
                    ]
                  : appView === 'steal'
                    ? [
                        {
                          key: 'heist',
                          id: 'steal-tab-heist',
                          icon: 'stealth',
                          label: 'Heist',
                          active: stealTab === 'heist',
                          onSelect: () => setStealTab('heist'),
                        },
                        {
                          key: 'defenses',
                          id: 'steal-tab-defenses',
                          icon: 'shield',
                          label: 'Defenses',
                          active: stealTab === 'defenses',
                          onSelect: () => setStealTab('defenses'),
                        },
                        {
                          key: 'upgrades',
                          id: 'steal-tab-upgrades',
                          icon: 'bolt',
                          label: 'Upgrades',
                          active: stealTab === 'upgrades',
                          onSelect: () => setStealTab('upgrades'),
                        },
                      ]
                    : []
    : []

  const hasSubAppTabBar = subAppTabItems.length > 0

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

      {/* Fullscreen Desktop Navigation Rail (visible >= 960px on Web; single clean path per section) */}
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

        <nav className="desktop-rail-menu" aria-label="Main sections">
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
            <span>Home</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={
              appView === 'games' || isGameSubApp ? 'page' : undefined
            }
            onClick={() => {
              triggerHaptic('select')
              navigateTo('games')
            }}
          >
            <CyberIcon name="games" size={18} />
            <span>Games</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'shop' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('shop')
            }}
          >
            <CyberIcon name="shop" size={18} />
            <span>Curio Gift Shop</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'stats' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              navigateTo('stats')
            }}
          >
            <CyberIcon name="graphs" size={18} />
            <span>CXP Statistics</span>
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
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'profile' ? 'page' : undefined}
            onClick={() => openUserProfile(myUserId, 'dossier')}
          >
            <CyberIcon name="profile" size={18} />
            <span>Citizen Profile</span>
          </button>
        </nav>

        <div className="desktop-rail-footer">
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
        {/* Clean Context Top Header (no duplicate navigation links) */}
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
                  {profile.user.display_name ||
                    profile.user.username ||
                    'Citizen'}{' '}
                  • Lvl {profile.level}
                </div>
              </div>
            </div>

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
              <span className="hud-cxp-pill icon-inline-row">
                <CyberIcon name="cxp-coin" size={16} />
                <span>{profile.user.cxp.toLocaleString()} CXP</span>
              </span>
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

        {/* Unified Sub-App Tab Bar: Top workspace bar on Desktop (>= 960px), Fixed bottom bar on Mobile */}
        {hasSubAppTabBar && (
          <nav
            className="subapp-tabbar-shell"
            aria-label={`${headerTitle} sections`}
          >
            <div
              className="subapp-tablist"
              role="tablist"
              aria-label={`${headerTitle} sections`}
              style={{
                gridTemplateColumns: `repeat(${subAppTabItems.length}, minmax(0, 1fr))`,
              }}
            >
              {subAppTabItems.map((st) => (
                <button
                  key={st.key}
                  id={st.id}
                  type="button"
                  role="tab"
                  aria-selected={st.active}
                  className="subapp-tab-btn"
                  onClick={() => {
                    triggerHaptic('select')
                    st.onSelect()
                  }}
                >
                  <span className="tab-icon" aria-hidden="true">
                    <CyberIcon name={st.icon} size={18} />
                  </span>
                  <span className="tab-label">{st.label}</span>
                </button>
              ))}
            </div>
          </nav>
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
              hasSubAppTabBar ? '' : 'main-scroll-no-tabs'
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
                  {currentMatch.status.toUpperCase()} — Return to duel
                </span>
              </button>
            )}

            {/* ================= ROOT HOME MENU (5 CLEAN DESTINATIONS) ================= */}
            {appView === 'home' && (
              <div className="hub-home-grid cyber-view-enter">
                <CommunityDiscoveryBanner />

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
                    <div className="cyber-hero-title-row">
                      <CyberIcon
                        name="city-crest"
                        size={46}
                        className="cyber-hero-emblem"
                      />
                      <div>
                        <div className="cyber-kicker">SYMM.CITY NEXUS</div>
                        <h1 className="cyber-hero-title">Welcome to symm.city</h1>
                        <p className="cyber-hero-sub">
                          Play community games, send curios, track CXP rankings,
                          and explore city lore.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 1. GAMES */}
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
                            Games
                          </button>
                        </h2>
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      </div>
                      <p className="hub-card-tagline">
                        Symm Triad, Quiz Show, Symm Slots, CXP Clicker, and CXP
                        Heists.
                      </p>
                    </div>
                  </header>
                </article>

                {/* 2. CURIO GIFT SHOP */}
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
                        Collect 64 cyber curios in 8 neon glazes and send gifts
                        to citizens.
                      </p>
                    </div>
                  </header>
                </article>

                {/* 3. CXP STATISTICS */}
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
                              setStatsTab('leaderboards')
                              navigateTo('stats')
                            }}
                          >
                            CXP Statistics
                          </button>
                        </h2>
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      </div>
                      <p className="hub-card-tagline">
                        Community leaderboards, game &amp; achievement rankings,
                        and CXP history charts.
                      </p>
                    </div>
                  </header>
                </article>

                {/* 4. AI MEMORY LIBRARY */}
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
                              navigateTo('memories')
                            }}
                          >
                            AI Memory Library
                          </button>
                        </h2>
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      </div>
                      <p className="hub-card-tagline">
                        Search and read the AI chatbot&apos;s long-term memories
                        by topic or citizen.
                      </p>
                    </div>
                  </header>
                </article>

                {/* 5. CITIZEN PROFILE */}
                <article className="hub-section-card hub-card-leaderboards hub-card-span-full cyber-bracket-card">
                  <header className="hub-card-header">
                    <span className="hub-card-orb" aria-hidden="true">
                      <CyberIcon name="profile" size={38} />
                    </span>
                    <div className="hub-card-heading-wrap">
                      <div className="row-between">
                        <h2 className="hub-card-title">
                          <button
                            type="button"
                            className="hub-stretched-btn"
                            onClick={() => openUserProfile(myUserId, 'dossier')}
                          >
                            Citizen Profile
                          </button>
                        </h2>
                        <span className="hub-chevron" aria-hidden="true">
                          →
                        </span>
                      </div>
                      <p className="hub-card-tagline">
                        View citizen dossiers, achievement progress, curio
                        inventories, and your App &amp; Profile Theme.
                      </p>
                    </div>
                  </header>
                </article>
              </div>
            )}

            {/* ================= GAMES MENU (5 CLEAN GAME CARDS) ================= */}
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
                        <div className="cyber-kicker">SYMM.CITY ARCADE</div>
                        <h2 className="cyber-hero-title">Games</h2>
                        <p className="cyber-hero-sub">
                          Choose a game to play, compete with @symmcity, and earn
                          CXP.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="games-arcade-grid">
                  {/* 1. Symm Triad */}
                  <article className="panel-card game-launcher-card cyber-bracket-card">
                    <div className="game-launcher-top">
                      {leadOwnedCard ? (
                        <div className="game-launcher-thumb">
                          <TriadCardView
                            card={leadOwnedCard}
                            deckColor={equippedMyDeckColor}
                          />
                        </div>
                      ) : (
                        <div
                          className="clicker-launcher-dome-wrap"
                          aria-hidden="true"
                        >
                          <CyberIcon name="triad" size={54} />
                        </div>
                      )}
                      <div className="game-launcher-meta">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="triad" size={22} />
                          <span>Symm Triad</span>
                        </h3>
                        <p className="game-launcher-desc">
                          Tactical Best-of-3 3×3 card duels featuring 256
                          collectible cards, 12 rule modifiers, and a 6-chapter
                          story campaign.
                        </p>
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
                  </article>

                  {/* 2. Quiz Show */}
                  <article className="panel-card game-launcher-card cyber-bracket-card">
                    <div className="game-launcher-top">
                      <div
                        className="clicker-launcher-dome-wrap"
                        aria-hidden="true"
                      >
                        <CyberIcon name="quiz" size={54} />
                      </div>
                      <div className="game-launcher-meta">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="quiz" size={22} />
                          <span>Quiz Show</span>
                        </h3>
                        <p className="game-launcher-desc">
                          Host CXP bounty trivia questions or buzz in with live
                          guesses synced between @symmcity chat and the Mini
                          App.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-primary btn-wide btn-with-icon"
                      onClick={() => {
                        triggerHaptic('medium')
                        setQuizTab('stage')
                        navigateTo('quiz')
                      }}
                    >
                      <CyberIcon name="quiz" size={17} />
                      <span>Enter Quiz Show</span>
                    </button>
                  </article>

                  {/* 3. Symm Slots */}
                  <article className="panel-card game-launcher-card cyber-bracket-card">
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
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="slots" size={22} />
                          <span>Symm Slots</span>
                        </h3>
                        <p className="game-launcher-desc">
                          Wager CXP on 3×3 neon reels with custom bet sizes,
                          multi-spins, permanent upgrades, and 3-hammer vault
                          raids.
                        </p>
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
                      <span>Play Symm Slots</span>
                    </button>
                  </article>

                  {/* 4. CXP Clicker */}
                  <article className="panel-card game-launcher-card cyber-bracket-card">
                    <div className="game-launcher-top">
                      <div
                        className="clicker-launcher-dome-wrap"
                        aria-hidden="true"
                      >
                        <span
                          className="clicker-launcher-dome"
                          style={{
                            background:
                              'linear-gradient(145deg, #ff5f6d 0%, #e11d48 58%, #9f1239 100%)',
                            boxShadow:
                              '0 6px 0 #881337, 0 0 18px rgba(244, 63, 94, 0.5)',
                          }}
                        >
                          +1
                        </span>
                      </div>
                      <div className="game-launcher-meta">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="clicker" size={22} />
                          <span>CXP Clicker</span>
                        </h3>
                        <p className="game-launcher-desc">
                          Smash the Big Dumb Button for CXP, upgrade tap power
                          and passive auto-clickers, and customize button
                          effects.
                        </p>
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
                      <span>Play CXP Clicker</span>
                    </button>
                  </article>

                  {/* 5. CXP Heists */}
                  <article className="panel-card game-launcher-card hub-card-span-full cyber-bracket-card">
                    <div className="game-launcher-top">
                      <div
                        className="clicker-launcher-dome-wrap"
                        aria-hidden="true"
                      >
                        <CyberIcon name="steal" size={54} />
                      </div>
                      <div className="game-launcher-meta">
                        <h3 className="game-launcher-title icon-inline-row">
                          <CyberIcon name="steal" size={22} />
                          <span>CXP Heists</span>
                        </h3>
                        <p className="game-launcher-desc">
                          Run random or targeted CXP heists against citizens,
                          upgrade your heist tools, and arm vault shields or
                          reversal traps.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-primary btn-wide btn-with-icon"
                      onClick={() => {
                        triggerHaptic('medium')
                        setStealTab('heist')
                        navigateTo('steal')
                      }}
                    >
                      <CyberIcon name="stealth" size={17} />
                      <span>Open CXP Heists</span>
                    </button>
                  </article>
                </section>
              </div>
            )}

            {/* ================= SUB-APP: QUIZ SHOW ================= */}
            {appView === 'quiz' && (
              <QuizShowView
                activePage={quizTab}
                onNavigateSubTab={setQuizTab}
                onCxpSync={handleLiveCxpChange}
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
              />
            )}

            {/* ================= SUB-APP: AI MEMORY LIBRARY ================= */}
            {appView === 'memories' && (
              <MemoryLibraryView
                initialUserFilter={memoryUserFilter}
                onConsumeInitialUserFilter={() => setMemoryUserFilter(null)}
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
              />
            )}

            {/* ================= SUB-APP: SYMM TRIAD ================= */}
            {isInTriad && (
              <>
                {/* TRIAD TAB 1: PLAY (MULTIPLAYER DUEL vs. BOT PRACTICE) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-arena"
                  hidden={triadTab !== 'arena'}
                >
                  <div className="tab-panel-inner">
                    <div
                      className="segmented-two-switch"
                      role="group"
                      aria-label="Duel mode"
                    >
                      <button
                        type="button"
                        aria-pressed={triadPlayMode === 'pvp'}
                        className={`mini-filter-btn btn-with-icon ${
                          triadPlayMode === 'pvp' ? 'active' : ''
                        }`}
                        onClick={() => {
                          triggerHaptic('select')
                          setTriadPlayMode('pvp')
                        }}
                      >
                        <CyberIcon name="crossed-swords" size={14} />
                        <span>Multiplayer Duel</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={triadPlayMode === 'practice'}
                        className={`mini-filter-btn btn-with-icon ${
                          triadPlayMode === 'practice' ? 'active' : ''
                        }`}
                        onClick={() => {
                          triggerHaptic('select')
                          setTriadPlayMode('practice')
                        }}
                      >
                        <CyberIcon name="bot" size={14} />
                        <span>Practice vs. Bot</span>
                      </button>
                    </div>

                    {triadPlayMode === 'pvp' ? (
                      <div className="triad-arena-desktop-grid">
                        <section className="panel-card hero-duel-card">
                          <div className="hero-top-row">
                            <div>
                              <span className="pill-badge">
                                Best-of-3 PvP • Pick 5 Cards &amp; Rule
                              </span>
                              <h2 className="section-heading">
                                Challenge @symmcity
                              </h2>
                            </div>
                            <div className="record-mini">
                              {profile.stats.pvp_wins}W-
                              {profile.stats.pvp_losses}L
                              {profile.stats.pvp_draws
                                ? `-${profile.stats.pvp_draws}D`
                                : ''}
                            </div>
                          </div>
                          <p className="muted-copy">
                            Draft 5 cards and choose a board rule modifier.
                            Best-of-3 winner claims{' '}
                            <strong>1 opponent card</strong> and earns{' '}
                            <strong>+2,650 to +5,400 CXP</strong>.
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
                              <span>Post Open Duel Invite to Chat</span>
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

                        <section className="panel-card">
                          <div className="row-between">
                            <h3 className="sub-heading icon-inline-row">
                              <CyberIcon name="crossed-swords" size={17} />
                              <span>
                                Open Invites ({boot.open_matches.length})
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
                              No open invites waiting right now. Start one above
                              to challenge the chat!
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
                                        <span className="muted-tag">
                                          #{m.id} • Bo3
                                        </span>
                                      </div>
                                      <div className="invite-anom icon-inline-row">
                                        <CyberIcon name="vortex" size={13} />
                                        <span>
                                          {anom?.name ?? m.anomaly} (
                                          {anom?.short})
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
                                        <CyberIcon
                                          name="crossed-swords"
                                          size={14}
                                        />
                                      )}
                                      <span>
                                        {isMine ? 'Open' : 'Accept Duel'}
                                      </span>
                                    </button>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </section>
                      </div>
                    ) : (
                      <section className="panel-card">
                        <span className="pill-badge">
                          Best of 3 • Zero Card Risk • Practice CXP
                        </span>
                        <h3 className="sub-heading icon-inline-row">
                          <CyberIcon name="bot" size={17} />
                          <span>Practice vs. City Bot</span>
                        </h3>
                        <p className="muted-copy">
                          Test any 5 cards and rule modifier against City Bot
                          with zero card loss risk:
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
                    )}

                    {/* Progressive Disclosure: Rules & Modifiers Guide */}
                    <details className="cyber-disclosure">
                      <summary className="cyber-disclosure-summary">
                        <CyberIcon name="book" size={15} />
                        <span>Duel Rules &amp; 12 Board Modifiers</span>
                      </summary>
                      <div className="cyber-disclosure-body">
                        <ul className="rules-list">
                          <li>
                            <strong>Best of 3 Series:</strong> First duelist to
                            win 2 rounds wins the match. Your 5 drafted cards
                            refresh each round and starting turn alternates. A
                            tied series after Round 3 triggers a Round 4 Sudden
                            Symmetry Decider.
                          </li>
                          <li>
                            <strong>Per-Match 5-Card Draft:</strong> Before
                            every duel, hand-pick the 5 cards you want to bring
                            for that opponent and rule modifier.
                          </li>
                          <li>
                            <strong>Symmetry Flip &amp; Plus Harmony:</strong>{' '}
                            Matching equal edge ranks on 2+ sides (or equal edge
                            sums under <em>Plus Harmony</em>) flips matching
                            rival cards and chains a Ripple Combo.
                          </li>
                          <li>
                            <strong>12 Rule Modifiers:</strong> Pure Board,
                            Nexus Overcharge, Mirror Inversion, Crystalline
                            Lock, Reverse Hierarchy, Fallen Ace, Plus Harmony,
                            Corner Bastions, Theme Ascension, Fog of War,
                            Cardinal Seal, and Chaos Anomaly Shift.
                          </li>
                        </ul>
                      </div>
                    </details>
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
                              STORY CAMPAIGN • {totalStoryCleared}/24 CLEARED
                            </div>
                            <h2 className="cyber-hero-title">
                              6-Chapter Campaign
                            </h2>
                            <p className="cyber-hero-sub">
                              Clear sequential battles to unlock chapters and
                              claim bonus cards.
                            </p>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="panel-card">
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

                          <details className="cyber-disclosure">
                            <summary className="cyber-disclosure-summary">
                              <CyberIcon name="gift" size={14} />
                              <span>Chapter Lore &amp; Bonus Card Rewards</span>
                            </summary>
                            <div className="cyber-disclosure-body">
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
                                      : '(Granted on 1st battle)'}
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
                          </details>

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
                                            vs.{' '}
                                            <strong>{st.opponent_name}</strong>{' '}
                                            •
                                          </span>
                                          <CyberIcon name="vortex" size={13} />
                                          <span>
                                            {stAnom?.name ?? st.anomaly}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  <p className="story-intro-quote">
                                    “{st.intro}”
                                  </p>

                                  <div className="row-between">
                                    <span className="tiny-hint">
                                      {st.cleared
                                        ? `Replay: +${st.replay_cxp.toLocaleString()} CXP`
                                        : `Clear: +${st.first_clear_cxp.toLocaleString()} CXP`}
                                      {st.first_clear_card && !st.cleared
                                        ? ` + ${st.first_clear_card.name}`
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
                                            ? 'Replay'
                                            : 'Battle'}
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

                {/* TRIAD TAB 3: 256-CARD COLLECTION */}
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
                              Cards ({uniqueCollectibleCount}/
                              {totalCollectibleCount} Unique •{' '}
                              {profile.cards.length} Owned)
                            </span>
                          </h3>
                          <p className="tiny-hint">
                            Tap an owned card to inspect lore, scrap duplicates,
                            or fuse 3 copies.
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

                      <details className="cyber-disclosure">
                        <summary className="cyber-disclosure-summary">
                          <CyberIcon name="search" size={14} />
                          <span>
                            Filter by Season, Rarity or Theme
                            {activeBinderFilterCount > 0
                              ? ` (${activeBinderFilterCount} active)`
                              : ''}
                          </span>
                        </summary>
                        <div className="cyber-disclosure-body">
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
                        </div>
                      </details>

                      <div className="binder-card-grid">
                        {filteredBinderCards.map((cat) => {
                          const copies = groupedOwnedByKey.get(cat.card_key) ?? []
                          const isOwned = copies.length > 0
                          const hasFoil = copies.some((c) => c.is_foil)

                          if (!isOwned) {
                            return (
                              <div
                                key={cat.card_key}
                                className="unowned-dex-slot"
                              >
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

                {/* TRIAD TAB 4: SHOP (CARD PACKS vs. BOARD & DECK STYLE) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-shop"
                  hidden={triadTab !== 'shop'}
                >
                  <div className="tab-panel-inner">
                    <div
                      className="segmented-two-switch"
                      role="group"
                      aria-label="Symm Triad shop sections"
                    >
                      <button
                        type="button"
                        aria-pressed={triadShopSection === 'packs'}
                        className={`mini-filter-btn btn-with-icon ${
                          triadShopSection === 'packs' ? 'active' : ''
                        }`}
                        onClick={() => {
                          triggerHaptic('select')
                          setTriadShopSection('packs')
                        }}
                      >
                        <CyberIcon name="packs" size={14} />
                        <span>Card Packs</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={triadShopSection === 'style'}
                        className={`mini-filter-btn btn-with-icon ${
                          triadShopSection === 'style' ? 'active' : ''
                        }`}
                        onClick={() => {
                          triggerHaptic('select')
                          setTriadShopSection('style')
                        }}
                      >
                        <CyberIcon name="palette" size={14} />
                        <span>Board &amp; Deck Style</span>
                      </button>
                    </div>

                    {triadShopSection === 'packs' ? (
                      <section className="panel-card">
                        <span className="pill-badge">
                          256 Collectibles • Season 1 + Season 2
                        </span>
                        <h2 className="section-heading icon-inline-row">
                          <CyberIcon name="packs" size={20} />
                          <span>Card Packs</span>
                        </h2>
                        <p className="muted-copy">
                          Pull new cards, scrap duplicates for CXP, or fuse 3
                          copies into a Foil + Rarity Upgrade.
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
                                      ★5 Pity Counter:{' '}
                                      {profile.stats.vault_pity}/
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
                    ) : (
                      <>
                        <section className="panel-card">
                          <span className="pill-badge">3×3 Arena Surface</span>
                          <h3 className="sub-heading icon-inline-row">
                            <CyberIcon name="palette" size={18} />
                            <span>Board Skins</span>
                          </h3>
                          <div className="cosmetic-grid">
                            {(boot.board_skins ?? []).map((bs) => {
                              const unlockedList =
                                profile.stats.unlocked_board_skins ?? [
                                  'obsidian_nexus',
                                ]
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
                                      <span className="tiny-hint">
                                        {bs.tagline}
                                      </span>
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
                                      busyAction ||
                                      equipped ||
                                      (!owned && !canAfford)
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

                        <section className="panel-card">
                          <span className="pill-badge">Card Frame Trim</span>
                          <h3 className="sub-heading icon-inline-row">
                            <CyberIcon name="sparkle" size={18} />
                            <span>Deck &amp; Card Colors</span>
                          </h3>
                          <div className="cosmetic-grid">
                            {(boot.deck_colors ?? []).map((dc) => {
                              const unlockedList =
                                profile.stats.unlocked_deck_colors ?? [
                                  'cyber_cyan',
                                ]
                              const owned =
                                dc.cost === 0 || unlockedList.includes(dc.key)
                              const equipped =
                                (profile.stats.equipped_deck_color ||
                                  'cyber_cyan') === dc.key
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
                                      <span className="tiny-hint">
                                        {dc.tagline}
                                      </span>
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
                                      busyAction ||
                                      equipped ||
                                      (!owned && !canAfford)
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
                      </>
                    )}
                  </div>
                </div>
              </>
            )}

            {/* ================= SUB-APP: SYMM SLOTS ================= */}
            {appView === 'slots' && (
              <SlotsGameView
                activePage={slotsTab}
                onLiveCxpChange={handleLiveCxpChange}
                onNavigateSubTab={setSlotsTab}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: CXP CLICKER ================= */}
            {appView === 'clicker' && (
              <ClickerGameView
                activePage={clickerTab}
                onLiveCxpChange={handleLiveCxpChange}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: CXP HEISTS ================= */}
            {appView === 'steal' && (
              <StealMenuView
                activePage={stealTab}
                myUserId={myUserId}
                initialTargetUserId={pendingStealTargetId}
                onClearInitialTarget={() => setPendingStealTargetId(null)}
                onLiveCxpChange={handleLiveCxpChange}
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
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
                onOpenMyInventory={() => openUserProfile(myUserId, 'inventory')}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: CITIZEN PROFILE ================= */}
            {appView === 'profile' && (
              <ProfileView
                activeTab={profileTab}
                onChangeTab={setProfileTab}
                myUserId={myUserId}
                myCxp={profile.user.cxp}
                targetUserId={profileTargetUserId || myUserId}
                onSelectTargetUser={(uid) => {
                  setProfileTargetUserId(uid)
                  if (
                    Number(uid) !== Number(myUserId) &&
                    profileTab === 'theme'
                  ) {
                    setProfileTab('dossier')
                  }
                }}
                onSendCurioGift={(recipientUid) => {
                  setPendingGiftRecipientId(recipientUid)
                  setShopTab('shop')
                  navigateTo('shop')
                }}
                onOpenGiftShop={() => {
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
                  setGraphsTab(ids.length >= 2 ? 'race' : 'balance')
                  setStatsTab('history')
                  navigateTo('stats')
                }}
                onExploreUserMemories={(preset) => {
                  setMemoryUserFilter(preset)
                  navigateTo('memories')
                }}
                themesCatalog={appThemes}
                myEquippedTheme={equippedTheme}
                myUnlockedThemes={unlockedThemes}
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
                onProfileDisplayThemeChange={setProfileDisplayTheme}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: UNIFIED CXP STATISTICS ================= */}
            {appView === 'stats' && (
              <>
                {statsTab === 'leaderboards' ? (
                  <CxpLeaderboardView
                    activePage={lbTab}
                    myUserId={myUserId}
                    comparedUserIds={comparedUserIds}
                    onToggleCompareUser={handleToggleCompareUser}
                    onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
                    onOpenCompareGraph={(ids) => {
                      if (ids && ids.length > 0) {
                        setComparedUserIds(ids.slice(0, 6))
                      }
                      const count = ids?.length ?? comparedUserIds.length
                      setGraphsTab(count >= 2 ? 'race' : 'balance')
                      setStatsTab('history')
                    }}
                    onDirectoryLoaded={handleDirectoryLoaded}
                  />
                ) : (
                  <CxpGraphsView
                    activePage={graphsTab}
                    myUserId={myUserId}
                    comparedUserIds={comparedUserIds}
                    onChangeComparedUserIds={setComparedUserIds}
                    directory={cxpDirectory}
                    contestActive={contestActive}
                  />
                )}
              </>
            )}
          </main>
        )}
      </div>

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
    </div>
  )
}
