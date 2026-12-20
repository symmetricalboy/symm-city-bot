import { useCallback, useEffect, useMemo, useState } from 'react'
import { quizApi } from '../api'
import type { QuizShowStatePayload } from '../types'
import { CyberIcon } from './CyberIcon'

interface QuizShowViewProps {
  onBack: () => void
  onCxpSync?: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
}

type QuizTab = 'stage' | 'host' | 'queue' | 'ranks'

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
  onBack,
  onCxpSync,
  onOpenProfile,
}: QuizShowViewProps) {
  const [data, setData] = useState<QuizShowStatePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<QuizTab>('stage')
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
    if (prizeCxp < 1) {
      setToast({ kind: 'err', text: 'Prize CXP must be at least 1 CXP.' })
      return
    }
    if (guessCost < 0) {
      setToast({ kind: 'err', text: 'Guess cost cannot be negative.' })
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
      const refundTotal = res.prize_returned + res.collected_paid
      const ansList = res.revealed_answers.join(', ')
      setToast({
        kind: 'ok',
        text: isQueued
          ? `Removed queued question & refunded +${refundTotal.toLocaleString()} CXP.`
          : `Active question cancelled (+${refundTotal.toLocaleString()} CXP returned). Answer(s) revealed: ${ansList}`,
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

  return (
    <div className="quiz-show-shell cyber-view-enter">
      {/* Hero Stage Banner */}
      <div className="cyber-hero-card quiz-hero-card">
        <img
          src="/assets/banner-quiz-show.webp"
          alt="Quiz Show Stage"
          className="cyber-hero-img"
          decoding="async"
        />
        <div className="cyber-hero-overlay">
          <div className="cyber-hero-top-row">
            <button type="button" className="ghost-btn btn-with-icon" onClick={onBack}>
              <CyberIcon name="back" size={15} />
              <span>Games</span>
            </button>
            <button
              type="button"
              className="ghost-btn btn-with-icon"
              onClick={() => void loadState(false)}
              disabled={busy}
            >
              <CyberIcon name="refresh" size={14} />
              <span>Sync</span>
            </button>
          </div>

          <div className="cyber-hero-title-row">
            <CyberIcon name="quiz" size={48} className="cyber-hero-emblem" />
            <div>
              <div className="cyber-kicker">LIVE COMMUNITY STAGE &bull; 24H CLOCK</div>
              <h2 className="cyber-hero-title">Quiz Show</h2>
              <p className="cyber-hero-sub">
                Host CXP questions or buzz in with the winning answer in chat &amp; Mini App.
              </p>
            </div>
          </div>

          <div className="quiz-hud-strip">
            <span className={`quiz-status-pill ${activeQ ? 'live' : 'open'}`}>
              <CyberIcon name="broadcast" size={13} />
              <span>{activeQ ? '1 Question LIVE' : 'Stage Open'}</span>
            </span>
            <span className="quiz-status-pill">
              <CyberIcon name="queue" size={13} />
              <span>{data?.total_queued ?? 0} in Queue</span>
            </span>
            {myQueued.length > 0 && (
              <span className="quiz-status-pill mine">
                <CyberIcon name="ticket" size={13} />
                <span>
                  Yours: {myQueued.map((q) => `#${q.queue_position}`).join(', ')}
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <nav className="sub-tab-bar quiz-tab-bar">
        <button
          type="button"
          className={`sub-tab-btn ${tab === 'stage' ? 'active' : ''}`}
          onClick={() => setTab('stage')}
        >
          <CyberIcon name="mic" size={15} />
          <span>Live Stage</span>
        </button>
        <button
          type="button"
          className={`sub-tab-btn ${tab === 'host' ? 'active' : ''}`}
          onClick={() => setTab('host')}
        >
          <CyberIcon name="question-prism" size={15} />
          <span>Host</span>
        </button>
        <button
          type="button"
          className={`sub-tab-btn ${tab === 'queue' ? 'active' : ''}`}
          onClick={() => setTab('queue')}
        >
          <CyberIcon name="queue" size={15} />
          <span>
            Queue{myQueued.length > 0 ? ` (${myQueued.length})` : ''}
          </span>
        </button>
        <button
          type="button"
          className={`sub-tab-btn ${tab === 'ranks' ? 'active' : ''}`}
          onClick={() => setTab('ranks')}
        >
          <CyberIcon name="trophy" size={15} />
          <span>Masters</span>
        </button>
      </nav>

      {toast && (
        <div className={`quiz-toast-banner quiz-toast-${toast.kind}`}>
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
        <div className="panel empty-panel">
          <div className="spinner" />
          <p className="muted">Connecting to Quiz Show Stage...</p>
        </div>
      ) : (
        <>
          {/* ==================== TAB 1: LIVE STAGE ==================== */}
          {tab === 'stage' && (
            <div className="quiz-tab-content">
              {activeQ ? (
                <section className="panel quiz-stage-card cyber-bracket-card">
                  <div className="quiz-stage-meta-top">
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
                    <div className="quiz-expiry-badge" title="24-hour stage window">
                      <CyberIcon name="hourglass" size={14} />
                      <span>{formatCountdown(liveRemainingSec)}</span>
                    </div>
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
                        {activeQ.guess_count} ({activeQ.collected_cxp.toLocaleString()} CXP)
                      </strong>
                    </div>
                  </div>

                  <div className="quiz-question-box">
                    <div className="quiz-question-label">
                      <CyberIcon name="question-prism" size={15} />
                      <span>ACTIVE QUESTION #{activeQ.id}</span>
                    </div>
                    <p className="quiz-question-prompt">{activeQ.question_text}</p>
                  </div>

                  {!activeQ.is_mine ? (
                    <form className="quiz-answer-form" onSubmit={handleAnswerSubmit}>
                      <label className="quiz-field-label" htmlFor="quiz-guess-input">
                        Buzz In Your Answer (case-insensitive &bull; a-z, 0-9 &amp; spaces)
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
                        <strong>Your question is LIVE on the group stage!</strong>
                      </div>
                      {activeQ.my_accepted_answers &&
                        activeQ.my_accepted_answers.length > 0 && (
                          <div className="quiz-secret-answers">
                            <span className="muted tiny">
                              Your accepted answer(s) (hidden from players):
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
                        onClick={() => void handleCancelQuestion(activeQ.id, false)}
                      >
                        <CyberIcon name="close" size={14} />
                        <span>
                          Cancel Active Question &amp; Reveal Answer (+
                          {(activeQ.prize_cxp + activeQ.collected_cxp).toLocaleString()}{' '}
                          CXP Refund)
                        </span>
                      </button>
                    </div>
                  )}
                </section>
              ) : (
                <section className="panel empty-panel cyber-bracket-card">
                  <CyberIcon name="quiz" size={56} />
                  <h3>The Quiz Show Stage Is Open!</h3>
                  <p className="muted">
                    No question is active right now. Host a question to go LIVE in the
                    group chat immediately with a 24-hour spotlight!
                  </p>
                  <button
                    type="button"
                    className="primary-btn btn-with-icon"
                    onClick={() => setTab('host')}
                  >
                    <CyberIcon name="question-prism" size={16} />
                    <span>Host a Question Now</span>
                  </button>
                </section>
              )}

              {/* Quick Preview of User's Queued Questions if any */}
              {myQueued.length > 0 && (
                <section className="panel quiz-mini-queue-callout">
                  <div className="section-row-between">
                    <div className="icon-heading">
                      <CyberIcon name="ticket" size={16} />
                      <strong>Your Queued Questions ({myQueued.length})</strong>
                    </div>
                    <button
                      type="button"
                      className="ghost-btn tiny-btn"
                      onClick={() => setTab('queue')}
                    >
                      Manage Queue
                    </button>
                  </div>
                  <div className="quiz-my-queue-chips">
                    {myQueued.map((mq) => (
                      <div key={mq.id} className="quiz-my-queue-chip">
                        <span className="queue-pos-badge">#{mq.queue_position} in Queue</span>
                        <span className="truncate-1">{mq.question_text}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Latest Revealed Results */}
              {data && data.recent_history.length > 0 && (
                <section className="panel">
                  <div className="icon-heading" style={{ marginBottom: 8 }}>
                    <CyberIcon name="history" size={16} />
                    <strong>Latest Stage Results &amp; Answer Reveals</strong>
                  </div>
                  <div className="quiz-history-list">
                    {data.recent_history.slice(0, 4).map((h) => (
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
                            Host: {h.asker_name} &bull; {h.prize_cxp.toLocaleString()} CXP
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
                              Won by <strong>{h.winner_name}</strong> (+
                              {h.prize_cxp.toLocaleString()} CXP across {h.guess_count}{' '}
                              guesses)
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* ==================== TAB 2: HOST QUESTION ==================== */}
          {tab === 'host' && (
            <section className="panel cyber-bracket-card">
              <div className="section-row-between" style={{ marginBottom: 10 }}>
                <div className="icon-heading">
                  <CyberIcon name="question-prism" size={18} />
                  <strong>Host a Quiz Show Question</strong>
                </div>
                <span className="quiz-slot-forecast">
                  {activeQ
                    ? `Enters Queue #${(data?.total_queued ?? 0) + 1}`
                    : 'Goes LIVE Immediately'}
                </span>
              </div>

              <form className="quiz-host-form" onSubmit={handleCreateQuestion}>
                <div className="quiz-form-group">
                  <label className="quiz-field-label" htmlFor="quiz-q-text">
                    1. Your Question ({questionText.length}/1000)
                  </label>
                  <textarea
                    id="quiz-q-text"
                    className="cyber-textarea"
                    rows={3}
                    maxLength={1000}
                    placeholder="What question do you want to challenge symm.city with?"
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    disabled={busy}
                  />
                </div>

                <div className="quiz-form-group">
                  <label className="quiz-field-label" htmlFor="quiz-a-text">
                    2. Accepted Answer(s) (letters a-z, numbers 0-9 &amp; spaces; comma-separated)
                  </label>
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
                  {answerText.trim() && (
                    <div className="quiz-answer-preview-box">
                      {answerPreview.valid ? (
                        <>
                          <span className="tiny muted">
                            Accepted ({answerPreview.items.length}):
                          </span>
                          <div className="quiz-pill-wrap">
                            {answerPreview.items.map((a) => (
                              <span key={a} className="quiz-ans-pill">
                                {a}
                              </span>
                            ))}
                          </div>
                        </>
                      ) : (
                        <span className="tiny danger-text">
                          Remove punctuation/symbols — use only letters, numbers, spaces, and commas.
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="quiz-two-col">
                  <div className="quiz-form-group">
                    <label className="quiz-field-label" htmlFor="quiz-prize-input">
                      3. Escrowed Prize CXP
                    </label>
                    <input
                      id="quiz-prize-input"
                      type="number"
                      min={1}
                      max={Math.max(1, data?.user.cxp ?? 1_000_000)}
                      className="cyber-input"
                      value={prizeCxp}
                      onChange={(e) => setPrizeCxp(Math.max(0, Number(e.target.value)))}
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
                    <label className="quiz-field-label" htmlFor="quiz-cost-input">
                      4. Fee Per Guess (paid to you!)
                    </label>
                    <input
                      id="quiz-cost-input"
                      type="number"
                      min={0}
                      max={1_000_000}
                      className="cyber-input"
                      value={guessCost}
                      onChange={(e) => setGuessCost(Math.max(0, Number(e.target.value)))}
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

                <div className="quiz-host-rules-note">
                  <CyberIcon name="info" size={15} />
                  <span>
                    Only 1 question is active at a time. Each question gets a full{' '}
                    <strong>24-hour</strong> window once live; if unanswered or cancelled,
                    your escrowed prize + collected guess fees are refunded and the answer
                    is revealed!
                  </span>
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
          )}

          {/* ==================== TAB 3: QUEUE & ARCHIVE ==================== */}
          {tab === 'queue' && (
            <div className="quiz-tab-content">
              <section className="panel cyber-bracket-card">
                <div className="section-row-between" style={{ marginBottom: 10 }}>
                  <div className="icon-heading">
                    <CyberIcon name="ticket" size={17} />
                    <strong>Your Queued Questions ({myQueued.length})</strong>
                  </div>
                  <span className="muted tiny">
                    {data?.total_queued ?? 0} total waiting
                  </span>
                </div>

                {myQueued.length === 0 ? (
                  <p className="muted small">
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
                  <div className="quiz-my-queue-list">
                    {myQueued.map((mq) => (
                      <div key={mq.id} className="quiz-queued-card">
                        <div className="section-row-between">
                          <span className="queue-pos-badge large">
                            #{mq.queue_position} in Queue
                            {data ? ` of ${data.total_queued}` : ''}
                          </span>
                          <span className="quiz-queued-prize">
                            {mq.prize_cxp.toLocaleString()} CXP Prize &bull;{' '}
                            {mq.guess_cost > 0 ? `${mq.guess_cost} CXP/guess` : 'Free guess'}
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
                            Cancel Queued Question (+{mq.prize_cxp.toLocaleString()} CXP
                            Refund)
                          </span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Public Queue Lineup */}
              <section className="panel">
                <div className="icon-heading" style={{ marginBottom: 8 }}>
                  <CyberIcon name="queue" size={16} />
                  <strong>Upcoming Stage Lineup ({data?.queue_lineup.length ?? 0})</strong>
                </div>
                {!data || data.queue_lineup.length === 0 ? (
                  <p className="muted small">The queue is clear — next question goes straight to stage!</p>
                ) : (
                  <div className="quiz-lineup-list">
                    {data.queue_lineup.map((item) => (
                      <div
                        key={item.id}
                        className={`quiz-lineup-row ${item.is_mine ? 'is-mine' : ''}`}
                      >
                        <span className="queue-pos-badge">#{item.queue_position}</span>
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
                            onClick={() => void handleCancelQuestion(item.id, true)}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Complete Recent Archive with Revealed Answers */}
              <section className="panel">
                <div className="icon-heading" style={{ marginBottom: 8 }}>
                  <CyberIcon name="history" size={16} />
                  <strong>Stage Archive &amp; Revealed Answers</strong>
                </div>
                {!data || data.recent_history.length === 0 ? (
                  <p className="muted small">No closed questions yet.</p>
                ) : (
                  <div className="quiz-history-list">
                    {data.recent_history.map((h) => (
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
                          <span className="muted tiny">Revealed Answer(s):</span>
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
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ==================== TAB 4: QUIZ MASTERS ==================== */}
          {tab === 'ranks' && (
            <section className="panel cyber-bracket-card">
              <div className="icon-heading" style={{ marginBottom: 10 }}>
                <CyberIcon name="trophy" size={18} />
                <strong>Quiz Show Hall of Fame</strong>
              </div>
              {!data || data.leaderboard.length === 0 ? (
                <p className="muted small">
                  No Quiz Show winners recorded yet — solve or host a question to claim #1!
                </p>
              ) : (
                <div className="leaderboard-list">
                  {data.leaderboard.map((row) => (
                    <div key={row.user_id} className="lb-row">
                      <div className="lb-rank">
                        {row.rank === 1 ? (
                          <CyberIcon name="rank-1" size={22} />
                        ) : row.rank === 2 ? (
                          <CyberIcon name="rank-2" size={22} />
                        ) : row.rank === 3 ? (
                          <CyberIcon name="rank-3" size={22} />
                        ) : (
                          <span>#{row.rank}</span>
                        )}
                      </div>
                      <div className="lb-info">
                        {onOpenProfile ? (
                          <button
                            type="button"
                            className="inline-profile-link lb-name"
                            onClick={() => onOpenProfile(row.user_id)}
                          >
                            {row.display_name}
                          </button>
                        ) : (
                          <div className="lb-name">{row.display_name}</div>
                        )}
                        <div className="lb-sub">
                          {row.questions_won} solved &bull; {row.questions_hosted} hosted
                          {row.fees_collected_cxp > 0
                            ? ` • +${row.fees_collected_cxp.toLocaleString()} CXP fees`
                            : ''}
                        </div>
                      </div>
                      <div className="lb-metric">
                        <strong>+{row.prize_cxp_won.toLocaleString()}</strong>
                        <span className="tiny muted">CXP won</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
