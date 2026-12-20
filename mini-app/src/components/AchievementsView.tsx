import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import type { AchievementTier, AchievementsHubPayload } from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

interface AchievementsViewProps {
  myUserId: number
  onLiveCxpChange: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

const TIER_LABELS: Record<AchievementTier, string> = {
  bronze: 'BRONZE',
  silver: 'SILVER',
  gold: 'GOLD',
  diamond: 'DIAMOND',
  mythic: 'MYTHIC',
}

export function AchievementsView({
  myUserId,
  onLiveCxpChange,
  onOpenProfile,
  onShowToast,
}: AchievementsViewProps) {
  const searchId = useId()
  const [data, setData] = useState<AchievementsHubPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [categoryFilter, setCategoryFilter] = useState<string>('ALL')
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>(
    'all',
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [showHunters, setShowHunters] = useState(false)

  const loadHub = useCallback(async () => {
    try {
      setLoading(true)
      const res = await socialApi.achievements()
      setData(res)
      setErr(null)
      onLiveCxpChange(res.cxp)
      if (res.newly_unlocked.length > 0) {
        triggerHaptic('heavy')
        const bonusSum = res.newly_unlocked.reduce(
          (acc, u) => acc + u.reward_cxp,
          0,
        )
        onShowToast(
          `Unlocked ${res.newly_unlocked.length} Achievement${
            res.newly_unlocked.length === 1 ? '' : 's'
          } (+${bonusSum.toLocaleString()} CXP)!`,
        )
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load Achievements.')
    } finally {
      setLoading(false)
    }
  }, [onLiveCxpChange, onShowToast])

  useEffect(() => {
    void loadHub()
  }, [loadHub])

  const filteredItems = useMemo(() => {
    const items = data?.achievements ?? []
    const q = searchQuery.trim().toLowerCase()
    return items.filter((a) => {
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false
      if (statusFilter === 'unlocked' && !a.unlocked) return false
      if (statusFilter === 'locked' && a.unlocked) return false
      if (
        q &&
        !a.name.toLowerCase().includes(q) &&
        !a.desc.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [data?.achievements, categoryFilter, statusFilter, searchQuery])

  if (loading && !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Evaluating all 109 symm.city achievements...</p>
        </section>
      </div>
    )
  }

  if (err || !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <div className="error-note icon-inline-row">
            <CyberIcon name="warning" size={16} />
            <span>{err || 'Could not load Achievements.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadHub()}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const { summary, categories, leaderboard } = data

  return (
    <div className="tab-panel-inner cyber-view-enter">
      {/* Overall Completion Hero Card */}
      <section className="panel-card cyber-bracket-card">
        <div className="row-between">
          <div className="icon-heading-block">
            <CyberIcon name="achievements" size={44} className="cyber-hero-emblem" />
            <div>
              <span className="pill-badge">
                {summary.completion_pct}% Complete &bull; 10 Categories
              </span>
              <h2 className="section-heading">
                Achievements ({summary.unlocked_count}/{summary.total_count})
              </h2>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary btn-xs btn-with-icon"
            onClick={() => {
              triggerHaptic('select')
              setShowHunters((v) => !v)
            }}
          >
            <CyberIcon name={showHunters ? 'medal' : 'trophy'} size={14} />
            <span>{showHunters ? 'My Badges' : 'Top Hunters'}</span>
          </button>
        </div>

        <div className="economy-pulse-grid">
          <div className="pulse-tile">
            <span className="pulse-lbl">Unlocked</span>
            <strong>
              {summary.unlocked_count} / {summary.total_count}
            </strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Bonus CXP Earned</span>
            <strong className="pos-txt">
              +{summary.earned_cxp.toLocaleString()}
            </strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Total Pool</span>
            <strong>{summary.possible_cxp.toLocaleString()} CXP</strong>
          </div>
        </div>

        <progress
          className="slots-native-progress hype-progress"
          value={summary.unlocked_count}
          max={summary.total_count}
          aria-label="Overall achievement completion"
        />
      </section>

      {showHunters ? (
        <section className="panel-card cyber-bracket-card">
          <h3 className="sub-heading icon-inline-row">
            <CyberIcon name="trophy" size={17} />
            <span>Top Achievement Hunters</span>
          </h3>
          {leaderboard.length === 0 ? (
            <p className="empty-hint">No achievements unlocked yet.</p>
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
                      <span className="muted-tag">Lvl {row.level}</span>
                    </div>
                    <div className="lb-sub">
                      +{row.bonus_cxp_earned.toLocaleString()} bonus CXP earned
                    </div>
                  </div>
                  <div className="lb-record">
                    <strong className="icon-inline-row">
                      <CyberIcon name="medal" size={15} />
                      <span>
                        {row.unlocked_count}/{row.total_achievements}
                      </span>
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="panel-card cyber-bracket-card">
          {/* Scrollable 10-Category Tablist */}
          <div
            className="filter-scroll-row"
            role="tablist"
            aria-label="Achievement categories"
          >
            <button
              type="button"
              role="tab"
              aria-selected={categoryFilter === 'ALL'}
              className={`mini-filter-btn btn-with-icon ${
                categoryFilter === 'ALL' ? 'active' : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                setCategoryFilter('ALL')
              }}
            >
              <CyberIcon name="globe" size={14} />
              <span>
                All ({summary.unlocked_count}/{summary.total_count})
              </span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                role="tab"
                aria-selected={categoryFilter === cat.key}
                className={`mini-filter-btn btn-with-icon ${
                  categoryFilter === cat.key ? 'active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setCategoryFilter(cat.key)
                }}
              >
                <CyberTokenIcon
                  semanticKey={cat.key}
                  token={cat.icon}
                  size={15}
                />
                <span>
                  {cat.name} ({cat.unlocked}/{cat.total})
                </span>
              </button>
            ))}
          </div>

          <div className="row-between">
            <div className="toggle-pill-group">
              {(
                [
                  ['all', 'All', 'sparkle'],
                  ['unlocked', 'Unlocked', 'check'],
                  ['locked', 'In Progress', 'hourglass'],
                ] as const
              ).map(([sk, slbl, sIcon]) => (
                <button
                  key={sk}
                  type="button"
                  className={`mini-filter-btn btn-with-icon ${
                    statusFilter === sk ? 'active' : ''
                  }`}
                  onClick={() => setStatusFilter(sk)}
                >
                  <CyberIcon name={sIcon} size={13} />
                  <span>{slbl}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="lb-search-row">
            <label htmlFor={searchId} className="visually-hidden">
              Search achievements
            </label>
            <input
              id={searchId}
              type="search"
              className="text-search-input"
              placeholder="Search achievement title or goal..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="achievements-card-list">
            {filteredItems.map((ach) => (
              <article
                key={ach.key}
                className={`achievement-row-card tier-${ach.tier} ${
                  ach.unlocked ? 'is-unlocked' : ''
                }`}
              >
                <div className="ach-icon-orb" aria-hidden="true">
                  {ach.unlocked ? (
                    <CyberTokenIcon
                      token={ach.icon}
                      semanticKey={ach.category}
                      size={22}
                    />
                  ) : (
                    <CyberIcon name="lock" size={20} />
                  )}
                </div>
                <div className="ach-main-body">
                  <div className="ach-title-line">
                    <strong>{ach.name}</strong>
                    <span className={`ach-tier-badge tier-${ach.tier}`}>
                      {TIER_LABELS[ach.tier]}
                    </span>
                  </div>
                  <p className="tiny-hint">{ach.desc}</p>
                  <div className="ach-progress-wrap">
                    <div className="ach-progress-bar-bg" aria-hidden="true">
                      <div
                        className="ach-progress-bar-fill"
                        style={{ width: `${ach.progress_pct}%` }}
                      />
                    </div>
                    <span className="ach-progress-nums">
                      {ach.current.toLocaleString()} / {ach.target.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="ach-reward-col">
                  <strong className={ach.unlocked ? 'pos-txt' : ''}>
                    +{ach.reward_cxp.toLocaleString()}
                  </strong>
                  <span>{ach.unlocked ? 'EARNED' : 'CXP'}</span>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
