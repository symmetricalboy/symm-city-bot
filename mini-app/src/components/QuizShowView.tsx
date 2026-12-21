import { useCallback, useEffect, useMemo, useState } from 'react'
import { quizApi } from '../api'
import type { QuizShowStatePayload } from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import { CyberIcon } from './CyberIcon'

export type QuizTab = 'stage' | 'host' | 'queue' | 'ranks'

interface QuizShowViewProps {
  activePage: QuizTab
  onNavigateSubTab: (tab: QuizTab) => void
  onCxpSync?: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`
  }
  return `${m}m ${String(rem).padStart(2, '0')}s`
}

function parseAnswerPreview(raw: string): { valid: boolean; items: string[] } {
  if (!raw.trim()) return { valid: false, items: [] }
  const parts = raw.split(',')
  if (parts.length > 1 && !parts[parts.length - 1].trim()) {
    parts.pop()
  }
  if (parts.length === 0 || parts.length > 25) return { valid: false, items: [] }
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of parts) {
    const t = p.trim()
    if (!t || t.length > 200 || !/^[a-zA-Z0-9 ]+$/.test(t)) {
      return { valid: false, items: [] }
    }
    const norm = t.toLowerCase().replace(/\s+/g, ' ')
    if (!seen.has(norm)) {
      seen.add(norm)
      out.push(norm)
    }
  }
  return { valid: out.length > 0, items: out }
}

export function QuizShowView({
  activePage,
  onNavigateSubTab,
  onCxpSync,
  onOpenProfile,
}: QuizShowViewProps) {
  const [data, setData] = useState<QuizShowStatePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const tab = activePage
  const setTab = onNavigateSubTab
  const [toast, setToast] = useState<{
    kind: 'ok' | 'win' | 'miss' | 'err'
    text: string
  } | null>(null)

  // Live countdown clock for the 24h active question
  const [liveRemainingSec, setLiveRemainingSec] = useState<number>(0)

  // Answer form state
  const [guessInput, setGuessInput] = useState('')

  // Host question form state
  const [questionText, setQuestionText] = useState('')
  const [answerText, setAnswerText] = useState('')
  const [prizeCxp, setPrizeCxp] = useState<number>(250)
  const [guessCost, setGuessCost] = useState<number>(25)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [hostRulesOpen, setHostRulesOpen] = useState(false)

  const syncState = useCallback(
    (next: QuizShowStatePayload) => {
      setData(next)
      if (next.active_question) {
        setLiveRemainingSec(next.active_question.remaining_seconds)
      } else {
        setLiveRemainingSec(0)
      }
      if (onCxpSync) {
        onCxpSync(next.user.cxp)
      }
    },
    [onCxpSync],
  )

  const loadState = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const res = await quizApi.state()
        syncState(res)
      } catch (err) {
        if (!silent) {
          setToast({
            kind: 'err',
            text: err instanceof Error ? err.message : 'Failed to load Quiz Show.',
          })
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [syncState],
  )

  useEffect(() => {
    void loadState(false)
    const pollId = window.setInterval(() => {
      void loadState(true)
    }, 15_000)
    return () => window.clearInterval(pollId)
  }, [loadState])

  useEffect(() => {
    if (!data?.active_question) return
    const timerId = window.setInterval(() => {
      setLiveRemainingSec((prev) => {
        if (prev <= 1) {
          void loadState(true)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timerId)
  }, [data?.active_question?.id, loadState])

  const answerPreview = useMemo(() => parseAnswerPreview(answerText), [answerText])

  const handleAnswerSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const raw = guessInput.trim()
    if (!raw || busy) return
    if (!/^[a-zA-Z0-9 ]+$/.test(raw)) {
      setToast({
        kind: 'err',
        text: 'Use only letters (a-z), numbers (0-9), and spaces — no punctuation! You were not charged.',
      })
      return
    }

    setBusy(true)
    setToast(null)
    try {
      const res = await quizApi.answer(raw)
      syncState(res.state)
      setGuessInput('')
      if (res.correct) {
        setToast({
          kind: 'win',
          text: `CORRECT! "${res.matched_answer}" won +${res.prize_cxp.toLocaleString()} CXP!`,
        })
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success')
      } else {
        const feeNote =
          res.guess_cost > 0
            ? ` (-${res.guess_cost.toLocaleString()} CXP guess fee paid to host)`
            : ' (Free guess)'
        setToast({
          kind: 'miss',
          text: `Not quite! "${raw}" was incorrect${feeNote}. Try again!`,
        })
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('warning')
      }
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not submit guess.',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!questionText.trim()) {
      setToast({ kind: 'err', text: 'Enter a question to ask the community.' })
      return
    }
    if (!answerPreview.valid) {
      setToast({
        kind: 'err',
        text: 'Accepted answers must use only letters (a-z), numbers (0-9), and spaces (comma-separated).',
      })
      return
    }
    if (prizeCxp < 1 || prizeCxp > 50_000) {
      setToast({ kind: 'err', text: 'Prize CXP must be between 1 and 50,000 CXP.' })
      return
    }
    const maxAllowedCost = Math.min(2_500, Math.max(25, Math.floor(prizeCxp / 4)))
    if (guessCost < 0 || guessCost > maxAllowedCost) {
      setToast({
        kind: 'err',
        text: `Guess fee must be between 0 and ${maxAllowedCost.toLocaleString()} CXP (max 25% of prize, up to 2,500 CXP).`,
      })
      return
    }

    setBusy(true)
    setToast(null)
    try {
      const res = await quizApi.create({
        questionText: questionText.trim(),
        answerText: answerText.trim(),
        prizeCxp: Math.floor(prizeCxp),
        guessCost: Math.floor(guessCost),
      })
      syncState(res.state)
      setQuestionText('')
      setAnswerText('')
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success')
      if (res.became_active) {
        setToast({
          kind: 'win',
          text: 'Your Quiz Show question is now LIVE on stage & posted in chat (24h window)!',
        })
        setTab('stage')
      } else {
        setToast({
          kind: 'ok',
          text: `Queued at Position #${res.queue_position}! It will go live automatically when its turn arrives.`,
        })
        setTab('queue')
      }
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not create question.',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleCancelQuestion = async (questionId: number, isQueued: boolean) => {
    if (busy) return
    setBusy(true)
    setToast(null)
    try {
      const res = await quizApi.cancel(questionId)
      syncState(res.state)
      const refundTotal = res.prize_returned
      const ansList = res.revealed_answers.join(', ')
      setToast({
        kind: 'ok',
        text: isQueued
          ? `Removed queued question & refunded +${refundTotal.toLocaleString()} CXP.`
          : `Active question cancelled (+${refundTotal.toLocaleString()} CXP prize returned; guess fees refunded to guessers). Answer(s) revealed: ${ansList}`,
      })
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('medium')
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel question.',
      })
    } finally {
      setBusy(false)
    }
  }

  const activeQ = data?.active_question ?? null
  const myQueued = data?.my_queued_questions ?? []
  const recentHistory = data?.recent_history ?? []

  const renderHistoryCard = (h: QuizShowStatePayload['recent_history'][number]) => (
    <div key={h.id} className={`quiz-history-item status-${h.status}`}>
      <div className="quiz-history-top">
        <span className={`quiz-outcome-tag tag-${h.status}`}>
          {h.status === 'answered'
            ? 'SOLVED'
            : h.status === 'expired'
              ? 'EXPIRED (24H)'
              : 'CANCELLED'}
        </span>
        <span className="muted tiny">
          #{h.id} &bull; Host: {h.asker_name} &bull;{' '}
          {h.prize_cxp.toLocaleString()} CXP
        </span>
      </div>
      <p className="quiz-history-q">{h.question_text}</p>
      <div className="quiz-revealed-row">
        <CyberIcon name="key" size={13} />
        <span className="muted tiny">Answer(s):</span>
        <div className="quiz-pill-wrap">
          {h.revealed_answers.map((a) => (
            <span key={a} className="quiz-ans-pill">
              {a}
            </span>
          ))}
        </div>
      </div>
      {h.status === 'answered' && h.winner_name && (
        <div className="quiz-winner-line">
          <CyberIcon name="trophy" size={13} />
          <span>
            Winner: <strong>{h.winner_name}</strong> (+
            {h.prize_cxp.toLocaleString()} CXP)
          </span>
        </div>
      )}
    </div>
  )

  return (
    <div className="bento-stage bento-fill bento-compact-h cyber-view-enter">
      {/* Non-layout-shifting floating toast banner */}
      {toast && (
        <div
          className={`quiz-toast-banner quiz-toast-floating quiz-toast-${toast.kind}`}
          role="status"
        >
          <CyberIcon
            name={
              toast.kind === 'win'
                ? 'trophy'
                : toast.kind === 'ok'
                  ? 'check'
                  : toast.kind === 'miss'
                    ? 'warning'
                    : 'error'
            }
            size={18}
          />
          <span>{toast.text}</span>
          <button
            type="button"
            className="quiz-toast-close"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
          >
            <CyberIcon name="close" size={13} />
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="bento-stage bento-fit">
          <div className="panel empty-panel cyber-bracket-card">
            <div className="spinner" />
            <p className="muted">Connecting to Quiz Show Stage...</p>
          </div>
        </div>
      ) : (
        <>
          {/* ==================== TAB 1: LIVE STAGE (SYMMETRICAL 2-COLUMN BENTO) ==================== */}
          {tab === 'stage' && (
            <div className="bento-stage bento-fill quiz-stage-bento">
              {/* Left Bento Pane: Active Question Stage */}
              {activeQ ? (
                <section className="panel quiz-stage-card cyber-bracket-card bento-card bento-card-expand">
                  <div className="bento-card-header">
                    <div className="row-between">
                      <div className="quiz-hud-strip">
                        <span className="quiz-status-pill live">
                          <CyberIcon name="broadcast" size={13} />
                          <span>LIVE</span>
                        </span>
                        <span className="quiz-status-pill">
                          <CyberIcon name="queue" size={13} />
                          <span>{data?.total_queued ?? 0} Queued</span>
                        </span>
                      </div>

                      <div className="bento-toolbar-row">
                        {recentHistory.length > 0 && (
                          <button
                            type="button"
                            className="bento-modal-trigger quiz-mobile-archive-btn"
                            onClick={() => setArchiveOpen(true)}
                          >
                            <CyberIcon name="history" size={13} />
                            <span>Archive ({recentHistory.length})</span>
                          </button>
                        )}
                        <div
                          className="quiz-expiry-badge"
                          title="24-hour stage window"
                        >
                          <CyberIcon name="hourglass" size={14} />
                          <span>{formatCountdown(liveRemainingSec)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="quiz-host-chip">
                      <CyberIcon name="user" size={14} />
                      <span>Hosted by</span>
                      {onOpenProfile ? (
                        <button
                          type="button"
                          className="inline-profile-link"
                          onClick={() => onOpenProfile(activeQ.asker_id)}
                        >
                          {activeQ.asker_name}
                        </button>
                      ) : (
                        <strong>{activeQ.asker_name}</strong>
                      )}
                    </div>

                    <div className="quiz-prize-banner">
                      <div className="quiz-prize-stat">
                        <span className="quiz-stat-label">STAGE PRIZE</span>
                        <strong className="quiz-prize-val">
                          <CyberIcon name="cxp-coin" size={18} />
                          <span>{activeQ.prize_cxp.toLocaleString()} CXP</span>
                        </strong>
                      </div>
                      <div className="quiz-prize-stat">
                        <span className="quiz-stat-label">COST TO GUESS</span>
                        <strong className="quiz-cost-val">
                          {activeQ.guess_cost > 0
                            ? `${activeQ.guess_cost.toLocaleString()} CXP`
                            : 'FREE (0 CXP)'}
                        </strong>
                      </div>
                      <div className="quiz-prize-stat">
                        <span className="quiz-stat-label">GUESSES / POT</span>
                        <strong>
                          {activeQ.guess_count} (
                          {activeQ.collected_cxp.toLocaleString()} CXP)
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="quiz-question-box bento-scroll-body">
                    <div className="quiz-question-label">
                      <CyberIcon name="question-prism" size={15} />
                      <span>ACTIVE QUESTION #{activeQ.id}</span>
                    </div>
                    <p className="quiz-question-prompt">
                      {activeQ.question_text}
                    </p>
                  </div>

                  <div style={{ flex: 'none', display: 'grid', gap: '0.5rem' }}>
                    {!activeQ.is_mine ? (
                      <form
                        className="quiz-answer-form"
                        onSubmit={handleAnswerSubmit}
                      >
                        <label
                          className="quiz-field-label"
                          htmlFor="quiz-guess-input"
                        >
                          Buzz In Your Answer (case-insensitive &bull; a-z, 0-9
                          &amp; spaces)
                        </label>
                        <div className="quiz-answer-row">
                          <input
                            id="quiz-guess-input"
                            type="text"
                            className="cyber-input"
                            placeholder="Type your guess..."
                            maxLength={200}
                            value={guessInput}
                            onChange={(e) => setGuessInput(e.target.value)}
                            disabled={busy}
                          />
                          <button
                            type="submit"
                            className="primary-btn btn-with-icon"
                            disabled={busy || !guessInput.trim()}
                          >
                            <CyberIcon name="bolt" size={16} />
                            <span>
                              {activeQ.guess_cost > 0
                                ? `Guess (${activeQ.guess_cost.toLocaleString()} CXP)`
                                : 'Guess Free'}
                            </span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="quiz-my-active-notice">
                        <div className="quiz-my-active-head">
                          <CyberIcon name="broadcast" size={16} />
                          <strong>
                            Your question is LIVE on the group stage!
                          </strong>
                        </div>
                        {activeQ.my_accepted_answers &&
                          activeQ.my_accepted_answers.length > 0 && (
                            <div className="quiz-secret-answers">
                              <span className="muted tiny">
                                Accepted answer(s) (hidden from players):
                              </span>
                              <div className="quiz-pill-wrap">
                                {activeQ.my_accepted_answers.map((ans) => (
                                  <span key={ans} className="quiz-ans-pill">
                                    {ans}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                      </div>
                    )}

                    {(activeQ.is_mine || data?.user.is_admin) && (
                      <div className="quiz-cancel-active-bar">
                        <button
                          type="button"
                          className="danger-ghost-btn btn-with-icon"
                          disabled={busy}
                          onClick={() =>
                            void handleCancelQuestion(activeQ.id, false)
                          }
                        >
                          <CyberIcon name="close" size={14} />
                          <span>
                            Cancel &amp; Reveal (+
                            {activeQ.prize_cxp.toLocaleString()} CXP Refund)
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              ) : (
                <section
                  className="panel empty-panel cyber-bracket-card bento-card bento-card-expand"
                  style={{ justifyContent: 'center', alignItems: 'center' }}
                >
                  <CyberIcon name="quiz" size={56} />
                  <h3>The Quiz Show Stage Is Open!</h3>
                  <p className="muted" style={{ maxInlineSize: '26rem' }}>
                    No question is active right now. Host a question to go LIVE
                    in the group chat immediately with a 24-hour spotlight!
                  </p>
                  <div className="bento-toolbar-row">
                    <button
                      type="button"
                      className="primary-btn btn-with-icon"
                      onClick={() => setTab('host')}
                    >
                      <CyberIcon name="question-prism" size={16} />
                      <span>Host a Question Now</span>
                    </button>
                    {recentHistory.length > 0 && (
                      <button
                        type="button"
                        className="bento-modal-trigger quiz-mobile-archive-btn"
                        onClick={() => setArchiveOpen(true)}
                      >
                        <CyberIcon name="history" size={14} />
                        <span>Past Questions ({recentHistory.length})</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Right Bento Pane (Desktop): Recent Questions & Revealed Answers + My Queue */}
              <section className="panel cyber-bracket-card bento-card bento-card-expand quiz-desktop-archive-pane">
                <div className="bento-card-header">
                  <div className="row-between">
                    <div className="icon-heading">
                      <CyberIcon name="history" size={17} />
                      <strong>
                        Recent Stage Results ({recentHistory.length})
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="btn-text btn-xs btn-with-icon"
                      onClick={() => void loadState(false)}
                      disabled={busy}
                    >
                      <CyberIcon name="refresh" size={13} />
                      <span>Sync</span>
                    </button>
                  </div>

                  {myQueued.length > 0 && (
                    <div className="row-between">
                      <span className="quiz-status-pill mine">
                        <CyberIcon name="ticket" size={13} />
                        <span>
                          Your Queued:{' '}
                          {myQueued
                            .map((q) => `#${q.queue_position}`)
                            .join(', ')}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn-text btn-xs"
                        onClick={() => setTab('queue')}
                      >
                        Manage Queue →
                      </button>
                    </div>
                  )}
                </div>

                {recentHistory.length === 0 ? (
                  <p className="muted small" style={{ marginBlock: 'auto' }}>
                    Solved and expired questions with their revealed answers
                    will appear here.
                  </p>
                ) : (
                  <div className="bento-scroll-body">
                    <div className="stack-list">
                      {recentHistory.map(renderHistoryCard)}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ==================== TAB 2: HOST QUESTION (CENTERED NON-SHIFTING BENTO + RULES MODAL) ==================== */}
          {tab === 'host' && (
            <div className="bento-stage bento-fit">
              <section
                className="panel cyber-bracket-card bento-card"
                style={{ maxInlineSize: '46rem', marginInline: 'auto' }}
              >
                <div className="bento-card-header">
                  <div className="section-row-between">
                    <div className="icon-heading">
                      <CyberIcon name="question-prism" size={18} />
                      <strong>Host a Quiz Show Question</strong>
                    </div>
                    <div className="bento-toolbar-row">
                      <span className="quiz-slot-forecast">
                        {activeQ
                          ? `Enters Queue #${(data?.total_queued ?? 0) + 1}`
                          : 'Goes LIVE Immediately'}
                      </span>
                      <button
                        type="button"
                        className="bento-modal-trigger"
                        onClick={() => setHostRulesOpen(true)}
                      >
                        <CyberIcon name="info" size={14} />
                        <span>Rules</span>
                      </button>
                    </div>
                  </div>
                </div>

                <form
                  className="quiz-host-form bento-scroll-body"
                  onSubmit={handleCreateQuestion}
                >
                  <div className="quiz-form-group">
                    <label className="quiz-field-label" htmlFor="quiz-q-text">
                      1. Your Question ({questionText.length}/1000)
                    </label>
                    <textarea
                      id="quiz-q-text"
                      className="cyber-textarea"
                      rows={2}
                      maxLength={1000}
                      placeholder="What question do you want to challenge symm.city with?"
                      value={questionText}
                      onChange={(e) => setQuestionText(e.target.value)}
                      disabled={busy}
                    />
                  </div>

                  <div className="quiz-form-group">
                    <div className="row-between">
                      <label className="quiz-field-label" htmlFor="quiz-a-text">
                        2. Accepted Answer(s) (comma-separated)
                      </label>
                      <span
                        className={`tiny ${
                          !answerText.trim()
                            ? 'muted'
                            : answerPreview.valid
                              ? 'pos-txt'
                              : 'danger-text'
                        }`}
                      >
                        {!answerText.trim()
                          ? 'a-z, 0-9 & spaces only'
                          : answerPreview.valid
                            ? `✓ ${answerPreview.items.length} valid answer${
                                answerPreview.items.length === 1 ? '' : 's'
                              }`
                            : 'No symbols/punctuation'}
                      </span>
                    </div>
                    <input
                      id="quiz-a-text"
                      type="text"
                      className="cyber-input"
                      maxLength={600}
                      placeholder="e.g. minneapolis, twin cities, mpls"
                      value={answerText}
                      onChange={(e) => setAnswerText(e.target.value)}
                      disabled={busy}
                    />
                  </div>

                  <div className="quiz-two-col">
                    <div className="quiz-form-group">
                      <label
                        className="quiz-field-label"
                        htmlFor="quiz-prize-input"
                      >
                        3. Escrowed Prize CXP
                      </label>
                      <input
                        id="quiz-prize-input"
                        type="number"
                        min={1}
                        max={Math.min(
                          50_000,
                          Math.max(1, data?.user.cxp ?? 50_000),
                        )}
                        className="cyber-input"
                        value={prizeCxp}
                        onChange={(e) =>
                          setPrizeCxp(Math.max(0, Number(e.target.value)))
                        }
                        disabled={busy}
                      />
                      <div className="quiz-chip-row">
                        {[100, 250, 500, 1000, 2500].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={`chip-btn ${prizeCxp === amt ? 'active' : ''}`}
                            onClick={() => setPrizeCxp(amt)}
                          >
                            {amt.toLocaleString()}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="quiz-form-group">
                      <label
                        className="quiz-field-label"
                        htmlFor="quiz-cost-input"
                      >
                        4. Fee Per Guess (paid to you!)
                      </label>
                      <input
                        id="quiz-cost-input"
                        type="number"
                        min={0}
                        max={Math.min(
                          2_500,
                          Math.max(25, Math.floor(prizeCxp / 4)),
                        )}
                        className="cyber-input"
                        value={guessCost}
                        onChange={(e) =>
                          setGuessCost(Math.max(0, Number(e.target.value)))
                        }
                        disabled={busy}
                      />
                      <div className="quiz-chip-row">
                        {[0, 10, 25, 50, 100].map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={`chip-btn ${guessCost === amt ? 'active' : ''}`}
                            onClick={() => setGuessCost(amt)}
                          >
                            {amt === 0 ? 'Free' : amt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="primary-btn full-width-btn btn-with-icon"
                    disabled={
                      busy ||
                      !questionText.trim() ||
                      !answerPreview.valid ||
                      prizeCxp < 1 ||
                      prizeCxp > (data?.user.cxp ?? 0)
                    }
                  >
                    <CyberIcon name="send" size={16} />
                    <span>
                      {activeQ
                        ? `Escrow ${prizeCxp.toLocaleString()} CXP & Enter Queue #${(data?.total_queued ?? 0) + 1}`
                        : `Escrow ${prizeCxp.toLocaleString()} CXP & Go LIVE Now`}
                    </span>
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* ==================== TAB 3: QUEUE (SYMMETRICAL 2-COLUMN BENTO + ARCHIVE MODAL) ==================== */}
          {tab === 'queue' && (
            <div className="bento-stage bento-fill bento-grid-2 mobile-stack-auto">
              <section className="panel cyber-bracket-card bento-card bento-card-expand">
                <div className="bento-card-header">
                  <div className="section-row-between">
                    <div className="icon-heading">
                      <CyberIcon name="ticket" size={17} />
                      <strong>
                        Your Queued Questions ({myQueued.length})
                      </strong>
                    </div>
                    {recentHistory.length > 0 && (
                      <button
                        type="button"
                        className="bento-modal-trigger"
                        onClick={() => setArchiveOpen(true)}
                      >
                        <CyberIcon name="history" size={13} />
                        <span>Archive ({recentHistory.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {myQueued.length === 0 ? (
                  <p className="muted small" style={{ marginBlock: 'auto' }}>
                    You have no questions waiting in the queue.{' '}
                    <button
                      type="button"
                      className="inline-profile-link"
                      onClick={() => setTab('host')}
                    >
                      Host one here!
                    </button>
                  </p>
                ) : (
                  <div className="quiz-my-queue-list bento-scroll-body">
                    {myQueued.map((mq) => (
                      <div key={mq.id} className="quiz-queued-card">
                        <div className="section-row-between">
                          <span className="queue-pos-badge large">
                            #{mq.queue_position} in Queue
                            {data ? ` of ${data.total_queued}` : ''}
                          </span>
                          <span className="quiz-queued-prize">
                            {mq.prize_cxp.toLocaleString()} CXP &bull;{' '}
                            {mq.guess_cost > 0
                              ? `${mq.guess_cost} CXP/guess`
                              : 'Free'}
                          </span>
                        </div>
                        <p className="quiz-history-q">{mq.question_text}</p>
                        <div className="quiz-revealed-row">
                          <CyberIcon name="key" size={13} />
                          <span className="muted tiny">Your Answer(s):</span>
                          <div className="quiz-pill-wrap">
                            {mq.accepted_answers.map((a) => (
                              <span key={a} className="quiz-ans-pill">
                                {a}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="danger-ghost-btn btn-with-icon"
                          disabled={busy}
                          onClick={() => void handleCancelQuestion(mq.id, true)}
                        >
                          <CyberIcon name="close" size={13} />
                          <span>
                            Cancel (+{mq.prize_cxp.toLocaleString()} CXP Refund)
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel cyber-bracket-card bento-card bento-card-expand">
                <div className="bento-card-header">
                  <div className="section-row-between">
                    <div className="icon-heading">
                      <CyberIcon name="queue" size={16} />
                      <strong>
                        Upcoming Stage Lineup ({data?.queue_lineup.length ?? 0})
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="btn-text btn-xs"
                      onClick={() => void loadState(false)}
                    >
                      Refresh
                    </button>
                  </div>
                </div>
                {!data || data.queue_lineup.length === 0 ? (
                  <p className="muted small" style={{ marginBlock: 'auto' }}>
                    The queue is clear — next question goes straight to stage!
                  </p>
                ) : (
                  <div className="quiz-lineup-list bento-scroll-body">
                    {data.queue_lineup.map((item) => (
                      <div
                        key={item.id}
                        className={`quiz-lineup-row ${item.is_mine ? 'is-mine' : ''}`}
                      >
                        <span className="queue-pos-badge">
                          #{item.queue_position}
                        </span>
                        <div className="quiz-lineup-body">
                          <strong>
                            {item.asker_name}
                            {item.is_mine ? ' (You)' : ''}
                          </strong>
                          <span className="muted tiny">
                            {item.prize_cxp.toLocaleString()} CXP Prize &bull;{' '}
                            {item.guess_cost > 0
                              ? `${item.guess_cost.toLocaleString()} CXP/guess`
                              : 'Free guesses'}
                          </span>
                        </div>
                        {item.is_mine && (
                          <button
                            type="button"
                            className="danger-ghost-btn tiny-btn"
                            disabled={busy}
                            onClick={() =>
                              void handleCancelQuestion(item.id, true)
                            }
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ===================== TAB 4: QUIZ SHOW LEADERBOARD (CENTERED BENTO) ===================== */}
          {tab === 'ranks' && data && (
            <div className="bento-stage bento-fit">
              <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
                <div className="bento-card-header">
                  <div className="row-between">
                    <h2 className="section-heading icon-inline-row">
                      <CyberIcon name="trophy" size={20} />
                      <span>Quiz Show Leaderboard</span>
                    </h2>
                    <span className="pill-badge">
                      {data.leaderboard.length} Contestants
                    </span>
                  </div>
                </div>
                {data.leaderboard.length === 0 ? (
                  <p className="empty-hint">
                    No Quiz Show winners yet — answer or host a question to
                    claim #1!
                  </p>
                ) : (
                  <div className="leaderboard-list bento-scroll-body">
                    {data.leaderboard.map((row, idx) => (
                      <div
                        key={row.user_id}
                        className={`lb-row ${
                          row.user_id === data.user.user_id ? 'lb-me' : ''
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
                            {row.questions_hosted} hosted &bull; +
                            {row.prize_cxp_won.toLocaleString()} CXP won
                          </div>
                        </div>
                        <div className="lb-record">
                          <strong>{row.questions_won} Wins</strong>
                          <span>
                            +{row.fees_collected_cxp.toLocaleString()} fees
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </>
      )}

      {/* ================= MODAL: PAST STAGE ARCHIVE & REVEALED ANSWERS ================= */}
      <CyberDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        wide
        badge={
          <span className="pill-badge">
            {recentHistory.length} Completed Questions
          </span>
        }
        title="Past Stage Archive & Answers"
      >
        <div className="quiz-history-list">
          {recentHistory.map(renderHistoryCard)}
        </div>
      </CyberDialog>

      {/* ================= MODAL: QUIZ HOSTING RULES ================= */}
      <CyberDialog
        open={hostRulesOpen}
        onClose={() => setHostRulesOpen(false)}
        badge={<span className="pill-badge">24-Hour Broadcast Rules</span>}
        title="Quiz Show Hosting Rules"
      >
        <ul className="rules-list" style={{ margin: 0 }}>
          <li>
            <strong>1 Active Question at a Time:</strong> If the stage is empty,
            your question goes LIVE immediately in both the group chat and Mini
            App; otherwise it enters the FIFO queue.
          </li>
          <li>
            <strong>Prize &amp; Guess Fee Limits:</strong> Escrow up to 50,000
            CXP as the winner&apos;s prize and set an optional per-guess fee up
            to 25% of the prize (max 2,500 CXP).
          </li>
          <li>
            <strong>Host Earnings &amp; 24h Refund:</strong> When solved, you
            earn 95% of collected guess fees! If unsolved after 24 hours (or
            cancelled early), your full escrowed prize is refunded to you and
            guess fees are refunded to guessers.
          </li>
        </ul>
      </CyberDialog>
    </div>
  )
}
