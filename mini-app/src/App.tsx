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
  BuildGameView,
  type BuildSubTab,
} from './components/BuildGameView'
import { CitizenAvatar } from './components/CitizenAvatar'
import { CitizenDirectoryView } from './components/CitizenDirectoryView'
import {
  ClickerGameView,
  type ClickerSubTab,
} from './components/ClickerGameView'
import { CommunityDiscoveryBanner } from './components/CommunityDiscoveryBanner'
import { CxpActivityView } from './components/CxpActivityView'
import {
  CxpGraphsView,
  type CxpGraphsTab,
} from './components/CxpGraphsView'
import {
  CxpLeaderboardView,
  type CxpLeaderboardTab,
} from './components/CxpLeaderboardView'
import { CyberBackgroundCanvas } from './components/CyberBackgroundCanvas'
import { CyberDialog } from './components/CyberDialog'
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
  applyAppBackgroundToDocument,
  applyAppThemeToDocument,
  BG_STORAGE_KEY,
  DEFAULT_APP_BACKGROUNDS,
  DEFAULT_APP_THEMES,
  MOTION_STORAGE_KEY,
  THEME_STORAGE_KEY,
} from './themes'
import { formatRank } from './triadPreview'
import type {
  AnomalyKey,
  AppBackgroundDef,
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
  | 'build'
  | 'quiz'
  | 'slots'
  | 'clicker'
  | 'steal'

type TriadTab = 'arena' | 'story' | 'deck' | 'shop' | 'ranks'
type StatsSubTab = 'leaderboard' | 'history' | 'activity'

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
  build: 2,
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
  if (sp === 'build' || sp === 'city' || sp === 'rts') return 'build'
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
  if (
    sp === 'shop' ||
    sp === 'curios' ||
    sp === 'gifts' ||
    sp === 'giftshop' ||
    sp === 'themes' ||
    sp === 'colors' ||
    sp === 'backgrounds' ||
    sp === 'titles' ||
    sp === 'donate'
  ) {
    return 'shop'
  }
  const donateParam = new URLSearchParams(window.location.search).get('donate')
  if (donateParam === 'success' || donateParam === 'cancelled') {
    return 'shop'
  }
  if (
    sp === 'profile' ||
    sp.startsWith('profile_') ||
    sp === 'achievements' ||
    sp === 'badges' ||
    sp === 'trophies'
  ) {
    return 'profile'
  }
  if (sp === 'games') return 'games'
  if (
    sp === 'stats' ||
    sp === 'graphs' ||
    sp === 'history' ||
    sp === 'activity' ||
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
  if (sp === 'activity') {
    return 'activity'
  }
  return 'leaderboard'
}

function getInitialShopTab(): GiftShopSubTab {
  const sp = extractStartParam()
  const donateParam = new URLSearchParams(window.location.search).get('donate')
  if (donateParam === 'success' || donateParam === 'cancelled' || sp === 'donate') {
    return 'donate'
  }
  if (sp === 'themes' || sp === 'colors') return 'colors'
  if (sp === 'backgrounds') return 'backgrounds'
  if (sp === 'titles') return 'titles'
  return 'gifts'
}

function getInitialProfileTab(): ProfileSectionTab {
  const sp = extractStartParam()
  if (sp === 'achievements' || sp === 'badges' || sp === 'trophies') {
    return 'achievements'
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const hamburgerBtnRef = useRef<HTMLButtonElement | null>(null)
  const navDrawerRef = useRef<HTMLElement | null>(null)

  const [triadTab, setTriadTab] = useState<TriadTab>(getInitialTriadTab)
  const [triadPlayMode, setTriadPlayMode] = useState<'pvp' | 'practice'>('pvp')
  const [triadShopSection, setTriadShopSection] = useState<'packs' | 'style'>(
    'packs',
  )
  const [quizTab, setQuizTab] = useState<QuizTab>('stage')
  const [buildTab, setBuildTab] = useState<BuildSubTab>('city')
  const [slotsTab, setSlotsTab] = useState<SlotsSubTab>('play')
  const [clickerTab, setClickerTab] = useState<ClickerSubTab>('play')
  const [stealTab, setStealTab] = useState<StealSubTab>('heist')
  const [shopTab, setShopTab] = useState<GiftShopSubTab>(getInitialShopTab)
  const [statsTab, setStatsTab] = useState<StatsSubTab>(getInitialStatsTab)
  const [graphsTab, setGraphsTab] = useState<CxpGraphsTab>('balance')
  const [lbTab] = useState<CxpLeaderboardTab>('podium')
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
  // 8 Purchasable Animated App & Profile Backgrounds
  const [appBackgrounds, setAppBackgrounds] = useState<AppBackgroundDef[]>(
    DEFAULT_APP_BACKGROUNDS,
  )
  const [equippedBg, setEquippedBg] = useState<string>(() => {
    try {
      return localStorage.getItem(BG_STORAGE_KEY) || 'cyber_skyline'
    } catch {
      return 'cyber_skyline'
    }
  })
  const [unlockedBgs, setUnlockedBgs] = useState<string[]>(['cyber_skyline'])
  const [profileDisplayBg, setProfileDisplayBg] = useState<string | null>(null)
  const [storePreviewBg, setStorePreviewBg] = useState<string | null>(null)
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

  // Symm Triad Binder, Story & Modal Disclosures
  const [binderView, setBinderView] = useState<'owned' | 'all'>('owned')
  const [seriesFilter, setSeriesFilter] = useState<'ALL' | 1 | 2>('ALL')
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL')
  const [themeFilter, setThemeFilter] = useState<CardTheme | 'ALL'>('ALL')
  const [selectedChapterNum, setSelectedChapterNum] = useState<number>(1)
  const [triadRulesOpen, setTriadRulesOpen] = useState(false)
  const [triadLoreOpen, setTriadLoreOpen] = useState(false)
  const [triadFiltersOpen, setTriadFiltersOpen] = useState(false)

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
      setMobileNavOpen(false)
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
      setMobileNavOpen(false)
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
    if (cur === 'profile' && profileTargetUserId > 0) {
      runDirectionalTransition('backward', motionPaused, () => {
        setProfileTargetUserId(0)
        setProfileDisplayTheme(null)
      })
      window.scrollTo({ top: 0, behavior: 'auto' })
      return
    }
    const parent: AppView =
      cur === 'triad' ||
      cur === 'build' ||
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
  }, [motionPaused, profileTargetUserId])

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
        'build',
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

  // Apply the viewed Citizen's chosen Color & Animated Background while viewing a profile;
  // revert to the viewer's own equipped settings everywhere else.
  const effectiveDocumentTheme =
    appView === 'profile' && profileTargetUserId > 0 && profileDisplayTheme
      ? profileDisplayTheme
      : equippedTheme
  const effectiveDocumentBg =
    appView === 'shop' && storePreviewBg
      ? storePreviewBg
      : appView === 'profile' && profileTargetUserId > 0 && profileDisplayBg
        ? profileDisplayBg
        : equippedBg

  useEffect(() => {
    applyAppThemeToDocument(effectiveDocumentTheme)
    document.documentElement.style.colorScheme = 'dark'
  }, [effectiveDocumentTheme])

  useEffect(() => {
    applyAppBackgroundToDocument(effectiveDocumentBg)
  }, [effectiveDocumentBg])

  useEffect(() => {
    if (appView !== 'profile' || profileTargetUserId === 0) {
      setProfileDisplayTheme(null)
      setProfileDisplayBg(null)
    }
  }, [appView, profileTargetUserId])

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
    if (!mobileNavOpen) return
    const firstTarget = navDrawerRef.current?.querySelector<HTMLElement>(
      '[aria-current="page"], button, a',
    )
    firstTarget?.focus({ preventScroll: true })

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false)
        requestAnimationFrame(() => {
          hamburgerBtnRef.current?.focus({ preventScroll: true })
        })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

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
      games: 'Games & Activities | symm.city',
      shop: 'Symmetrical Store | symm.city',
      stats: 'CXP Statistics | symm.city',
      memories: 'Memory Library | symm.city',
      profile: 'Citizen Profiles | symm.city',
      triad: 'Triad | symm.city',
      build: 'Build | symm.city',
      quiz: 'Quiz | symm.city',
      slots: 'Slots | symm.city',
      clicker: 'Clicker | symm.city',
      steal: 'Heist | symm.city',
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
        if (data.app_backgrounds && data.app_backgrounds.length > 0) {
          setAppBackgrounds(data.app_backgrounds)
        }
        if (data.equipped_app_bg) {
          setEquippedBg(data.equipped_app_bg)
          try {
            localStorage.setItem(BG_STORAGE_KEY, data.equipped_app_bg)
          } catch {
            // Ignore
          }
        }
        if (data.unlocked_app_bgs && data.unlocked_app_bgs.length > 0) {
          setUnlockedBgs(data.unlocked_app_bgs)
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
          setMobileNavOpen(false)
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

  const handleWebLogout = useCallback(() => {
    setMobileNavOpen(false)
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
          <CyberBackgroundCanvas bgKey={effectiveDocumentBg} paused={motionPaused} />
        </div>
        <div className="spinner-orb">
          <img
            src="/favicon.png"
            alt="symm.city"
            width={64}
            height={64}
            className="splash-brand-icon"
          />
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
          <div className="auth-gate-stack auth-gate-minimal">
            <section className="symm-glitch-banner" aria-label="symm.city">
              <h1 className="symm-pixel-wordmark" data-text="symm.city">
                symm.city
              </h1>
            </section>

            {authError && (
              <div className="web-login-error-box" role="alert">
                <CyberIcon name="warning" size={16} />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="button"
              className="btn-wide btn-with-icon telegram-oidc-btn"
              disabled={authBusy}
              onClick={() => void handleWebPopupLogin()}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M21.944 4.667a1.5 1.5 0 0 0-2.063-1.454L2.99 9.75a1.25 1.25 0 0 0 .06 2.346l4.39 1.484 1.71 5.44a1 1 0 0 0 1.662.423l2.49-2.467 4.49 3.31a1.4 1.4 0 0 0 2.2-.84l2.01-13.97-.058-.81Zm-4.08 2.86-8.33 7.5-.34 2.6-1.18-3.76 9.85-6.34Z" />
              </svg>
              <span>
                {authBusy ? 'Connecting...' : 'Log in with Telegram'}
              </span>
            </button>
          </div>
        </main>
      )
    }

    return (
      <main className="loading-screen">
        <div className="cyber-bg-stage" aria-hidden="true">
          <CyberBackgroundCanvas bgKey={effectiveDocumentBg} paused={motionPaused} />
        </div>
        <div className="auth-gate-stack">
          <CommunityDiscoveryBanner />
          <section className="panel-card auth-gate-card cyber-bracket-card">
            <div className="logo-big">
              <img
                src="/favicon.png"
                alt="symm.city"
                width={76}
                height={76}
                className="splash-brand-icon"
              />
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
    appView === 'build' ||
    appView === 'quiz' ||
    appView === 'slots' ||
    appView === 'clicker' ||
    appView === 'steal'

  const viewingProfileDetail = appView === 'profile' && profileTargetUserId > 0

  const headerMetaMap: Record<
    AppView,
    { title: string; icon: CyberIconName }
  > = {
    home: { title: 'symm.city', icon: 'city-crest' },
    games: { title: 'Games & Activities', icon: 'games' },
    shop: { title: 'Symmetrical Store', icon: 'shop' },
    stats: { title: 'CXP Statistics', icon: 'graphs' },
    memories: { title: 'Memory Library', icon: 'memories' },
    profile: {
      title: viewingProfileDetail ? 'Citizen Profile' : 'Citizen Profiles',
      icon: 'profile',
    },
    triad: { title: 'Triad', icon: 'triad' },
    build: { title: 'Build', icon: 'build' },
    quiz: { title: 'Quiz', icon: 'quiz' },
    slots: { title: 'Slots', icon: 'slots' },
    clicker: { title: 'Clicker', icon: 'clicker' },
    steal: { title: 'Heist', icon: 'steal' },
  }
  const { title: headerTitle } = headerMetaMap[appView]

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
            key: 'leaderboard',
            id: 'stats-tab-leaderboard',
            icon: 'leaderboards',
            label: 'Leaderboard',
            active: statsTab === 'leaderboard',
            onSelect: () => setStatsTab('leaderboard'),
          },
          {
            key: 'history',
            id: 'stats-tab-history',
            icon: 'graphs',
            label: 'History',
            active: statsTab === 'history',
            onSelect: () => setStatsTab('history'),
          },
          {
            key: 'activity',
            id: 'stats-tab-activity',
            icon: 'history',
            label: 'Activity',
            active: statsTab === 'activity',
            onSelect: () => setStatsTab('activity'),
          },
        ]
      : viewingProfileDetail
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
          ]
        : appView === 'shop'
          ? [
              {
                key: 'gifts',
                id: 'shop-tab-gifts',
                icon: 'gift',
                label: 'Gifts',
                active: shopTab === 'gifts',
                onSelect: () => setShopTab('gifts'),
              },
              {
                key: 'colors',
                id: 'shop-tab-colors',
                icon: 'themes',
                label: 'Colors',
                active: shopTab === 'colors',
                onSelect: () => setShopTab('colors'),
              },
              {
                key: 'backgrounds',
                id: 'shop-tab-backgrounds',
                icon: 'sparkle',
                label: 'Backgrounds',
                active: shopTab === 'backgrounds',
                onSelect: () => setShopTab('backgrounds'),
              },
              {
                key: 'titles',
                id: 'shop-tab-titles',
                icon: 'crown',
                label: 'Titles',
                active: shopTab === 'titles',
                onSelect: () => setShopTab('titles'),
              },
              {
                key: 'donate',
                id: 'shop-tab-donate',
                icon: 'cxp-coin',
                label: 'Donate',
                active: shopTab === 'donate',
                onSelect: () => setShopTab('donate'),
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
                {
                  key: 'ranks',
                  id: 'triad-tab-ranks',
                  icon: 'trophy',
                  label: 'Ranks',
                  active: triadTab === 'ranks',
                  onSelect: () => setTriadTab('ranks'),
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
                    label: 'Ask',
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
                  {
                    key: 'ranks',
                    id: 'quiz-tab-ranks',
                    icon: 'trophy',
                    label: 'Ranks',
                    active: quizTab === 'ranks',
                    onSelect: () => setQuizTab('ranks'),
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
                      label: 'Style',
                      active: slotsTab === 'shop',
                      onSelect: () => setSlotsTab('shop'),
                    },
                    {
                      key: 'ranks',
                      id: 'slots-tab-ranks',
                      icon: 'trophy',
                      label: 'Ranks',
                      active: slotsTab === 'ranks',
                      onSelect: () => setSlotsTab('ranks'),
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
                      {
                        key: 'ranks',
                        id: 'clicker-tab-ranks',
                        icon: 'trophy',
                        label: 'Ranks',
                        active: clickerTab === 'ranks',
                        onSelect: () => setClickerTab('ranks'),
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
                        {
                          key: 'ranks',
                          id: 'steal-tab-ranks',
                          icon: 'trophy',
                          label: 'Ranks',
                          active: stealTab === 'ranks',
                          onSelect: () => setStealTab('ranks'),
                        },
                      ]
                    : appView === 'build'
                      ? [
                          {
                            key: 'city',
                            id: 'build-tab-city',
                            icon: 'build',
                            label: 'City',
                            active: buildTab === 'city',
                            onSelect: () => setBuildTab('city'),
                          },
                          {
                            key: 'raids',
                            id: 'build-tab-raids',
                            icon: 'crossed-swords',
                            label: 'Raids',
                            active: buildTab === 'raids',
                            onSelect: () => setBuildTab('raids'),
                          },
                          {
                            key: 'upgrades',
                            id: 'build-tab-upgrades',
                            icon: 'bolt',
                            label: 'Upgrades',
                            active: buildTab === 'upgrades',
                            onSelect: () => setBuildTab('upgrades'),
                          },
                          {
                            key: 'style',
                            id: 'build-tab-style',
                            icon: 'palette',
                            label: 'Style',
                            active: buildTab === 'style',
                            onSelect: () => setBuildTab('style'),
                          },
                          {
                            key: 'ranks',
                            id: 'build-tab-ranks',
                            icon: 'trophy',
                            label: 'Ranks',
                            active: buildTab === 'ranks',
                            onSelect: () => setBuildTab('ranks'),
                          },
                        ]
                      : []
    : []

  const hasSubAppTabBar = subAppTabItems.length > 0

  const desktopViewWidth: 'compact' | 'medium' | 'wide' =
    appView === 'memories' || appView === 'shop'
      ? 'wide'
      : appView === 'home' || appView === 'games'
        ? 'compact'
        : 'medium'

  return (
    <div
      className={`miniapp-root ${isFullScreenDuel ? 'in-live-duel' : ''}`}
      data-view-width={desktopViewWidth}
    >
      {/* Cyberpunk Animated Backdrop Layer */}
      <div className="cyber-bg-stage" aria-hidden="true">
        <CyberBackgroundCanvas bgKey={effectiveDocumentBg} paused={motionPaused} />
      </div>

      {/* Slide-Out Navigation Drawer Backdrop (Mobile & Desktop) */}
      <div
        className={`mobile-nav-backdrop ${mobileNavOpen ? 'is-open' : ''}`}
        aria-hidden="true"
        onClick={() => setMobileNavOpen(false)}
      />

      {/* Unified Slide-Out Navigation Drawer (Mobile & Desktop) */}
      <aside
        ref={navDrawerRef}
        id="primary-nav-drawer"
        className={`desktop-nav-rail ${mobileNavOpen ? 'is-drawer-open' : ''}`}
        role={mobileNavOpen ? 'dialog' : undefined}
        aria-modal={mobileNavOpen ? true : undefined}
        aria-label="Primary navigation"
        inert={!mobileNavOpen}
      >
        <div className="sidebar-top-row">
          <button
            type="button"
            className="desktop-brand-card sidebar-user-btn"
            onClick={() => openUserProfile(myUserId, 'dossier')}
          >
            {(() => {
              const label = profile.user.username
                ? `@${profile.user.username}`
                : profile.user.display_name || 'Citizen'
              const len = label.length
              const autoFontSize =
                len > 22
                  ? '0.78rem'
                  : len > 18
                    ? '0.86rem'
                    : len > 14
                      ? '0.94rem'
                      : '1.04rem'
              return (
                <span className="sidebar-user-inner">
                  <CitizenAvatar
                    userId={myUserId}
                    name={label}
                    size={32}
                  />
                  <span
                    className="sidebar-user-name"
                    style={{ fontSize: autoFontSize }}
                  >
                    {label}
                  </span>
                </span>
              )
            })()}
          </button>
        </div>

        <nav className="desktop-rail-menu" aria-label="Main sections">
          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'home' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setMobileNavOpen(false)
              navigateTo('home')
            }}
          >
            <CyberIcon name="home" size={24} />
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
              setMobileNavOpen(false)
              navigateTo('games')
            }}
          >
            <CyberIcon name="nav-games" size={24} />
            <span>Games</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'shop' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setMobileNavOpen(false)
              navigateTo('shop')
            }}
          >
            <CyberIcon name="nav-store" size={24} />
            <span>Store</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'profile' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setMobileNavOpen(false)
              setProfileTargetUserId(0)
              setProfileDisplayTheme(null)
              navigateTo('profile')
            }}
          >
            <CyberIcon name="nav-profiles" size={24} />
            <span>Profiles</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'memories' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setMobileNavOpen(false)
              navigateTo('memories')
            }}
          >
            <CyberIcon name="nav-memories" size={24} />
            <span>Memories</span>
          </button>

          <button
            type="button"
            className="desktop-rail-link"
            aria-current={appView === 'stats' ? 'page' : undefined}
            onClick={() => {
              triggerHaptic('select')
              setMobileNavOpen(false)
              navigateTo('stats')
            }}
          >
            <CyberIcon name="nav-stats" size={24} />
            <span>Statistics</span>
          </button>

          <a
            href="https://t.me/symmcity"
            target="_blank"
            rel="noopener noreferrer"
            className="desktop-rail-link"
            style={{ textDecoration: 'none' }}
            onClick={(e) => {
              setMobileNavOpen(false)
              if (hasTelegramClientWrapper()) {
                e.preventDefault()
                triggerHaptic('select')
                openTelegramGroupOrExternal('https://t.me/symmcity')
              }
            }}
          >
            <CyberIcon name="nav-chat" size={24} />
            <span>Chat</span>
          </a>
        </nav>

        {platformMode === 'web' && (
          <div className="desktop-rail-footer">
            <button
              type="button"
              className="desktop-rail-theme-btn btn-with-icon"
              onClick={handleWebLogout}
            >
              <CyberIcon name="logout" size={20} />
              <span>Log Out</span>
            </button>
          </div>
        )}
      </aside>

      <div className="miniapp-workspace-col" inert={mobileNavOpen}>
        {/* Clean Minimal Top Header (Hamburger + symm.city on Mobile & Desktop) */}
        {!isFullScreenDuel && (
          <header className="hud-header">
            <div className="hud-header-inner">
              <div className="hud-identity">
                <button
                  ref={hamburgerBtnRef}
                  type="button"
                  className="hud-hamburger-btn"
                  aria-label="Open navigation menu"
                  aria-expanded={mobileNavOpen}
                  aria-controls="primary-nav-drawer"
                  onClick={() => {
                    triggerHaptic('select')
                    setMobileNavOpen((open) => !open)
                  }}
                >
                  <CyberIcon name="menu" size={22} />
                </button>
                <button
                  type="button"
                  className="hud-title-btn"
                  onClick={() => {
                    triggerHaptic('select')
                    navigateTo('home')
                  }}
                >
                  symm.city
                </button>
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
              </div>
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
            } ${
              appView === 'home' || appView === 'games'
                ? 'main-scroll-centered-hub'
                : ''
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

            {/* ================= ROOT HOME MENU (GLITCH WORDMARK + 6 ACTION CARDS) ================= */}
            {appView === 'home' && (
              <div className="home-stack cyber-view-enter">
                <section className="symm-glitch-banner" aria-label="symm.city">
                  <h1 className="symm-pixel-wordmark" data-text="symm.city">
                    symm.city
                  </h1>
                </section>

                <div className="menu-card-grid">
                  <button
                    type="button"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#34d399' } as React.CSSProperties
                    }
                    onClick={() => {
                      triggerHaptic('medium')
                      navigateTo('games')
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-games"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Games</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <button
                    type="button"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#f472b6' } as React.CSSProperties
                    }
                    onClick={() => {
                      triggerHaptic('medium')
                      setShopTab('gifts')
                      navigateTo('shop')
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-store"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Store</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <button
                    type="button"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#fbbf24' } as React.CSSProperties
                    }
                    onClick={() => {
                      triggerHaptic('medium')
                      setProfileTargetUserId(0)
                      setProfileDisplayTheme(null)
                      navigateTo('profile')
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-profiles"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Profiles</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <button
                    type="button"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#a78bfa' } as React.CSSProperties
                    }
                    onClick={() => {
                      triggerHaptic('medium')
                      navigateTo('memories')
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-memories"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Memories</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <button
                    type="button"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#fb7185' } as React.CSSProperties
                    }
                    onClick={() => {
                      triggerHaptic('medium')
                      setStatsTab('leaderboard')
                      navigateTo('stats')
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-stats"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Statistics</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </button>

                  <a
                    href="https://t.me/symmcity"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="menu-action-card cyber-bracket-card"
                    style={
                      { '--menu-card-accent': '#38bdf8' } as React.CSSProperties
                    }
                    onClick={(e) => {
                      if (hasTelegramClientWrapper()) {
                        e.preventDefault()
                        triggerHaptic('medium')
                        openTelegramGroupOrExternal('https://t.me/symmcity')
                      }
                    }}
                  >
                    <span className="menu-card-icon-orb" aria-hidden="true">
                      <CyberIcon
                        name="nav-chat"
                        size={32}
                        color="var(--menu-card-accent)"
                        secondaryColor="var(--menu-card-accent)"
                      />
                    </span>
                    <span className="menu-card-title">Chat</span>
                    <span className="menu-card-arrow" aria-hidden="true">
                      →
                    </span>
                  </a>
                </div>
              </div>
            )}

            {/* ================= GAMES MENU (6 CLEAN ACTION CARDS: SLOTS, BUILD, TRIAD, CLICKER, HEIST, QUIZ) ================= */}
            {appView === 'games' && (
              <div className="menu-card-grid cyber-view-enter">
                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#f472b6' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setSlotsTab('play')
                    navigateTo('slots')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-slots"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Slots</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#34d399' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setBuildTab('city')
                    navigateTo('build')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-build"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Build</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#22d3ee' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setTriadTab('arena')
                    navigateTo('triad')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-triad"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Triad</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#fb7185' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setClickerTab('play')
                    navigateTo('clicker')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-clicker"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Clicker</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#a78bfa' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setStealTab('heist')
                    navigateTo('steal')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-heist"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Heist</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="menu-action-card cyber-bracket-card"
                  style={
                    { '--menu-card-accent': '#fbbf24' } as React.CSSProperties
                  }
                  onClick={() => {
                    triggerHaptic('medium')
                    setQuizTab('stage')
                    navigateTo('quiz')
                  }}
                >
                  <span className="menu-card-icon-orb" aria-hidden="true">
                    <CyberIcon
                      name="nav-quiz"
                      size={32}
                      color="var(--menu-card-accent)"
                      secondaryColor="var(--menu-card-accent)"
                    />
                  </span>
                  <span className="menu-card-title">Quiz</span>
                  <span className="menu-card-arrow" aria-hidden="true">
                    →
                  </span>
                </button>
              </div>
            )}

            {/* ================= SUB-APP: BUILD (RTS / CITY-BUILDER) ================= */}
            {appView === 'build' && (
              <BuildGameView
                activePage={buildTab}
                myUserId={myUserId}
                onLiveCxpChange={handleLiveCxpChange}
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
                onShowToast={showToast}
              />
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
                {/* TRIAD TAB 1: PLAY (SYMMETRICAL PVP / BOT BENTO + RULES MODAL) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-arena"
                  className="bento-tabpanel"
                  hidden={triadTab !== 'arena'}
                >
                  <div className="bento-stage bento-fit">
                    <div className="row-between" style={{ flex: 'none' }}>
                      <div
                        className="segmented-two-switch"
                        role="group"
                        aria-label="Duel mode"
                        style={{ flex: '1 1 18rem' }}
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

                      <button
                        type="button"
                        className="bento-modal-trigger"
                        onClick={() => setTriadRulesOpen(true)}
                      >
                        <CyberIcon name="book" size={14} />
                        <span>Rules &amp; 12 Modifiers</span>
                      </button>
                    </div>

                    {triadPlayMode === 'pvp' ? (
                      <div className="triad-play-bento-grid">
                        <section className="panel-card cyber-bracket-card hero-duel-card bento-card">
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

                          <div className="cta-stack" style={{ marginBlockStart: 'auto' }}>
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

                        <section className="panel-card cyber-bracket-card bento-card">
                          <div className="bento-card-header">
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
                          </div>

                          {boot.open_matches.length === 0 ? (
                            <p className="empty-hint" style={{ marginBlock: 'auto' }}>
                              No open invites waiting right now. Start one on the
                              left to challenge the chat!
                            </p>
                          ) : (
                            <div className="open-invites-list bento-scroll-body">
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
                      <section className="panel-card cyber-bracket-card bento-card">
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
                  </div>
                </div>

                {/* TRIAD TAB 2: 6-CHAPTER STORY CAMPAIGN (SYMMETRICAL 2-PANE BENTO) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-story"
                  className="bento-tabpanel"
                  hidden={triadTab !== 'story'}
                >
                  <div className="bento-stage bento-fill bento-compact-h triad-story-bento">
                    {/* Left Bento Pane: Campaign Progress & 6 Chapter Picker */}
                    <section className="panel-card cyber-bracket-card bento-card">
                      <div className="bento-card-header">
                        <div className="row-between">
                          <div>
                            <span className="pill-badge">
                              {totalStoryCleared}/24 Battles Cleared
                            </span>
                            <h2 className="section-heading">
                              6-Chapter Campaign
                            </h2>
                          </div>
                          {activeStoryChapter && (
                            <button
                              type="button"
                              className="bento-modal-trigger"
                              onClick={() => setTriadLoreOpen(true)}
                            >
                              <CyberIcon name="gift" size={14} />
                              <span>Lore &amp; Rewards</span>
                            </button>
                          )}
                        </div>
                        <p className="tiny-hint">
                          Clear sequential Best-of-3 battles to unlock chapters
                          and earn exclusive bonus cards.
                        </p>
                      </div>

                      <div
                        className="triad-chapter-grid-buttons"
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
                            style={{ justifyContent: 'center', paddingBlock: '0.52rem' }}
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
                    </section>

                    {/* Right Bento Pane: Selected Chapter's 4 Battle Stages */}
                    <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
                      {activeStoryChapter && (
                        <>
                          <div className="bento-card-header">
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
                          </div>

                          <div className="bento-scroll-body">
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
                        </>
                      )}
                    </section>
                  </div>
                </div>

                {/* TRIAD TAB 3: 256-CARD COLLECTION (STATIONARY BENTO + INTERNAL SCROLL + FILTER MODAL) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-deck"
                  className="bento-tabpanel"
                  hidden={triadTab !== 'deck'}
                >
                  <div className="bento-stage bento-fill">
                    <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
                      <div className="bento-card-header">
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
                              Tap an owned card to inspect lore, scrap
                              duplicates, or fuse 3 copies.
                            </p>
                          </div>

                          <div className="bento-toolbar-row">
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

                            <button
                              type="button"
                              className={`bento-modal-trigger ${
                                activeBinderFilterCount > 0
                                  ? 'has-active-badge'
                                  : ''
                              }`}
                              onClick={() => setTriadFiltersOpen(true)}
                            >
                              <CyberIcon name="search" size={14} />
                              <span>Filters</span>
                              {activeBinderFilterCount > 0 && (
                                <span className="bento-count-chip">
                                  {activeBinderFilterCount}
                                </span>
                              )}
                            </button>

                            {activeBinderFilterCount > 0 && (
                              <button
                                type="button"
                                className="btn-text btn-xs"
                                onClick={() => {
                                  setSeriesFilter('ALL')
                                  setRarityFilter('ALL')
                                  setThemeFilter('ALL')
                                }}
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="bento-scroll-body">
                        <div className="binder-card-grid">
                          {filteredBinderCards.map((cat) => {
                            const copies =
                              groupedOwnedByKey.get(cat.card_key) ?? []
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
                      </div>
                    </section>
                  </div>
                </div>

                {/* TRIAD TAB 4: SHOP (CARD PACKS 2x2 BENTO vs. BOARD & DECK 2-COLUMN BENTO) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-shop"
                  className="bento-tabpanel"
                  hidden={triadTab !== 'shop'}
                >
                  <div className="bento-stage bento-fill bento-compact-h">
                    <div
                      className="segmented-two-switch"
                      role="group"
                      aria-label="Symm Triad shop sections"
                      style={{ flex: 'none' }}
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
                      <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
                        <div className="bento-card-header">
                          <div className="row-between">
                            <h2 className="section-heading icon-inline-row">
                              <CyberIcon name="packs" size={20} />
                              <span>Card Packs</span>
                            </h2>
                            <span className="pill-badge">
                              256 Collectibles • S1 + S2
                            </span>
                          </div>
                        </div>

                        <div className="bento-scroll-body">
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
                                    <CyberIcon name={packArt} size={52} />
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
                        </div>
                      </section>
                    ) : (
                      <div className="bento-fill bento-grid-2 mobile-stack-auto">
                        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
                          <div className="bento-card-header">
                            <div className="row-between">
                              <h3 className="sub-heading icon-inline-row">
                                <CyberIcon name="palette" size={18} />
                                <span>Board Skins</span>
                              </h3>
                              <span className="pill-badge">3×3 Surface</span>
                            </div>
                          </div>
                          <div className="bento-scroll-body">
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
                          </div>
                        </section>

                        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
                          <div className="bento-card-header">
                            <div className="row-between">
                              <h3 className="sub-heading icon-inline-row">
                                <CyberIcon name="sparkle" size={18} />
                                <span>Deck &amp; Card Colors</span>
                              </h3>
                              <span className="pill-badge">Card Frame</span>
                            </div>
                          </div>
                          <div className="bento-scroll-body">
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
                          </div>
                        </section>
                      </div>
                    )}
                  </div>
                </div>

                {/* TRIAD TAB 5: LEADERBOARD (CENTERED BENTO + INTERNAL SCROLL) */}
                <div
                  role="tabpanel"
                  aria-labelledby="triad-tab-ranks"
                  className="bento-tabpanel"
                  hidden={triadTab !== 'ranks'}
                >
                  <div className="bento-stage bento-fit">
                    <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
                      <div className="bento-card-header">
                        <div className="row-between">
                          <h2 className="section-heading icon-inline-row">
                            <CyberIcon name="trophy" size={18} />
                            <span>Symm Triad Leaderboard</span>
                          </h2>
                          <span className="pill-badge">
                            {boot.leaderboard.length} Duelists
                          </span>
                        </div>
                      </div>
                      {boot.leaderboard.length === 0 ? (
                        <p className="empty-copy">
                          No Symm Triad matches recorded yet. Start a duel to
                          claim #1!
                        </p>
                      ) : (
                        <div className="leaderboard-list bento-scroll-body">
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
                              <CitizenAvatar
                                userId={row.user_id}
                                name={row.display_name || row.username || 'C'}
                                size={32}
                              />
                              <div className="lb-user">
                                <div className="lb-name">
                                  <button
                                    type="button"
                                    className="inline-profile-link-btn"
                                    onClick={() =>
                                      openUserProfile(row.user_id, 'dossier')
                                    }
                                  >
                                    {row.display_name ||
                                      row.username ||
                                      `Citizen ${row.user_id}`}
                                  </button>
                                </div>
                                <div className="lb-sub">
                                  {row.pvp_wins}W-{row.pvp_losses}L PvP •{' '}
                                  {row.practice_wins} Bot Wins •{' '}
                                  {row.unique_cards} Unique Cards
                                </div>
                              </div>
                              <div className="lb-record">
                                <strong>{row.pvp_wins} Wins</strong>
                                <span>{row.cards_stolen} stolen</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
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
                onNavigateSubTab={setSlotsTab}
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: CXP CLICKER ================= */}
            {appView === 'clicker' && (
              <ClickerGameView
                activePage={clickerTab}
                myUserId={myUserId}
                onLiveCxpChange={handleLiveCxpChange}
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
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
                onOpenProfile={(uid) => openUserProfile(uid, 'dossier')}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: SYMMETRICAL STORE ================= */}
            {appView === 'shop' && (
              <GiftShopView
                activePage={shopTab}
                myUserId={myUserId}
                myCxp={profile.user.cxp}
                initialRecipientUserId={pendingGiftRecipientId}
                onClearInitialRecipient={() => setPendingGiftRecipientId(null)}
                onLiveCxpChange={handleLiveCxpChange}
                onOpenMyInventory={() => openUserProfile(myUserId, 'inventory')}
                themesCatalog={appThemes}
                myEquippedTheme={equippedTheme}
                myUnlockedThemes={unlockedThemes}
                backgroundsCatalog={appBackgrounds}
                myEquippedBg={equippedBg}
                myUnlockedBgs={unlockedBgs}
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
                onBgUpdated={({
                  equippedBg: nextEquipped,
                  unlockedBgs: nextUnlocked,
                  newCxp,
                }) => {
                  setEquippedBg(nextEquipped)
                  setUnlockedBgs(nextUnlocked)
                  handleLiveCxpChange(newCxp)
                }}
                onPreviewBgChange={setStorePreviewBg}
                onShowToast={showToast}
              />
            )}

            {/* ================= SUB-APP: CITIZEN PROFILES ================= */}
            {appView === 'profile' &&
              (profileTargetUserId > 0 ? (
                <ProfileView
                  activeTab={profileTab}
                  myUserId={myUserId}
                  myCxp={profile.user.cxp}
                  targetUserId={profileTargetUserId}
                  onSelectTargetUser={(uid) => {
                    setProfileTargetUserId(uid)
                  }}
                  onSendCurioGift={(recipientUid) => {
                    setPendingGiftRecipientId(recipientUid)
                    setShopTab('gifts')
                    navigateTo('shop')
                  }}
                  onOpenStoreTab={(tab) => {
                    setShopTab(tab)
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
                  myEquippedBg={equippedBg}
                  onProfileDisplayThemeChange={setProfileDisplayTheme}
                  onProfileDisplayBgChange={setProfileDisplayBg}
                  onShowToast={showToast}
                />
              ) : (
                <CitizenDirectoryView
                  myUserId={myUserId}
                  myDisplayName={
                    profile.user.display_name ||
                    profile.user.username ||
                    'Citizen'
                  }
                  myLevel={profile.level}
                  onSelectCitizen={(uid) => openUserProfile(uid, 'dossier')}
                />
              ))}

            {/* ================= SUB-APP: CXP STATISTICS ================= */}
            {appView === 'stats' && (
              <>
                {statsTab === 'leaderboard' ? (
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
                ) : statsTab === 'history' ? (
                  <CxpGraphsView
                    activePage={graphsTab}
                    myUserId={myUserId}
                    comparedUserIds={comparedUserIds}
                    onChangeComparedUserIds={setComparedUserIds}
                    directory={cxpDirectory}
                    contestActive={contestActive}
                  />
                ) : (
                  <CxpActivityView onLiveCxpChange={handleLiveCxpChange} />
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
                                ] ?? 55) *
                                  (inst.is_foil
                                    ? (boot.foil_scrap_mult ?? 1.4)
                                    : 1),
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
                    {Math.min(5, inspectedOwned.cat.rarity + 1)} Card •{' '}
                    {(
                      boot.fusion_costs?.[
                        String(inspectedOwned.cat.rarity)
                      ] ?? 250
                    ).toLocaleString()}{' '}
                    CXP)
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
      {/* Native <dialog> Modal: Symm Triad Rules & 12 Board Modifiers */}
      <CyberDialog
        open={triadRulesOpen}
        onClose={() => setTriadRulesOpen(false)}
        wide
        badge={<span className="pill-badge">Best of 3 • 3×3 Tactical Duels</span>}
        title="Duel Rules & 12 Board Modifiers"
      >
        <ul className="rules-list" style={{ margin: 0 }}>
          <li>
            <strong>Best of 3 Series:</strong> First duelist to win 2 rounds
            wins the match. Your 5 drafted cards refresh each round and starting
            turn alternates. A tied series after Round 3 triggers a Round 4
            Sudden Symmetry Decider.
          </li>
          <li>
            <strong>Per-Match 5-Card Draft:</strong> Before every duel,
            hand-pick the 5 cards you want to bring for that opponent and rule
            modifier.
          </li>
          <li>
            <strong>Symmetry Flip &amp; Plus Harmony:</strong> Matching equal
            edge ranks on 2+ sides (or equal edge sums under{' '}
            <em>Plus Harmony</em>) flips matching rival cards and chains a
            Ripple Combo.
          </li>
        </ul>

        <div className="control-group-block">
          <span className="control-group-label">12 Board Rule Modifiers</span>
          <div className="story-stages-list">
            {anomalyEntries.map((a) => (
              <div key={a.key} className="dossier-section-box">
                <strong className="icon-inline-row">
                  <CyberIcon name="vortex" size={14} />
                  <span>{a.name}</span>
                </strong>
                <span className="tiny-hint">{a.description}</span>
              </div>
            ))}
          </div>
        </div>
      </CyberDialog>

      {/* Native <dialog> Modal: Story Chapter Lore & Bonus Card Rewards */}
      <CyberDialog
        open={triadLoreOpen && Boolean(activeStoryChapter)}
        onClose={() => setTriadLoreOpen(false)}
        badge={
          activeStoryChapter ? (
            <span className="pill-badge">
              Chapter {activeStoryChapter.chapter_num} •{' '}
              {activeStoryChapter.subtitle}
            </span>
          ) : undefined
        }
        title={activeStoryChapter?.title ?? 'Chapter Lore & Rewards'}
      >
        {activeStoryChapter && (
          <>
            <p className="muted-copy" style={{ lineHeight: 1.5 }}>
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
                      `${c!.name} (★${c!.rarity}${c!.is_foil ? ' FOIL' : ''})`,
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
                +{activeStoryChapter.clear_bonus_cxp.toLocaleString()} CXP +{' '}
                {activeStoryChapter.clear_bonus_cards
                  .filter(Boolean)
                  .map(
                    (c) =>
                      `${c!.name} (★${c!.rarity}${c!.is_foil ? ' FOIL' : ''})`,
                  )
                  .join(' + ')}{' '}
                <span
                  className={
                    activeStoryChapter.clear_bonus_claimed
                      ? 'pos-txt'
                      : 'muted-tag'
                  }
                >
                  {activeStoryChapter.clear_bonus_claimed ? '✓ Claimed' : ''}
                </span>
              </div>
            </div>
          </>
        )}
      </CyberDialog>

      {/* Native <dialog> Modal: 256-Card Binder Filters */}
      <CyberDialog
        open={triadFiltersOpen}
        onClose={() => setTriadFiltersOpen(false)}
        badge={
          <span className="pill-badge">
            {filteredBinderCards.length} Matching Cards
          </span>
        }
        title="Filter Card Collection"
        footer={
          <>
            {activeBinderFilterCount > 0 && (
              <button
                type="button"
                className="btn-ghost btn-compact"
                onClick={() => {
                  setSeriesFilter('ALL')
                  setRarityFilter('ALL')
                  setThemeFilter('ALL')
                }}
              >
                Reset All
              </button>
            )}
            <button
              type="button"
              className="btn-primary btn-compact"
              onClick={() => setTriadFiltersOpen(false)}
            >
              Done
            </button>
          </>
        }
      >
        <div className="control-group-block">
          <span className="control-group-label">Season</span>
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
        </div>

        <div className="control-group-block">
          <span className="control-group-label">Rarity</span>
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
        </div>

        <div className="control-group-block">
          <span className="control-group-label">Card Theme</span>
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
      </CyberDialog>
    </div>
  )
}
