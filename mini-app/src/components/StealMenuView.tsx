import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { stealApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import type {
  StealBootstrapPayload,
  StealConsumableKey,
  StealExecutionResult,
  StealUpgradeTrackKey,
} from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

export type StealSubTab = 'heist' | 'defenses' | 'upgrades' | 'ranks'

interface StealMenuViewProps {
  activePage: StealSubTab
  myUserId: number
  initialTargetUserId?: number | null
  onClearInitialTarget?: () => void
  onLiveCxpChange: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${String(rem).padStart(2, '0')}s`
  return `${rem}s`
}

export function StealMenuView({
  activePage,
  myUserId,
  initialTargetUserId = null,
  onClearInitialTarget,
  onLiveCxpChange,
  onOpenProfile,
  onShowToast,
}: StealMenuViewProps) {
  const targetSearchId = useId()
  const [boot, setBoot] = useState<StealBootstrapPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [heistMode, setHeistMode] = useState<'random' | 'targeted'>('random')
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null)
  const [targetSearch, setTargetSearch] = useState('')
  const [lastResult, setLastResult] = useState<StealExecutionResult | null>(null)
  const [targetPickerOpen, setTargetPickerOpen] = useState(false)
  const [heistLogOpen, setHeistLogOpen] = useState(false)
  const [defenseRulesOpen, setDefenseRulesOpen] = useState(false)

  const [liveCooldownSec, setLiveCooldownSec] = useState(0)
  const [liveHalfShieldSec, setLiveHalfShieldSec] = useState(0)

  const loadState = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true)
        const res = await stealApi.state()
        setBoot(res)
        setErr(null)
        setLiveCooldownSec(res.state.remaining_cooldown_sec)
        setLiveHalfShieldSec(res.state.half_shield_remaining_sec)
        onLiveCxpChange(res.state.cxp)
      } catch (e) {
        if (!silent) {
          setErr(e instanceof Error ? e.message : 'Failed to load Stealing Hub.')
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [onLiveCxpChange],
  )

  useEffect(() => {
    void loadState(false)
  }, [loadState])

  useEffect(() => {
    if (initialTargetUserId && initialTargetUserId !== myUserId) {
      setHeistMode('targeted')
      setSelectedTargetId(initialTargetUserId)
      onClearInitialTarget?.()
    }
  }, [initialTargetUserId, myUserId, onClearInitialTarget])

  // Live 1s countdown tickers for cooldown & 50% dampener field
  useEffect(() => {
    if (liveCooldownSec <= 0 && liveHalfShieldSec <= 0) return
    const id = window.setInterval(() => {
      setLiveCooldownSec((prev) => Math.max(0, prev - 1))
      setLiveHalfShieldSec((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [liveCooldownSec, liveHalfShieldSec])

  const filteredTargets = useMemo(() => {
    const list = boot?.targets ?? []
    const q = targetSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (t) =>
        t.display_name.toLowerCase().includes(q) ||
        (t.username && t.username.toLowerCase().includes(q)),
    )
  }, [boot?.targets, targetSearch])

  if (loading && !boot) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Calibrating stealth cloaks &amp; vault traps...</p>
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
            <span>{err || 'Could not load Stealing menu.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadState(false)}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const { state, catalog, recent_events } = boot
  const targetFee = catalog.target_fee_cxp || 50
  const selectedTarget =
    boot.targets.find((t) => t.user_id === selectedTargetId) ?? null

  const handleExecuteSteal = async () => {
    if (busy) return
    if (heistMode === 'targeted' && !selectedTargetId) {
      triggerHaptic('warning')
      onShowToast('Pick a target member below first!')
      return
    }
    try {
      setBusy(true)
      const res = await stealApi.execute(
        heistMode === 'targeted' ? selectedTargetId : null,
      )
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              targets: res.targets,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      setLiveCooldownSec(res.state.remaining_cooldown_sec)
      setLiveHalfShieldSec(res.state.half_shield_remaining_sec)
      onLiveCxpChange(res.state.cxp)
      setLastResult(res.result)

      if (res.result.outcome === 'trapped') {
        triggerHaptic('error')
        onShowToast(
          `IT'S A TRAP! ${res.result.target_name}'s Reversal Trap took ${res.result.reversed_amount.toLocaleString()} CXP from you!`,
        )
      } else if (res.result.outcome === 'shielded') {
        triggerHaptic('warning')
        onShowToast(
          `Blocked! ${res.result.target_name}'s Single-Use Aegis Shield absorbed your heist!`,
        )
      } else if (res.result.outcome === 'half_shielded') {
        triggerHaptic('success')
        onShowToast(
          `Stole +${res.result.stolen_amount.toLocaleString()} CXP from ${res.result.target_name} (50% dampened)!`,
        )
      } else {
        triggerHaptic('heavy')
        onShowToast(
          `Heist Success! Yoinked +${res.result.stolen_amount.toLocaleString()} CXP from ${res.result.target_name}!`,
        )
      }
      void loadState(true)
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Heist failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleBuyUpgrade = async (trackKey: StealUpgradeTrackKey) => {
    if (busy) return
    try {
      setBusy(true)
      const res = await stealApi.upgrade(trackKey)
      triggerHaptic('heavy')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              targets: res.targets,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      setLiveCooldownSec(res.state.remaining_cooldown_sec)
      setLiveHalfShieldSec(res.state.half_shield_remaining_sec)
      onLiveCxpChange(res.state.cxp)
      onShowToast(
        `Upgraded ${catalog.upgrades[trackKey].name} to Lv.${res.new_level}!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Upgrade failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleBuyConsumable = async (key: StealConsumableKey, qty = 1) => {
    if (busy) return
    try {
      setBusy(true)
      const res = await stealApi.buyItem(key, qty)
      triggerHaptic('success')
      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
      setLiveHalfShieldSec(res.state.half_shield_remaining_sec)
      onLiveCxpChange(res.state.cxp)
      const itemDef = catalog.consumables.find((c) => c.key === key)
      onShowToast(`Armed ${qty}x ${itemDef?.name ?? key}!`)
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Purchase failed.')
    } finally {
      setBusy(false)
    }
  }

  const statusPulseGrid = (
    <div className="economy-pulse-grid">
      <div className="pulse-tile">
        <span className="pulse-lbl">Heist Range</span>
        <strong>
          {state.min_steal}&ndash;{state.max_steal} CXP
        </strong>
      </div>
      <div className="pulse-tile">
        <span className="pulse-lbl">Cooldown</span>
        <strong className={liveCooldownSec > 0 ? 'neg-txt' : 'pos-txt'}>
          {liveCooldownSec > 0
            ? formatDuration(liveCooldownSec)
            : `Ready (${state.cooldown_minutes}m)`}
        </strong>
      </div>
      <div className="pulse-tile">
        <span className="pulse-lbl">Armed Defenses</span>
        <strong
          className="icon-inline-row"
          style={{ justifyContent: 'center' }}
        >
          <CyberIcon name="reversal-trap" size={15} />
          <span>{state.traps}</span>
          <span>&bull;</span>
          <CyberIcon name="aegis-shield" size={15} />
          <span>{state.single_shields}</span>
          {liveHalfShieldSec > 0 && (
            <>
              <span>&bull;</span>
              <CyberIcon name="dampener-field" size={15} />
            </>
          )}
        </strong>
      </div>
    </div>
  )

  return (
    <div className="bento-stage bento-fill bento-compact-h cyber-view-enter">
      {/* ================= PAGE 1: EXECUTE HEIST (SYMMETRICAL 2-COLUMN BENTO + TARGET/LOG MODALS) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-heist"
        className="bento-tabpanel"
        hidden={activePage !== 'heist'}
      >
        {activePage === 'heist' && (
          <div className="bento-stage bento-fill heist-main-bento">
            <section className="panel-card cyber-bracket-card bento-card">
              <div className="bento-card-header">
                <div className="row-between">
                  <div>
                    <span className="pill-badge">
                      Mini App &amp; Chat (<code>/steal</code>)
                    </span>
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="stealth" size={20} />
                      <span>Launch a CXP Heist</span>
                    </h2>
                  </div>
                  {recent_events.length > 0 && (
                    <button
                      type="button"
                      className="bento-modal-trigger heist-mobile-log-btn"
                      onClick={() => setHeistLogOpen(true)}
                    >
                      <CyberIcon name="history" size={14} />
                      <span>Log ({recent_events.length})</span>
                    </button>
                  )}
                </div>
              </div>

              {statusPulseGrid}

              <div className="toggle-pill-group wide-mode-switch">
                <button
                  type="button"
                  className={`mini-filter-btn btn-with-icon ${
                    heistMode === 'random' ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setHeistMode('random')
                  }}
                >
                  <CyberIcon name="dice" size={15} />
                  <span>Random Mark (0 CXP)</span>
                </button>
                <button
                  type="button"
                  className={`mini-filter-btn btn-with-icon ${
                    heistMode === 'targeted' ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setHeistMode('targeted')
                    if (!selectedTargetId) {
                      setTargetPickerOpen(true)
                    }
                  }}
                >
                  <CyberIcon name="target-reticle" size={16} />
                  <span>Targeted Mark ({targetFee} CXP)</span>
                </button>
              </div>

              {heistMode === 'targeted' && (
                <div className="heist-selected-target-bar">
                  <div className="icon-inline-row" style={{ minInlineSize: 0 }}>
                    <CyberIcon name="target-reticle" size={15} />
                    {selectedTarget ? (
                      <span className="truncate-1">
                        Mark: <strong>{selectedTarget.display_name}</strong> (
                        {selectedTarget.cxp.toLocaleString()} CXP)
                      </span>
                    ) : (
                      <span className="muted-copy">No target selected</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setTargetPickerOpen(true)}
                  >
                    {selectedTarget ? 'Change Mark' : 'Choose Mark'}
                  </button>
                </div>
              )}

              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                style={{ marginBlockStart: 'auto' }}
                disabled={
                  busy ||
                  liveCooldownSec > 0 ||
                  (heistMode === 'targeted' &&
                    (!selectedTargetId || state.cxp < targetFee))
                }
                onClick={() => void handleExecuteSteal()}
              >
                <CyberIcon
                  name={
                    liveCooldownSec > 0
                      ? 'hourglass'
                      : heistMode === 'targeted'
                        ? 'crosshair'
                        : 'dice'
                  }
                  size={16}
                />
                <span>
                  {liveCooldownSec > 0
                    ? `Getaway Cooldown (${formatDuration(liveCooldownSec)})`
                    : heistMode === 'targeted'
                      ? selectedTarget
                        ? state.cxp >= targetFee
                          ? `Steal from ${selectedTarget.display_name} (-${targetFee} CXP Fee)`
                          : `Need ${targetFee} CXP for Targeted Heist`
                        : 'Choose a Target Citizen First'
                      : `Steal ${state.min_steal}–${state.max_steal} CXP (Random Target)`}
                </span>
              </button>

              {lastResult && (
                <div
                  className={`heist-outcome-banner outcome-${lastResult.outcome}`}
                  role="status"
                >
                  {lastResult.outcome === 'trapped' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="reversal-trap" size={18} />
                        <span>
                          TRAP SPRUNG! -{lastResult.reversed_amount.toLocaleString()}{' '}
                          CXP to {lastResult.target_name}
                        </span>
                      </strong>
                    </>
                  )}
                  {lastResult.outcome === 'shielded' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="aegis-shield" size={18} />
                        <span>
                          AEGIS SHIELD BLOCKED HEIST vs. {lastResult.target_name}!
                        </span>
                      </strong>
                    </>
                  )}
                  {lastResult.outcome === 'half_shielded' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="dampener-field" size={18} />
                        <span>
                          50% DAMPENED: +{lastResult.stolen_amount.toLocaleString()}{' '}
                          CXP from {lastResult.target_name}!
                        </span>
                      </strong>
                    </>
                  )}
                  {lastResult.outcome === 'stolen' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="steal" size={18} />
                        <span>
                          CLEAN GETAWAY: +{lastResult.stolen_amount.toLocaleString()}{' '}
                          CXP from {lastResult.target_name}!
                        </span>
                      </strong>
                    </>
                  )}
                </div>
              )}
            </section>

            {/* Right Bento Column on Desktop: Stationary Live Heist Wire */}
            <section className="panel-card cyber-bracket-card bento-card heist-desktop-log-pane">
              <div className="bento-card-header">
                <div className="row-between">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="history" size={17} />
                    <span>Live Heist Wire ({recent_events.length})</span>
                  </h3>
                  <button
                    type="button"
                    className="btn-text btn-xs"
                    onClick={() => void loadState(true)}
                  >
                    Refresh
                  </button>
                </div>
              </div>

              {recent_events.length === 0 ? (
                <p className="empty-hint" style={{ marginBlock: 'auto' }}>
                  No recent heist events yet — execute a steal to light up the
                  wire!
                </p>
              ) : (
                <div className="bento-scroll-body">
                  <div className="stack-list">
                    {recent_events.map((ev) => (
                      <div key={ev.id} className="activity-feed-item">
                        <span>{ev.summary}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: PERMANENT STEAL UPGRADES (SYMMETRICAL 3-COLUMN BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-upgrades"
        className="bento-tabpanel"
        hidden={activePage !== 'upgrades'}
      >
        {activePage === 'upgrades' && (
          <div className="bento-stage bento-fit">
            <section className="panel-card cyber-bracket-card bento-card">
              <div className="bento-card-header">
                <div className="row-between">
                  <div>
                    <span className="pill-badge">
                      Range {state.min_steal}–{state.max_steal} CXP •{' '}
                      {state.cooldown_minutes}m Cooldown
                    </span>
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="bolt" size={20} />
                      <span>Permanent Thief Upgrades</span>
                    </h2>
                  </div>
                </div>
              </div>

              <div className="bento-scroll-body">
                <div className="steal-three-col-grid">
                  {(['max_steal', 'min_steal', 'cooldown'] as const).map(
                    (tKey) => {
                      const track = catalog.upgrades[tKey]
                      const curLvl =
                        tKey === 'max_steal'
                          ? state.max_steal_level
                          : tKey === 'min_steal'
                            ? state.min_steal_level
                            : state.cooldown_level
                      const curVal =
                        tKey === 'max_steal'
                          ? `${state.max_steal} CXP Max`
                          : tKey === 'min_steal'
                            ? `${state.min_steal} CXP Floor`
                            : `${state.cooldown_minutes}m Cooldown`
                      const isMaxed = curLvl >= track.max_level
                      const nextCost = isMaxed ? 0 : track.costs[curLvl]
                      const nextVal =
                        tKey === 'max_steal'
                          ? `${state.max_steal + (track.step_value || 50)} CXP Max`
                          : tKey === 'min_steal'
                            ? `${state.min_steal + (track.step_value || 30)} CXP Floor`
                            : `${state.cooldown_minutes - 5}m Cooldown`
                      const canAfford = !isMaxed && state.cxp >= nextCost

                      return (
                        <article key={tKey} className="upgrade-track-card">
                          <div className="row-between">
                            <div className="upgrade-track-title">
                              <span className="upgrade-icon" aria-hidden="true">
                                <CyberTokenIcon
                                  semanticKey={tKey}
                                  token={track.icon}
                                  size={22}
                                />
                              </span>
                              <div>
                                <h3 className="sub-heading">{track.name}</h3>
                                <div className="tiny-hint">
                                  Lv.{curLvl}/{track.max_level}
                                </div>
                              </div>
                            </div>
                            <span className="upgrade-stat-badge">{curVal}</span>
                          </div>

                          <p className="upgrade-desc">{track.description}</p>

                          <div className="upgrade-pips-row" aria-hidden="true">
                            {Array.from({ length: track.max_level }).map(
                              (_, idx) => (
                                <span
                                  key={idx}
                                  className={`upgrade-pip ${curLvl > idx ? 'filled' : ''}`}
                                />
                              ),
                            )}
                          </div>

                          {isMaxed ? (
                            <div className="maxed-pill-banner icon-inline-row">
                              <CyberIcon name="sparkle" size={14} />
                              <span>MAX LEVEL REACHED</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary btn-wide"
                              disabled={busy || !canAfford}
                              onClick={() => void handleBuyUpgrade(tKey)}
                            >
                              {canAfford
                                ? `Upgrade → ${nextVal} (${nextCost.toLocaleString()} CXP)`
                                : `Need ${nextCost.toLocaleString()} CXP`}
                            </button>
                          )}
                        </article>
                      )
                    },
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 3: SHIELDS, DAMPENERS & REVERSAL TRAPS (SYMMETRICAL 3-COLUMN BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-defenses"
        className="bento-tabpanel"
        hidden={activePage !== 'defenses'}
      >
        {activePage === 'defenses' && (
          <div className="bento-stage bento-fit">
            <section className="panel-card cyber-bracket-card bento-card">
              <div className="bento-card-header">
                <div className="row-between">
                  <div>
                    <span className="pill-badge">
                      Armed: {state.traps} Traps • {state.single_shields}{' '}
                      Shields
                      {liveHalfShieldSec > 0
                        ? ` • Dampener ${formatDuration(liveHalfShieldSec)}`
                        : ''}
                    </span>
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="aegis-shield" size={22} />
                      <span>Vault Shields &amp; Reversal Traps</span>
                    </h2>
                  </div>

                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setDefenseRulesOpen(true)}
                  >
                    <CyberIcon name="info" size={14} />
                    <span>Priority &amp; Rules</span>
                  </button>
                </div>
              </div>

              <div className="bento-scroll-body">
                <div className="steal-three-col-grid">
                  {catalog.consumables.map((item) => {
                    const canAfford = state.cxp >= item.cost_cxp
                    const canAfford3 = state.cxp >= item.cost_cxp * 3
                    const ownedCount =
                      item.kind === 'single_shield'
                        ? state.single_shields
                        : item.kind === 'trap'
                          ? state.traps
                          : null

                    return (
                      <article
                        key={item.key}
                        className={`slots-pack-card ${
                          item.kind === 'trap' ? 'is-popular-pack' : ''
                        }`}
                      >
                        <div className="row-between">
                          <div className="slots-pack-head">
                            <span
                              className="slots-pack-badge"
                              aria-hidden="true"
                            >
                              <CyberIcon
                                name={
                                  item.kind === 'trap'
                                    ? 'reversal-trap'
                                    : item.kind === 'single_shield'
                                      ? 'aegis-shield'
                                      : 'dampener-field'
                                }
                                size={34}
                              />
                            </span>
                            <div>
                              <div className="slots-pack-title-row">
                                <h3 className="sub-heading">{item.name}</h3>
                              </div>
                              <span className="pill-badge">{item.badge}</span>
                            </div>
                          </div>
                          <span className="slots-pack-amount">
                            {ownedCount !== null
                              ? `${ownedCount}/${item.max_stack ?? 25} Armed`
                              : liveHalfShieldSec > 0
                                ? `${formatDuration(liveHalfShieldSec)} Active`
                                : 'Ready'}
                          </span>
                        </div>

                        <p className="tiny-hint">{item.description}</p>

                        <div
                          className="defense-buy-btn-row"
                          style={{ marginBlockStart: 'auto' }}
                        >
                          <button
                            type="button"
                            className="btn-primary btn-wide"
                            disabled={busy || !canAfford}
                            onClick={() =>
                              void handleBuyConsumable(item.key, 1)
                            }
                          >
                            {canAfford
                              ? `Buy 1× (${item.cost_cxp.toLocaleString()} CXP)`
                              : `Need ${item.cost_cxp.toLocaleString()} CXP`}
                          </button>
                          {item.kind !== 'half_shield' && (
                            <button
                              type="button"
                              className="btn-secondary btn-compact"
                              disabled={busy || !canAfford3}
                              onClick={() =>
                                void handleBuyConsumable(item.key, 3)
                              }
                            >
                              3× ({(item.cost_cxp * 3).toLocaleString()})
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 4: CXP HEISTS LEADERBOARD (CENTERED BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-ranks"
        className="bento-tabpanel"
        hidden={activePage !== 'ranks'}
      >
        {activePage === 'ranks' && (
          <div className="bento-stage bento-fit">
            <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
              <div className="bento-card-header">
                <div className="row-between">
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="trophy" size={20} />
                    <span>CXP Heists Leaderboard</span>
                  </h2>
                  <span className="pill-badge">
                    {boot.leaderboard.length} Raiders
                  </span>
                </div>
              </div>
              {boot.leaderboard.length === 0 ? (
                <p className="empty-hint">
                  No heists completed yet — run a heist to top the board!
                </p>
              ) : (
                <div className="leaderboard-list bento-scroll-body">
                  {boot.leaderboard.map((row, idx) => (
                    <div
                      key={row.user_id}
                      className={`lb-row ${
                        Number(row.user_id) === Number(myUserId) ? 'lb-me' : ''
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
                        name={row.display_name}
                        size={32}
                      />
                      <div className="lb-user">
                        <div className="lb-name">
                          {onOpenProfile ? (
                            <button
                              type="button"
                              className="inline-profile-link-btn"
                              onClick={() => onOpenProfile(row.user_id)}
                            >
                              {row.display_name}
                            </button>
                          ) : (
                            row.display_name
                          )}
                        </div>
                        <div className="lb-sub">
                          {row.steals_succeeded} heists &bull;{' '}
                          {row.traps_triggered} traps sprung
                        </div>
                      </div>
                      <div className="lb-record">
                        <strong>
                          +{row.total_stolen_cxp.toLocaleString()} CXP
                        </strong>
                        <span>
                          +{row.trap_reversed_cxp.toLocaleString()} trap
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= MODAL: CHOOSE HEIST TARGET CITIZEN ================= */}
      <CyberDialog
        open={targetPickerOpen}
        onClose={() => setTargetPickerOpen(false)}
        badge={
          <span className="pill-badge">{targetFee} CXP Targeting Fee</span>
        }
        title="Select Target Citizen"
      >
        <label htmlFor={targetSearchId} className="visually-hidden">
          Search member name or username
        </label>
        <input
          id={targetSearchId}
          type="search"
          autoFocus
          className="text-search-input"
          placeholder="Search citizen name or @username..."
          value={targetSearch}
          onChange={(e) => setTargetSearch(e.target.value)}
        />
        <div className="stack-list">
          {filteredTargets.slice(0, 40).map((t) => {
            const isSel = selectedTargetId === t.user_id
            return (
              <button
                key={t.user_id}
                type="button"
                className={`target-member-row ${isSel ? 'is-selected' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setSelectedTargetId(t.user_id)
                  setHeistMode('targeted')
                  setTargetPickerOpen(false)
                }}
              >
                <div>
                  <strong>{t.display_name}</strong>{' '}
                  <span className="muted-tag">Lvl {t.level}</span>
                </div>
                <span className="target-cxp-tag">
                  {t.cxp.toLocaleString()} CXP
                </span>
              </button>
            )
          })}
        </div>
      </CyberDialog>

      {/* ================= MODAL: RECENT HEIST LOG (MOBILE) ================= */}
      <CyberDialog
        open={heistLogOpen}
        onClose={() => setHeistLogOpen(false)}
        badge={
          <span className="pill-badge">
            {recent_events.length} Recent Events
          </span>
        }
        title="Recent Heist Wire"
      >
        <div className="stack-list">
          {recent_events.map((ev) => (
            <div key={ev.id} className="activity-feed-item">
              <span>{ev.summary}</span>
            </div>
          ))}
        </div>
      </CyberDialog>

      {/* ================= MODAL: DEFENSE PRIORITY & RULES ================= */}
      <CyberDialog
        open={defenseRulesOpen}
        onClose={() => setDefenseRulesOpen(false)}
        badge={<span className="pill-badge">Vault Protection Mechanics</span>}
        title="Defense Priority Order"
      >
        <p className="muted-copy" style={{ lineHeight: 1.5 }}>
          Random shields are gone — every block or reversal is earned! When a
          thief targets you, armed defenses trigger in this priority order:
        </p>
        <ol className="rules-list" style={{ margin: 0 }}>
          <li>
            <strong>1. Uno-Reverse Vault Trap:</strong> Consumes 1 trap, blocks
            the heist, and reverses the steal so you pilfer CXP from the
            would-be thief!
          </li>
          <li>
            <strong>2. Single-Use Aegis Shield:</strong> Consumes 1 shield to
            block 100% of an incoming heist.
          </li>
          <li>
            <strong>3. Timed 50% Dampener Field:</strong> Operates continuously
            for its active duration, cutting every incoming heist in half.
          </li>
        </ol>
      </CyberDialog>
    </div>
  )
}
