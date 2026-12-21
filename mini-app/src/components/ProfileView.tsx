import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { socialApi } from '../api'
import { triggerHaptic } from '../telegram'
import { DEFAULT_APP_BACKGROUNDS, DEFAULT_APP_THEMES } from '../themes'
import type {
  AchievementItem,
  AchievementTier,
  AppThemeDef,
  OwnedCurioItem,
  UserProfilePayload,
} from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { CurioArtIcon } from './CurioArtIcon'
import { formatCompactCxp } from './CxpGraphsView'
import { CyberDialog } from './CyberDialog'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

export type ProfileSectionTab = 'dossier' | 'achievements' | 'inventory'

const TIER_LABELS: Record<AchievementTier, string> = {
  bronze: 'BRONZE',
  silver: 'SILVER',
  gold: 'GOLD',
  diamond: 'DIAMOND',
  mythic: 'MYTHIC',
}

interface ProfileViewProps {
  activeTab: ProfileSectionTab
  myUserId: number
  myCxp: number
  targetUserId: number
  onSelectTargetUser: (userId: number) => void
  onSendCurioGift: (recipientUserId: number) => void
  onOpenStoreTab: (
    tab: 'gifts' | 'colors' | 'backgrounds' | 'titles' | 'donate',
  ) => void
  onTargetedSteal: (targetUserId: number) => void
  onCompareGraph: (userIds: number[]) => void
  onExploreUserMemories: (opts: {
    userId: number
    displayName: string
    initialQuery?: string
  }) => void
  themesCatalog: AppThemeDef[]
  myEquippedTheme: string
  myEquippedBg: string
  onProfileDisplayThemeChange: (themeKey: string | null) => void
  onProfileDisplayBgChange: (bgKey: string | null) => void
  onShowToast: (msg: string) => void
}

