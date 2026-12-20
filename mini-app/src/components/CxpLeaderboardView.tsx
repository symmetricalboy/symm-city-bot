import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { cxpApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CATEGORY_META, formatCompactCxp } from './CxpGraphsView'
import { CyberIcon } from './CyberIcon'
import type {
  CxpCategoryKey,
  CxpDirectoryMember,
  CxpLeaderboardMetric,
  CxpLeaderboardPayload,
  CxpLeaderboardRow,
  CxpTimeframeKey,
  GameLeaderboardsPayload,
} from '../types'

export type CxpLeaderboardTab =
  | 'podium'
  | 'games'
  | 'sources'
  | 'movers'
  | 'table'

type GameBoardKey =
  | 'triad'
  | 'trivia'
  | 'slots'
  | 'clicker'
  | 'steal'
  | 'achievements'
  | 'collectors'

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
  'steal',
  'trivia',
  'triad',
  'clicker',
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

  const [data, setData] = useState<CxpLeaderboardPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const [gameBoards, setGameBoards] =
    useState<GameLeaderboardsPayload['games'] | null>(null)
  const [selectedGameBoard, setSelectedGameBoard] =
    useState<GameBoardKey>('triad')
  const [loadingGames, setLoadingGames] = useState(false)

  useEffect(() => {
    if (viewMode !== 'games') return
    let cancelled = false
    setLoadingGames(true)
    void cxpApi
      .gameLeaderboards(40)
      .then((res) => {
        if (!cancelled) setGameBoards(res.games)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingGames(false)
      })
    return () => {
      cancelled = true
    }
  }, [viewMode])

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
  }, [timeframe, effectiveCategory, metric, sortDir, includeAdmins, onDirectoryLoaded])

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
    if (eff === 'net_change') return `${formatCompactCxp(row.period_net, true)} CXP`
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

  // Movers computations across the active window
  const moversBoards = useMemo(() => {
    const pool = filteredEntries
    const topGainers = [...pool]
      .filter((r) => r.period_net > 0)
      .sort((a, b) => b.period_net - a.period_net)
      .slice(0, 8)

    const topSpendersOrDrops =
      moverDropMode === 'gross_spent'
        ? [...pool]
            .filter((r) => r.period_lost > 0)
            .sort((a, b) => b.period_lost - a.period_lost)
            .slice(0, 8)
        : [...pool]
            .filter((r) => r.period_net < 0)
            .sort((a, b) => a.period_net - b.period_net)
            .slice(0, 8)

    const mostActive = [...pool]
      .filter((r) => r.event_count > 0)
      .sort((a, b) => b.event_count - a.event_count)
      .slice(0, 8)

    return { topGainers, topSpendersOrDrops, mostActive }
  }, [filteredEntries, moverDropMode])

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

  const isAdvancedOverallView =
    viewMode === 'sources' || viewMode === 'movers' || viewMode === 'table'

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
    <div className="tab-panel-inner cyber-view-enter">
      {/* Floating Multi-Compare Action Pill */}
      {comparedUserIds.length >= 2 && (
        <div className="compare-ready-banner">
          <span className="icon-inline-row">
            <CyberIcon name="graphs" size={16} />
            <span>
              <strong>{comparedUserIds.length}</strong> citizens selected to compare
            </span>
          </span>
          <button
            type="button"
            className="btn-primary btn-compact btn-with-icon"
            onClick={() => {
              triggerHaptic('medium')
              onOpenCompareGraph()
            }}
          >
            <CyberIcon name="chart-up" size={14} />
            <span>Compare in CXP History</span>
          </button>
        </div>
      )}

      {/* Primary Beginner-Friendly Leaderboard Header & Mode Switcher */}
      <section className="panel-card cyber-bracket-card">
        <div className="row-between">
          <h2 className="section-heading icon-inline-row">
            <CyberIcon name="leaderboards" size={22} />
            <span>Community Leaderboards</span>
          </h2>
          <button
            type="button"
            className="btn-text btn-with-icon"
            onClick={() => {
              triggerHaptic('light')
              void fetchBoard()
            }}
          >
            <CyberIcon name="refresh" size={14} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Simple 2-Way Primary Switcher: Overall CXP vs Games & Achievements */}
        <div
          className="segmented-two-switch"
          role="group"
          aria-label="Leaderboard category"
        >
          <button
            type="button"
            aria-pressed={viewMode !== 'games'}
            className={`mini-filter-btn btn-with-icon ${
              viewMode !== 'games' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              if (viewMode === 'games') setViewMode('podium')
            }}
          >
            <CyberIcon name="rank-1" size={15} />
            <span>Overall CXP</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'games'}
            className={`mini-filter-btn btn-with-icon ${
              viewMode === 'games' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setViewMode('games')
            }}
          >
            <CyberIcon name="games" size={15} />
            <span>Games &amp; Achievements</span>
          </button>
        </div>

        {/* Simple Timeframes (only when viewing Overall CXP) */}
        {viewMode !== 'games' && (
          <div className="filter-scroll-row">
            {(
              [
                ['all', 'All-Time'],
                ['30d', '30 Days'],
                ['7d', '7 Days'],
                ['24h', '24 Hours'],
                ...(data?.contest.active
                  ? ([['contest', 'Contest']] as Array<[CxpTimeframeKey, string]>)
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
        )}

        {/* Member Search */}
        <div className="lb-search-row">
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

        {viewMode !== 'games' && data?.my_entry && (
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
              <span>My CXP History</span>
            </button>
          </div>
        )}

        {/* Progressive Disclosure: Advanced Ranking Views, Metrics & Breakdowns */}
        {viewMode !== 'games' && (
          <details className="cyber-disclosure" open={isAdvancedOverallView}>
            <summary className="cyber-disclosure-summary">
              <span>Advanced Ranking Views &amp; Filters</span>
            </summary>
            <div className="cyber-disclosure-body">
              <div className="control-group-block">
                <span className="control-group-label">Ranking View Mode</span>
                <div className="filter-scroll-row">
                  {(
                    [
                      ['podium', 'Standard Standings', 'rank-1'],
                      ['sources', 'By CXP Source', 'diamond'],
                      ['movers', 'Biggest Movers', 'bolt'],
                      ['table', 'Full Data Table', 'table'],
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
                      <CyberIcon name={vIcon} size={14} />
                      <span>{vlbl}</span>
                    </button>
                  ))}
                </div>
              </div>

              {renderMetricAndSortControls()}

              <div className="control-group-block">
                <div className="row-between">
                  <span className="control-group-label">Calendar Windows</span>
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
                    <span>{includeAdmins ? 'Admins Included' : 'Non-Admins Only'}</span>
                  </button>
                </div>
                <div className="filter-scroll-row">
                  {(
                    [
                      ['today', 'Today'],
                      ['week', 'This Week'],
                      ['month', 'This Month'],
                      ['year', 'This Year'],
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

              {data && (
                <div className="economy-pulse-grid">
                  <div className="pulse-tile">
                    <span className="pulse-lbl">Community CXP</span>
                    <strong>{formatCompactCxp(data.totals.total_community_cxp)}</strong>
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
          </details>
        )}
      </section>

      {/* ================= PAGE 1: PODIUM & RANKED CARDS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-podium"
        hidden={viewMode !== 'podium'}
      >
        {viewMode === 'podium' && (
          <div className="tab-panel-inner">
            {topThree.length >= 2 && (
              <section className="panel-card podium-panel">
                <div className="podium-columns">
                  {[topThree[1], topThree[0], topThree[2]].map((p, slotIdx) => {
                    if (!p) return <div key={slotIdx} className="podium-col-empty" />
                    const place = slotIdx === 1 ? 1 : slotIdx === 0 ? 2 : 3
                    const medalName =
                      place === 1 ? 'rank-1' : place === 2 ? 'rank-2' : 'rank-3'
                    return (
                      <div
                        key={p.user_id}
                        className={`podium-col podium-place-${place}`}
                      >
                        <div className="podium-medal">
                          <CyberIcon name={medalName} size={32} />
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
              </section>
            )}

            <section className="panel-card">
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
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 1B: ALL-GAMES & ACHIEVEMENTS LEADERBOARDS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-games"
        hidden={viewMode !== 'games'}
      >
        {viewMode === 'games' && (
          <div className="tab-panel-inner">
            <section className="panel-card">
              <div className="control-group-label">Choose Leaderboard</div>
              <div
                className="filter-scroll-row"
                role="tablist"
                aria-label="Game and achievement leaderboards"
              >
                {(
                  [
                    ['triad', 'Symm Triad', 'triad'],
                    ['trivia', 'Quiz Show', 'quiz'],
                    ['slots', 'Symm Slots', 'slots'],
                    ['clicker', 'CXP Clicker', 'clicker'],
                    ['steal', 'CXP Heists', 'steal'],
                    ['achievements', 'Achievements', 'achievements'],
                    ['collectors', 'Curio Collectors', 'shop'],
                  ] as const
                ).map(([gk, glbl, gIcon]) => (
                  <button
                    key={gk}
                    type="button"
                    role="tab"
                    aria-selected={selectedGameBoard === gk}
                    className={`mini-filter-btn btn-with-icon ${
                      selectedGameBoard === gk ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setSelectedGameBoard(gk)
                    }}
                  >
                    <CyberIcon name={gIcon} size={15} />
                    <span>{glbl}</span>
                  </button>
                ))}
              </div>

              {loadingGames && !gameBoards ? (
                <p className="muted-copy">Loading game leaderboards...</p>
              ) : (
                <div className="leaderboard-list">
                  {selectedGameBoard === 'triad' &&
                    (gameBoards?.triad ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r, idx) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {idx === 0 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : idx === 1 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : idx === 2 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${idx + 1}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.cards_stolen} stolen &bull; {r.unique_cards}/256 cards
                              {r.story_wins ? ` • ${r.story_wins} story W` : ''}
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong>
                              {r.pvp_wins}W-{r.pvp_losses}L
                            </strong>
                            <span>{r.practice_wins} bot W</span>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'slots' &&
                    (gameBoards?.slots ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.total_spins_spent.toLocaleString()} spins &bull; Best{' '}
                              {formatCompactCxp(r.biggest_win_cxp)} &bull;{' '}
                              {r.total_jackpots}x 777
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="pos-txt">
                              +{formatCompactCxp(r.total_won_cxp)} CXP
                            </strong>
                            <span>{r.total_raids} raids</span>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'clicker' &&
                    (gameBoards?.clicker ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.total_taps.toLocaleString()} taps &bull;{' '}
                              {r.total_crits.toLocaleString()} crits &bull; {r.total_orbs}{' '}
                              orbs
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="pos-txt">
                              +{formatCompactCxp(r.total_earned_cxp)} CXP
                            </strong>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'steal' &&
                    (gameBoards?.steal ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.steals_succeeded} steals ({r.targeted_steals} targeted) &bull;{' '}
                              {r.traps_triggered} traps &bull; {r.shields_triggered} blocks
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="pos-txt">
                              +{formatCompactCxp(r.combined_haul_cxp)} CXP
                            </strong>
                            <span>+{formatCompactCxp(r.trap_reversed_cxp)} rev</span>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'trivia' &&
                    (gameBoards?.trivia ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.hosted} hosted (+{formatCompactCxp(r.fees_cxp)} fees)
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong>{r.wins} Wins</strong>
                            <span className="pos-txt">
                              +{formatCompactCxp(r.prize_won_cxp)} CXP
                            </span>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'achievements' &&
                    (gameBoards?.achievements ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>{' '}
                              <span className="muted-tag">Lvl {r.level}</span>
                            </div>
                            <div className="lb-sub">
                              +{formatCompactCxp(r.bonus_cxp_earned)} achievement bonus CXP earned
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="icon-inline-row">
                              <CyberIcon name="achievements" size={14} />
                              <span>
                                {r.unlocked_count}/{r.total_achievements}
                              </span>
                            </strong>
                          </div>
                        </div>
                      ))}

                  {selectedGameBoard === 'collectors' &&
                    (gameBoards?.collectors ?? [])
                      .filter(
                        (r) =>
                          !searchQuery.trim() ||
                          r.display_name
                            .toLowerCase()
                            .includes(searchQuery.trim().toLowerCase()),
                      )
                      .map((r) => (
                        <div
                          key={r.user_id}
                          className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                        >
                          <span className="lb-rank">
                            {r.rank === 1 ? (
                              <CyberIcon name="rank-1" size={22} />
                            ) : r.rank === 2 ? (
                              <CyberIcon name="rank-2" size={22} />
                            ) : r.rank === 3 ? (
                              <CyberIcon name="rank-3" size={22} />
                            ) : (
                              `#${r.rank}`
                            )}
                          </span>
                          <div className="cxp-lb-identity">
                            <div className="lb-name">
                              <button
                                type="button"
                                className="inline-profile-link-btn"
                                onClick={() => onOpenProfile?.(r.user_id)}
                              >
                                {r.display_name}
                              </button>
                            </div>
                            <div className="lb-sub">
                              {r.gifts_sent} curios gifted &bull; {r.ach_count} achievements
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="icon-inline-row">
                              <CyberIcon name="shop" size={14} />
                              <span>{r.unique_curios}/64</span>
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

      {/* ================= PAGE 2: STANDINGS BY ECONOMY SOURCE ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-sources"
        hidden={viewMode !== 'sources'}
      >
        {viewMode === 'sources' && (
          <div className="tab-panel-inner">
            <section className="panel-card">
              <div className="control-group-block">
                <div className="control-group-label">
                  Choose Activity / Game Source
                </div>
                <div className="filter-scroll-row">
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
                      'reaction',
                      'gamble',
                      'steal',
                      'trivia',
                      'triad',
                      'clicker',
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
              </div>

              {renderMetricAndSortControls()}

              {/* Community Source Totals Summary when viewing All Stacked */}
              {sourceFilter === 'all' && data && (
                <div className="community-source-pills">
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
            </section>

            <section className="panel-card">
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}
              {filteredEntries.length === 0 && !loading ? (
                <p className="empty-hint">
                  No CXP activity recorded for this source in the selected timeframe.
                </p>
              ) : (
                renderMemberCardsList(sourceFilter === 'all')
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 3: BIGGEST MOVERS & HIGH-ROLLERS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-movers"
        hidden={viewMode !== 'movers'}
      >
        {viewMode === 'movers' && (
          <div className="tab-panel-inner">
            {/* Top Net Gainers */}
            <section className="panel-card">
              <h3 className="sub-heading icon-inline-row">
                <CyberIcon name="chart-up" size={16} />
                <span>Biggest Net Climbers ({data?.window_label})</span>
              </h3>
              {moversBoards.topGainers.length === 0 ? (
                <p className="empty-hint">No positive net climbers in this window.</p>
              ) : (
                <div className="leaderboard-list">
                  {moversBoards.topGainers.map((r, i) => (
                    <div
                      key={r.user_id}
                      className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                    >
                      <span className="lb-rank">#{i + 1}</span>
                      <div className="cxp-lb-identity">
                        <div className="lb-name">{r.display_name}</div>
                        <div className="lb-sub">
                          Bal: {formatCompactCxp(r.total_cxp)} • {r.event_count} events
                        </div>
                      </div>
                      <div className="cxp-lb-right">
                        <strong className="cxp-lb-metric pos-txt">
                          +{formatCompactCxp(r.period_net)} CXP
                        </strong>
                        <button
                          type="button"
                          className="btn-secondary btn-xs btn-with-icon"
                          onClick={() =>
                            onOpenCompareGraph(
                              r.user_id === myUserId
                                ? [myUserId]
                                : [myUserId, r.user_id],
                            )
                          }
                        >
                          <CyberIcon name="chart-up" size={12} />
                          <span>Plot</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* High-Rollers / Biggest Drops */}
            <section className="panel-card">
              <div className="row-between">
                <h3 className="sub-heading icon-inline-row">
                  <CyberIcon
                    name={moverDropMode === 'gross_spent' ? 'slots' : 'chart-down'}
                    size={16}
                  />
                  <span>
                    {moverDropMode === 'gross_spent'
                      ? 'Biggest Spenders / Risk-Takers'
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
                    Net Drop
                  </button>
                </div>
              </div>

              {moversBoards.topSpendersOrDrops.length === 0 ? (
                <p className="empty-hint">
                  No CXP drops or expenditures recorded in this window.
                </p>
              ) : (
                <div className="leaderboard-list">
                  {moversBoards.topSpendersOrDrops.map((r, i) => (
                    <div
                      key={r.user_id}
                      className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                    >
                      <span className="lb-rank">#{i + 1}</span>
                      <div className="cxp-lb-identity">
                        <div className="lb-name">{r.display_name}</div>
                        <div className="lb-sub">
                          Bal: {formatCompactCxp(r.total_cxp)} • +
                          {formatCompactCxp(r.period_gained)} earned
                        </div>
                      </div>
                      <div className="cxp-lb-right">
                        <strong className="cxp-lb-metric neg-txt">
                          {moverDropMode === 'gross_spent'
                            ? `-${formatCompactCxp(r.period_lost)} CXP`
                            : `${formatCompactCxp(r.period_net, true)} CXP`}
                        </strong>
                        <button
                          type="button"
                          className="btn-secondary btn-xs btn-with-icon"
                          onClick={() =>
                            onOpenCompareGraph(
                              r.user_id === myUserId
                                ? [myUserId]
                                : [myUserId, r.user_id],
                            )
                          }
                        >
                          <CyberIcon name="chart-up" size={12} />
                          <span>Plot</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Most Active Grinders */}
            <section className="panel-card">
              <h3 className="sub-heading icon-inline-row">
                <CyberIcon name="bolt" size={16} />
                <span>Most Active Grinders</span>
              </h3>
              {moversBoards.mostActive.length === 0 ? (
                <p className="empty-hint">No CXP events recorded in this window.</p>
              ) : (
                <div className="leaderboard-list">
                  {moversBoards.mostActive.map((r, i) => (
                    <div
                      key={r.user_id}
                      className={`lb-row ${r.user_id === myUserId ? 'lb-me' : ''}`}
                    >
                      <span className="lb-rank">#{i + 1}</span>
                      <div className="cxp-lb-identity">
                        <div className="lb-name">{r.display_name}</div>
                        <div className="lb-sub">
                          Net Δ: {formatCompactCxp(r.period_net, true)} CXP
                        </div>
                      </div>
                      <div className="cxp-lb-right">
                        <strong className="cxp-lb-metric">
                          {r.event_count.toLocaleString()}×
                        </strong>
                        <button
                          type="button"
                          className="btn-secondary btn-xs btn-with-icon"
                          onClick={() =>
                            onOpenCompareGraph(
                              r.user_id === myUserId
                                ? [myUserId]
                                : [myUserId, r.user_id],
                            )
                          }
                        >
                          <CyberIcon name="chart-up" size={12} />
                          <span>Plot</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 4: SEMANTIC COMPACT DATA TABLE ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-table"
        hidden={viewMode !== 'table'}
      >
        {viewMode === 'table' && (
          <div className="tab-panel-inner">
            <section className="panel-card">
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}
              <div
                className="table-scroll-region"
                role="region"
                aria-label="CXP Leaderboard Table"
                tabIndex={0}
              >
                <table className="cxp-compact-table">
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
          </div>
        )}
      </div>
    </div>
  )
}
