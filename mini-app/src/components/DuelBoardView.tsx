import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { triggerHaptic } from '../telegram'
import { CyberDialog } from './CyberDialog'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'
import { TriadCardView } from './TriadCardView'
import {
  isCardinalEdgeTile,
  isCornerTile,
  isInvertedTile,
  previewCardPlacement,
} from '../triadPreview'
import type {
  AnomalyDefinition,
  AnomalyKey,
  HydratedHandCard,
  TriadBoardSkinDef,
  TriadDeckColorDef,
  TriadMatch,
} from '../types'

interface DuelBoardViewProps {
  match: TriadMatch
  myUserId: number
  anomalies: Record<AnomalyKey, AnomalyDefinition>
  boardSkins?: TriadBoardSkinDef[]
  deckColors?: TriadDeckColorDef[]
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
  boardSkins = [],
  deckColors = [],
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
  const activeAnomaly: AnomalyKey =
    state?.active_anomaly || state?.anomaly || match.anomaly
  const anomalyInfo = anomalies[activeAnomaly] ??
    anomalies[match.anomaly] ?? {
      key: activeAnomaly,
      name: 'Symmetry Grid',
      short: '3×3 Best-of-3 Duel',
      description: '',
    }

  const boardSkinMap = useMemo(() => {
    const m = new Map<string, TriadBoardSkinDef>()
    for (const s of boardSkins) m.set(s.key, s)
    return m
  }, [boardSkins])

  const deckColorMap = useMemo(() => {
    const m = new Map<string, TriadDeckColorDef>()
    for (const d of deckColors) m.set(d.key, d)
    return m
  }, [deckColors])

  const myCos = state?.cosmetics?.[mySide]
  const oppCos = state?.cosmetics?.[oppSide]
  const activeBoardSkin =
    boardSkinMap.get(myCos?.board_skin || state?.cosmetics?.A?.board_skin || 'obsidian_nexus') ??
    boardSkins[0] ??
    null
  const myDeckColor = deckColorMap.get(myCos?.deck_color || 'cyber_cyan') ?? null
  const oppDeckColor = deckColorMap.get(oppCos?.deck_color || 'cyber_cyan') ?? null

  const myHand: HydratedHandCard[] = useMemo(
    () => state?.hands?.[mySide] ?? [],
    [state, mySide],
  )
  const oppHand: HydratedHandCard[] = useMemo(
    () => state?.hands?.[oppSide] ?? [],
    [state, oppSide],
  )

  const [selectedCardId, setSelectedCardId] = useState<number | null>(null)
  const [peekedCard, setPeekedCard] = useState<{
    card: HydratedHandCard
    tag: 'OPP' | 'BOARD'
  } | null>(null)
  const [countdownSec, setCountdownSec] = useState<number | null>(null)
  const [calloutBanner, setCalloutBanner] = useState<string | null>(null)
  const [showAnomalyHelp, setShowAnomalyHelp] = useState(false)
  const claimDialogRef = useRef<HTMLDialogElement | null>(null)
  const lastAnimatedMoveKey = useRef<string>('')

  useEffect(() => {
    if (match.status !== 'active' || myHand.length === 0) {
      setSelectedCardId(null)
      return
    }
    if (
      selectedCardId === null ||
      !myHand.some((c) => c.instance_id === selectedCardId)
    ) {
      setSelectedCardId(myHand[0]?.instance_id ?? null)
    }
  }, [match.status, myHand, selectedCardId])

  useEffect(() => {
    setPeekedCard(null)
  }, [state?.turn_index, state?.round_number])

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

