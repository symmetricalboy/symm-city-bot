import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import type { SocialMemberSummary } from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { formatCompactCxp } from './CxpGraphsView'
import { CyberIcon } from './CyberIcon'

interface CitizenDirectoryViewProps {
  myUserId: number
  myDisplayName: string
  myLevel: number
  onSelectCitizen: (userId: number) => void
}

export function CitizenDirectoryView({
  myUserId,
  myDisplayName,
  myLevel,
  onSelectCitizen,
}: CitizenDirectoryViewProps) {
  const searchId = useId()
  const [members, setMembers] = useState<SocialMemberSummary[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const loadDirectory = useCallback(async () => {
    setLoading(true)
    setErr(null)
    try {
      const res = await socialApi.citizens()
      setMembers(res.members)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load citizens.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadDirectory()
  }, [loadDirectory])

  const myRow = useMemo(
    () => members.find((m) => Number(m.user_id) === Number(myUserId)) ?? null,
    [members, myUserId],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return members
    return members.filter(
      (m) =>
        m.display_name.toLowerCase().includes(q) ||
        (m.username && m.username.toLowerCase().includes(q)) ||
        (m.title && m.title.toLowerCase().includes(q)) ||
        (m.custom_title && m.custom_title.toLowerCase().includes(q)),
    )
  }, [members, query])

  return (
    <div className="bento-stage bento-fill citizen-directory-stage cyber-view-enter">
      {/* Prominent Top Button: View Your Own Profile */}
      <button
        type="button"
        className="citizen-self-cta-card cyber-bracket-card"
        onClick={() => {
          triggerHaptic('medium')
          onSelectCitizen(myUserId)
        }}
      >
        <CitizenAvatar
          userId={myUserId}
          name={myRow?.display_name || myDisplayName}
          size={48}
        />
        <div className="citizen-self-cta-copy">
          <span className="pill-badge">Your Citizen Profile</span>
          <strong>{myRow?.display_name || myDisplayName}</strong>
          <span className="tiny-hint">
            Level {myRow?.level ?? myLevel}
            {myRow?.custom_title
              ? ` • ${myRow.custom_title}`
              : myRow?.title
                ? ` • ${myRow.title}`
                : ''}
          </span>
        </div>
        <span className="menu-card-arrow" aria-hidden="true">
          →
        </span>
      </button>

      {/* Stationary Symmetrical Bento Card with Internal Scroll Directory */}
      <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
        <header className="bento-card-header">
          <div className="row-between">
            <h2 className="sub-heading icon-inline-row">
              <CyberIcon name="search" size={17} />
              <span>Browse Citizens ({filtered.length})</span>
            </h2>
            <button
              type="button"
              className="btn-text btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                void loadDirectory()
              }}
            >
              <CyberIcon name="refresh" size={14} />
              <span>Refresh</span>
            </button>
          </div>

          <label htmlFor={searchId} className="visually-hidden">
            Search citizens by name, username, or title
          </label>
          <input
            id={searchId}
            type="search"
            className="text-search-input"
            placeholder="Search citizens by name, @username, or title..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </header>

        <div className="bento-scroll-body">
          {err && (
            <div className="error-note icon-inline-row">
              <CyberIcon name="warning" size={15} />
              <span>{err}</span>
            </div>
          )}

          {loading && members.length === 0 ? (
            <p className="muted-copy">Loading @symmcity citizens...</p>
          ) : filtered.length === 0 ? (
            <p className="empty-hint">No citizens matched &ldquo;{query}&rdquo;.</p>
          ) : (
            <div className="citizen-directory-grid">
              {filtered.map((m) => {
                const isMe = Number(m.user_id) === Number(myUserId)
                return (
                  <button
                    key={m.user_id}
                    type="button"
                    className={`citizen-dir-row ${isMe ? 'is-me' : ''}`}
                    onClick={() => {
                      triggerHaptic('select')
                      onSelectCitizen(m.user_id)
                    }}
                  >
                    <CitizenAvatar
                      userId={m.user_id}
                      name={m.display_name}
                      size={38}
                      round={false}
                    />
                    <div className="citizen-dir-info">
                      <div className="citizen-dir-name-line">
                        <strong>{m.display_name}</strong>
                        {isMe && <span className="pill-badge">You</span>}
                      </div>
                      <div className="tiny-hint citizen-dir-meta-line">
                        <span>#{m.rank}</span>
                        <span>&bull; Lvl {m.level}</span>
                        {m.custom_title ? (
                          <span className="citizen-title-tag">
                            {m.custom_title}
                          </span>
                        ) : m.title ? (
                          <span>&bull; {m.title}</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="citizen-dir-right">
                      <strong>{formatCompactCxp(m.cxp)} CXP</strong>
                      <span className="citizen-dir-arrow" aria-hidden="true">
                        →
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
