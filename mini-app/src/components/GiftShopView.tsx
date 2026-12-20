import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  CurioCatalogItem,
  CurioColorVariant,
  GiftShopBootstrapPayload,
  OwnedCurioItem,
} from '../types'
import { CurioArtIcon } from './CurioArtIcon'
import { CyberIcon } from './CyberIcon'

export type GiftShopSubTab = 'shop' | 'shelf' | 'feed'

interface GiftShopViewProps {
  activePage: GiftShopSubTab
  myUserId: number
  initialRecipientUserId?: number | null
  onClearInitialRecipient?: () => void
  onLiveCxpChange: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

export function GiftShopView({
  activePage,
  myUserId,
  initialRecipientUserId = null,
  onClearInitialRecipient,
  onLiveCxpChange,
  onOpenProfile,
  onShowToast,
}: GiftShopViewProps) {
  const searchInputId = useId()
  const giftNoteInputId = useId()
  const regiftNoteInputId = useId()

  const [boot, setBoot] = useState<GiftShopBootstrapPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [tierFilter, setTierFilter] = useState<string>('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [previewColorKey, setPreviewColorKey] = useState<string>('symm_lime')

  // Buy / Gift Modal (<dialog>)
  const [selectedCurio, setSelectedCurio] = useState<CurioCatalogItem | null>(
    null,
  )
  const [modalColorKey, setModalColorKey] = useState<string>('symm_lime')
  const [buyMode, setBuyMode] = useState<'gift' | 'self'>('gift')
  const [recipientId, setRecipientId] = useState<number | null>(null)
  const [memberQuery, setMemberQuery] = useState('')
  const [giftNote, setGiftNote] = useState('')
  const buyDialogRef = useRef<HTMLDialogElement | null>(null)

  // Re-Gift Owned Curio Modal (<dialog>)
  const [regiftTargetCurio, setRegiftTargetCurio] =
    useState<OwnedCurioItem | null>(null)
  const regiftDialogRef = useRef<HTMLDialogElement | null>(null)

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
          setErr(e instanceof Error ? e.message : 'Failed to load Curio Gift Shop.')
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [onLiveCxpChange],
  )

  useEffect(() => {
    void loadShop(false)
  }, [loadShop])

  useEffect(() => {
    if (initialRecipientUserId && initialRecipientUserId !== myUserId) {
      setRecipientId(initialRecipientUserId)
      setBuyMode('gift')
      onClearInitialRecipient?.()
    }
  }, [initialRecipientUserId, myUserId, onClearInitialRecipient])

  useEffect(() => {
    const dlg = buyDialogRef.current
    if (!dlg) return
    if (selectedCurio) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [selectedCurio])

  useEffect(() => {
    const dlg = regiftDialogRef.current
    if (!dlg) return
    if (regiftTargetCurio) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [regiftTargetCurio])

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

  const ownedCountByKey = useMemo(() => {
    const m = new Map<string, number>()
    for (const item of boot?.my_curios ?? []) {
      m.set(item.curio_key, (m.get(item.curio_key) ?? 0) + 1)
    }
    return m
  }, [boot?.my_curios])

  if (loading && !boot) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Polishing 64 curios &amp; 8 neon glazes...</p>
        </section>
      </div>
    )
  }

  if (err || !boot) {
    return (
      <div className="tab-panel-inner">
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

  const handleConfirmRegift = async () => {
    if (!regiftTargetCurio || !recipientId || busy) {
      triggerHaptic('warning')
      onShowToast('Select a recipient member first!')
      return
    }
    try {
      setBusy(true)
      const res = await socialApi.regiftCurio({
        curioInstanceId: regiftTargetCurio.instance_id,
        recipientUserId: recipientId,
        giftMessage: giftNote.trim() || null,
      })
      triggerHaptic('heavy')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              my_curios: res.my_curios,
              recent_gifts: res.recent_gifts,
            }
          : prev,
      )
      onShowToast(
        `Gifted your ${regiftTargetCurio.color_label} ${regiftTargetCurio.name} to ${res.recipient_name}!`,
      )
      setRegiftTargetCurio(null)
      setGiftNote('')
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Re-gift failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="tab-panel-inner">
      {/* ================= PAGE 1: 64-OBJECT CURIO BOUTIQUE ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-shop"
        hidden={activePage !== 'shop'}
      >
        {activePage === 'shop' && (
          <div className="tab-panel-inner cyber-view-enter">
            <div className="cyber-hero-card">
              <img
                src="/assets/banner-curio-shop.webp"
                alt="symm.city Curio Gift Shop"
                className="cyber-hero-img"
                decoding="async"
              />
              <div className="cyber-hero-overlay">
                <div className="cyber-hero-title-row">
                  <CyberIcon name="shop" size={46} className="cyber-hero-emblem" />
                  <div>
                    <div className="cyber-kicker">64 CURIOS &times; 8 NEON GLAZES</div>
                    <h2 className="cyber-hero-title">symm.city Gift Shop</h2>
                    <p className="cyber-hero-sub">
                      Send custom neon curios to fellow citizens or display them in your Cabinet.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <section className="panel-card cyber-bracket-card">
              <div className="row-between">
                <span className="pill-badge">512 Collectible Combinations</span>
                <span className="hud-chip icon-inline-row">
                  <CyberIcon name="diamond" size={13} />
                  <span>{ownedCountByKey.size}/64 Owned</span>
                </span>
              </div>

              {chosenMember && (
                <div className="compare-ready-banner">
                  <span className="icon-inline-row">
                    <CyberIcon name="gift" size={15} />
                    <span>
                      Gifting to: <strong>{chosenMember.display_name}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    onClick={() => setRecipientId(null)}
                  >
                    Clear
                  </button>
                </div>
              )}

              {/* Live Global Color Variant Preview Bar */}
              <div className="control-group-block">
                <span className="control-group-label">
                  Preview Colorway:{' '}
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

              {/* Price Tier Filter */}
              <div className="filter-scroll-row">
                {(
                  [
                    ['ALL', 'All 64', 'sparkle'],
                    ['pocket', 'Pocket', 'coin'],
                    ['studio', 'Studio', 'music'],
                    ['artisan', 'Artisan', 'diamond'],
                    ['relic', 'Relic', 'bank'],
                    ['monument', 'Monument', 'crown'],
                    ['mythic', 'Mythic', 'vortex'],
                  ] as const
                ).map(([tk, tlbl, tIcon]) => (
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

              <div className="lb-search-row">
                <label htmlFor={searchInputId} className="visually-hidden">
                  Search 64 curios
                </label>
                <input
                  id={searchInputId}
                  type="search"
                  className="text-search-input"
                  placeholder="Search curios (beagle, synth, butterfly, E8...)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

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
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: MY CURIO CABINET & RE-GIFTING ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-shelf"
        hidden={activePage !== 'shelf'}
      >
        {activePage === 'shelf' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="shop" size={22} />
                <span>My Curio Cabinet ({boot.my_curios.length})</span>
              </h2>
              <p className="muted-copy">
                Unique Designs Collected: <strong>{ownedCountByKey.size}/64</strong> •
                Tap any curio on your shelf to gift it to another member!
              </p>

              {boot.my_curios.length === 0 ? (
                <p className="empty-hint">
                  Your shelf is empty — browse the 64 curios in the Boutique tab to
                  start collecting or gifting!
                </p>
              ) : (
                <div className="curio-cabinet-list">
                  {boot.my_curios.map((c) => (
                    <article key={c.instance_id} className="curio-owned-row">
                      <CurioArtIcon
                        shapeId={c.shape_id}
                        icon={c.icon}
                        colorHex={c.color_hex}
                        colorSecondary={c.color_secondary}
                        colorGlow={c.color_glow}
                        size="sm"
                      />
                      <div className="curio-owned-meta">
                        <strong>
                          {c.name}{' '}
                          <span
                            className="muted-tag"
                            style={{ color: c.color_hex }}
                          >
                            • {c.color_label}
                          </span>
                        </strong>
                        <span className="tiny-hint">
                          {c.tier_label} ({c.price_cxp.toLocaleString()} CXP)
                          {c.gifted_by_name
                            ? ` • From ${c.gifted_by_name}`
                            : ' • Self-Collected'}
                        </span>
                        {c.gift_message && (
                          <div className="curio-gift-note-quote">
                            “{c.gift_message}”
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-secondary btn-xs btn-with-icon"
                        onClick={() => {
                          triggerHaptic('select')
                          setGiftNote('')
                          setRegiftTargetCurio(c)
                        }}
                      >
                        <CyberIcon name="gift" size={13} />
                        <span>Gift</span>
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 3: LIVE COMMUNITY GIFT FEED ================= */}
      <div
        role="tabpanel"
        aria-labelledby="shop-tab-feed"
        hidden={activePage !== 'feed'}
      >
        {activePage === 'feed' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="heart" size={20} />
                <span>Recent Community Gifts</span>
              </h2>
              {boot.recent_gifts.length === 0 ? (
                <p className="empty-hint">
                  Be the first to surprise someone in <strong>@symmcity</strong> with
                  a curio gift!
                </p>
              ) : (
                <div className="curio-cabinet-list">
                  {boot.recent_gifts.map((g) => (
                    <article key={g.instance_id} className="curio-owned-row">
                      <CurioArtIcon
                        shapeId={g.shape_id}
                        icon={g.icon}
                        colorHex={g.color_hex}
                        colorSecondary={g.color_secondary}
                        colorGlow={g.color_glow}
                        size="sm"
                      />
                      <div className="curio-owned-meta">
                        <div>
                          <button
                            type="button"
                            className="inline-profile-link-btn"
                            onClick={() =>
                              g.gifted_by_user_id &&
                              onOpenProfile?.(g.gifted_by_user_id)
                            }
                          >
                            {g.gifted_by_name || 'A Member'}
                          </button>{' '}
                          →{' '}
                          <button
                            type="button"
                            className="inline-profile-link-btn"
                            onClick={() => onOpenProfile?.(g.owner_user_id)}
                          >
                            {g.recipient_name || 'Member'}
                          </button>
                        </div>
                        <span className="tiny-hint">
                          <strong style={{ color: g.color_hex }}>
                            {g.color_label} {g.name}
                          </strong>{' '}
                          ({g.price_cxp.toLocaleString()} CXP)
                        </span>
                        {g.gift_message && (
                          <div className="curio-gift-note-quote">
                            “{g.gift_message}”
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= NATIVE <dialog>: BUY OR GIFT CURIO INSPECTOR ================= */}
      <dialog
        ref={buyDialogRef}
        className="triad-modal"
        aria-labelledby="curio-buy-modal-title"
        onClose={() => setSelectedCurio(null)}
      >
        {selectedCurio && (
          <div className="modal-inner slots-paytable-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">
                #{String(selectedCurio.number).padStart(2, '0')} •{' '}
                {selectedCurio.tier_label}
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close curio details"
                onClick={() => setSelectedCurio(null)}
              >
                <CyberIcon name="close" size={16} />
              </button>
            </div>

            <div className="curio-modal-hero">
              <CurioArtIcon
                shapeId={selectedCurio.shape_id}
                icon={selectedCurio.icon}
                colorHex={activeModalColor.hex}
                colorSecondary={activeModalColor.secondary}
                colorGlow={activeModalColor.glow}
                size="lg"
              />
              <div>
                <h1 id="curio-buy-modal-title" className="modal-heading">
                  {selectedCurio.name}
                </h1>
                <p className="tiny-hint">{selectedCurio.description}</p>
              </div>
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
              <CyberIcon name={buyMode === 'gift' ? 'gift' : 'diamond'} size={16} />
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
          </div>
        )}
      </dialog>

      {/* ================= NATIVE <dialog>: RE-GIFT OWNED CURIO ================= */}
      <dialog
        ref={regiftDialogRef}
        className="triad-modal"
        aria-labelledby="curio-regift-title"
        onClose={() => setRegiftTargetCurio(null)}
      >
        {regiftTargetCurio && (
          <div className="modal-inner slots-paytable-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">0 CXP &bull; Re-Gift from Your Shelf</span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close re-gift dialog"
                onClick={() => setRegiftTargetCurio(null)}
              >
                <CyberIcon name="close" size={16} />
              </button>
            </div>
            <h1 id="curio-regift-title" className="modal-heading icon-inline-row">
              <CyberIcon name="gift" size={20} />
              <span>
                Gift {regiftTargetCurio.color_label} {regiftTargetCurio.name}
              </span>
            </h1>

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
              <label htmlFor={regiftNoteInputId} className="control-group-label">
                Optional Gift Note:
              </label>
              <input
                id={regiftNoteInputId}
                type="text"
                maxLength={160}
                className="text-search-input"
                placeholder="Add a note..."
                value={giftNote}
                onChange={(e) => setGiftNote(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              disabled={busy || !recipientId}
              onClick={() => void handleConfirmRegift()}
            >
              <CyberIcon name="gift" size={16} />
              <span>
                {chosenMember
                  ? `Send to ${chosenMember.display_name}`
                  : 'Select a Recipient Above'}
              </span>
            </button>
          </div>
        )}
      </dialog>
    </div>
  )
}