  // Dramatic floating callouts for Best-of-3 Round Transitions, Symmetry Flips, Plus Harmony, & Combos!
  useEffect(() => {
    const lm = state?.last_move
    if (!lm) return
    const moveKey = `${state?.total_turns_played ?? 0}-${lm.round}-${lm.turn_index}-${lm.side}`
    if (moveKey === lastAnimatedMoveKey.current) return
    lastAnimatedMoveKey.current = moveKey

    const rt = lm.round_transition
    const hasSym = lm.events.some((e) => e.type === 'symmetry_flip')
    const hasPlus = lm.events.some((e) => e.type === 'plus_flip')
    const comboCnt = lm.events.filter((e) => e.type === 'combo_flip').length

    if (rt) {
      const myRScore = rt.round_scores[mySide]
      const oppRScore = rt.round_scores[oppSide]
      const wonR = rt.round_winner === mySide
      const tiedR = rt.round_winner === null
      triggerHaptic(wonR ? 'success' : 'warning')
      if (rt.next_round >= 4) {
        setCalloutBanner(
          'SERIES TIED! ROUND 4 SUDDEN SYMMETRY DECIDER!',
        )
      } else if (tiedR) {
        setCalloutBanner(
          `Round ${rt.completed_round} Tied (${myRScore}-${oppRScore})! Starting Round ${rt.next_round}...`,
        )
      } else if (wonR) {
        setCalloutBanner(
          `You Won Round ${rt.completed_round} (${myRScore}-${oppRScore})! Starting Round ${rt.next_round}...`,
        )
      } else {
        setCalloutBanner(
          `Opponent Took Round ${rt.completed_round} (${oppRScore}-${myRScore})! Starting Round ${rt.next_round}...`,
        )
      }
      const timer = window.setTimeout(() => setCalloutBanner(null), 3200)
      return () => window.clearTimeout(timer)
    }

    if (hasSym && comboCnt > 0) {
      triggerHaptic('heavy')
      setCalloutBanner(`SYMMETRY FLIP + ${comboCnt}x RIPPLE COMBO!`)
    } else if (hasPlus && comboCnt > 0) {
      triggerHaptic('heavy')
      setCalloutBanner(`PLUS HARMONY + ${comboCnt}x RIPPLE COMBO!`)
    } else if (hasSym) {
      triggerHaptic('heavy')
      setCalloutBanner('SYMMETRY MIRROR FLIP!')
    } else if (hasPlus) {
      triggerHaptic('heavy')
      setCalloutBanner('PLUS HARMONY FLIP!')
    } else {
      triggerHaptic('light')
      setCalloutBanner(null)
    }

    if (hasSym || hasPlus) {
      const timer = window.setTimeout(() => setCalloutBanner(null), 2400)
      return () => window.clearTimeout(timer)
    }
  }, [state?.last_move, state?.total_turns_played, mySide, oppSide])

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

  const bannerCard = peekedCard ? peekedCard.card : selectedCard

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

  const flipKindByCoord = useMemo(() => {
    const map = new Map<string, 'basic' | 'symmetry' | 'combo'>()
    for (const ev of state?.last_move?.events ?? []) {
      const key = `${ev.row},${ev.col}`
      if (ev.type === 'symmetry_flip' || ev.type === 'plus_flip') {
        map.set(key, 'symmetry')
      } else if (ev.type === 'combo_flip') {
        map.set(key, 'combo')
      } else if (ev.type === 'basic_flip') {
        map.set(key, 'basic')
      }
    }
    return map
  }, [state?.last_move])