export function ProfileView({
  activeTab,
  myUserId,
  myCxp,
  targetUserId,
  onSelectTargetUser,
  onSendCurioGift,
  onOpenStoreTab,
  onTargetedSteal,
  onCompareGraph,
  onExploreUserMemories,
  themesCatalog,
  myEquippedTheme,
  myEquippedBg,
  onProfileDisplayThemeChange,
  onProfileDisplayBgChange,
  onShowToast,
}: ProfileViewProps) {
  const memberSearchId = useId()
  const achSearchId = useId()
  const regiftNoteId = useId()

  const [data, setData] = useState<UserProfilePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  // Citizen Switcher Modal (<CyberDialog>)
  const [showMemberSwitcher, setShowMemberSwitcher] = useState(false)
  const [memberQuery, setMemberQuery] = useState('')

  // Detailed Achievements filters + Modal (<CyberDialog>)
  const [achCategoryFilter, setAchCategoryFilter] = useState<string>('ALL')
  const [achStatusFilter, setAchStatusFilter] = useState<
    'all' | 'in_progress' | 'unlocked' | 'locked'
  >('all')
  const [achSearchQuery, setAchSearchQuery] = useState('')
  const [achFilterOpen, setAchFilterOpen] = useState(false)

  // Curio Inventory Re-Gift Modal (<CyberDialog>)
  const [regiftTargetCurio, setRegiftTargetCurio] =
    useState<OwnedCurioItem | null>(null)
  const [regiftRecipientId, setRegiftRecipientId] = useState<number | null>(null)
  const [regiftMemberQuery, setRegiftMemberQuery] = useState('')
  const [regiftNote, setRegiftNote] = useState('')
  const [busyRegift, setBusyRegift] = useState(false)

  const effectiveUid = targetUserId > 0 ? targetUserId : myUserId

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true)
      const res = await socialApi.profile(effectiveUid)
      setData(res)
      setErr(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load citizen profile.')
    } finally {
      setLoading(false)
    }
  }, [effectiveUid])

  useEffect(() => {
    void loadProfile()
  }, [loadProfile])

  // Determine the color & animated background that style this citizen's profile page for ALL viewers
  const profileOwnerThemeKey = data?.is_self
    ? myEquippedTheme
    : data?.profile.equipped_app_theme || 'cyber_nexus'
  const profileOwnerBgKey = data?.is_self
    ? myEquippedBg
    : data?.profile.equipped_app_bg || 'cyber_skyline'

  useEffect(() => {
    if (!data) return
    onProfileDisplayThemeChange(profileOwnerThemeKey)
    onProfileDisplayBgChange(profileOwnerBgKey)
  }, [
    data,
    profileOwnerThemeKey,
    profileOwnerBgKey,
    onProfileDisplayThemeChange,
    onProfileDisplayBgChange,
  ])

  useEffect(() => {
    return () => {
      onProfileDisplayThemeChange(null)
      onProfileDisplayBgChange(null)
    }
  }, [onProfileDisplayThemeChange, onProfileDisplayBgChange])

  const catalogThemes =
    themesCatalog.length > 0 ? themesCatalog : DEFAULT_APP_THEMES

  const ownerThemeDef = useMemo(
    () =>
      catalogThemes.find((t) => t.key === profileOwnerThemeKey) ??
      DEFAULT_APP_THEMES[0],
    [catalogThemes, profileOwnerThemeKey],
  )

  const ownerBgDef = useMemo(
    () =>
      DEFAULT_APP_BACKGROUNDS.find((b) => b.key === profileOwnerBgKey) ??
      DEFAULT_APP_BACKGROUNDS[0],
    [profileOwnerBgKey],
  )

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

  const giftableMembers = useMemo(() => {
    const list = (data?.members ?? []).filter((m) => m.user_id !== myUserId)
    const q = regiftMemberQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (m) =>
        m.display_name.toLowerCase().includes(q) ||
        (m.username && m.username.toLowerCase().includes(q)),
    )
  }, [data?.members, myUserId, regiftMemberQuery])

  // Build unified full achievement items list
  const allAchievementItems: AchievementItem[] = useMemo(() => {
    if (!data) return []
    if (data.achievements.items && data.achievements.items.length > 0) {
      return data.achievements.items
    }
    const unlockedMapped: AchievementItem[] = data.achievements.unlocked.map(
      (u) => ({
        key: u.key,
        category: u.category,
        name: u.name,
        icon: u.icon,
        tier: u.tier,
        target: 1,
        current: 1,
        progress_pct: 100,
        reward_cxp: u.reward_cxp,
        desc: u.desc,
        unlocked: true,
        unlocked_at: u.unlocked_at,
      }),
    )
    const inProgMapped: AchievementItem[] = data.achievements.in_progress.map(
      (p) => ({
        key: p.key,
        category: p.category,
        name: p.name,
        icon: p.icon,
        tier: p.tier,
        target: p.target,
        current: p.current,
        progress_pct: p.progress_pct,
        reward_cxp: p.reward_cxp,
        desc: p.desc,
        unlocked: false,
      }),
    )
    return [...unlockedMapped, ...inProgMapped]
  }, [data])

  const filteredAchievements = useMemo(() => {
    const q = achSearchQuery.trim().toLowerCase()
    return allAchievementItems
      .filter((a) => {
        if (achCategoryFilter !== 'ALL' && a.category !== achCategoryFilter) {
          return false
        }
        if (achStatusFilter === 'unlocked' && !a.unlocked) return false
        if (achStatusFilter === 'locked' && a.unlocked) return false
        if (
          achStatusFilter === 'in_progress' &&
          (a.unlocked || a.current <= 0)
        ) {
          return false
        }
        if (
          q &&
          !a.name.toLowerCase().includes(q) &&
          !a.desc.toLowerCase().includes(q)
        ) {
          return false
        }
        return true
      })
      .sort((a, b) => {
        if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1
        return b.progress_pct - a.progress_pct
      })
  }, [allAchievementItems, achCategoryFilter, achStatusFilter, achSearchQuery])

  const handleConfirmRegift = async () => {
    if (!regiftTargetCurio || !regiftRecipientId || busyRegift) {
      triggerHaptic('warning')
      onShowToast('Choose a recipient citizen first!')
      return
    }
    try {
      setBusyRegift(true)
      const res = await socialApi.regiftCurio({
        curioInstanceId: regiftTargetCurio.instance_id,
        recipientUserId: regiftRecipientId,
        giftMessage: regiftNote.trim() || null,
      })
      triggerHaptic('heavy')
      setData((prev) => {
        if (!prev) return prev
        const remaining = res.my_curios
        const uniqueCnt = new Set(remaining.map((c) => c.curio_key)).size
        const totalVal = remaining.reduce((acc, c) => acc + c.price_cxp, 0)
        return {
          ...prev,
          curios: {
            ...prev.curios,
            total_owned: remaining.length,
            unique_owned: uniqueCnt,
            total_value_cxp: totalVal,
            gifts_sent_count: prev.curios.gifts_sent_count + 1,
            items: remaining,
          },
        }
      })
      onShowToast(
        `Gifted ${regiftTargetCurio.color_label} ${regiftTargetCurio.name} to ${res.recipient_name}!`,
      )
      setRegiftTargetCurio(null)
      setRegiftNote('')
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not gift curio.')
    } finally {
      setBusyRegift(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="bento-stage bento-fit">
        <section className="panel-card">
          <p className="muted-copy">
            Loading citizen dossier, achievements &amp; inventory...
          </p>
        </section>
      </div>
    )
  }

  if (err || !data) {
    return (
      <div className="bento-stage bento-fit">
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

  const { profile, achievements, curios, is_self } = data
  const dossier = data.dossier ?? {
    has_dossier: Boolean(profile.bio_summary || profile.interests.length > 0),
    canonical_name: profile.display_name,
    known_aliases: [],
    bio_summary: profile.bio_summary,
    personality_and_style: '',
    interests: profile.interests,
    notable_facts: [],
    memory_count: 0,
    updated_at: null,
  }
  const effectiveTab: ProfileSectionTab = activeTab
  const achievementCategories = achievements.categories ?? []
  const activeAchFilterCount =
    (achStatusFilter !== 'all' ? 1 : 0) + (achCategoryFilter !== 'ALL' ? 1 : 0)

  return (
    <div
      className="bento-stage bento-fill profile-bento-layout cyber-view-enter"
      data-app-theme={profileOwnerThemeKey}
    >
      {/* LEFT BENTO COLUMN: Stationary Citizen Identity & Actions Card */}
      <section className="panel-card profile-hero-card cyber-bracket-card bento-card">
        <div className="profile-hero-top-group">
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
                  <span>My Profile</span>
                </button>
              )}
              <button
                type="button"
                className="bento-modal-trigger"
                onClick={() => {
                  triggerHaptic('select')
                  setShowMemberSwitcher(true)
                }}
              >
                <CyberIcon name="search" size={13} />
                <span>Find Citizen</span>
              </button>
            </div>
          </div>

          <div className="profile-identity-block">
            <CitizenAvatar
              userId={profile.user_id}
              name={profile.display_name}
              size={58}
              className="profile-hero-avatar"
            />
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
              <div className="profile-theme-signature-row">
                {profile.equipped_title_label && (
                  <span className="citizen-title-tag">
                    {profile.equipped_title_label}
                  </span>
                )}
                {is_self ? (
                  <>
                    <button
                      type="button"
                      className="micro-toggle-chip btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        onOpenStoreTab('titles')
                      }}
                    >
                      <CyberIcon name="crown" size={13} />
                      <span>
                        {profile.equipped_title_label
                          ? 'Change Title'
                          : 'Set Title'}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="micro-toggle-chip btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        onOpenStoreTab('colors')
                      }}
                    >
                      <CyberIcon name="themes" size={13} />
                      <span>Color: {ownerThemeDef.name}</span>
                    </button>
                    <button
                      type="button"
                      className="micro-toggle-chip btn-with-icon"
                      onClick={() => {
                        triggerHaptic('select')
                        onOpenStoreTab('backgrounds')
                      }}
                    >
                      <CyberIcon name="sparkle" size={13} />
                      <span>Background: {ownerBgDef.name}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <span className="micro-toggle-chip icon-inline-row">
                      <CyberIcon name="themes" size={13} />
                      <span>Color: {ownerThemeDef.name}</span>
                    </span>
                    <span className="micro-toggle-chip icon-inline-row">
                      <CyberIcon name="sparkle" size={13} />
                      <span>Background: {ownerBgDef.name}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="profile-hero-bottom-group">
          {/* Clean 3-Pillar Citizen Summary */}
          <div className="economy-pulse-grid">
            <div className="pulse-tile">
              <span className="pulse-lbl">CXP Balance</span>
              <strong>{formatCompactCxp(is_self ? myCxp : profile.cxp)}</strong>
            </div>
            <div className="pulse-tile">
              <span className="pulse-lbl">Achievements</span>
              <strong>
                {achievements.unlocked_count}/{achievements.total_count}
              </strong>
            </div>
            <div className="pulse-tile">
              <span className="pulse-lbl">Inventory</span>
              <strong>
                {curios.total_owned}{' '}
                {curios.total_owned === 1 ? 'Curio' : 'Curios'}
              </strong>
            </div>
          </div>

          {/* Contextual Citizen Actions */}
          <div className="profile-actions-grid">
            <button
              type="button"
              className="btn-secondary btn-compact btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                onExploreUserMemories({
                  userId: profile.user_id,
                  displayName: profile.display_name,
                })
              }}
            >
              <CyberIcon name="memories" size={15} />
              <span>
                AI Memories
                {dossier.memory_count > 0 ? ` (${dossier.memory_count})` : ''}
              </span>
            </button>

            {!is_self && (
              <>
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
                  <span>Heist</span>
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
                  <span>Compare CXP</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* RIGHT BENTO COLUMN: TAB 1 — CITIZEN DOSSIER */}
      {effectiveTab === 'dossier' && (
        <section className="panel-card cyber-bracket-card profile-content-card bento-card bento-card-expand">
          <header className="bento-card-header">
            <div className="row-between">
              <h3 className="sub-heading icon-inline-row">
                <CyberIcon name="dossiers" size={18} />
                <span>AI Citizen Dossier</span>
              </h3>
              {dossier.memory_count > 0 && (
                <span className="pill-badge">
                  {dossier.memory_count} Indexed{' '}
                  {dossier.memory_count === 1 ? 'Memory' : 'Memories'}
                </span>
              )}
            </div>
          </header>

          <div className="bento-scroll-body">
            {!dossier.has_dossier ? (
              <div className="dossier-empty-block">
                <p className="muted-copy">
                  @symmcitybot hasn&apos;t compiled a long-term biography dossier
                  for <strong>{profile.display_name}</strong> yet. As citizens
                  chat and hang out in <strong>@symmcity</strong>, the AI weaves
                  their stories, projects, and interests here automatically.
                </p>
              </div>
            ) : (
              <div className="profile-dossier-stack">
                {dossier.bio_summary && (
                  <div className="dossier-section-box">
                    <span className="control-group-label">Biography</span>
                    <p className="memory-dossier-bio">{dossier.bio_summary}</p>
                  </div>
                )}

                {dossier.personality_and_style && (
                  <div className="dossier-section-box">
                    <span className="control-group-label">
                      Personality &amp; Chat Vibe
                    </span>
                    <div className="memory-dossier-vibe">
                      {dossier.personality_and_style}
                    </div>
                  </div>
                )}

                {dossier.notable_facts.length > 0 && (
                  <div className="dossier-section-box">
                    <span className="control-group-label">
                      Notable Facts &amp; Lore
                    </span>
                    <ul className="dossier-facts-ul">
                      {dossier.notable_facts.map((fact) => (
                        <li key={fact}>{fact}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {dossier.interests.length > 0 && (
                  <div className="dossier-section-box">
                    <span className="control-group-label">
                      Interests &amp; Passions (tap to search memories)
                    </span>
                    <div className="quiz-pill-wrap">
                      {dossier.interests.map((interest) => (
                        <button
                          key={interest}
                          type="button"
                          className="memory-kw-chip"
                          onClick={() => {
                            triggerHaptic('select')
                            onExploreUserMemories({
                              userId: profile.user_id,
                              displayName: profile.display_name,
                              initialQuery: interest,
                            })
                          }}
                        >
                          {interest}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {dossier.known_aliases.length > 0 && (
                  <div className="tiny-hint">
                    Known aliases: {dossier.known_aliases.join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className="bento-card-footer">
            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              onClick={() => {
                triggerHaptic('medium')
                onExploreUserMemories({
                  userId: profile.user_id,
                  displayName: profile.display_name,
                })
              }}
            >
              <CyberIcon name="memories" size={16} />
              <span>
                {dossier.memory_count > 0
                  ? `Read All ${dossier.memory_count} Memories About ${profile.display_name}`
                  : `Search AI Memory Library for ${profile.display_name}`}
              </span>
            </button>
          </footer>
        </section>
      )}

      {/* RIGHT BENTO COLUMN: TAB 2 — DETAILED ACHIEVEMENTS */}
      {effectiveTab === 'achievements' && (
        <section className="panel-card cyber-bracket-card profile-content-card bento-card bento-card-expand">
          <header className="bento-card-header">
            <div className="row-between">
              <div>
                <h3 className="sub-heading icon-inline-row">
                  <CyberIcon name="achievements" size={18} />
                  <span>
                    Achievements ({achievements.unlocked_count}/
                    {achievements.total_count})
                  </span>
                </h3>
                <span className="tiny-hint">
                  {achievements.completion_pct}% Complete &bull; +
                  {achievements.bonus_cxp_earned.toLocaleString()} Bonus CXP
                </span>
              </div>
            </div>

            <progress
              className="slots-native-progress hype-progress"
              value={achievements.unlocked_count}
              max={Math.max(1, achievements.total_count)}
              aria-label="Achievement completion progress"
            />

            <div className="bento-toolbar-row">
              <div className="bento-search-grow">
                <label htmlFor={achSearchId} className="visually-hidden">
                  Search achievements
                </label>
                <input
                  id={achSearchId}
                  type="search"
                  className="text-search-input"
                  placeholder="Search achievements..."
                  value={achSearchQuery}
                  onChange={(e) => setAchSearchQuery(e.target.value)}
                />
              </div>

              <button
                type="button"
                className={`bento-modal-trigger ${
                  activeAchFilterCount > 0 ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setAchFilterOpen(true)
                }}
              >
                <CyberIcon name="achievements" size={14} />
                <span>Filters</span>
                {activeAchFilterCount > 0 && (
                  <span className="bento-count-chip">
                    {activeAchFilterCount}
                  </span>
                )}
              </button>

              {(activeAchFilterCount > 0 || achSearchQuery.trim()) && (
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  onClick={() => {
                    triggerHaptic('select')
                    setAchStatusFilter('all')
                    setAchCategoryFilter('ALL')
                    setAchSearchQuery('')
                  }}
                >
                  Reset
                </button>
              )}
            </div>
          </header>

          <div className="bento-scroll-body">
            {filteredAchievements.length === 0 ? (
              <p className="empty-hint">
                No achievements match the selected filter.
              </p>
            ) : (
              <div className="achievements-card-list">
                {filteredAchievements.map((a) => (
                  <article
                    key={a.key}
                    className={`achievement-row-card tier-${a.tier} ${
                      a.unlocked ? 'is-unlocked' : 'is-locked'
                    }`}
                  >
                    <div className="ach-icon-orb" aria-hidden="true">
                      {a.unlocked ? (
                        <CyberTokenIcon
                          token={a.icon}
                          semanticKey={a.category}
                          size={22}
                        />
                      ) : (
                        <CyberIcon name="lock" size={18} />
                      )}
                    </div>
                    <div className="ach-main-body">
                      <div className="ach-title-line">
                        <strong>{a.name}</strong>
                        <span className={`ach-tier-badge tier-${a.tier}`}>
                          {TIER_LABELS[a.tier] ?? a.tier.toUpperCase()}
                        </span>
                      </div>
                      <p className="tiny-hint">{a.desc}</p>
                      {!a.unlocked && (
                        <div className="ach-progress-wrap">
                          <progress
                            className="ach-native-progress"
                            value={a.progress_pct}
                            max={100}
                            aria-label={`${a.name} progress`}
                          />
                          <span className="ach-progress-label">
                            {a.current.toLocaleString()} /{' '}
                            {a.target.toLocaleString()} ({a.progress_pct}%)
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="ach-reward-col">
                      <strong className={a.unlocked ? 'pos-txt' : ''}>
                        +{a.reward_cxp.toLocaleString()}
                      </strong>
                      <span className="tiny-hint">
                        {a.unlocked ? 'Earned' : 'CXP'}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* RIGHT BENTO COLUMN: TAB 3 — INVENTORY (CURIOS) */}
      {effectiveTab === 'inventory' && (
        <section className="panel-card cyber-bracket-card profile-content-card bento-card bento-card-expand">
          <header className="bento-card-header">
            <div className="row-between">
              <div>
                <h3 className="sub-heading icon-inline-row">
                  <CyberIcon name="shop" size={18} />
                  <span>Curio Inventory ({curios.total_owned})</span>
                </h3>
                <span className="tiny-hint">
                  {curios.unique_owned}/128 Unique Designs &bull;{' '}
                  {curios.total_value_cxp.toLocaleString()} CXP Value
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary btn-xs btn-with-icon"
                onClick={() => {
                  triggerHaptic('select')
                  if (is_self) {
                    onOpenStoreTab('gifts')
                  } else {
                    onSendCurioGift(profile.user_id)
                  }
                }}
              >
                <CyberIcon name="gift" size={13} />
                <span>{is_self ? 'Gift Shop' : 'Send Curio'}</span>
              </button>
            </div>
          </header>

          <div className="bento-scroll-body">
            {curios.items.length === 0 ? (
              <p className="empty-hint">
                No curios in this inventory yet.
                {is_self
                  ? ' Visit the Curio Gift Shop to start your collection!'
                  : ` Tap Send Curio above to gift ${profile.display_name} their first item!`}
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
                          &bull; {c.color_label}
                        </span>
                      </strong>
                      <span className="tiny-hint">
                        {c.tier_label} ({c.price_cxp.toLocaleString()} CXP)
                        {c.gifted_by_name
                          ? ` • Gifted by ${c.gifted_by_name}`
                          : ''}
                      </span>
                      {c.gift_message && (
                        <div className="curio-gift-note-quote">
                          &ldquo;{c.gift_message}&rdquo;
                        </div>
                      )}
                    </div>
                    {is_self && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs btn-with-icon"
                        onClick={() => {
                          triggerHaptic('select')
                          setRegiftRecipientId(null)
                          setRegiftMemberQuery('')
                          setRegiftNote('')
                          setRegiftTargetCurio(c)
                        }}
                      >
                        <CyberIcon name="gift" size={13} />
                        <span>Gift</span>
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== MODAL 1: FIND CITIZEN SWITCHER ==================== */}
      <CyberDialog
        open={showMemberSwitcher}
        onClose={() => setShowMemberSwitcher(false)}
        title="Switch Citizen Profile"
      >
        <div className="stack-list">
          <label htmlFor={memberSearchId} className="visually-hidden">
            Search community citizens
          </label>
          <input
            id={memberSearchId}
            type="search"
            className="text-search-input"
            placeholder="Search any @symmcity citizen..."
            value={memberQuery}
            onChange={(e) => setMemberQuery(e.target.value)}
          />
          <div className="target-member-scroll">
            {filteredMembers.slice(0, 48).map((m) => (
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
      </CyberDialog>

      {/* ==================== MODAL 2: ACHIEVEMENT STATUS & CATEGORY FILTERS ==================== */}
      <CyberDialog
        open={achFilterOpen}
        onClose={() => setAchFilterOpen(false)}
        title="Filter Achievements"
      >
        <div className="stack-list">
          <div className="control-group-block">
            <span className="control-group-label">Completion Status</span>
            <div className="filter-scroll-row">
              {(
                [
                  ['all', `All (${allAchievementItems.length})`],
                  ['in_progress', 'In Progress'],
                  ['unlocked', `Unlocked (${achievements.unlocked_count})`],
                  [
                    'locked',
                    `Remaining (${Math.max(
                      0,
                      achievements.total_count - achievements.unlocked_count,
                    )})`,
                  ],
                ] as const
              ).map(([sk, slbl]) => (
                <button
                  key={sk}
                  type="button"
                  className={`mini-filter-btn ${
                    achStatusFilter === sk ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setAchStatusFilter(sk)
                  }}
                >
                  {slbl}
                </button>
              ))}
            </div>
          </div>

          {achievementCategories.length > 0 && (
            <div className="control-group-block">
              <span className="control-group-label">Category</span>
              <div className="filter-scroll-row">
                <button
                  type="button"
                  className={`mini-filter-btn ${
                    achCategoryFilter === 'ALL' ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setAchCategoryFilter('ALL')
                  }}
                >
                  All Categories
                </button>
                {achievementCategories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    className={`mini-filter-btn btn-with-icon ${
                      achCategoryFilter === cat.key ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setAchCategoryFilter(cat.key)
                    }}
                  >
                    <CyberTokenIcon
                      token={cat.icon}
                      semanticKey={cat.key}
                      size={14}
                    />
                    <span>
                      {cat.label ?? cat.name} ({cat.unlocked}/{cat.total})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </CyberDialog>

      {/* ==================== MODAL 3: RE-GIFT CURIO DIALOG ==================== */}
      <CyberDialog
        open={Boolean(regiftTargetCurio)}
        onClose={() => setRegiftTargetCurio(null)}
        title="Gift Curio to Citizen"
        footer={
          regiftTargetCurio ? (
            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              disabled={busyRegift || !regiftRecipientId}
              onClick={() => void handleConfirmRegift()}
            >
              <CyberIcon name="gift" size={15} />
              <span>{busyRegift ? 'Sending Gift...' : 'Send Curio Gift'}</span>
            </button>
          ) : undefined
        }
      >
        {regiftTargetCurio && (
          <div className="stack-list">
            <div className="curio-owned-row">
              <CurioArtIcon
                shapeId={regiftTargetCurio.shape_id}
                icon={regiftTargetCurio.icon}
                colorHex={regiftTargetCurio.color_hex}
                colorSecondary={regiftTargetCurio.color_secondary}
                colorGlow={regiftTargetCurio.color_glow}
                size="sm"
              />
              <div className="curio-owned-meta">
                <strong>
                  {regiftTargetCurio.name} &bull;{' '}
                  {regiftTargetCurio.color_label}
                </strong>
                <span className="tiny-hint">
                  {regiftTargetCurio.tier_label}
                </span>
              </div>
            </div>

            <div className="target-picker-panel">
              <input
                type="search"
                className="text-search-input"
                placeholder="Search recipient citizen..."
                value={regiftMemberQuery}
                onChange={(e) => setRegiftMemberQuery(e.target.value)}
              />
              <div className="target-member-scroll">
                {giftableMembers.slice(0, 30).map((m) => (
                  <button
                    key={m.user_id}
                    type="button"
                    className={`target-member-row ${
                      regiftRecipientId === m.user_id ? 'is-selected' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setRegiftRecipientId(m.user_id)
                    }}
                  >
                    <strong>{m.display_name}</strong>
                    <span className="muted-tag">Lvl {m.level}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor={regiftNoteId} className="control-group-label">
                Optional Gift Note
              </label>
              <input
                id={regiftNoteId}
                type="text"
                maxLength={160}
                className="text-search-input"
                placeholder="Write a short message..."
                value={regiftNote}
                onChange={(e) => setRegiftNote(e.target.value)}
              />
            </div>
          </div>
        )}
      </CyberDialog>
    </div>
  )
}
