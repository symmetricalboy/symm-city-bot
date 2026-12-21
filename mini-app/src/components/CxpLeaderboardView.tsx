import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { cxpApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  CxpCategoryKey,
  CxpDirectoryMember,
  CxpLeaderboardMetric,
  CxpLeaderboardPayload,
  CxpLeaderboardRow,
  CxpTimeframeKey,
} from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { CATEGORY_META, formatCompactCxp } from './CxpGraphsView'
import { CyberDialog } from './CyberDialog'
import { CyberIcon } from './CyberIcon'

export type CxpLeaderboardTab = 'podium' | 'sources' | 'movers' | 'table'

interface CxpLeaderboardViewProps {
  activePage?: CxpLeaderboardTab
  myUserId: number
  comparedUserIds: number[]
  onToggleCompareUser: (userId: number) => void
  onOpenCompareGraph: (userIds?: number[]) => void
  onOpenProfile?: (userId: number) => void
  onDirectoryLoaded: (
    directory: CxpDirectoryMember[],
    contestActive: boolean,
  ) => void
}

const SOURCE_STACK_KEYS: CxpCategoryKey[] = [
  'message',
  'ai_chat',
  'reaction',
  'gamble',
  'build',
  'triad',
  'clicker',
  'steal',
  'trivia',
  'curio',
  'achievement',
  'give',
  'admin_give',
  'legacy',
]

