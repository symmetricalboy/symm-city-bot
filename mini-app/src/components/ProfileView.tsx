import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import type { UserProfilePayload } from '../types'
import { CurioArtIcon } from './CurioArtIcon'
import { formatCompactCxp } from './CxpGraphsView'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

type ProfileSectionTab = 'stats' | 'curios' | 'achievements' | 'activity'

interface ProfileViewProps {
  myUserId: number
  targetUserId: number
  onSelectTargetUser: (userId: number) => void
  onSendCurioGift: (recipientUserId: number) => void
  onTargetedSteal: (targetUserId: number) => void
  onCompareGraph: (userIds: number[]) => void
}

export function ProfileView({
  myUserId,
  targetUserId,
  onSelectTargetUser,
  onSendCurioGift,
  onTargetedSteal,
  onCompareGraph,
}: ProfileViewProps) {
  const memberSearchId = useId()
  const [data, setData] = useState<UserProfilePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const [sectionTab, setSectionTab] = useState<ProfileSectionTab>('stats')
  const [showMemberSwitcher, setShowMemberSwitcher] = useState(false)
  const [memberQuery, setMemberQuery] = useState('')

  const effectiveUid = targetUserId > 0 ? targetUserId : myUserId

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true)
      const res = await socialApi.profile(effectiveUid)
      setData(res)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load user profile.')
    } finally {
      setLoading(false)
    }
  }, [effectiveUid])

  useEffect(() => {
    void loadProfile()
  }, [loadProfile])

  const filteredMembers = useMemo(() => {
    const list = data?.members ?? []
    const q = memberQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (m) =>
        m.display_name.toLowerCase().includes(q) ||
        (m.username && m.username.toLowerCase().includes(q)),
    )
  }, [data?.members, memberQuery])

  if (loading && !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Loading citizen dossier &amp; curio cabinet...</p>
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
            <span>{err || 'Profile unavailable.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadProfile()}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const { profile, stats, achievements, curios, recent_activity, is_self } = data

  return (
    <div className="tab-panel-inner cyber-view-enter">
      {/* Member Switcher & Hero Identity Card */}
      <section className="panel-card profile-hero-card cyber-bracket-card">
        <div className="row-between">
          <span className="pill-badge">
            Rank #{profile.rank} &bull; Level {profile.level} {profile.title}
          </span>
          <div className="cxp-lb-btn-pair">
            {!is_self && (
              <button
                type="button"
                className="btn-secondary btn-xs btn-with-icon"
                onClick={() => {
                  triggerHaptic('select')
                  onSelectTargetUser(myUserId)
                }}
              >
                <CyberIcon name="user" size={13} />
                <span>Me</span>
              </button>
            )}
            <button
              type="button"
              className="btn-secondary btn-xs btn-with-icon"
              aria-expanded={showMemberSwitcher}
              onClick={() => {
                triggerHaptic('select')
                setShowMemberSwitcher((v) => !v)
              }}
            >
              <CyberIcon name={showMemberSwitcher ? 'close' : 'search'} size={13} />
              <span>{showMemberSwitcher ? 'Close' : 'Switch Member'}</span>
            </button>
          </div>
        </div>

        {showMemberSwitcher && (
          <div className="target-picker-panel">
            <label htmlFor={memberSearchId} className="visually-hidden">
              Search community members
            </label>
            <input
              id={memberSearchId}
              type="search"
              className="text-search-input"
              placeholder="Inspect any @symmcity member..."
              value={memberQuery}
              onChange={(e) => setMemberQuery(e.target.value)}
            />
            <div className="target-member-scroll">
              {filteredMembers.slice(0, 30).map((m) => (
                <button
                  key={m.user_id}
                  type="button"
                  className={`target-member-row ${
                    m.user_id === profile.user_id ? 'is-selected' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setShowMemberSwitcher(false)
                    onSelectTargetUser(m.user_id)
                  }}
                >
                  <div>
                    <strong>{m.display_name}</strong>{' '}
                    <span className="muted-tag">Lvl {m.level}</span>
                  </div>
                  <span className="target-cxp-tag">
                    {formatCompactCxp(m.cxp)} CXP
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="profile-identity-block">
          <div className="profile-avatar-monogram" aria-hidden="true">
            {(profile.display_name || '?').slice(0, 1).toUpperCase()}
          </div>
          <div className="profile-identity-text">
            <h2 className="section-heading">{profile.display_name}</h2>
            <div className="tiny-hint icon-inline-row">
              {profile.username ? `@${profile.username} • ` : ''}
              {profile.location ? (
                <>
                  <CyberIcon name="location" size={12} />
                  <span>{profile.location}</span>
                </>
              ) : profile.timezone ? (
                <>
                  <CyberIcon name="clock" size={12} />
                  <span>{profile.timezone}</span>
                </>
              ) : (
                <span>symm.city Citizen</span>
              )}
            </div>
          </div>
        </div>

        {profile.bio_summary && (
          <p className="profile-bio-box">{profile.bio_summary}</p>
        )}

        {profile.interests.length > 0 && (
          <div className="hub-card-chips">
            {profile.interests.slice(0, 6).map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        )}

        <div className="economy-pulse-grid">
          <div className="pulse-tile">
            <span className="pulse-lbl">Balance</span>
            <strong>{formatCompactCxp(profile.cxp)} CXP</strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Peak CXP</span>
            <strong>{formatCompactCxp(profile.peak_cxp)}</strong>
          </div>
          <div className="pulse-tile">
            <span className="pulse-lbl">Badges &amp; Curios</span>
            <strong className="icon-inline-row" style={{ justifyContent: 'center' }}>
              <CyberIcon name="medal" size={14} />
              <span>{achievements.unlocked_count}</span>
              <span>&bull;</span>
              <CyberIcon name="gift" size={14} />
              <span>{curios.total_owned}</span>
            </strong>
          </div>
        </div>

        {!is_self && (
          <div className="game-quick-shortcuts">
            <button
              type="button"
              className="btn-primary btn-compact btn-with-icon"
              onClick={() => {
                triggerHaptic('medium')
                onSendCurioGift(profile.user_id)
              }}
            >
              <CyberIcon name="gift" size={15} />
              <span>Send Gift</span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-compact btn-with-icon"
              onClick={() => {
                triggerHaptic('medium')
                onTargetedSteal(profile.user_id)
              }}
            >
              <CyberIcon name="crosshair" size={15} />
              <span>Steal (50 CXP)</span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-compact btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                onCompareGraph([myUserId, profile.user_id])
              }}
            >
              <CyberIcon name="chart-up" size={15} />
              <span>Compare</span>
            </button>
          </div>
        )}
      </section>

      {/* Profile Sub-Section Tablist */}
      <section className="panel-card cyber-bracket-card">
        <div
          className="filter-scroll-row"
          role="tablist"
          aria-label="Profile sections"
        >
          {(
            [
              ['stats', 'Game Stats', 'graphs'],
              ['curios', `Curios (${curios.total_owned})`, 'shop'],
              [
                'achievements',
                `Badges (${achievements.unlocked_count}/${achievements.total_count})`,
                'achievements',
              ],
              ['activity', 'Activity', 'bolt'],
            ] as const
          ).map(([tk, tlbl, tIcon]) => (
            <button
              key={tk}
              type="button"
              role="tab"
              aria-selected={sectionTab === tk}
              className={`mini-filter-btn btn-with-icon ${
                sectionTab === tk ? 'active' : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                setSectionTab(tk)
              }}
            >
              <CyberIcon name={tIcon} size={15} />
              <span>{tlbl}</span>
            </button>
          ))}
        </div>

        {/* SUB-TAB 1: CROSS-GAME & CHAT STATS */}
        {sectionTab === 'stats' && (
          <div className="profile-stats-grid">
            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="chat" size={16} />
                <span>Chat &amp; AI Companion</span>
              </strong>
              <div className="tiny-hint">
                Messages: <strong>{stats.chat.messages_sent.toLocaleString()}</strong> &bull;
                Reacts Recv: <strong>{stats.chat.pos_reactions_received}</strong> &bull;
                Given: <strong>{stats.chat.pos_reactions_given}</strong>
              </div>
              <div className="tiny-hint">
                AI Asks: <strong>{stats.chat.ai_asks}</strong> &bull; Images:{' '}
                <strong>{stats.chat.ai_images_generated}</strong> &bull; CXP Gifted:{' '}
                <strong>{stats.chat.give_sent_cxp.toLocaleString()}</strong>
              </div>
            </article>

            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="triad" size={18} />
                <span>Symm Triad</span>
              </strong>
              <div className="tiny-hint">
                PvP: <strong>{stats.triad.pvp_wins}W-{stats.triad.pvp_losses}L</strong>{' '}
                &bull; Story Stages:{' '}
                <strong>{stats.triad.story_stages_cleared}/24</strong> (
                {stats.triad.story_chapters_cleared}/6 Chapters)
              </div>
              <div className="tiny-hint">
                Binder:{' '}
                <strong>
                  {stats.triad.unique_cards}/{stats.triad.catalog_total}
                </strong>{' '}
                &bull; Stolen: <strong>{stats.triad.cards_stolen}</strong> &bull; Packs:{' '}
                <strong>{stats.triad.packs_opened}</strong>
              </div>
            </article>

            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="slots" size={18} />
                <span>Symm Slots</span>
              </strong>
              <div className="tiny-hint">
                Spins:{' '}
                <strong>{stats.slots.total_spins_spent.toLocaleString()}</strong> &bull;
                Won:{' '}
                <strong>+{stats.slots.total_won_cxp.toLocaleString()} CXP</strong>
              </div>
              <div className="tiny-hint">
                Best Hit:{' '}
                <strong>{stats.slots.biggest_win_cxp.toLocaleString()}</strong> &bull;
                777s: <strong>{stats.slots.total_jackpots}</strong> &bull; Vault Raids:{' '}
                <strong>{stats.slots.total_raids}</strong>
              </div>
            </article>

            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="clicker" size={18} />
                <span>CXP Clicker</span>
              </strong>
              <div className="tiny-hint">
                Total Taps:{' '}
                <strong>{stats.clicker.total_taps.toLocaleString()}</strong> &bull; Crits:{' '}
                <strong>{stats.clicker.total_crits.toLocaleString()}</strong> &bull; Orbs:{' '}
                <strong>{stats.clicker.total_orbs}</strong>
              </div>
              <div className="tiny-hint">
                Clicker CXP Earned:{' '}
                <strong>
                  +{stats.clicker.total_earned_cxp.toLocaleString()} CXP
                </strong>
              </div>
            </article>

            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="steal" size={18} />
                <span>Stealing &amp; Vault Defenses</span>
              </strong>
              <div className="tiny-hint">
                Range:{' '}
                <strong>
                  {stats.steal.min_steal}&ndash;{stats.steal.max_steal} CXP
                </strong>{' '}
                ({stats.steal.cooldown_minutes}m) &bull; Steals:{' '}
                <strong>{stats.steal.steals_succeeded}</strong> (+
                {stats.steal.total_stolen_cxp.toLocaleString()} CXP)
              </div>
              <div className="tiny-hint">
                Traps Sprung: <strong>{stats.steal.traps_triggered}</strong> (+
                {stats.steal.trap_reversed_cxp.toLocaleString()} CXP) &bull; Shields:{' '}
                <strong>{stats.steal.shields_triggered}</strong>
              </div>
            </article>

            <article className="compare-user-stat-card">
              <strong className="icon-inline-row">
                <CyberIcon name="quiz" size={18} />
                <span>Quiz Show</span>
              </strong>
              <div className="tiny-hint">
                Quiz Wins: <strong>{stats.trivia.questions_won}</strong> (Best Prize:{' '}
                <strong>{stats.trivia.max_prize_won.toLocaleString()} CXP</strong>) &bull;
                Hosted: <strong>{stats.trivia.questions_hosted}</strong>
              </div>
            </article>
          </div>
        )}

        {/* SUB-TAB 2: CURIO CABINET */}
        {sectionTab === 'curios' && (
          <div>
            <p className="muted-copy">
              Unique Designs: <strong>{curios.unique_owned}/64</strong> • Cabinet
              Value: <strong>{curios.total_value_cxp.toLocaleString()} CXP</strong> •
              Gifts Sent: <strong>{curios.gifts_sent_count}</strong> • Received:{' '}
              <strong>{curios.gifts_received_count}</strong>
            </p>
            {curios.items.length === 0 ? (
              <p className="empty-hint">
                No curios in this cabinet yet!
                {!is_self ? ' Tap Send Gift above to surprise them!' : ''}
              </p>
            ) : (
              <div className="curio-cabinet-list">
                {curios.items.map((c) => (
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
                        <span style={{ color: c.color_hex }}>
                          • {c.color_label}
                        </span>
                      </strong>
                      <span className="tiny-hint">
                        {c.tier_label} ({c.price_cxp.toLocaleString()} CXP)
                        {c.gifted_by_name
                          ? ` • Gifted by ${c.gifted_by_name}`
                          : ' • Self-Collected'}
                      </span>
                      {c.gift_message && (
                        <div className="curio-gift-note-quote">
                          “{c.gift_message}”
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 3: ACHIEVEMENTS */}
        {sectionTab === 'achievements' && (
          <div>
            <p className="muted-copy">
              Completion: <strong>{achievements.completion_pct}%</strong> (+
              <strong>{achievements.bonus_cxp_earned.toLocaleString()} CXP</strong>{' '}
              earned)
            </p>
            {achievements.unlocked.length === 0 ? (
              <p className="empty-hint">No achievements unlocked yet.</p>
            ) : (
              <div className="achievements-card-list">
                {achievements.unlocked.map((b) => (
                  <article
                    key={b.key}
                    className={`achievement-row-card tier-${b.tier} is-unlocked`}
                  >
                    <div className="ach-icon-orb" aria-hidden="true">
                      <CyberTokenIcon
                        token={b.icon}
                        semanticKey={b.category}
                        size={22}
                      />
                    </div>
                    <div className="ach-main-body">
                      <div className="ach-title-line">
                        <strong>{b.name}</strong>
                        <span className={`ach-tier-badge tier-${b.tier}`}>
                          {b.tier.toUpperCase()}
                        </span>
                      </div>
                      <p className="tiny-hint">{b.desc}</p>
                    </div>
                    <div className="ach-reward-col">
                      <strong className="pos-txt">
                        +{b.reward_cxp.toLocaleString()}
                      </strong>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 4: RECENT ACTIVITY */}
        {sectionTab === 'activity' && (
          <div>
            {recent_activity.length === 0 ? (
              <p className="empty-hint">No recent Mini App activity recorded.</p>
            ) : (
              <div className="activity-feed-list">
                {recent_activity.map((act) => {
                  const cleanedSummary = act.summary
                    .replace(
                      /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2300-\u23FF\uFE0F]/gu,
                      '',
                    )
                    .replace(/\s+/g, ' ')
                    .trim()
                  return (
                    <div
                      key={act.id}
                      className="activity-feed-item icon-inline-row"
                    >
                      <CyberTokenIcon
                        token={act.summary}
                        semanticKey={act.domain}
                        fallback="bolt"
                        size={16}
                      />
                      <span>{cleanedSummary}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