  // -------------------------------------------------------------------
  // 1. OPEN WAITING LOBBY VIEW
  // -------------------------------------------------------------------
  if (match.status === 'open') {
    const isMine = Number(match.challenger_id) === Number(myUserId)
    const lobbyAnom = anomalies[match.anomaly] ?? anomalyInfo
    return (
      <section className="panel-card waiting-lobby-card cyber-bracket-card">
        <div className="waiting-pulse-ring">
          <CyberIcon name="crossed-swords" size={28} />
        </div>
        <span className="pill-badge">
          Match #{match.id} &bull; Best of 3 &bull; Waiting for Opponent
        </span>
        <h2 className="section-heading">Open PvP Duel Lobby</h2>
        <p className="muted-copy">
          <strong>Rule Modifier:</strong> {lobbyAnom.name} ({lobbyAnom.short})
        </p>

        {isMine ? (
          <div className="waiting-actions">
            {match.group_message_id ? (
              <div className="invite-posted-banner icon-inline-row">
                <CyberIcon name="check" size={16} />
                <span>
                  Open Duel Invite is live in <strong>@symmcity</strong>! Keep this
                  screen open or come back when someone picks 5 cards &amp; taps Accept.
                </span>
              </div>
            ) : (
              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                disabled={busyAction}
                onClick={onPostInviteToGroup}
              >
                <CyberIcon name="broadcast" size={16} />
                <span>Post Open Invite to @symmcity Chat</span>
              </button>
            )}
            <button
              type="button"
              className="btn-ghost btn-wide btn-with-icon"
              disabled={busyAction}
              onClick={onCancelOpenMatch}
            >
              <CyberIcon name="close" size={15} />
              <span>Cancel Open Invite</span>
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
  const myRoundWins =
    state?.outcome?.round_wins?.[mySide] ?? state?.round_wins?.[mySide] ?? 0
  const oppRoundWins =
    state?.outcome?.round_wins?.[oppSide] ?? state?.round_wins?.[oppSide] ?? 0
  const targetWins = state?.target_round_wins ?? 2
  const roundNum = state?.round_number ?? 1
  const isFogOfWar = activeAnomaly === 'fog_of_war' && match.status === 'active'
  const isChaosShift = match.anomaly === 'chaos_roulette'

  const isMyTurn = match.status === 'active' && state?.turn_side === mySide
  const earnedCxp =
    mySide === 'A' ? match.challenger_cxp_delta : match.opponent_cxp_delta
  const didWin = !match.is_draw && Number(match.winner_id) === Number(myUserId)

  const loserOriginalHand: HydratedHandCard[] =
    state?.original_hands?.[oppSide] ?? state?.hands?.[oppSide] ?? []

  const oppEmptySlots = Math.max(0, 5 - oppHand.length)
  const myEmptySlots = Math.max(0, 5 - myHand.length)

  const boardStyle: CSSProperties | undefined = activeBoardSkin
    ? {
        background: activeBoardSkin.board_bg,
        borderColor: activeBoardSkin.border_color,
        boxShadow: `0 0 22px ${activeBoardSkin.glow_color}`,
      }
    : undefined

  const tileStyle: CSSProperties | undefined = activeBoardSkin
    ? {
        background: activeBoardSkin.tile_bg,
        borderColor: activeBoardSkin.border_color,
      }
    : undefined

  const storyRewards = state?.story_rewards

  return (
    <div className="duel-arena-screen">
      {/* ROW 1: Scoreboard, Best-of-3 Round Pips, Active Rule Modifier, Turn & Timer */}
      <header className="duel-hud-card">
        <div className="duel-hud-top-row">
          <button
            type="button"
            className="anomaly-full-btn"
            aria-expanded={showAnomalyHelp}
            onClick={() => setShowAnomalyHelp((v) => !v)}
          >
            <span className="anomaly-icon" aria-hidden="true">
              <CyberTokenIcon
                semanticKey={isChaosShift ? 'chaos_roulette' : activeAnomaly}
                size={16}
              />
            </span>
            <span className="anomaly-text-wrap">
              <strong>
                {isChaosShift ? `Chaos -> ${anomalyInfo.name}` : anomalyInfo.name}
              </strong>
              <span className="anomaly-short-sep">&bull; {anomalyInfo.short}</span>
            </span>
            <span className="anomaly-info-badge" aria-hidden="true">
              <CyberIcon name="info" size={14} />
            </span>
          </button>

          <div className="duel-hud-actions">
            <span className="ot-pill-badge">
              {roundNum >= 4 ? 'R4 DECIDER' : `BO3 • R${roundNum}`}
            </span>
            {match.status === 'active' && (
              <button
                type="button"
                className="btn-forfeit-pill btn-with-icon"
                disabled={busyAction}
                onClick={onForfeitMatch}
              >
                <CyberIcon name="close" size={12} />
                <span>Forfeit</span>
              </button>
            )}
          </div>
        </div>

        <div className="duel-hud-main-row">
          <div className="hud-player-col hud-ally-col">
            <span className="score-num">{myScore}</span>
            <div className="hud-name-stack">
              <span className="hud-role-label">
                YOU{' '}
                <span className="bo3-pips" aria-label={`${myRoundWins} round wins`}>
                  {Array.from({ length: targetWins }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`bo3-pip ${idx < myRoundWins ? 'won-ally' : ''}`}
                    />
                  ))}
                </span>
              </span>
              <span className="hud-player-name">{myName}</span>
            </div>
          </div>

          <div className="hud-turn-stack">
            <span className={`turn-indicator ${isMyTurn ? 'my-turn' : 'opp-turn'}`}>
              {match.status === 'active'
                ? isMyTurn
                  ? 'YOUR TURN'
                  : 'OPP TURN'
                : match.status === 'claiming'
                  ? 'CLAIMING'
                  : match.is_draw
                    ? 'DRAW'
                    : didWin
                      ? 'VICTORY!'
                      : 'DEFEAT'}
            </span>
            {countdownSec !== null &&
              (match.status === 'active' || match.status === 'claiming') && (
                <span
                  className={`timer-readout icon-inline-row ${
                    countdownSec <= 10 ? 'timer-urgent' : ''
                  }`}
                >
                  <CyberIcon name="clock" size={12} />
                  <span>{countdownSec}s</span>
                </span>
              )}
          </div>

          <div className="hud-player-col hud-enemy-col">
            <div className="hud-name-stack hud-name-right">
              <span className="hud-role-label">
                <span className="bo3-pips" aria-label={`${oppRoundWins} round wins`}>
                  {Array.from({ length: targetWins }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`bo3-pip ${idx < oppRoundWins ? 'won-enemy' : ''}`}
                    />
                  ))}
                </span>{' '}
                {match.mode === 'story'
                  ? state?.story_meta?.is_boss
                    ? 'BOSS'
                    : 'STORY'
                  : match.mode === 'practice'
                    ? 'CITY BOT'
                    : 'OPPONENT'}
              </span>
              <span className="hud-player-name">{oppName}</span>
            </div>
            <span className="score-num">{oppScore}</span>
          </div>
        </div>

        <div className="score-tug-bar" aria-hidden="true">
          <div
            className="score-tug-ally"
            style={{ width: `${Math.max(0, Math.min(100, myScore * 10))}%` }}
          />
          <div className="score-tug-center-tick" />
        </div>
      </header>

      {/* ROW 2: Opponent's 5-Card Hand (Concealed under Fog of War!) */}
      {match.status === 'active' && (
        <div className="opponent-hand-dock" aria-label={`${oppName}'s hand`}>
          <div className="hand-five-grid">
            {oppHand.map((c, idx) => {
              if (isFogOfWar) {
                return (
                  <div
                    key={`fog-${idx}`}
                    className="deck-slot-cell fog-card-back"
                    title="Concealed by Fog of War"
                  >
                    <span className="fog-glyph" aria-hidden="true">
                      <CyberIcon name="fog" size={18} />
                    </span>
                    <span className="fog-q">?</span>
                  </div>
                )
              }
              const isPeeked =
                peekedCard?.tag === 'OPP' &&
                peekedCard.card.instance_id === c.instance_id
              return (
                <div key={c.instance_id} className="deck-slot-cell">
                  <TriadCardView
                    card={c}
                    ownerSide={oppSide}
                    mySide={mySide}
                    deckColor={oppDeckColor}
                    selected={isPeeked}
                    onClick={() => {
                      triggerHaptic('select')
                      setPeekedCard(isPeeked ? null : { card: c, tag: 'OPP' })
                    }}
                  />
                </div>
              )
            })}
            {Array.from({ length: oppEmptySlots }).map((_, idx) => (
              <div
                key={`opp-empty-${idx}`}
                className="hand-empty-slot"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      )}

      {/* ROW 3: Centered 3x3 Tactical Play Board Stage */}
      <div className="duel-board-stage">
        {calloutBanner && (
          <div className="symmetry-floating-callout" role="status">
            {calloutBanner}
          </div>
        )}

        <div
          className="triad-board-grid"
          role="grid"
          aria-label="Symm Triad 3 by 3 grid"
          style={boardStyle}
        >
          {[0, 1, 2].map((rIdx) =>
            [0, 1, 2].map((cIdx) => {
              const cell = state.board[rIdx]?.[cIdx] ?? null
              const preview = tilePreviews?.[rIdx]?.[cIdx] ?? null
              const isCenter = rIdx === 1 && cIdx === 1
              const isCorner = isCornerTile(rIdx, cIdx)
              const isCardEdge = isCardinalEdgeTile(rIdx, cIdx)
              const isInv = isInvertedTile(rIdx, cIdx, activeAnomaly)
              const flipAnim = flipKindByCoord.get(`${rIdx},${cIdx}`) ?? null
              const cellDeckColor = cell
                ? cell.owner === mySide
                  ? myDeckColor
                  : oppDeckColor
                : null

              return (
                <div
                  key={`${rIdx}-${cIdx}`}
                  role="gridcell"
                  style={tileStyle}
                  className={[
                    'board-tile',
                    isCenter && activeAnomaly === 'nexus_overcharge'
                      ? 'tile-nexus-overcharge'
                      : '',
                    isCorner && activeAnomaly === 'corner_fortress'
                      ? 'tile-nexus-overcharge'
                      : '',
                    (isCenter && activeAnomaly === 'crystalline_lock') ||
                    (isCardEdge && activeAnomaly === 'cross_lock')
                      ? 'tile-crystalline-lock'
                      : '',
                    isInv ? 'tile-inverted' : '',
                    !cell && isMyTurn && selectedCard ? 'tile-playable' : '',
                    preview?.triggersSymmetry || preview?.triggersPlus
                      ? 'tile-preview-symmetry'
                      : '',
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
                      deckColor={cellDeckColor}
                      onClick={() => {
                        triggerHaptic('light')
                        setPeekedCard((prev) =>
                          prev?.tag === 'BOARD' &&
                          prev.card.instance_id === cell.card.instance_id
                            ? null
                            : { card: cell.card, tag: 'BOARD' },
                        )
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="empty-tile-btn"
                      disabled={!isMyTurn || !selectedCard || busyAction}
                      onClick={() => {
                        if (!selectedCard) return
                        setPeekedCard(null)
                        triggerHaptic('medium')
                        void onPlayMove(selectedCard.instance_id, rIdx, cIdx)
                      }}
                      aria-label={`Place card at row ${rIdx + 1}, column ${cIdx + 1}`}
                    >
                      {isCenter && activeAnomaly === 'nexus_overcharge' && (
                        <span className="tile-terrain-hint">+1 ALL</span>
                      )}
                      {isCorner && activeAnomaly === 'corner_fortress' && (
                        <span className="tile-terrain-hint">FORT +2</span>
                      )}
                      {((isCenter && activeAnomaly === 'crystalline_lock') ||
                        (isCardEdge && activeAnomaly === 'cross_lock')) && (
                        <span className="tile-terrain-hint">
                          <CyberIcon name="lock" size={12} />
                        </span>
                      )}
                      {isInv && <span className="tile-terrain-hint">LOW</span>}
                      {activeAnomaly === 'fallen_ace' && isCenter && (
                        <span className="tile-terrain-hint">1&gt;A</span>
                      )}
                      {!isCenter &&
                        !isInv &&
                        !(isCorner && activeAnomaly === 'corner_fortress') &&
                        (rIdx === 1 || cIdx === 1) && (
                          <span className="tile-axis-dot" />
                        )}

                      {preview && (
                        <div className="move-preview-badges">
                          {preview.triggersSymmetry && (
                            <span className="pv-sym">
                              SYMM{preview.triggersCombo ? '+' : ''}!
                            </span>
                          )}
                          {preview.triggersPlus && !preview.triggersSymmetry && (
                            <span className="pv-sym">
                              PLUS{preview.triggersCombo ? '+' : ''}!
                            </span>
                          )}
                          {preview.flips > 0 && (
                            <span className="pv-flips">+{preview.flips}</span>
                          )}
                          {(preview.hasResonance || preview.ascensionBoost > 0) && (
                            <span className="pv-res">
                              +{ (preview.hasResonance ? 1 : 0) + preview.ascensionBoost }
                            </span>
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
      </div>

      {/* ROW 4A: Selected Card Title + Player's 5-Card Hand Dock */}
      {match.status === 'active' && (
        <div className="player-hand-dock">
          <div className="selected-card-hero" aria-live="polite">
            {bannerCard ? (
              <>
                {peekedCard && (
                  <span className="peek-owner-tag">{peekedCard.tag}</span>
                )}
                <span className="selected-card-big-title">{bannerCard.name}</span>
                <span className="selected-card-big-stars icon-inline-row" aria-hidden="true">
                  {bannerCard.rarity > 0 ? (
                    Array.from({ length: bannerCard.rarity }, (_, idx) => (
                      <CyberIcon key={idx} name="star" size={12} />
                    ))
                  ) : (
                    <CyberIcon name="diamond" size={12} />
                  )}
                </span>
              </>
            ) : (
              <span className="selected-card-big-empty">
                {isMyTurn ? 'Select a card' : `${oppName}'s turn...`}
              </span>
            )}
          </div>

          <div className="hand-five-grid">
            {myHand.map((card) => {
              const isActivelyHighlighted =
                !peekedCard && selectedCardId === card.instance_id
              return (
                <div key={card.instance_id} className="deck-slot-cell">
                  <TriadCardView
                    card={card}
                    ownerSide={mySide}
                    mySide={mySide}
                    deckColor={myDeckColor}
                    selected={isActivelyHighlighted}
                    onClick={() => {
                      triggerHaptic('select')
                      setPeekedCard(null)
                      setSelectedCardId(card.instance_id)
                    }}
                  />
                </div>
              )
            })}
            {Array.from({ length: myEmptySlots }).map((_, idx) => (
              <div
                key={`my-empty-${idx}`}
                className="hand-empty-slot"
                aria-hidden="true"
              />
            ))}
          </div>
        </div>
      )}

      {/* ROW 4B: Loser Waiting Dock During Winner's 25s Trophy Claim */}
      {match.status === 'claiming' && !isWinnerClaiming && (
        <div className="duel-footer-dock">
          <div className="footer-result-copy">
            <strong>
              {oppName} Won Series ({oppRoundWins}&ndash;{myRoundWins} Rounds)
            </strong>
            <span>Claiming 1 trophy card from your hand ({countdownSec ?? 0}s)...</span>
          </div>
        </div>
      )}

      {/* ROW 4C: Completed Match Dock (PvP, Story, or Practice) */}
      {match.status === 'completed' && (
        <div className="duel-footer-dock completed-dock">
          {state?.stolen_card && (
            <div className="stolen-mini-thumb">
              <TriadCardView card={state.stolen_card} />
            </div>
          )}
          <div className="footer-result-copy">
            <strong>
              {match.is_draw
                ? `True Symmetry Draw (${myRoundWins}-${oppRoundWins} Rounds) • +${earnedCxp.toLocaleString()} CXP`
                : didWin
                  ? `Victory! (${myRoundWins}-${oppRoundWins} Rounds) • +${earnedCxp.toLocaleString()} CXP`
                  : `Defeat (${myRoundWins}-${oppRoundWins} Rounds) • +${earnedCxp.toLocaleString()} CXP`}
            </strong>
            <span>
              {state?.stolen_card
                ? didWin
                  ? `Claimed ${state.stolen_card.name} for keeps!`
                  : `Lost ${state.stolen_card.name} to ${oppName}`
                : match.mode === 'story'
                  ? storyRewards?.chapter_completed
                    ? `Chapter ${storyRewards.chapter_completed.chapter_num} Cleared! +${storyRewards.chapter_completed.bonus_cards.length} Bonus Cards!`
                    : storyRewards?.stage_card
                      ? `Boss Drop Unlocked: ${storyRewards.stage_card.name}${storyRewards.stage_card.is_foil ? ' (FOIL)' : ''}!`
                      : storyRewards?.first_clear
                        ? 'First Clear! Next Story Battle Unlocked!'
                        : 'Story battle complete — zero card risk'
                  : 'Practice Bo3 complete — zero card risk'}
            </span>
          </div>
          <button
            type="button"
            className="btn-primary btn-compact"
            onClick={onExitCompletedMatch}
          >
            Done
          </button>
        </div>
      )}

      {/* Native <dialog> Modal: Winner's Trophy Claim */}
      <dialog
        ref={claimDialogRef}
        className="triad-modal trophy-claim-dialog"
        aria-labelledby="trophy-claim-heading"
        onCancel={(e) => e.preventDefault()}
      >
        <div className="modal-inner">
          <span className="pill-badge gold-pill icon-inline-row">
            <CyberIcon name="trophy" size={14} />
            <span>
              SERIES VICTORY ({myRoundWins}&ndash;{oppRoundWins} ROUNDS) &bull;{' '}
              {countdownSec ?? 0}s
            </span>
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
                <div className="external-card-caption">{c.name}</div>
              </div>
            ))}
          </div>
        </div>
      </dialog>

      {/* Native <dialog> Modal: Active Rule Modifier Details (non-obscuring) */}
      <CyberDialog
        open={showAnomalyHelp}
        onClose={() => setShowAnomalyHelp(false)}
        badge={
          <span className="pill-badge">
            {isChaosShift ? 'Chaos Anomaly Shift' : 'Active Board Rule'}
          </span>
        }
        title={anomalyInfo.name}
      >
        <p className="muted-copy" style={{ lineHeight: 1.55 }}>
          {anomalyInfo.description}
        </p>
        {isChaosShift && (
          <p className="tiny-hint">
            Chaos Anomaly Shift rolls a fresh board modifier at the start of
            each round in the Best-of-3 series.
          </p>
        )}
      </CyberDialog>
    </div>
  )
}
