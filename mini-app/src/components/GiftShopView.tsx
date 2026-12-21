import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { donateApi, socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import {
  applyAppBackgroundToDocument,
  applyAppThemeToDocument,
  BG_STORAGE_KEY,
  DEFAULT_APP_BACKGROUNDS,
  DEFAULT_APP_THEMES,
  THEME_STORAGE_KEY,
} from '../themes'
import type {
  AppBackgroundDef,
  AppThemeDef,
  CitizenTitleDef,
  CitizenTitlesPayload,
  CurioCatalogItem,
  CurioColorVariant,
  DonateStatusPayload,
  GiftShopBootstrapPayload,
} from '../types'
import { CurioArtIcon } from './CurioArtIcon'
import { CyberBackgroundCanvas } from './CyberBackgroundCanvas'
import { CyberDialog } from './CyberDialog'
import { CyberIcon } from './CyberIcon'

export type GiftShopSubTab =
  | 'gifts'
  | 'colors'
  | 'backgrounds'
  | 'titles'
  | 'donate'

interface GiftShopViewProps {
  activePage: GiftShopSubTab
  myUserId: number
  myCxp: number
  initialRecipientUserId?: number | null
  onClearInitialRecipient?: () => void
  onLiveCxpChange: (newCxp: number) => void
  onOpenMyInventory?: () => void
  themesCatalog: AppThemeDef[]
  myEquippedTheme: string
  myUnlockedThemes: string[]
  backgroundsCatalog: AppBackgroundDef[]
  myEquippedBg: string
  myUnlockedBgs: string[]
  motionPaused: boolean
  onToggleMotionPaused: () => void
  onThemeUpdated: (opts: {
    equippedTheme: string
    unlockedThemes: string[]
    newCxp: number
  }) => void
  onBgUpdated: (opts: {
    equippedBg: string
    unlockedBgs: string[]
    newCxp: number
  }) => void
  onPreviewBgChange?: (bgKey: string | null) => void
  onShowToast: (msg: string) => void
}

const CURIO_TIER_OPTIONS = [
  ['ALL', 'All 128', 'sparkle'],
  ['pocket', 'Pocket', 'coin'],
  ['studio', 'Studio', 'music'],
  ['artisan', 'Artisan', 'diamond'],
  ['relic', 'Relic', 'bank'],
  ['monument', 'Monument', 'crown'],
  ['mythic', 'Mythic', 'vortex'],
] as const

export function GiftShopView({
  activePage,
  myUserId,
  myCxp,
  initialRecipientUserId = null,
  onClearInitialRecipient,
  onLiveCxpChange,
  onOpenMyInventory,
  themesCatalog,
  myEquippedTheme,
  myUnlockedThemes,
  backgroundsCatalog,
  myEquippedBg,
  myUnlockedBgs,
  motionPaused,
  onToggleMotionPaused,
  onThemeUpdated,
  onBgUpdated,
  onPreviewBgChange,
  onShowToast,
}: GiftShopViewProps) {
  const searchInputId = useId()
  const giftNoteInputId = useId()
  const titleSearchId = useId()
  const donateAmountId = useId()

  const [boot, setBoot] = useState<GiftShopBootstrapPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [tierFilter, setTierFilter] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [previewColorKey, setPreviewColorKey] = useState<string>('symm_lime')
  const [giftFiltersOpen, setGiftFiltersOpen] = useState(false)

  // Themes & Backgrounds tab state
  const [previewThemeKey, setPreviewThemeKey] = useState<string | null>(null)
  const [busyThemeKey, setBusyThemeKey] = useState<string | null>(null)
  const [previewBgKey, setPreviewBgKey] = useState<string | null>(null)
  const [busyBgKey, setBusyBgKey] = useState<string | null>(null)

  // Titles tab state (256 humorous <=16-char Telegram Member Tags)
  const [titlesData, setTitlesData] = useState<CitizenTitlesPayload | null>(null)
  const [titlesLoading, setTitlesLoading] = useState(false)
  const [titleTierFilter, setTitleTierFilter] = useState<string>('ALL')
  const [titleSearch, setTitleSearch] = useState('')
  const [busyTitleKey, setBusyTitleKey] = useState<string | null>(null)
  const [titleFiltersOpen, setTitleFiltersOpen] = useState(false)

  // Donate tab state (Stripe Checkout — 10,000 CXP per $1 USD)
  const [donateStatus, setDonateStatus] = useState<DonateStatusPayload | null>(null)
  const [donateLoading, setDonateLoading] = useState(false)
  const [donateAmountStr, setDonateAmountStr] = useState('5')
  const [donateBusy, setDonateBusy] = useState(false)
  const [pendingSessionId, setPendingSessionId] = useState<string | null>(null)
  const [verifyingSession, setVerifyingSession] = useState(false)
  const [donateHistoryOpen, setDonateHistoryOpen] = useState(false)
  const [donateBanner, setDonateBanner] = useState<{
    kind: 'success' | 'info' | 'error'
    text: string
  } | null>(null)

  // Buy / Gift Modal (<CyberDialog>)
  const [selectedCurio, setSelectedCurio] = useState<CurioCatalogItem | null>(
    null,
  )
  const [modalColorKey, setModalColorKey] = useState<string>('symm_lime')
  const [buyMode, setBuyMode] = useState<'gift' | 'self'>('gift')
  const [recipientId, setRecipientId] = useState<number | null>(null)
  const [memberQuery, setMemberQuery] = useState('')
  const [giftNote, setGiftNote] = useState('')

  const loadShop = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true)
        const res = await socialApi.shop()
        setBoot(res)
        setErr(null)
        onLiveCxpChange(res.cxp)
      } catch (e) {
        if (!silent) {
          setErr(
            e instanceof Error ? e.message : 'Failed to load Symmetrical Store.',
          )
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [onLiveCxpChange],
  )

  const loadTitles = useCallback(async () => {
    try {
      setTitlesLoading(true)
      const res = await socialApi.titles()
      setTitlesData(res)
      onLiveCxpChange(res.cxp)
    } catch (e) {
      onShowToast(
        e instanceof Error ? e.message : 'Could not load citizen titles.',
      )
    } finally {
      setTitlesLoading(false)
    }
  }, [onLiveCxpChange, onShowToast])

  useEffect(() => {
    void loadShop(false)
  }, [loadShop])

  useEffect(() => {
    if (activePage === 'titles' && !titlesData && !titlesLoading) {
      void loadTitles()
    }
  }, [activePage, titlesData, titlesLoading, loadTitles])

  const loadDonateStatus = useCallback(async () => {
    setDonateLoading(true)
    try {
      const res = await donateApi.status()
      setDonateStatus(res)
    } catch (e) {
      setDonateBanner({
        kind: 'error',
        text: e instanceof Error ? e.message : 'Could not load donation info.',
      })
    } finally {
      setDonateLoading(false)
    }
  }, [])

  const verifyDonationSession = useCallback(
    async (sessionId: string, silentIfUnpaid = false) => {
      if (!sessionId || verifyingSession) return
      setVerifyingSession(true)
      try {
        const res = await donateApi.verify(sessionId)
        if (res.paid) {
          setPendingSessionId(null)
          if (typeof res.new_cxp === 'number') {
            setBoot((prev) => (prev ? { ...prev, cxp: res.new_cxp! } : prev))
            onLiveCxpChange(res.new_cxp)
          }
          triggerHaptic('heavy')
          const msg = res.already_completed
            ? `Donation of $${res.amount_usd.toLocaleString()} confirmed (+${res.cxp_reward.toLocaleString()} CXP already credited)!`
            : `Thank you for donating $${res.amount_usd.toLocaleString()}! +${res.cxp_reward.toLocaleString()} CXP gifted to your balance!`
          setDonateBanner({ kind: 'success', text: msg })
          onShowToast(msg)
          void loadDonateStatus()
        } else if (!silentIfUnpaid) {
          setDonateBanner({
            kind: 'info',
            text: 'Payment is not marked paid yet. Complete checkout in your browser, then tap Verify Payment.',
          })
        }
      } catch (e) {
        if (!silentIfUnpaid) {
          triggerHaptic('error')
          setDonateBanner({
            kind: 'error',
            text:
              e instanceof Error
                ? e.message
                : 'Could not verify Stripe payment.',
          })
        }
      } finally {
        setVerifyingSession(false)
      }
    },
    [verifyingSession, onLiveCxpChange, onShowToast, loadDonateStatus],
  )

  useEffect(() => {
    if (activePage === 'donate' && !donateStatus && !donateLoading) {
      void loadDonateStatus()
    }
  }, [activePage, donateStatus, donateLoading, loadDonateStatus])

  // Auto-verify returning from Stripe Checkout (?donate=success&session_id=...)
  useEffect(() => {
    if (activePage !== 'donate') return
    const params = new URLSearchParams(window.location.search)
    const donateFlag = params.get('donate')
    const sessionId = params.get('session_id')
    if (!donateFlag) return
    params.delete('donate')
    params.delete('session_id')
    const cleanQuery = params.toString()
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`
    window.history.replaceState({}, '', cleanUrl)

    if (donateFlag === 'success' && sessionId) {
      void verifyDonationSession(sessionId, false)
    } else if (donateFlag === 'cancelled') {
      setDonateBanner({
        kind: 'info',
        text: 'Stripe checkout was cancelled. No charge was made.',
      })
    }
  }, [activePage, verifyDonationSession])

  // Auto-verify when returning to Telegram Mini App after external Stripe checkout
  useEffect(() => {
    if (!pendingSessionId) return
    const onVisible = () => {
      if (!document.hidden) {
        void verifyDonationSession(pendingSessionId, true)
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [pendingSessionId, verifyDonationSession])

  const parsedDonateUsd = useMemo(() => {
    const clean = donateAmountStr.replace(/[^0-9]/g, '')
    if (!clean) return 0
    const n = Number.parseInt(clean, 10)
    return Number.isFinite(n) ? n : 0
  }, [donateAmountStr])

  const cxpPerDollar = donateStatus?.cxp_per_dollar ?? 10_000
  const minDonateUsd = donateStatus?.min_usd ?? 1
  const maxDonateUsd = donateStatus?.max_usd ?? 1000
  const isValidDonateAmount =
    parsedDonateUsd >= minDonateUsd && parsedDonateUsd <= maxDonateUsd
  const previewDonateCxp = isValidDonateAmount
    ? parsedDonateUsd * cxpPerDollar
    : 0

  const handleStartStripeCheckout = async () => {
    if (donateBusy || !isValidDonateAmount) return
    setDonateBusy(true)
    setDonateBanner(null)
    try {
      const res = await donateApi.checkout(parsedDonateUsd, window.location.origin)
      triggerHaptic('medium')
      setPendingSessionId(res.session_id)
      const tg = window.Telegram?.WebApp
      if (tg?.initData && tg?.openLink) {
        tg.openLink(res.checkout_url)
        setDonateBanner({
          kind: 'info',
          text: `Opened Stripe Checkout ($${res.amount_usd.toLocaleString()}) in your browser. Once finished, return here and tap Verify Payment to receive +${res.cxp_reward.toLocaleString()} CXP!`,
        })
      } else {
        window.location.assign(res.checkout_url)
      }
    } catch (e) {
      triggerHaptic('error')
      const msg =
        e instanceof Error ? e.message : 'Could not start Stripe checkout.'
      setDonateBanner({ kind: 'error', text: msg })
      onShowToast(msg)
    } finally {
      setDonateBusy(false)
    }
  }

  // Live preview color while browsing the Colors tab; revert on leave
  useEffect(() => {
    if (activePage === 'colors' && previewThemeKey) {
      applyAppThemeToDocument(previewThemeKey)
    } else {
      applyAppThemeToDocument(myEquippedTheme)
    }
    return () => {
      applyAppThemeToDocument(myEquippedTheme)
    }
  }, [activePage, previewThemeKey, myEquippedTheme])

  // Live preview animated background while browsing the Backgrounds tab; revert on leave
  useEffect(() => {
    if (activePage === 'backgrounds' && previewBgKey) {
      applyAppBackgroundToDocument(previewBgKey)
      onPreviewBgChange?.(previewBgKey)
    } else {
      applyAppBackgroundToDocument(myEquippedBg)
      onPreviewBgChange?.(null)
    }
    return () => {
      applyAppBackgroundToDocument(myEquippedBg)
      onPreviewBgChange?.(null)
    }
  }, [activePage, previewBgKey, myEquippedBg, onPreviewBgChange])

  useEffect(() => {
    if (initialRecipientUserId && initialRecipientUserId !== myUserId) {
      setRecipientId(initialRecipientUserId)
      setBuyMode('gift')
      onClearInitialRecipient?.()
    }
  }, [initialRecipientUserId, myUserId, onClearInitialRecipient])

  const colorMap = useMemo(() => {
    const m = new Map<string, CurioColorVariant>()
    for (const c of boot?.catalog.colors ?? []) m.set(c.key, c)
    return m
  }, [boot?.catalog.colors])

  const filteredCurios = useMemo(() => {
    const list = boot?.catalog.curios ?? []
    const q = searchQuery.trim().toLowerCase()
    return list.filter((c) => {
      if (tierFilter !== 'ALL' && c.tier !== tierFilter) return false
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.description.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [boot?.catalog.curios, tierFilter, searchQuery])

  const giftableMembers = useMemo(() => {
    const list = (boot?.members ?? []).filter((m) => m.user_id !== myUserId)
    const q = memberQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (m) =>
        m.display_name.toLowerCase().includes(q) ||
        (m.username && m.username.toLowerCase().includes(q)),
    )
  }, [boot?.members, myUserId, memberQuery])

  const catalogThemes =
    themesCatalog.length > 0 ? themesCatalog : DEFAULT_APP_THEMES
  const catalogBgs =
    backgroundsCatalog.length > 0 ? backgroundsCatalog : DEFAULT_APP_BACKGROUNDS

  const filteredTitles = useMemo(() => {
    const list = titlesData?.titles ?? []
    const unlockedSet = new Set(titlesData?.unlocked_titles ?? [])
    const q = titleSearch.trim().toLowerCase()
    return list.filter((t) => {
      const owned = t.cost_cxp === 0 || unlockedSet.has(t.key)
      if (titleTierFilter === 'OWNED' && !owned) return false
      if (
        titleTierFilter !== 'ALL' &&
        titleTierFilter !== 'OWNED' &&
        t.tier !== titleTierFilter
      ) {
        return false
      }
      if (
        q &&
        !t.label.toLowerCase().includes(q) &&
        !t.tagline.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [titlesData, titleTierFilter, titleSearch])

  const handleSelectOrBuyTheme = async (theme: AppThemeDef) => {
    if (busyThemeKey) return
    setBusyThemeKey(theme.key)
    try {
      const res = await socialApi.selectTheme(theme.key)
      try {
        localStorage.setItem(THEME_STORAGE_KEY, res.equipped_app_theme)
      } catch {
        // Ignore storage errors
      }
      setPreviewThemeKey(res.equipped_app_theme)
      onThemeUpdated({
        equippedTheme: res.equipped_app_theme,
        unlockedThemes: res.unlocked_app_themes,
        newCxp: res.new_cxp,
      })
      setBoot((prev) => (prev ? { ...prev, cxp: res.new_cxp } : prev))
      triggerHaptic('success')
      onShowToast(
        res.purchased
          ? `Unlocked & equipped ${theme.name} (-${res.cost_cxp.toLocaleString()} CXP)!`
          : `Equipped ${theme.name} as your App & Profile Theme!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not update theme.')
    } finally {
      setBusyThemeKey(null)
    }
  }

  const handleSelectOrBuyBg = async (bg: AppBackgroundDef) => {
    if (busyBgKey) return
    setBusyBgKey(bg.key)
    try {
      const res = await socialApi.selectBackground(bg.key)
      try {
        localStorage.setItem(BG_STORAGE_KEY, res.equipped_app_bg)
      } catch {
        // Ignore storage errors
      }
      setPreviewBgKey(res.equipped_app_bg)
      onBgUpdated({
        equippedBg: res.equipped_app_bg,
        unlockedBgs: res.unlocked_app_bgs,
        newCxp: res.new_cxp,
      })
      setBoot((prev) => (prev ? { ...prev, cxp: res.new_cxp } : prev))
      triggerHaptic('success')
      onShowToast(
        res.purchased
          ? `Unlocked & equipped ${bg.name} (-${res.cost_cxp.toLocaleString()} CXP)!`
          : `Equipped ${bg.name} as your App & Profile Background!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(
        e instanceof Error ? e.message : 'Could not update background.',
      )
    } finally {
      setBusyBgKey(null)
    }
  }

  const handleSelectOrBuyTitle = async (title: CitizenTitleDef | null) => {
    if (busyTitleKey) return
    const keyMarker = title ? title.key : '__clear__'
    setBusyTitleKey(keyMarker)
    try {
      const res = await socialApi.selectTitle(title ? title.key : null)
      setTitlesData({
        ok: true,
        cxp: res.new_cxp,
        equipped_title: res.equipped_title,
        equipped_title_label: res.equipped_title_label,
        unlocked_titles: res.unlocked_titles,
        titles: res.titles,
      })
      setBoot((prev) => (prev ? { ...prev, cxp: res.new_cxp } : prev))
      onLiveCxpChange(res.new_cxp)
      triggerHaptic(res.purchased ? 'heavy' : 'success')
      if (!title) {
        onShowToast(
          res.telegram_tag_synced
            ? 'Cleared custom title & Telegram group tag.'
            : 'Cleared custom title on your profile.',
        )
      } else {
        const tagNote = res.telegram_tag_synced
          ? ' & synced to your Telegram chat tag!'
          : ' on your Citizen Profile!'
        onShowToast(
          res.purchased
            ? `Unlocked "${title.label}" (-${res.cost_cxp.toLocaleString()} CXP)${tagNote}`
            : `Equipped "${title.label}"${tagNote}`,
        )
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not update title.')
    } finally {
      setBusyTitleKey(null)
    }
  }

  const ownedCountByKey = useMemo(() => {
    const m = new Map<string, number>()
    for (const item of boot?.my_curios ?? []) {
      m.set(item.curio_key, (m.get(item.curio_key) ?? 0) + 1)
    }
    return m
  }, [boot?.my_curios])

  if (loading && !boot) {
    return (
      <div className="bento-stage bento-fit">
        <section className="panel-card">
          <p className="muted-copy">Polishing 128 curios &amp; 8 neon glazes...</p>
        </section>
      </div>
    )
  }

  if (err || !boot) {
    return (
      <div className="bento-stage bento-fit">
        <section className="panel-card">
          <div className="error-note icon-inline-row">
            <CyberIcon name="warning" size={16} />
            <span>{err || 'Could not load Gift Shop.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadShop(false)}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const activePreviewColor =
    colorMap.get(previewColorKey) ?? boot.catalog.colors[0]
  const activeModalColor =
    colorMap.get(modalColorKey) ?? activePreviewColor
  const chosenMember =
    boot.members.find((m) => m.user_id === recipientId) ?? null

  const activeCurioTierLabel =
    CURIO_TIER_OPTIONS.find(([k]) => k === tierFilter)?.[1] ?? 'All 128'

  const titleTierOptions = [
    ['ALL', `All ${titlesData?.titles.length ?? 256}`],
    ['OWNED', 'Unlocked'],
    [
      'starter',
      `Free (${titlesData ? titlesData.titles.filter((t) => t.cost_cxp === 0).length : 16})`,
    ],
    ['common', 'Common'],
    ['rare', 'Rare'],
    ['epic', 'Epic'],
    ['mythic', 'Mythic'],
  ] as const

  const activeTitleTierLabel =
    titleTierOptions.find(([k]) => k === titleTierFilter)?.[1] ?? 'All Titles'

  const handleConfirmPurchase = async () => {
    if (!selectedCurio || busy) return
    if (buyMode === 'gift' && !recipientId) {
      triggerHaptic('warning')
      onShowToast('Select a recipient member first!')
      return
    }
    try {
      setBusy(true)
      const res = await socialApi.buyCurio({
        curioKey: selectedCurio.key,
        colorVariant: activeModalColor.key,
        recipientUserId: buyMode === 'gift' ? recipientId : null,
        giftMessage: buyMode === 'gift' ? giftNote.trim() || null : null,
      })
      triggerHaptic('heavy')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              cxp: res.new_cxp,
              my_curios: res.my_curios,
              recent_gifts: res.recent_gifts,
            }
          : prev,
      )
      onLiveCxpChange(res.new_cxp)
      if (res.is_gift) {
        onShowToast(
          `Gifted ${activeModalColor.label} ${selectedCurio.name} to ${res.recipient_name}!`,
        )
      } else {
        onShowToast(
          `Added ${activeModalColor.label} ${selectedCurio.name} to your Curio Cabinet!`,
        )
      }
      setSelectedCurio(null)
      setGiftNote('')
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Purchase failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bento-stage bento-fill cyber-view-enter">
      {/* ================= PAGE 1: GIFTS (128 CURIOS × 8 COLORWAYS) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-gifts"
        className="bento-tabpanel"
        hidden={activePage !== 'gifts'}
      >
        {activePage === 'gifts' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="gift" size={22} />
                  <span>Gifts ({filteredCurios.length})</span>
                </h2>
                <div className="cxp-lb-btn-pair">
                  {chosenMember && (
                    <button
                      type="button"
                      className="bento-modal-trigger is-active"
                      title="Clear active gift recipient"
                      onClick={() => {
                        triggerHaptic('select')
                        setRecipientId(null)
                      }}
                    >
                      <CyberIcon name="gift" size={13} />
                      <span>To: {chosenMember.display_name} ✕</span>
                    </button>
                  )}
                  {onOpenMyInventory ? (
                    <button
                      type="button"
                      className="btn-secondary btn-xs btn-with-icon"
                      onClick={onOpenMyInventory}
                    >
                      <CyberIcon name="diamond" size={13} />
                      <span>Inventory ({ownedCountByKey.size}/128)</span>
                    </button>
                  ) : (
                    <span className="hud-chip icon-inline-row">
                      <CyberIcon name="diamond" size={13} />
                      <span>{ownedCountByKey.size}/128 Owned</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="bento-toolbar-row">
                <div className="bento-search-grow">
                  <label htmlFor={searchInputId} className="visually-hidden">
                    Search 128 curios
                  </label>
                  <input
                    id={searchInputId}
                    type="search"
                    className="text-search-input"
                    placeholder="Search 128 curios..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className={`bento-modal-trigger ${
                    tierFilter !== 'ALL' || previewColorKey !== 'symm_lime'
                      ? 'is-active'
                      : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setGiftFiltersOpen(true)
                  }}
                >
                  <span
                    className="store-glaze-mini-dot"
                    style={{
                      background: `linear-gradient(135deg, ${activePreviewColor.hex}, ${activePreviewColor.secondary})`,
                    }}
                    aria-hidden="true"
                  />
                  <span>
                    {tierFilter === 'ALL'
                      ? 'Filter & Glaze'
                      : activeCurioTierLabel}
                  </span>
                </button>

                {(tierFilter !== 'ALL' || searchQuery.trim()) && (
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    onClick={() => {
                      triggerHaptic('select')
                      setTierFilter('ALL')
                      setSearchQuery('')
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </header>

            <div className="bento-scroll-body">
              {filteredCurios.length === 0 ? (
                <p className="empty-hint">No curios match that filter.</p>
              ) : (
                <div className="curio-shop-grid">
                  {filteredCurios.map((item) => {
                    const ownedCnt = ownedCountByKey.get(item.key) ?? 0
                    const canAfford = boot.cxp >= item.price_cxp
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`curio-shop-tile tier-${item.tier}`}
                        onClick={() => {
                          triggerHaptic('select')
                          setModalColorKey(previewColorKey)
                          setSelectedCurio(item)
                        }}
                      >
                        <div className="curio-tile-top">
                          <span className="muted-tag">
                            #{String(item.number).padStart(2, '0')}
                          </span>
                          {ownedCnt > 0 && (
                            <span className="curio-owned-pill">×{ownedCnt}</span>
                          )}
                        </div>
                        <CurioArtIcon
                          shapeId={item.shape_id}
                          icon={item.icon}
                          colorHex={activePreviewColor.hex}
                          colorSecondary={activePreviewColor.secondary}
                          colorGlow={activePreviewColor.glow}
                          size="md"
                        />
                        <strong className="curio-tile-name">{item.name}</strong>
                        <span className="tiny-hint">{item.tier_label}</span>
                        <span
                          className={`curio-price-pill icon-inline-row ${
                            !canAfford ? 'is-dim' : ''
                          }`}
                        >
                          <CyberIcon name="cxp-coin" size={13} />
                          <span>{item.price_cxp.toLocaleString()} CXP</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 2: APP & PROFILE COLORS (24 COLORWAYS) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-colors"
        className="bento-tabpanel"
        hidden={activePage !== 'colors'}
      >
        {activePage === 'colors' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <div>
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="themes" size={20} />
                    <span>App &amp; Profile Colors</span>
                  </h2>
                  <p className="tiny-hint">
                    Styles your app and public Citizen Profile (
                    {myUnlockedThemes.length}/{catalogThemes.length} owned). Tap
                    any card to preview.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-xs btn-with-icon"
                  onClick={() => {
                    triggerHaptic('select')
                    onToggleMotionPaused()
                  }}
                >
                  <CyberIcon name={motionPaused ? 'play' : 'pause'} size={13} />
                  <span>{motionPaused ? 'Enable Motion' : 'Pause Motion'}</span>
                </button>
              </div>
            </header>

            <div className="bento-scroll-body">
              <div className="theme-studio-grid">
                {catalogThemes.map((theme) => {
                  const isOwned =
                    theme.cost_cxp === 0 || myUnlockedThemes.includes(theme.key)
                  const isEquipped = myEquippedTheme === theme.key
                  const isPreviewing =
                    (previewThemeKey ?? myEquippedTheme) === theme.key
                  const canAfford = myCxp >= theme.cost_cxp
                  const isBusy = busyThemeKey === theme.key

                  return (
                    <div
                      key={theme.key}
                      className={`theme-card ${isEquipped ? 'equipped' : ''} ${
                        isPreviewing ? 'previewing' : ''
                      }`}
                      style={{
                        background: `linear-gradient(155deg, ${theme.preview.card}, ${theme.preview.bg})`,
                        borderColor: isPreviewing
                          ? theme.preview.primary
                          : 'rgba(148, 163, 184, 0.22)',
                      }}
                      onClick={() => {
                        triggerHaptic('select')
                        setPreviewThemeKey(theme.key)
                      }}
                    >
                      <div className="theme-card-top">
                        <span className={`theme-tier-pill tier-${theme.tier}`}>
                          {theme.tier.toUpperCase()}
                        </span>
                        {isEquipped ? (
                          <span className="theme-owned-tag equipped">
                            <CyberIcon name="check" size={12} />
                            <span>ACTIVE</span>
                          </span>
                        ) : isOwned ? (
                          <span className="theme-owned-tag">OWNED</span>
                        ) : (
                          <span className="theme-cost-tag">
                            <CyberIcon name="cxp-coin" size={13} />
                            <span>{theme.cost_cxp.toLocaleString()}</span>
                          </span>
                        )}
                      </div>

                      <div className="theme-swatches" aria-hidden="true">
                        <span
                          className="theme-swatch"
                          style={{ background: theme.preview.primary }}
                        />
                        <span
                          className="theme-swatch"
                          style={{ background: theme.preview.secondary }}
                        />
                        <span
                          className="theme-swatch"
                          style={{ background: theme.preview.gold }}
                        />
                      </div>

                      <div className="theme-card-name">{theme.name}</div>
                      <p className="theme-card-tagline">{theme.tagline}</p>

                      <button
                        type="button"
                        className={
                          isEquipped
                            ? 'ghost-btn tiny-btn theme-action-btn'
                            : isOwned
                              ? 'primary-btn tiny-btn theme-action-btn'
                              : 'primary-btn tiny-btn theme-action-btn unlock'
                        }
                        disabled={
                          isEquipped ||
                          Boolean(busyThemeKey) ||
                          (!isOwned && !canAfford)
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleSelectOrBuyTheme(theme)
                        }}
                      >
                        {isBusy
                          ? 'Applying...'
                          : isEquipped
                            ? 'Equipped'
                            : isOwned
                              ? 'Equip Color'
                              : canAfford
                                ? `Unlock (${theme.cost_cxp.toLocaleString()} CXP)`
                                : `Need ${theme.cost_cxp.toLocaleString()} CXP`}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 3: ANIMATED APP & PROFILE BACKGROUNDS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-backgrounds"
        className="bento-tabpanel"
        hidden={activePage !== 'backgrounds'}
      >
        {activePage === 'backgrounds' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <div>
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="sparkle" size={20} />
                    <span>Animated Backgrounds</span>
                  </h2>
                  <p className="tiny-hint">
                    Adapts automatically to your equipped Color and displays on
                    your public Citizen Profile ({myUnlockedBgs.length}/
                    {catalogBgs.length} owned). Tap any card to preview live.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-xs btn-with-icon"
                  onClick={() => {
                    triggerHaptic('select')
                    onToggleMotionPaused()
                  }}
                >
                  <CyberIcon name={motionPaused ? 'play' : 'pause'} size={13} />
                  <span>{motionPaused ? 'Enable Motion' : 'Pause Motion'}</span>
                </button>
              </div>
            </header>

            <div className="bento-scroll-body">
              <div className="bg-studio-grid">
                {catalogBgs.map((bg) => {
                  const isOwned =
                    bg.cost_cxp === 0 || myUnlockedBgs.includes(bg.key)
                  const isEquipped = myEquippedBg === bg.key
                  const isPreviewing = (previewBgKey ?? myEquippedBg) === bg.key
                  const canAfford = myCxp >= bg.cost_cxp
                  const isBusy = busyBgKey === bg.key

                  return (
                    <div
                      key={bg.key}
                      className={`bg-choice-card ${isEquipped ? 'equipped' : ''} ${
                        isPreviewing ? 'previewing' : ''
                      }`}
                      style={{ borderColor: bg.accent }}
                      onClick={() => {
                        triggerHaptic('select')
                        setPreviewBgKey(bg.key)
                      }}
                    >
                      <div className="bg-preview-stage" aria-hidden="true">
                        <CyberBackgroundCanvas
                          bgKey={bg.key}
                          paused={motionPaused}
                          preview
                        />
                      </div>
                      <div className="bg-choice-meta">
                        <div className="row-between">
                          <strong style={{ color: bg.accent }}>{bg.name}</strong>
                          <span className="pill-badge">{bg.tier}</span>
                        </div>
                        <p className="tiny-hint">{bg.tagline}</p>
                        <button
                          type="button"
                          className={
                            isEquipped
                              ? 'btn-secondary btn-xs btn-wide'
                              : 'btn-primary btn-xs btn-wide'
                          }
                          disabled={
                            isBusy || isEquipped || (!isOwned && !canAfford)
                          }
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleSelectOrBuyBg(bg)
                          }}
                        >
                          {isBusy
                            ? 'Updating...'
                            : isEquipped
                              ? 'Equipped'
                              : isOwned
                                ? 'Equip Background'
                                : canAfford
                                  ? `Unlock (${bg.cost_cxp.toLocaleString()} CXP)`
                                  : `Need ${bg.cost_cxp.toLocaleString()} CXP`}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 4: 256 HUMOROUS CITIZEN TITLES (TELEGRAM TAG SYNC) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-titles"
        className="bento-tabpanel"
        hidden={activePage !== 'titles'}
      >
        {activePage === 'titles' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <div>
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="crown" size={20} />
                    <span>
                      Citizen Titles ({filteredTitles.length}/
                      {titlesData?.titles.length ?? 256})
                    </span>
                  </h2>
                  <p className="tiny-hint">
                    Displays on your Citizen Profile and sets your{' '}
                    <strong>@symmcity</strong> Telegram Member Tag (max 16 chars).
                  </p>
                </div>

                {titlesData?.equipped_title_label && (
                  <div className="cxp-lb-btn-pair">
                    <span className="citizen-title-tag">
                      {titlesData.equipped_title_label}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary btn-xs"
                      disabled={Boolean(busyTitleKey)}
                      onClick={() => void handleSelectOrBuyTitle(null)}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              <div className="bento-toolbar-row">
                <div className="bento-search-grow">
                  <label htmlFor={titleSearchId} className="visually-hidden">
                    Search 256 citizen titles
                  </label>
                  <input
                    id={titleSearchId}
                    type="search"
                    className="text-search-input"
                    placeholder="Search 256 titles..."
                    value={titleSearch}
                    onChange={(e) => setTitleSearch(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className={`bento-modal-trigger ${
                    titleTierFilter !== 'ALL' ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setTitleFiltersOpen(true)
                  }}
                >
                  <CyberIcon name="crown" size={14} />
                  <span>
                    {titleTierFilter === 'ALL'
                      ? 'Filter Tier'
                      : activeTitleTierLabel}
                  </span>
                </button>

                {(titleTierFilter !== 'ALL' || titleSearch.trim()) && (
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    onClick={() => {
                      triggerHaptic('select')
                      setTitleTierFilter('ALL')
                      setTitleSearch('')
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            </header>

            <div className="bento-scroll-body">
              {titlesLoading && !titlesData ? (
                <p className="muted-copy">Loading 256 citizen titles...</p>
              ) : filteredTitles.length === 0 ? (
                <p className="empty-hint">No titles match that search.</p>
              ) : (
                <div className="titles-catalog-grid">
                  {filteredTitles.map((t) => {
                    const isOwned =
                      t.cost_cxp === 0 ||
                      (titlesData?.unlocked_titles ?? []).includes(t.key)
                    const isEquipped = titlesData?.equipped_title === t.key
                    const canAfford = myCxp >= t.cost_cxp
                    const isBusy = busyTitleKey === t.key
                    return (
                      <article
                        key={t.key}
                        className={`title-shop-card tier-${t.tier} ${
                          isEquipped ? 'is-equipped' : ''
                        } ${isOwned ? 'is-unlocked' : ''}`}
                      >
                        <div className="row-between">
                          <span className={`theme-tier-pill tier-${t.tier}`}>
                            {t.tier.toUpperCase()}
                          </span>
                          <span className="tiny-hint">
                            {t.label.length}/16
                          </span>
                        </div>
                        <div className="title-shop-label-preview">
                          {t.label}
                        </div>
                        <p className="tiny-hint">{t.tagline}</p>
                        <button
                          type="button"
                          className={
                            isEquipped
                              ? 'btn-secondary btn-compact btn-wide'
                              : 'btn-primary btn-compact btn-wide'
                          }
                          disabled={
                            isEquipped ||
                            Boolean(busyTitleKey) ||
                            (!isOwned && !canAfford)
                          }
                          onClick={() => void handleSelectOrBuyTitle(t)}
                        >
                          {isBusy
                            ? 'Syncing...'
                            : isEquipped
                              ? '✓ Equipped'
                              : isOwned
                                ? 'Equip Title'
                                : canAfford
                                  ? `Unlock (${t.cost_cxp.toLocaleString()} CXP)`
                                  : `Need ${t.cost_cxp.toLocaleString()} CXP`}
                        </button>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 5: DONATE VIA STRIPE (10,000 CXP / $1 USD) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-donate"
        className="bento-tabpanel"
        hidden={activePage !== 'donate'}
      >
        {activePage === 'donate' && (
          <div className="bento-stage bento-fit">
            <section className="panel-card cyber-bracket-card donate-panel-card">
              <div className="row-between">
                <div>
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="cxp-coin" size={20} />
                    <span>Support symm.city</span>
                  </h2>
                  <p className="tiny-hint">
                    Donate any whole US dollar amount via Stripe Checkout and
                    receive{' '}
                    <strong>{cxpPerDollar.toLocaleString()} CXP per $1</strong>{' '}
                    credited straight to your balance!
                  </p>
                </div>
                <div className="cxp-lb-btn-pair">
                  {donateStatus && !donateStatus.livemode && (
                    <span className="pill-badge">Test Mode</span>
                  )}
                  {donateStatus && donateStatus.donation_count > 0 && (
                    <button
                      type="button"
                      className="bento-modal-trigger"
                      onClick={() => {
                        triggerHaptic('select')
                        setDonateHistoryOpen(true)
                      }}
                    >
                      <CyberIcon name="clock" size={14} />
                      <span>History</span>
                      <span className="bento-count-chip">
                        {donateStatus.donation_count}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {donateBanner && (
                <div
                  className={
                    donateBanner.kind === 'error'
                      ? 'error-note icon-inline-row'
                      : 'donate-status-banner icon-inline-row'
                  }
                >
                  <CyberIcon
                    name={
                      donateBanner.kind === 'error'
                        ? 'warning'
                        : donateBanner.kind === 'success'
                          ? 'check'
                          : 'info'
                    }
                    size={16}
                  />
                  <span>{donateBanner.text}</span>
                </div>
              )}

              {pendingSessionId && (
                <div className="donate-pending-box">
                  <div className="tiny-hint">
                    Completed checkout in your browser? Tap below to confirm and
                    claim your CXP gift right away.
                  </div>
                  <button
                    type="button"
                    className="btn-primary btn-wide btn-with-icon"
                    disabled={verifyingSession}
                    onClick={() =>
                      void verifyDonationSession(pendingSessionId, false)
                    }
                  >
                    <CyberIcon name="refresh" size={15} />
                    <span>
                      {verifyingSession
                        ? 'Verifying with Stripe...'
                        : 'Verify Completed Payment'}
                    </span>
                  </button>
                </div>
              )}

              <div
                className="donate-presets-row"
                role="group"
                aria-label="Preset dollar amounts"
              >
                {[1, 5, 10, 25, 50, 100].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`mini-filter-btn ${parsedDonateUsd === amt ? 'active' : ''}`}
                    onClick={() => {
                      triggerHaptic('select')
                      setDonateAmountStr(String(amt))
                    }}
                  >
                    ${amt}
                  </button>
                ))}
              </div>

              <div className="donate-input-group">
                <label htmlFor={donateAmountId} className="control-group-label">
                  Donation Amount (whole US dollars, ${minDonateUsd}–$
                  {maxDonateUsd.toLocaleString()})
                </label>
                <div className="donate-dollar-field">
                  <span className="donate-dollar-prefix" aria-hidden="true">
                    $
                  </span>
                  <input
                    id={donateAmountId}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    className="text-search-input donate-dollar-input"
                    placeholder="5"
                    value={donateAmountStr}
                    onChange={(e) => {
                      const digits = e.target.value
                        .replace(/[^0-9]/g, '')
                        .slice(0, 4)
                      setDonateAmountStr(digits)
                    }}
                  />
                  <span className="donate-dollar-suffix">USD</span>
                </div>
              </div>

              <div className="donate-reward-preview">
                <span className="tiny-hint">Thank-You Gift Reward</span>
                <strong className="donate-reward-amount icon-inline-row">
                  <CyberIcon name="cxp-coin" size={18} />
                  <span>
                    {isValidDonateAmount
                      ? `+${previewDonateCxp.toLocaleString()} CXP`
                      : `Enter $${minDonateUsd}–$${maxDonateUsd.toLocaleString()}`}
                  </span>
                </strong>
              </div>

              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon donate-checkout-btn"
                disabled={
                  donateBusy ||
                  !isValidDonateAmount ||
                  (donateStatus !== null && !donateStatus.configured)
                }
                onClick={() => void handleStartStripeCheckout()}
              >
                <CyberIcon name="external-link" size={16} />
                <span>
                  {donateBusy
                    ? 'Starting Stripe Checkout...'
                    : donateStatus && !donateStatus.configured
                      ? 'Stripe Not Configured'
                      : isValidDonateAmount
                        ? `Donate $${parsedDonateUsd.toLocaleString()} with Stripe`
                        : 'Enter a Whole Dollar Amount'}
                </span>
              </button>
            </section>
          </div>
        )}
      </div>

      {/* ================= MODAL 1: CURIO FILTER & GLAZE COLORWAY ================= */}
      <CyberDialog
        open={giftFiltersOpen}
        onClose={() => setGiftFiltersOpen(false)}
        title="Filter Curios & Preview Glaze"
      >
        <div className="stack-list">
          <div className="control-group-block">
            <span className="control-group-label">Filter by Curio Tier</span>
            <div className="filter-scroll-row">
              {CURIO_TIER_OPTIONS.map(([tk, tlbl, tIcon]) => (
                <button
                  key={tk}
                  type="button"
                  className={`mini-filter-btn btn-with-icon ${
                    tierFilter === tk ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setTierFilter(tk)
                  }}
                >
                  <CyberIcon name={tIcon} size={13} />
                  <span>{tlbl}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="control-group-block">
            <span className="control-group-label">
              Catalog Preview Glaze:{' '}
              <strong style={{ color: activePreviewColor.hex }}>
                {activePreviewColor.label}
              </strong>
            </span>
            <div className="color-swatch-row">
              {boot.catalog.colors.map((cv) => (
                <button
                  key={cv.key}
                  type="button"
                  className={`curio-color-dot-btn ${
                    previewColorKey === cv.key ? 'is-active' : ''
                  }`}
                  style={{
                    background: `linear-gradient(135deg, ${cv.hex}, ${cv.secondary})`,
                    boxShadow:
                      previewColorKey === cv.key
                        ? `0 0 0 2px #fff, 0 0 12px ${cv.glow}`
                        : undefined,
                  }}
                  title={cv.label}
                  aria-label={`Preview ${cv.label}`}
                  onClick={() => {
                    triggerHaptic('select')
                    setPreviewColorKey(cv.key)
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </CyberDialog>

      {/* ================= MODAL 2: CITIZEN TITLE TIER FILTER ================= */}
      <CyberDialog
        open={titleFiltersOpen}
        onClose={() => setTitleFiltersOpen(false)}
        title="Filter Citizen Titles"
      >
        <div className="control-group-block">
          <span className="control-group-label">Select Tier or Ownership</span>
          <div className="filter-scroll-row">
            {titleTierOptions.map(([tk, tl]) => (
              <button
                key={tk}
                type="button"
                className={`mini-filter-btn ${
                  titleTierFilter === tk ? 'active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setTitleTierFilter(tk)
                  setTitleFiltersOpen(false)
                }}
              >
                {tl}
              </button>
            ))}
          </div>
        </div>
      </CyberDialog>

      {/* ================= MODAL 3: DONATION HISTORY ================= */}
      <CyberDialog
        open={donateHistoryOpen && Boolean(donateStatus)}
        onClose={() => setDonateHistoryOpen(false)}
        title="Your Donation History"
      >
        {donateStatus && (
          <div className="stack-list">
            <div className="economy-pulse-grid pulse-grid-2col">
              <div className="pulse-tile">
                <span className="pulse-lbl">Your Total Donated</span>
                <strong>${donateStatus.total_usd.toLocaleString()}</strong>
              </div>
              <div className="pulse-tile">
                <span className="pulse-lbl">CXP Gifted</span>
                <strong>+{donateStatus.total_cxp.toLocaleString()}</strong>
              </div>
            </div>
            <div className="donate-history-list">
              {donateStatus.recent.map((item) => (
                <div key={item.session_id} className="donate-history-row">
                  <div>
                    <strong>${item.amount_usd.toLocaleString()} USD</strong>
                    <span className="tiny-hint">
                      {' '}
                      &bull;{' '}
                      {item.completed_at
                        ? new Date(item.completed_at).toLocaleDateString()
                        : 'Completed'}
                      {!item.livemode ? ' (Test)' : ''}
                    </span>
                  </div>
                  <span className="pill-badge">
                    +{item.cxp_reward.toLocaleString()} CXP
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CyberDialog>

      {/* ================= MODAL 4: BUY OR GIFT CURIO INSPECTOR ================= */}
      <CyberDialog
        open={Boolean(selectedCurio)}
        onClose={() => setSelectedCurio(null)}
        badge={
          selectedCurio ? (
            <span className="pill-badge">
              #{String(selectedCurio.number).padStart(2, '0')} •{' '}
              {selectedCurio.tier_label}
            </span>
          ) : undefined
        }
        title={selectedCurio?.name ?? 'Curio Details'}
        footer={
          selectedCurio ? (
            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              disabled={
                busy ||
                boot.cxp < selectedCurio.price_cxp ||
                (buyMode === 'gift' && !recipientId)
              }
              onClick={() => void handleConfirmPurchase()}
            >
              <CyberIcon
                name={buyMode === 'gift' ? 'gift' : 'diamond'}
                size={16}
              />
              <span>
                {boot.cxp < selectedCurio.price_cxp
                  ? `Need ${selectedCurio.price_cxp.toLocaleString()} CXP (Have ${boot.cxp.toLocaleString()})`
                  : buyMode === 'gift'
                    ? chosenMember
                      ? `Send Gift to ${chosenMember.display_name} (${selectedCurio.price_cxp.toLocaleString()} CXP)`
                      : 'Select a Recipient Above'
                    : `Collect for ${selectedCurio.price_cxp.toLocaleString()} CXP`}
              </span>
            </button>
          ) : undefined
        }
      >
        {selectedCurio && (
          <div className="stack-list">
            <div className="curio-modal-hero">
              <CurioArtIcon
                shapeId={selectedCurio.shape_id}
                icon={selectedCurio.icon}
                colorHex={activeModalColor.hex}
                colorSecondary={activeModalColor.secondary}
                colorGlow={activeModalColor.glow}
                size="lg"
              />
              <p className="tiny-hint">{selectedCurio.description}</p>
            </div>

            {/* 8 Color Variant Picker */}
            <div className="control-group-block">
              <span className="control-group-label">
                Select Color Variant:{' '}
                <strong style={{ color: activeModalColor.hex }}>
                  {activeModalColor.label}
                </strong>
              </span>
              <div className="color-swatch-row">
                {boot.catalog.colors.map((cv) => (
                  <button
                    key={cv.key}
                    type="button"
                    className={`curio-color-dot-btn ${
                      modalColorKey === cv.key ? 'is-active' : ''
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${cv.hex}, ${cv.secondary})`,
                      boxShadow:
                        modalColorKey === cv.key
                          ? `0 0 0 2px #fff, 0 0 12px ${cv.glow}`
                          : undefined,
                    }}
                    title={cv.label}
                    aria-label={cv.label}
                    onClick={() => {
                      triggerHaptic('select')
                      setModalColorKey(cv.key)
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Gift vs Buy for Self Toggle */}
            <div className="toggle-pill-group wide-mode-switch">
              <button
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  buyMode === 'gift' ? 'active' : ''
                }`}
                onClick={() => setBuyMode('gift')}
              >
                <CyberIcon name="gift" size={14} />
                <span>Gift to Member</span>
              </button>
              <button
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  buyMode === 'self' ? 'active' : ''
                }`}
                onClick={() => setBuyMode('self')}
              >
                <CyberIcon name="diamond" size={14} />
                <span>Buy for My Cabinet</span>
              </button>
            </div>

            {buyMode === 'gift' && (
              <div className="target-picker-panel">
                <input
                  type="search"
                  className="text-search-input"
                  placeholder="Search recipient member..."
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                />
                <div className="target-member-scroll">
                  {giftableMembers.slice(0, 24).map((m) => (
                    <button
                      key={m.user_id}
                      type="button"
                      className={`target-member-row ${
                        recipientId === m.user_id ? 'is-selected' : ''
                      }`}
                      onClick={() => {
                        triggerHaptic('select')
                        setRecipientId(m.user_id)
                      }}
                    >
                      <strong>{m.display_name}</strong>
                      <span className="muted-tag">Lvl {m.level}</span>
                    </button>
                  ))}
                </div>

                <label htmlFor={giftNoteInputId} className="control-group-label">
                  Optional Gift Note (shown on shelf &amp; group chat):
                </label>
                <input
                  id={giftNoteInputId}
                  type="text"
                  maxLength={160}
                  className="text-search-input"
                  placeholder="Write a short note (max 160 chars)..."
                  value={giftNote}
                  onChange={(e) => setGiftNote(e.target.value)}
                />
              </div>
            )}
          </div>
        )}
      </CyberDialog>
    </div>
  )
}
