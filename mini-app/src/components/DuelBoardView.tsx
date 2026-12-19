import { useEffect, useMemo, useRef, useState } from 'react'
import { triggerHaptic } from '../telegram'
import { TriadCardView } from './TriadCardView'
import { isInvertedTile, previewCardPlacement } from '../triadPreview'
import type {
  AnomalyDefinition,
  AnomalyKey,
  HydratedHandCard,
  TriadMatch,
} from '../types'

interface DuelBoardViewProps {
  match: TriadMatch
  myUserId: number
  anomalies: Record<AnomalyKey, AnomalyDefinition>
  busyAction: boolean
  onPlayMove: (cardInstanceId: number, row: number, col: number) => Promise<void>
  onClaimTrophy: (cardInstanceId: number) => Promise<void>
  onPostInviteToGroup: () => Promise<void>
  onCancelOpenMatch: () => Promise<void>
  onForfeitMatch: () => Promise<void>
  onExitCompletedMatch: () => void
}

export function DuelBoardView({
  match,
  myUserId,
  anomalies,
  busyAction,
  onPlayMove,
  onClaimTrophy,
  onPostInviteToGroup,
  onCancelOpenMatch,
  onForfeitMatch,
  onExitCompletedMatch,
}: DuelBoardViewProps) {
  const mySide: 'A' | 'B' =
    Number(match.challenger_id) === Number(myUserId) ? 'A' : 'B'
  const oppSide: 'A' | 'B' = mySide === 'A' ? 'B' : 'A'

  const state = match.match_state
  const anomalyInfo = anomalies[match.anomaly] ?? {
    key: match.anomaly,
    name: 'Symmetry Grid',
    short: '3×3 Tactical Duel',
    description: '',
  }

  const myHand: HydratedHandCard[] = useMemo(
    () => state?.hands?.[mySide] ?? [],
    [state, mySide],
  )
  const oppHand: HydratedHandCard[] = useMemo(
    () => state?.hands?.[oppSide] ?? [],
    [state, oppSide],
  )

  const [selectedCardId, setSelectedCardId] = useState<number | null>(null)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  const [calloutBanner, setCalloutBanner] = useState<string | null>(null)
  const [showAnomalyHelp, setShowAnomalyHelp] = useState(false)
  const claimDialogRef = useRef<HTMLDialogElement | null>(null)
  const lastAnimatedMoveKey = useRef<string>('')

  // Auto-select first card in hand on my turn
  useEffect(() => {
    if (match.status !== 'active' || state?.turn_side !== mySide) {
      setSelectedCardId(null)
      return
    }
    if (
      selectedCardId === null ||
      !myHand.some((c) => c.instance_id === selectedCardId)
    ) {
      setSelectedCardId(myHand[0]?.instance_id ?? null)
    }
  }, [match.status, state?.turn_side, mySide, myHand, selectedCardId])

  // Live countdown clock for turn_deadline_at or claim_deadline_at
  useEffect(() => {
    const targetIso =
      match.status === 'claiming'
        ? match.claim_deadline_at
        : match.status === 'active'
          ? match.turn_deadline_at
          : null
    if (!targetIso) {
      setCountdownSec(null)
      return
    }
    const targetMs = new Date(targetIso).getTime()
    const tick = () => {
      const rem = Math.max(0, Math.ceil((targetMs - Date.now()) / 1000))
      setCountdownSec(rem)
    }
    tick()
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [match.status, match.turn_deadline_at, match.claim_deadline_at])

  // Trigger dramatic callout banners & haptics when Symmetry Flips / Combos / Overtime occur!
  useEffect(() => {
    const lm = state?.last_move
    if (!lm) return
    const moveKey = `${lm.round}-${lm.turn_index}-${lm.side}`
    if (moveKey === lastAnimatedMoveKey.current) return
    lastAnimatedMoveKey.current = moveKey

    const hasSym = lm.events.some((e) => e.type === 'symmetry_flip')
    const comboCnt = lm.events.filter((e) => e.type === 'combo_flip').length

    if (lm.triggered_overtime) {
      triggerHaptic('warning')
      setCalloutBanner('⚡ 5–5 TIE! SUDDEN SYMMETRY OVERTIME!')
    } else if (hasSym && comboCnt > 0) {
      triggerHaptic('heavy')
      setCalloutBanner(`✦ SYMMETRY FLIP + ${comboCnt}× RIPPLE COMBO!`)
    } else if (hasSym) {
      triggerHaptic('heavy')
      setCalloutBanner('✦ SYMMETRY MIRROR FLIP!')
    } else {
      triggerHaptic('light')
      setCalloutBanner(null)
    }

    if (lm.triggered_overtime || hasSym) {
      const timer = window.setTimeout(() => setCalloutBanner(null), 2600)
      return () => window.clearTimeout(timer)
    }
  }, [state?.last_move])

  // Open native modal <dialog> when winner enters Trophy Claim phase!
  const isWinnerClaiming =
    match.status === 'claiming' && Number(match.winner_id) === Number(myUserId)

  useEffect(() => {
    const dlg = claimDialogRef.current
    if (!dlg) return
    if (isWinnerClaiming) {
      if (!dlg.open) {
        triggerHaptic('success')
        dlg.showModal()
      }
    } else if (dlg.open) {
      dlg.close()
    }
  }, [isWinnerClaiming])

  const selectedCard = useMemo(
    () => myHand.find((c) => c.instance_id === selectedCardId) ?? null,
    [myHand, selectedCardId],
  )

  const tilePreviews = useMemo(() => {
    if (
      match.status !== 'active' ||
      state?.turn_side !== mySide ||
      !selectedCard
    ) {
      return null
    }
    return [0, 1, 2].map((r) =>
      [0, 1, 2].map((c) => previewCardPlacement(state, mySide, selectedCard, r, c)),
    )
  }, [match.status, state, mySide, selectedCard])

  // Map recently flipped coordinates so cards play a crisp flip animation
  const flipKindByCoord = useMemo(() => {
    const map = new Map<string, 'basic' | 'symmetry' | 'combo'>()
    for (const ev of state?.last_move?.events ?? []) {
      const key = `${ev.row},${ev.col}`
      if (ev.type === 'symmetry_flip') map.set(key, 'symmetry')
      else if (ev.type === 'combo_flip') map.set(key, 'combo')
      else if (ev.type === 'basic_flip') map.set(key, 'basic')
    }
    return map
  }, [state?.last_move])

  // -------------------------------------------------------------------
  // 1. OPEN WAITING LOBBY VIEW
  // -------------------------------------------------------------------
  if (match.status === 'open') {
    const isMine = Number(match.challenger_id) === Number(myUserId)
    return (
      <section className="panel-card waiting-lobby-card">
        <div className="waiting-pulse-ring">⚔️</div>
        <span className="pill-badge">Match #{match.id} • Waiting for Opponent</span>
        <h2 className="section-heading">Open PvP Duel Lobby</h2>
        <p className="muted-copy">
          <strong>Board Anomaly:</strong> {anomalyInfo.name} ({anomalyInfo.short})
        </p>

        {isMine ? (
          <div className="waiting-actions">
            {match.group_message_id ? (
              <div className="invite-posted-banner">
                ✅ Open Duel Invite is live in <strong>@symmcity</strong>! Keep this
                screen open or come back when someone taps Accept.
              </div>
            ) : (
              <button
                type="button"
                className="btn-primary btn-wide"
                disabled={busyAction}
                onClick={onPostInviteToGroup}
              >
                📢 Post Open Invite to @symmcity Chat
              </button>
            )}
            <button
              type="button"
              className="btn-ghost btn-wide"
              disabled={busyAction}
              onClick={onCancelOpenMatch}
            >
              ✕ Cancel Open Invite
            </button>
          </div>
        ) : (
          <p className="muted-copy">Connecting to {match.challenger_name}...</p>
        )}
      </section>
    )
  }

  const myName =
    mySide === 'A' ? match.challenger_name : (match.opponent_name ?? 'You')
  const oppName =
    oppSide === 'A' ? match.challenger_name : (match.opponent_name ?? 'Opponent')
  const myScore = state?.scores?.[mySide] ?? 5
  const oppScore = state?.scores?.[oppSide] ?? 5
  const isMyTurn = match.status === 'active' && state?.turn_side === mySide

  const loserOriginalHand: HydratedHandCard[] =
    state?.original_hands?.[oppSide] ?? state?.hands?.[oppSide] ?? []

  return (
    <div className="duel-arena-wrap">
      {/* Top Match Meta & Anomaly Pill */}
      <div className="duel-topbar">
        <button
          type="button"
          className="anomaly-chip"
          onClick={() => setShowAnomalyHelp((v) => !v)}
        >
          <span>🌀 {anomalyInfo.name}</span>
          <span className="anomaly-sub">{anomalyInfo.short}</span>
        </button>

        <div className="duel-topbar-right">
          {state?.round_number > 1 && (
            <span className="ot-badge">⚡ OT ROUND 2</span>
          )}
          {countdownSec !== null && match.status === 'active' && (
            <span
              className={`timer-pill ${countdownSec <= 10 ? 'timer-urgent' : ''}`}
            >
              ⏱ {countdownSec}s
            </span>
          )}
        </div>
      </div>

      {showAnomalyHelp && (
        <div className="anomaly-help-box">{anomalyInfo.description}</div>
      )}

      {/* Score Tug-of-War Bar */}
      <div className="scoreboard-strip">
        <div className="score-side score-ally">
          <span className="score-num">{myScore}</span>
          <span className="score-name">{myName} (You)</span>
        </div>

        <div className={`turn-indicator ${isMyTurn ? 'my-turn' : 'opp-turn'}`}>
          {match.status === 'active'
            ? isMyTurn
              ? 'YOUR TURN'
              : `${oppName.split(' ')[0].toUpperCase()}'S TURN`
            : match.status === 'claiming'
              ? 'TROPHY CLAIM!'
              : 'FINAL'}
        </div>

        <div className="score-side score-enemy">
          <span className="score-name">{oppName}</span>
          <span className="score-num">{oppScore}</span>
        </div>
      </div>

      {/* Opponent's Open Hand Strip */}
      <div className="open-hand-strip opp-strip" aria-label={`${oppName}'s open hand`}>
        <span className="hand-strip-label">Opponent Hand ({oppHand.length}):</span>
        <div className="opp-mini-cards">
          {oppHand.map((c) => (
            <TriadCardView
              key={c.instance_id}
              card={c}
              ownerSide={oppSide}
              mySide={mySide}
              compact
            />
          ))}
        </div>
      </div>

      {/* Floating Symmetry / Overtime Callout */}
      {calloutBanner && (
        <div className="symmetry-callout-banner" role="status">
          {calloutBanner}
        </div>
      )}

      {/* 3x3 Tactical Board */}
      <div className="triad-board-grid" role="grid" aria-label="Symm Triad 3 by 3 grid">
        {[0, 1, 2].map((rIdx) =>
          [0, 1, 2].map((cIdx) => {
            const cell = state.board[rIdx]?.[cIdx] ?? null
            const preview = tilePreviews?.[rIdx]?.[cIdx] ?? null
            const isCenter = rIdx === 1 && cIdx === 1
            const isInv = isInvertedTile(rIdx, cIdx, match.anomaly)
            const flipAnim = flipKindByCoord.get(`${rIdx},${cIdx}`) ?? null

            return (
              <div
                key={`${rIdx}-${cIdx}`}
                role="gridcell"
                className={[
                  'board-tile',
                  isCenter && match.anomaly === 'nexus_overcharge'
                    ? 'tile-nexus-overcharge'
                    : '',
                  isCenter && match.anomaly === 'crystalline_lock'
                    ? 'tile-crystalline-lock'
                    : '',
                  isInv ? 'tile-inverted' : '',
                  !cell && isMyTurn && selectedCard ? 'tile-playable' : '',
                  preview?.triggersSymmetry ? 'tile-preview-symmetry' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {cell ? (
                  <TriadCardView
                    card={cell.card}
                    ownerSide={cell.owner}
                    mySide={mySide}
                    effective={cell.effective}
                    locked={cell.locked}
                    flipAnim={flipAnim}
                  />
                ) : (
                  <button
                    type="button"
                    className="empty-tile-btn"
                    disabled={!isMyTurn || !selectedCard || busyAction}
                    onClick={() => {
                      if (!selectedCard) return
                      triggerHaptic('medium')
                      void onPlayMove(selectedCard.instance_id, rIdx, cIdx)
                    }}
                    aria-label={`Place card at row ${rIdx + 1}, column ${cIdx + 1}`}
                  >
                    {isCenter && match.anomaly === 'nexus_overcharge' && (
                      <span className="tile-terrain-hint">✦ +1 ALL</span>
                    )}
                    {isCenter && match.anomaly === 'crystalline_lock' && (
                      <span className="tile-terrain-hint">🔒 SHIELD</span>
                    )}
                    {isInv && <span className="tile-terrain-hint">⇅ LOW WINS</span>}
                    {!isCenter && !isInv && (rIdx === 1 || cIdx === 1) && (
                      <span className="tile-axis-dot" />
                    )}

                    {preview && (
                      <div className="move-preview-badges">
                        {preview.triggersSymmetry && (
                          <span className="pv-sym">
                            ✦ SYMM{preview.triggersCombo ? '+COMBO' : ''}!
                          </span>
                        )}
                        {preview.flips > 0 && (
                          <span className="pv-flips">+{preview.flips} Flip</span>
                        )}
                        {preview.hasResonance && (
                          <span className="pv-res">+1 Axis</span>
                        )}
                      </div>
                    )}
                  </button>
                )}
              </div>
            )
          }),
        )}
      </div>

      {/* Player's 5-Card Hand Dock (while match is active) */}
      {match.status === 'active' && (
        <div className="player-hand-dock">
          <div className="dock-header">
            <span>
              {isMyTurn
                ? selectedCard
                  ? `Selected: ${selectedCard.name} — tap any open tile!`
                  : 'Tap one of your cards below:'
                : `Waiting for ${oppName} to place a card...`}
            </span>
            <button
              type="button"
              className="btn-forfeit-mini"
              disabled={busyAction}
              onClick={onForfeitMatch}
            >
              Forfeit
            </button>
          </div>
          <div className="player-hand-row">
            {myHand.map((card) => (
              <div key={card.instance_id} className="deck-slot-cell">
                <TriadCardView
                  card={card}
                  ownerSide={mySide}
                  mySide={mySide}
                  selected={selectedCardId === card.instance_id}
                  onClick={() => {
                    triggerHaptic('select')
                    setSelectedCardId(card.instance_id)
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Loser Waiting Notice During Winner's 25s Trophy Claim */}
      {match.status === 'claiming' && !isWinnerClaiming && (
        <div className="panel-card post-match-banner loss-banner">
          <h3>⚔️ {oppName} Won ({oppScore} – {myScore})</h3>
          <p className="muted-copy">
            {oppName} is choosing 1 card from your match hand to claim as their
            trophy ({countdownSec ?? 0}s)...
          </p>
        </div>
      )}

      {/* Completed Match Result Summary */}
      {match.status === 'completed' && (
        <div
          className={[
            'panel-card post-match-banner',
            match.is_draw
              ? 'draw-banner'
              : Number(match.winner_id) === Number(myUserId)
                ? 'win-banner'
                : 'loss-banner',
          ].join(' ')}
        >
          <h3>
            {match.is_draw
              ? `🤝 True Symmetry Draw (${myScore} – ${oppScore})!`
              : Number(match.winner_id) === Number(myUserId)
                ? `🏆 Victory! (${myScore} – ${oppScore})`
                : `⚔️ Defeat (${myScore} – ${oppScore})`}
          </h3>

          <div className="reward-pill-row">
            <span className="cxp-reward-pill">
              ✨ +
              {(mySide === 'A'
                ? match.challenger_cxp_delta
                : match.opponent_cxp_delta
              ).toLocaleString()}{' '}
              CXP Earned!
            </span>
          </div>

          {state?.stolen_card && (
            <div className="stolen-showcase">
              <span className="stolen-caption">
                {Number(match.winner_id) === Number(myUserId)
                  ? `🃏 Claimed from ${oppName} for keeps:`
                  : `🃏 Claimed by ${oppName} for keeps:`}
              </span>
              <div className="stolen-card-holder">
                <TriadCardView card={state.stolen_card} />
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn-primary btn-wide"
            onClick={onExitCompletedMatch}
          >
            ⚔️ Back to Symm Triad Arena
          </button>
        </div>
      )}

      {/* Native <dialog> Modal: Winner's Trophy Claim (Steal 1 of Loser's 5 Cards for Keeps!) */}
      <dialog
        ref={claimDialogRef}
        className="triad-modal trophy-claim-dialog"
        aria-labelledby="trophy-claim-heading"
        onCancel={(e) => e.preventDefault()}
      >
        <div className="modal-inner">
          <span className="pill-badge gold-pill">
            🏆 VICTORY ({myScore} – {oppScore}) • {countdownSec ?? 0}s
          </span>
          <h1 id="trophy-claim-heading" className="modal-heading">
            Claim 1 Card for Keeps!
          </h1>
          <p className="muted-copy">
            Tap any card from <strong>{oppName}</strong>&apos;s match deck to add it
            permanently to your collection:
          </p>

          <div className="trophy-pick-grid">
            {loserOriginalHand.map((c) => (
              <div key={c.instance_id} className="trophy-pick-item">
                <TriadCardView
                  card={c}
                  disabled={busyAction}
                  onClick={() => {
                    triggerHaptic('heavy')
                    void onClaimTrophy(c.instance_id)
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      </dialog>
    </div>
  )
}