export function CxpLeaderboardView({
  activePage = 'podium',
  myUserId,
  comparedUserIds,
  onToggleCompareUser,
  onOpenCompareGraph,
  onOpenProfile,
  onDirectoryLoaded,
}: CxpLeaderboardViewProps) {
  const searchInputId = useId()
  const [viewMode, setViewMode] = useState<CxpLeaderboardTab>(activePage)

  useEffect(() => {
    setViewMode(activePage)
  }, [activePage])

  const [timeframe, setTimeframe] = useState<CxpTimeframeKey>('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | CxpCategoryKey>('all')
  const [metric, setMetric] = useState<CxpLeaderboardMetric>('auto')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')
  const [includeAdmins, setIncludeAdmins] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [moverDropMode, setMoverDropMode] = useState<'net_drop' | 'gross_spent'>(
    'gross_spent',
  )
  const [mobileMoverTab, setMobileMoverTab] = useState<
    'gainers' | 'drops' | 'active'
  >('gainers')
  const [filtersModalOpen, setFiltersModalOpen] = useState(false)

  const [data, setData] = useState<CxpLeaderboardPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Only apply single-category filtering when viewing the Sources breakdown!
  const effectiveCategory: 'all' | CxpCategoryKey =
    viewMode === 'sources' ? sourceFilter : 'all'

  const fetchBoard = useCallback(async () => {
    try {
      setLoading(true)
      setErr(null)
      const res = await cxpApi.leaderboard({
        timeframe,
        category: effectiveCategory,
        metric,
        sortDir,
        includeAdmins,
        limit: 150,
      })
      setData(res)
      onDirectoryLoaded(res.directory, res.contest.active)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load leaderboard.')
    } finally {
      setLoading(false)
    }
  }, [
    timeframe,
    effectiveCategory,
    metric,
    sortDir,
    includeAdmins,
    onDirectoryLoaded,
  ])

  useEffect(() => {
    void fetchBoard()
  }, [fetchBoard])

  const filteredEntries = useMemo(() => {
    const entries = data?.entries ?? []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return entries
    return entries.filter(
      (r) =>
        r.display_name.toLowerCase().includes(q) ||
        (r.username && r.username.toLowerCase().includes(q)),
    )
  }, [data?.entries, searchQuery])

  const metricLabel = useMemo(() => {
    const eff = data?.effective_metric ?? 'total_balance'
    if (eff === 'total_balance') return 'Total CXP'
    if (eff === 'net_change') return 'Net Δ CXP'
    if (eff === 'gained') return '+Earned CXP'
    if (eff === 'lost') return '-Spent/Lost CXP'
    return 'Events'
  }, [data?.effective_metric])

  const formatMetricValue = (row: CxpLeaderboardRow): string => {
    const eff = data?.effective_metric ?? 'total_balance'
    if (eff === 'activity_count') return `${row.event_count.toLocaleString()}×`
    if (eff === 'net_change')
      return `${formatCompactCxp(row.period_net, true)} CXP`
    if (eff === 'gained') return `+${formatCompactCxp(row.period_gained)} CXP`
    if (eff === 'lost') return `-${formatCompactCxp(row.period_lost)} CXP`
    return `${row.total_cxp.toLocaleString()} CXP`
  }

  const maxAbsMetric = useMemo(() => {
    let m = 1
    for (const r of filteredEntries) {
      m = Math.max(m, Math.abs(r.metric_value))
    }
    return m
  }, [filteredEntries])

  const topThree = useMemo(
    () =>
      !searchQuery.trim() && sortDir === 'desc'
        ? filteredEntries.slice(0, 3)
        : [],
    [filteredEntries, searchQuery, sortDir],
  )

  const moversBoards = useMemo(() => {
    const pool = filteredEntries
    const topGainers = [...pool]
      .filter((r) => r.period_net > 0)
      .sort((a, b) => b.period_net - a.period_net)
      .slice(0, 12)

    const topSpendersOrDrops =
      moverDropMode === 'gross_spent'
        ? [...pool]
            .filter((r) => r.period_lost > 0)
            .sort((a, b) => b.period_lost - a.period_lost)
            .slice(0, 12)
        : [...pool]
            .filter((r) => r.period_net < 0)
            .sort((a, b) => a.period_net - b.period_net)
            .slice(0, 12)

    const mostActive = [...pool]
      .filter((r) => r.event_count > 0)
      .sort((a, b) => b.event_count - a.event_count)
      .slice(0, 12)

    return { topGainers, topSpendersOrDrops, mostActive }
  }, [filteredEntries, moverDropMode])

  const isAdvancedOverallView =
    viewMode === 'sources' || viewMode === 'movers' || viewMode === 'table'

  const activeFilterCount =
    (timeframe !== 'all' ? 1 : 0) +
    (metric !== 'auto' ? 1 : 0) +
    (sortDir !== 'desc' ? 1 : 0) +
    (!includeAdmins ? 1 : 0)

  const renderMetricAndSortControls = () => (
    <div className="control-group-block">
      <div className="row-between">
        <span className="control-group-label">Rank By Metric</span>
        <button
          type="button"
          className="micro-toggle-chip"
          onClick={() => {
            triggerHaptic('light')
            setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
          }}
        >
          Order: {sortDir === 'desc' ? '↓ Highest First' : '↑ Lowest First'}
        </button>
      </div>
      <div className="filter-scroll-row">
        {(
          [
            ['auto', 'Auto', 'sparkle'],
            ['total_balance', 'Total CXP', 'cxp-coin'],
            ['net_change', 'Net Delta', 'chart-up'],
            ['gained', '+Earned', 'check'],
            ['lost', '-Spent', 'chart-down'],
            ['activity_count', 'Activity', 'bolt'],
          ] as const
        ).map(([mKey, mLbl, mIcon]) => (
          <button
            key={mKey}
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              metric === mKey ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setMetric(mKey)
            }}
          >
            <CyberIcon name={mIcon} size={13} />
            <span>{mLbl}</span>
          </button>
        ))}
      </div>
    </div>
  )

  const renderMemberCardsList = (showStackedBars: boolean) => (
    <div className="leaderboard-list">
      {filteredEntries.map((row) => {
        const isMe = row.user_id === myUserId
        const inCompare = comparedUserIds.includes(row.user_id)
        const relPct = Math.min(
          100,
          (Math.abs(row.metric_value) / maxAbsMetric) * 100,
        )
        const totalCatGained = Object.values(row.by_category_gained).reduce(
          (acc, v) => acc + (v ?? 0),
          0,
        )

        return (
          <div key={row.user_id} className={`cxp-lb-card ${isMe ? 'lb-me' : ''}`}>
            <div className="cxp-lb-top">
              <span className="lb-rank">
                {row.rank === 1 && sortDir === 'desc' ? (
                  <CyberIcon name="rank-1" size={22} />
                ) : row.rank === 2 && sortDir === 'desc' ? (
                  <CyberIcon name="rank-2" size={22} />
                ) : row.rank === 3 && sortDir === 'desc' ? (
                  <CyberIcon name="rank-3" size={22} />
                ) : (
                  `#${row.rank}`
                )}
              </span>

              <CitizenAvatar
                userId={row.user_id}
                name={row.display_name}
                size={34}
              />

              <div className="cxp-lb-identity">
                <div className="lb-name">
                  {onOpenProfile ? (
                    <button
                      type="button"
                      className="inline-profile-link-btn"
                      onClick={() => {
                        triggerHaptic('select')
                        onOpenProfile(row.user_id)
                      }}
                    >
                      {row.display_name}
                    </button>
                  ) : (
                    row.display_name
                  )}
                </div>
                <div className="lb-sub">
                  Level {row.level}
                  {timeframe !== 'all' || isAdvancedOverallView ? (
                    <>
                      {' '}
                      &bull; Net{' '}
                      <span
                        className={
                          row.period_net > 0
                            ? 'pos-txt'
                            : row.period_net < 0
                              ? 'neg-txt'
                              : ''
                        }
                      >
                        {formatCompactCxp(row.period_net, true)}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="cxp-lb-right">
                <strong className="cxp-lb-metric">{formatMetricValue(row)}</strong>
                {isAdvancedOverallView ? (
                  <button
                    type="button"
                    aria-pressed={inCompare}
                    className={`btn-xs btn-with-icon ${
                      inCompare ? 'btn-primary' : 'btn-secondary'
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      onToggleCompareUser(row.user_id)
                    }}
                    aria-label={`${
                      inCompare ? 'Remove' : 'Select'
                    } ${row.display_name} for graph comparison`}
                  >
                    <CyberIcon name={inCompare ? 'check' : 'chart-up'} size={12} />
                    <span>{inCompare ? 'Selected' : 'Compare'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-ghost btn-xs btn-with-icon"
                    onClick={() => {
                      triggerHaptic('light')
                      onOpenCompareGraph(
                        isMe ? [myUserId] : [myUserId, row.user_id],
                      )
                    }}
                    aria-label={`View CXP history for ${row.display_name}`}
                  >
                    <CyberIcon name="chart-up" size={12} />
                    <span>History</span>
                  </button>
                )}
              </div>
            </div>

            {showStackedBars && totalCatGained > 0 ? (
              <div className="stacked-source-wrap">
                <div className="stacked-source-bar" aria-hidden="true">
                  {SOURCE_STACK_KEYS.map((ck) => {
                    const g = row.by_category_gained[ck] ?? 0
                    if (g <= 0) return null
                    const w = (g / totalCatGained) * 100
                    return (
                      <div
                        key={ck}
                        style={{
                          width: `${w}%`,
                          background: CATEGORY_META[ck].color,
                        }}
                        title={`${CATEGORY_META[ck].label}: +${g.toLocaleString()} CXP`}
                      />
                    )
                  })}
                </div>
                <div className="stacked-source-legend">
                  {SOURCE_STACK_KEYS.map((ck) => {
                    const g = row.by_category_gained[ck] ?? 0
                    if (g <= 0) return null
                    return (
                      <span
                        key={ck}
                        className="icon-inline-row"
                        style={{ color: CATEGORY_META[ck].color }}
                      >
                        <CyberIcon name={CATEGORY_META[ck].iconName} size={12} />
                        <span>{formatCompactCxp(g)}</span>
                      </span>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="metric-rel-bar-bg" aria-hidden="true">
                <div
                  className={`metric-rel-bar-fill ${
                    row.metric_value < 0 ? 'neg' : ''
                  }`}
                  style={{ width: `${Math.max(2, relPct)}%` }}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )

  return (
    <div className="bento-stage bento-fill cxp-stats-bento cyber-view-enter">
      {/* Stationary Top Leaderboard Command Bar */}
      <section className="panel-card cyber-bracket-card stats-toolbar-card">
        <div className="row-between">
          <h2 className="section-heading icon-inline-row">
            <CyberIcon name="leaderboards" size={22} />
            <span>CXP Leaderboard</span>
          </h2>
          <div className="cxp-lb-btn-pair">
            {comparedUserIds.length >= 2 && (
              <button
                type="button"
                className="btn-primary btn-xs btn-with-icon"
                onClick={() => {
                  triggerHaptic('medium')
                  onOpenCompareGraph()
                }}
              >
                <CyberIcon name="chart-up" size={13} />
                <span>Compare ({comparedUserIds.length})</span>
              </button>
            )}
            <button
              type="button"
              className={`bento-modal-trigger ${
                activeFilterCount > 0 ? 'is-active' : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                setFiltersModalOpen(true)
              }}
            >
              <CyberIcon name="clock" size={13} />
              <span>{data?.window_label ?? 'All-Time'}</span>
              {activeFilterCount > 0 && (
                <span className="bento-count-chip">{activeFilterCount}</span>
              )}
            </button>
            <button
              type="button"
              className="btn-secondary btn-xs btn-with-icon"
              onClick={() => {
                triggerHaptic('light')
                void fetchBoard()
              }}
            >
              <CyberIcon name="refresh" size={13} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="bento-toolbar-row">
          <div className="filter-scroll-row stats-inline-mode-pills">
            {(
              [
                ['podium', 'Standings', 'rank-1'],
                ['sources', 'By Source', 'diamond'],
                ['movers', 'Movers', 'bolt'],
                ['table', 'Table', 'table'],
              ] as const
            ).map(([vk, vlbl, vIcon]) => (
              <button
                key={vk}
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  viewMode === vk ? 'active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setViewMode(vk)
                }}
              >
                <CyberIcon name={vIcon} size={13} />
                <span>{vlbl}</span>
              </button>
            ))}
          </div>

          <div className="bento-search-grow">
            <label htmlFor={searchInputId} className="visually-hidden">
              Search citizens on leaderboard
            </label>
            <input
              id={searchInputId}
              type="search"
              className="text-search-input"
              placeholder="Search citizen name or @username..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* ================= PAGE 1: SYMMETRICAL 2-COLUMN PODIUM + STANDINGS BENTO ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-podium"
        className="bento-tabpanel"
        hidden={viewMode !== 'podium'}
      >
        {viewMode === 'podium' && (
          <div className="bento-fill stats-podium-bento">
            {(topThree.length >= 2 || data?.my_entry) && (
              <section className="panel-card cyber-bracket-card bento-card stats-podium-left-card">
                {topThree.length >= 2 && (
                  <div className="podium-columns">
                    {[topThree[1], topThree[0], topThree[2]].map((p, slotIdx) => {
                      if (!p)
                        return <div key={slotIdx} className="podium-col-empty" />
                      const place = slotIdx === 1 ? 1 : slotIdx === 0 ? 2 : 3
                      const medalName =
                        place === 1 ? 'rank-1' : place === 2 ? 'rank-2' : 'rank-3'
                      return (
                        <div
                          key={p.user_id}
                          className={`podium-col podium-place-${place}`}
                        >
                          <div className="podium-medal">
                            <CyberIcon name={medalName} size={30} />
                          </div>
                          <div className="podium-name">
                            {onOpenProfile ? (
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile(p.user_id)}
                              >
                                {p.display_name}
                              </button>
                            ) : (
                              p.display_name
                            )}
                          </div>
                          <div className="podium-lvl">Lvl {p.level}</div>
                          <div className="podium-val">{formatMetricValue(p)}</div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {data?.my_entry && (
                  <div className="my-rank-callout">
                    <div>
                      <span className="muted-tag">Your Rank:</span>{' '}
                      <strong>#{data.my_entry.rank}</strong> &bull;{' '}
                      <strong>{formatMetricValue(data.my_entry)}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary btn-xs btn-with-icon"
                      onClick={() => onOpenCompareGraph([myUserId])}
                    >
                      <CyberIcon name="chart-up" size={13} />
                      <span>My History</span>
                    </button>
                  </div>
                )}

                {data && (
                  <div className="economy-pulse-grid stats-desktop-pulse">
                    <div className="pulse-tile">
                      <span className="pulse-lbl">Community CXP</span>
                      <strong>
                        {formatCompactCxp(data.totals.total_community_cxp)}
                      </strong>
                    </div>
                    <div className="pulse-tile">
                      <span className="pulse-lbl">Period +Earned</span>
                      <strong className="pos-txt">
                        +{formatCompactCxp(data.totals.period_total_gained)}
                      </strong>
                    </div>
                    <div className="pulse-tile">
                      <span className="pulse-lbl">Period -Spent</span>
                      <strong className="neg-txt">
                        -{formatCompactCxp(data.totals.period_total_lost)}
                      </strong>
                    </div>
                  </div>
                )}
              </section>
            )}

            <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
              <header className="bento-card-header">
                <div className="row-between">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="trophy" size={16} />
                    <span>Standings ({filteredEntries.length})</span>
                  </h3>
                  <span className="tiny-hint">
                    {data?.window_label ?? 'All-Time'} &bull; {metricLabel}
                  </span>
                </div>
              </header>

              <div className="bento-scroll-body">
                {err && (
                  <div className="error-note icon-inline-row">
                    <CyberIcon name="warning" size={15} />
                    <span>{err}</span>
                  </div>
                )}
                {filteredEntries.length === 0 && !loading ? (
                  <p className="empty-hint">
                    No citizens match these filters in this window.
                  </p>
                ) : (
                  renderMemberCardsList(false)
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: STANDINGS BY ECONOMY SOURCE ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-sources"
        className="bento-tabpanel"
        hidden={viewMode !== 'sources'}
      >
        {viewMode === 'sources' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <h3 className="sub-heading icon-inline-row">
                  <CyberIcon name="diamond" size={16} />
                  <span>
                    Rankings by Source (
                    {sourceFilter === 'all'
                      ? 'All Stacked'
                      : CATEGORY_META[sourceFilter]?.label ?? sourceFilter}
                    )
                  </span>
                </h3>
                <span className="tiny-hint">
                  {data?.window_label ?? 'All-Time'} &bull; {metricLabel}
                </span>
              </div>

              <div className="filter-scroll-row stats-horizontal-pills">
                <button
                  type="button"
                  className={`mini-filter-btn btn-with-icon ${
                    sourceFilter === 'all' ? 'active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setSourceFilter('all')
                  }}
                >
                  <CyberIcon name="globe" size={14} />
                  <span>All Stacked</span>
                </button>
                {(
                  [
                    'message',
                    'ai_chat',
                    'reaction',
                    'gamble',
                    'build',
                    'triad',
                    'clicker',
                    'steal',
                    'trivia',
                    'curio',
                    'achievement',
                    'give',
                    'admin_give',
                  ] as CxpCategoryKey[]
                ).map((ck) => (
                  <button
                    key={ck}
                    type="button"
                    className={`mini-filter-btn btn-with-icon ${
                      sourceFilter === ck ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setSourceFilter(ck)
                    }}
                  >
                    <CyberIcon name={CATEGORY_META[ck].iconName} size={14} />
                    <span>{CATEGORY_META[ck].short}</span>
                  </button>
                ))}
              </div>
            </header>

            <div className="bento-scroll-body">
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}

              {sourceFilter === 'all' && data && (
                <div className="community-source-pills" style={{ marginBottom: '0.6rem' }}>
                  {SOURCE_STACK_KEYS.map((ck) => {
                    const tot = data.totals.by_category[ck]
                    if (!tot || (tot.gained === 0 && tot.lost === 0)) return null
                    return (
                      <button
                        key={ck}
                        type="button"
                        className="micro-toggle-chip btn-with-icon"
                        onClick={() => {
                          triggerHaptic('select')
                          setSourceFilter(ck)
                        }}
                      >
                        <CyberIcon name={CATEGORY_META[ck].iconName} size={13} />
                        <span>{CATEGORY_META[ck].short}:</span>
                        <strong style={{ color: CATEGORY_META[ck].color }}>
                          +{formatCompactCxp(tot.gained)}
                        </strong>
                      </button>
                    )
                  })}
                </div>
              )}

              {filteredEntries.length === 0 && !loading ? (
                <p className="empty-hint">
                  No CXP activity recorded for this source in the selected
                  timeframe.
                </p>
              ) : (
                renderMemberCardsList(sourceFilter === 'all')
              )}
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 3: SYMMETRICAL 3-COLUMN MOVERS BENTO ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-movers"
        className="bento-tabpanel"
        hidden={viewMode !== 'movers'}
      >
        {viewMode === 'movers' && (
          <div className="bento-stage bento-fill">
            {/* Mobile-only 3-way switch so mobile stays zero-page-scroll */}
            <div className="movers-mobile-switch" role="group" aria-label="Mover category">
              <button
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  mobileMoverTab === 'gainers' ? 'active' : ''
                }`}
                onClick={() => setMobileMoverTab('gainers')}
              >
                <CyberIcon name="chart-up" size={13} />
                <span>Climbers</span>
              </button>
              <button
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  mobileMoverTab === 'drops' ? 'active' : ''
                }`}
                onClick={() => setMobileMoverTab('drops')}
              >
                <CyberIcon name="slots" size={13} />
                <span>Spenders</span>
              </button>
              <button
                type="button"
                className={`mini-filter-btn btn-with-icon ${
                  mobileMoverTab === 'active' ? 'active' : ''
                }`}
                onClick={() => setMobileMoverTab('active')}
              >
                <CyberIcon name="bolt" size={13} />
                <span>Grinders</span>
              </button>
            </div>

            <div className="bento-fill bento-grid-3 stats-movers-bento">
              {/* Column 1: Top Net Gainers */}
              <section
                className={`panel-card cyber-bracket-card bento-card stats-mover-pane ${
                  mobileMoverTab === 'gainers' ? 'is-mobile-active' : ''
                }`}
              >
                <header className="bento-card-header">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="chart-up" size={16} />
                    <span>Biggest Net Climbers</span>
                  </h3>
                </header>
                <div className="bento-scroll-body">
                  {moversBoards.topGainers.length === 0 ? (
                    <p className="empty-hint">
                      No positive net climbers in this window.
                    </p>
                  ) : (
                    <div className="leaderboard-list">
                      {moversBoards.topGainers.map((r, i) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">#{i + 1}</span>
                          <CitizenAvatar
                            userId={r.user_id}
                            name={r.display_name}
                            size={30}
                          />
                          <div className="cxp-lb-identity">
                            <div className="lb-name">{r.display_name}</div>
                            <div className="lb-sub">
                              Bal: {formatCompactCxp(r.total_cxp)} •{' '}
                              {r.event_count}×
                            </div>
                          </div>
                          <div className="cxp-lb-right">
                            <strong className="cxp-lb-metric pos-txt">
                              +{formatCompactCxp(r.period_net)}
                            </strong>
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              onClick={() =>
                                onOpenCompareGraph(
                                  r.user_id === myUserId
                                    ? [myUserId]
                                    : [myUserId, r.user_id],
                                )
                              }
                            >
                              Plot
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Column 2: High-Rollers / Biggest Drops */}
              <section
                className={`panel-card cyber-bracket-card bento-card stats-mover-pane ${
                  mobileMoverTab === 'drops' ? 'is-mobile-active' : ''
                }`}
              >
                <header className="bento-card-header">
                  <div className="row-between">
                    <h3 className="sub-heading icon-inline-row">
                      <CyberIcon
                        name={
                          moverDropMode === 'gross_spent' ? 'slots' : 'chart-down'
                        }
                        size={16}
                      />
                      <span>
                        {moverDropMode === 'gross_spent'
                          ? 'Biggest Spenders'
                          : 'Biggest Net Drops'}
                      </span>
                    </h3>
                    <div className="display-toggles-strip">
                      <button
                        type="button"
                        aria-pressed={moverDropMode === 'gross_spent'}
                        className={`micro-toggle-chip ${
                          moverDropMode === 'gross_spent' ? 'on' : ''
                        }`}
                        onClick={() => setMoverDropMode('gross_spent')}
                      >
                        -Spent
                      </button>
                      <button
                        type="button"
                        aria-pressed={moverDropMode === 'net_drop'}
                        className={`micro-toggle-chip ${
                          moverDropMode === 'net_drop' ? 'on' : ''
                        }`}
                        onClick={() => setMoverDropMode('net_drop')}
                      >
                        Net
                      </button>
                    </div>
                  </div>
                </header>
                <div className="bento-scroll-body">
                  {moversBoards.topSpendersOrDrops.length === 0 ? (
                    <p className="empty-hint">
                      No CXP drops or expenditures in this window.
                    </p>
                  ) : (
                    <div className="leaderboard-list">
                      {moversBoards.topSpendersOrDrops.map((r, i) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">#{i + 1}</span>
                          <CitizenAvatar
                            userId={r.user_id}
                            name={r.display_name}
                            size={30}
                          />
                          <div className="cxp-lb-identity">
                            <div className="lb-name">{r.display_name}</div>
                            <div className="lb-sub">
                              Bal: {formatCompactCxp(r.total_cxp)}
                            </div>
                          </div>
                          <div className="cxp-lb-right">
                            <strong className="cxp-lb-metric neg-txt">
                              {moverDropMode === 'gross_spent'
                                ? `-${formatCompactCxp(r.period_lost)}`
                                : formatCompactCxp(r.period_net, true)}
                            </strong>
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              onClick={() =>
                                onOpenCompareGraph(
                                  r.user_id === myUserId
                                    ? [myUserId]
                                    : [myUserId, r.user_id],
                                )
                              }
                            >
                              Plot
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Column 3: Most Active Grinders */}
              <section
                className={`panel-card cyber-bracket-card bento-card stats-mover-pane ${
                  mobileMoverTab === 'active' ? 'is-mobile-active' : ''
                }`}
              >
                <header className="bento-card-header">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="bolt" size={16} />
                    <span>Most Active Grinders</span>
                  </h3>
                </header>
                <div className="bento-scroll-body">
                  {moversBoards.mostActive.length === 0 ? (
                    <p className="empty-hint">
                      No CXP events recorded in this window.
                    </p>
                  ) : (
                    <div className="leaderboard-list">
                      {moversBoards.mostActive.map((r, i) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">#{i + 1}</span>
                          <CitizenAvatar
                            userId={r.user_id}
                            name={r.display_name}
                            size={30}
                          />
                          <div className="cxp-lb-identity">
                            <div className="lb-name">{r.display_name}</div>
                            <div className="lb-sub">
                              Net Δ: {formatCompactCxp(r.period_net, true)}
                            </div>
                          </div>
                          <div className="cxp-lb-right">
                            <strong className="cxp-lb-metric">
                              {r.event_count.toLocaleString()}×
                            </strong>
                            <button
                              type="button"
                              className="btn-secondary btn-xs"
                              onClick={() =>
                                onOpenCompareGraph(
                                  r.user_id === myUserId
                                    ? [myUserId]
                                    : [myUserId, r.user_id],
                                )
                              }
                            >
                              Plot
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>

      {/* ================= PAGE 4: SEMANTIC COMPACT DATA TABLE ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-table"
        className="bento-tabpanel"
        hidden={viewMode !== 'table'}
      >
        {viewMode === 'table' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <h3 className="sub-heading icon-inline-row">
                  <CyberIcon name="table" size={16} />
                  <span>Full Leaderboard Table ({filteredEntries.length})</span>
                </h3>
                <span className="tiny-hint">
                  {data?.window_label ?? 'All-Time'} &bull; {metricLabel}
                </span>
              </div>
            </header>

            <div
              className="bento-scroll-body is-xy-scroll"
              role="region"
              aria-label="CXP Leaderboard Table"
              tabIndex={0}
            >
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}
              <table className="cxp-compact-table sticky-head-table">
                <caption className="visually-hidden">
                  CXP Leaderboard ({data?.window_label ?? 'All-Time'}) ranked by{' '}
                  {metricLabel}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">Member</th>
                    <th scope="col">Bal</th>
                    <th scope="col">Net Δ</th>
                    <th scope="col">Graph</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEntries.map((row) => {
                    const isMe = row.user_id === myUserId
                    return (
                      <tr key={row.user_id} className={isMe ? 'tr-me' : ''}>
                        <td>{row.rank}</td>
                        <td>
                          <strong>{row.display_name}</strong>{' '}
                          <span className="muted-tag">L{row.level}</span>
                        </td>
                        <td className="td-num">
                          {formatCompactCxp(row.total_cxp)}
                        </td>
                        <td
                          className={`td-num ${
                            row.period_net > 0
                              ? 'pos-txt'
                              : row.period_net < 0
                                ? 'neg-txt'
                                : ''
                          }`}
                        >
                          {formatCompactCxp(row.period_net, true)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary btn-xs btn-with-icon"
                            onClick={() =>
                              onOpenCompareGraph(
                                isMe ? [myUserId] : [myUserId, row.user_id],
                              )
                            }
                            aria-label={`Compare ${row.display_name} on CXP graph`}
                          >
                            <CyberIcon name="chart-up" size={13} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* ================= MODAL: TIMEFRAMES, METRICS & FILTERS ================= */}
      <CyberDialog
        open={filtersModalOpen}
        onClose={() => setFiltersModalOpen(false)}
        title="Timeframes, Metrics & Economy Pulse"
      >
        <div className="stack-list">
          <div className="control-group-block">
            <span className="control-group-label">Timeframe Window</span>
            <div className="filter-scroll-row">
              {(
                [
                  ['all', 'All-Time'],
                  ['30d', '30 Days'],
                  ['7d', '7 Days'],
                  ['24h', '24 Hours'],
                  ['today', 'Today'],
                  ['week', 'This Week'],
                  ['month', 'This Month'],
                  ['year', 'This Year'],
                  ...(data?.contest.active
                    ? ([['contest', 'Contest']] as Array<
                        [CxpTimeframeKey, string]
                      >)
                    : []),
                ] as Array<[CxpTimeframeKey, string]>
              ).map(([tf, lbl]) => (
                <button
                  key={tf}
                  type="button"
                  className={`mini-filter-btn ${timeframe === tf ? 'active' : ''}`}
                  onClick={() => {
                    triggerHaptic('select')
                    setTimeframe(tf)
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {renderMetricAndSortControls()}

          <div className="row-between">
            <span className="control-group-label">Admin Accounts</span>
            <button
              type="button"
              aria-pressed={!includeAdmins}
              className={`micro-toggle-chip btn-with-icon ${
                !includeAdmins ? 'on' : ''
              }`}
              onClick={() => {
                triggerHaptic('light')
                setIncludeAdmins((v) => !v)
              }}
            >
              <CyberIcon name={includeAdmins ? 'user' : 'medal'} size={12} />
              <span>
                {includeAdmins ? 'Admins Included' : 'Non-Admins Only'}
              </span>
            </button>
          </div>

          {data && (
            <div className="economy-pulse-grid">
              <div className="pulse-tile">
                <span className="pulse-lbl">Community CXP</span>
                <strong>
                  {formatCompactCxp(data.totals.total_community_cxp)}
                </strong>
              </div>
              <div className="pulse-tile">
                <span className="pulse-lbl">Period +Earned</span>
                <strong className="pos-txt">
                  +{formatCompactCxp(data.totals.period_total_gained)}
                </strong>
              </div>
              <div className="pulse-tile">
                <span className="pulse-lbl">Period -Spent</span>
                <strong className="neg-txt">
                  -{formatCompactCxp(data.totals.period_total_lost)}
                </strong>
              </div>
            </div>
          )}
        </div>
      </CyberDialog>
    </div>
  )
}
