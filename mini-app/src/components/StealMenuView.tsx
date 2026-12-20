import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { stealApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  StealBootstrapPayload,
  StealConsumableKey,
  StealExecutionResult,
  StealUpgradeTrackKey,
} from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

export type StealSubTab = 'heist' | 'upgrades' | 'defenses' | 'ranks'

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

  const { state, catalog, leaderboard, recent_events } = boot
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

  return (
    <div className="tab-panel-inner cyber-view-enter">
      {/* Cyberpunk Heist Vault Banner */}
      <div className="cyber-hero-card">
        <img
          src="/assets/banner-steal-vault.webp"
          alt="Cyber Heist Vault"
          className="cyber-hero-img"
          decoding="async"
        />
        <div className="cyber-hero-overlay">
          <div className="cyber-hero-title-row">
            <CyberIcon name="steal" size={46} className="cyber-hero-emblem" />
            <div>
              <div className="cyber-kicker">HEIST SYNDICATE &amp; COUNTER-DEFENSES</div>
              <h2 className="cyber-hero-title">Steal &amp; Vault Traps</h2>
              <p className="cyber-hero-sub">
                Upgrade heist haul up to 200 CXP, snipe specific marks, or arm Uno-Reverse Traps.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Persistent Top Heist Status & Active Defenses Strip */}
      <section className="panel-card steal-status-hero cyber-bracket-card">
        <div className="economy-pulse-grid">
          <div className="pulse-tile">
            <span className="pulse-lbl">Heist Roll</span>
            <strong>
              {state.min_steal}&ndash;{state.max_steal} CXP
            </strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Cooldown</span>
            <strong className={liveCooldownSec > 0 ? 'neg-txt' : 'pos-txt'}>
              {liveCooldownSec > 0
                ? formatDuration(liveCooldownSec)
                : `READY (${state.cooldown_minutes}m)`}
            </strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Armed Defenses</span>
            <strong className="icon-inline-row" style={{ justifyContent: 'center' }}>
              <CyberIcon name="reversal-trap" size={16} />
              <span>{state.traps}</span>
              <span>&bull;</span>
              <CyberIcon name="aegis-shield" size={16} />
              <span>{state.single_shields}</span>
            </strong>
          </div>
        </div>

        <div className="steal-defense-pills-row">
          <span className={`defense-chip icon-inline-row ${state.traps > 0 ? 'armed-trap' : ''}`}>
            <CyberIcon name="reversal-trap" size={15} />
            <span>
              {state.traps} Reversal {state.traps === 1 ? 'Trap' : 'Traps'}
            </span>
          </span>
          <span
            className={`defense-chip icon-inline-row ${
              state.single_shields > 0 ? 'armed-shield' : ''
            }`}
          >
            <CyberIcon name="aegis-shield" size={15} />
            <span>
              {state.single_shields} Single-Use{' '}
              {state.single_shields === 1 ? 'Shield' : 'Shields'}
            </span>
          </span>
          <span
            className={`defense-chip icon-inline-row ${
              liveHalfShieldSec > 0 ? 'armed-dampener' : ''
            }`}
          >
            <CyberIcon name="dampener-field" size={15} />
            <span>
              50% Dampener:{' '}
              {liveHalfShieldSec > 0
                ? `${formatDuration(liveHalfShieldSec)} left`
                : 'Inactive'}
            </span>
          </span>
        </div>
      </section>

      {/* ================= PAGE 1: EXECUTE HEIST (RANDOM OR 50-CXP TARGETED) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-heist"
        hidden={activePage !== 'heist'}
      >
        {activePage === 'heist' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <span className="pill-badge">
                Works in Mini App &amp; Chat (<code>/steal</code> or{' '}
                <code>/steal @user</code>)
              </span>
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="stealth" size={20} />
                <span>Launch a CXP Heist</span>
              </h2>
              <p className="muted-copy">
                Steal <strong>{state.min_steal}&ndash;{state.max_steal} CXP</strong> every{' '}
                <strong>{state.cooldown_minutes} minutes</strong>! Random steals are
                free, or pay <strong>{targetFee} CXP</strong> to pick your exact mark.
                Watch out for armed <strong>Reversal Traps</strong> &amp;{' '}
                <strong>Shields</strong>!
              </p>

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
                  }}
                >
                  <CyberIcon name="target-reticle" size={16} />
                  <span>Targeted Mark ({targetFee} CXP Fee)</span>
                </button>
              </div>

              {heistMode === 'targeted' && (
                <div className="target-picker-panel">
                  <label htmlFor={targetSearchId} className="control-group-label">
                    Choose Target Member ({targetFee} CXP fee deducted up-front):
                  </label>
                  <input
                    id={targetSearchId}
                    type="search"
                    className="text-search-input"
                    placeholder="Search member name or @username..."
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                  />
                  <div className="target-member-scroll">
                    {filteredTargets.slice(0, 25).map((t) => {
                      const isSel = selectedTargetId === t.user_id
                      return (
                        <button
                          key={t.user_id}
                          type="button"
                          className={`target-member-row ${isSel ? 'is-selected' : ''}`}
                          onClick={() => {
                            triggerHaptic('select')
                            setSelectedTargetId(t.user_id)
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
                </div>
              )}

              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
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
                        : 'Select a Target Member Above'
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
                        <CyberIcon name="reversal-trap" size={20} />
                        <span>UNO-REVERSE VAULT TRAP TRIGGERED!</span>
                      </strong>
                      <p>
                        <strong>{lastResult.target_name}</strong> had a Reversal Trap
                        armed &mdash; you lost{' '}
                        <strong>
                          -{lastResult.reversed_amount.toLocaleString()} CXP
                        </strong>{' '}
                        straight into their vault!
                      </p>
                    </>
                  )}
                  {lastResult.outcome === 'shielded' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="aegis-shield" size={20} />
                        <span>SINGLE-USE AEGIS SHIELD SHATTERED!</span>
                      </strong>
                      <p>
                        <strong>{lastResult.target_name}</strong>&apos;s purchased Aegis
                        Shield blocked 100% of your heist!
                      </p>
                    </>
                  )}
                  {lastResult.outcome === 'half_shielded' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="dampener-field" size={20} />
                        <span>
                          50% DAMPENED HEIST: +
                          {lastResult.stolen_amount.toLocaleString()} CXP!
                        </span>
                      </strong>
                      <p>
                        Stole from <strong>{lastResult.target_name}</strong> (their
                        Timed Dampener Field protected{' '}
                        {lastResult.protected_amount.toLocaleString()} CXP).
                      </p>
                    </>
                  )}
                  {lastResult.outcome === 'stolen' && (
                    <>
                      <strong className="icon-inline-row">
                        <CyberIcon name="steal" size={20} />
                        <span>
                          CLEAN GETAWAY: +
                          {lastResult.stolen_amount.toLocaleString()} CXP!
                        </span>
                      </strong>
                      <p>
                        Pilfered from <strong>{lastResult.target_name}</strong>
                        {lastResult.targeted
                          ? ` (${lastResult.fee_paid_cxp} CXP targeting fee paid)`
                          : ''}
                        !
                      </p>
                    </>
                  )}
                </div>
              )}
            </section>

            {/* Recent Heist Wire */}
            <section className="panel-card">
              <h3 className="sub-heading icon-inline-row">
                <CyberIcon name="broadcast" size={16} />
                <span>Recent City Heist Wire</span>
              </h3>
              {recent_events.length === 0 ? (
                <p className="empty-hint">
                  No Mini App heists logged yet — pull the first job above!
                </p>
              ) : (
                <div className="activity-feed-list">
                  {recent_events.map((ev) => (
                    <div key={ev.id} className="activity-feed-item">
                      <span>{ev.summary}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: PERMANENT STEAL UPGRADES ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-upgrades"
        hidden={activePage !== 'upgrades'}
      >
        {activePage === 'upgrades' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <span className="pill-badge">Applies to Both Mini App &amp; /steal</span>
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="bolt" size={20} />
                <span>Permanent Thief Upgrades</span>
              </h2>
              <p className="muted-copy">
                Raise your maximum steal ceiling up to <strong>200 CXP</strong>, lift
                your guaranteed floor up to <strong>50 CXP</strong>, and shave your
                getaway cooldown down to <strong>30 minutes</strong>!
              </p>

              <div className="clicker-upgrades-list">
                {(['max_steal', 'min_steal', 'cooldown'] as const).map((tKey) => {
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
                      ? `${state.max_steal + 10} CXP Max`
                      : tKey === 'min_steal'
                        ? `${state.min_steal + 5} CXP Floor`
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
                        {Array.from({ length: track.max_level }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`upgrade-pip ${curLvl > idx ? 'filled' : ''}`}
                          />
                        ))}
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
                            : `Need ${nextCost.toLocaleString()} CXP (Next: ${nextVal})`}
                        </button>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 3: SHIELDS, DAMPENERS & REVERSAL TRAPS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-defenses"
        hidden={activePage !== 'defenses'}
      >
        {activePage === 'defenses' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <span className="pill-badge">
                Priority: 1. Reversal Trap &rarr; 2. Single Shield &rarr; 3. 50% Dampener
              </span>
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="aegis-shield" size={24} />
                <span>Vault Shields &amp; Reversal Traps</span>
              </h2>
              <p className="muted-copy">
                Random shields are gone — every block or reversal is earned! Arm{' '}
                <strong>Uno-Reverse Traps</strong> to steal CXP back from thieves,{' '}
                <strong>Single-Use Shields</strong> for 100% blocks, or{' '}
                <strong>Timed Dampener Fields</strong> for multi-use 50% protection.
              </p>

              <div className="slots-pack-grid">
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
                          <span className="slots-pack-badge" aria-hidden="true">
                            <CyberIcon
                              name={
                                item.kind === 'trap'
                                  ? 'reversal-trap'
                                  : item.kind === 'single_shield'
                                    ? 'aegis-shield'
                                    : 'dampener-field'
                              }
                              size={36}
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

                      <div className="defense-buy-btn-row">
                        <button
                          type="button"
                          className="btn-primary btn-wide"
                          disabled={busy || !canAfford}
                          onClick={() => void handleBuyConsumable(item.key, 1)}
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
                            onClick={() => void handleBuyConsumable(item.key, 3)}
                          >
                            3× ({(item.cost_cxp * 3).toLocaleString()})
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 4: MASTER THIEVES & TRAP-MASTERS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="steal-tab-ranks"
        hidden={activePage !== 'ranks'}
      >
        {activePage === 'ranks' && (
          <div className="tab-panel-inner">
            <section className="panel-card cyber-bracket-card">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="trophy" size={20} />
                <span>Master Thieves &amp; Trap-Masters</span>
              </h2>
              <p className="muted-copy">
                Your Stats: <strong>{state.steals_succeeded}</strong> Steals (+
                <strong>{state.total_stolen_cxp.toLocaleString()}</strong> CXP) •{' '}
                <strong>{state.traps_triggered}</strong> Traps Sprung (+
                <strong>{state.trap_reversed_cxp.toLocaleString()}</strong> CXP) •{' '}
                <strong>{state.shields_triggered}</strong> Full Blocks
              </p>

              {leaderboard.length === 0 ? (
                <p className="empty-hint">
                  Execute a heist or arm a trap to claim #1 on the board!
                </p>
              ) : (
                <div className="leaderboard-list">
                  {leaderboard.map((row) => (
                    <div
                      key={row.user_id}
                      className={`lb-row ${row.user_id === myUserId ? 'lb-me' : ''}`}
                    >
                      <span className="lb-rank">
                        {row.rank === 1 ? (
                          <CyberIcon name="rank-1" size={22} />
                        ) : row.rank === 2 ? (
                          <CyberIcon name="rank-2" size={22} />
                        ) : row.rank === 3 ? (
                          <CyberIcon name="rank-3" size={22} />
                        ) : (
                          `#${row.rank}`
                        )}
                      </span>
                      <div className="cxp-lb-identity">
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
                          )}{' '}
                          <span className="muted-tag">
                            {row.min_steal}&ndash;{row.max_steal} / {row.cooldown_minutes}m
                          </span>
                        </div>
                        <div className="lb-sub">
                          {row.steals_succeeded} steals &bull; {row.traps_triggered}{' '}
                          traps (+{row.trap_reversed_cxp.toLocaleString()}) &bull;{' '}
                          {row.shields_triggered} blocks
                        </div>
                      </div>
                      <div className="lb-record">
                        <strong className="pos-txt">
                          +
                          {(
                            row.total_stolen_cxp + row.trap_reversed_cxp
                          ).toLocaleString()}{' '}
                          CXP
                        </strong>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
