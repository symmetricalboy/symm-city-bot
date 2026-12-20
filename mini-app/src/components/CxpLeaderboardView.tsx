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
  | 'slots'
  | 'clicker'
  | 'steal'
  | 'trivia'
  | 'collectors'

interface CxpLeaderboardViewProps {
  activePage: CxpLeaderboardTab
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
  activePage,
  myUserId,
  comparedUserIds,
  onToggleCompareUser,
  onOpenCompareGraph,
  onOpenProfile,
  onDirectoryLoaded,
}: CxpLeaderboardViewProps) {
  const searchInputId = useId()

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
    if (activePage !== 'games') return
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
  }, [activePage])

  // Only apply single-category filtering when viewing the Sources tab!
  const effectiveCategory: 'all' | CxpCategoryKey =
    activePage === 'sources' ? sourceFilter : 'all'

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
                  )}{' '}
                  <span className="muted-tag">Lvl {row.level}</span>
                </div>
                <div className="lb-sub">
                  Bal: {formatCompactCxp(row.total_cxp)} • Δ{' '}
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
                  </span>{' '}
                  • {row.event_count}×
                </div>
              </div>

              <div className="cxp-lb-right">
                <strong className="cxp-lb-metric">{formatMetricValue(row)}</strong>
                <div className="cxp-lb-btn-pair">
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
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={() => {
                      triggerHaptic('light')
                      onOpenCompareGraph(
                        isMe ? [myUserId] : [myUserId, row.user_id],
                      )
                    }}
                    aria-label={`Plot ${row.display_name} on CXP graph`}
                  >
                    Plot
                  </button>
                </div>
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
              <strong>{comparedUserIds.length}</strong> members selected to compare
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
            <span>Plot Together</span>
          </button>
        </div>
      )}

      {/* Shared Top Card: Economy Pulse, Timeframe, Admin Toggle & Search */}
      <section className="panel-card cyber-bracket-card">
        <div className="row-between">
          <div>
            <span className="pill-badge">
              {data ? `${data.totals.ranked_members} Ranked Members` : 'Loading...'}
            </span>
            <h2 className="section-heading icon-inline-row">
              <CyberIcon name="leaderboards" size={24} />
              <span>
                {activePage === 'podium' && 'Podium & Standings'}
                {activePage === 'games' && 'All-Game Leaderboards'}
                {activePage === 'sources' && 'Standings by Source'}
                {activePage === 'movers' && 'Movers & High-Rollers'}
                {activePage === 'table' && 'Full Rankings Table'}
              </span>
            </h2>
          </div>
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

        {/* Timeframe Filter */}
        <div className="control-group-block">
          <div className="row-between">
            <span className="control-group-label">
              Timeframe: {data?.window_label ?? timeframe}
            </span>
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
              <span>{includeAdmins ? 'Admins Shown' : 'Non-Admins Only'}</span>
            </button>
          </div>
          <div className="filter-scroll-row">
            {(
              [
                ['all', 'All-Time'],
                ['today', 'Today'],
                ['24h', '24H'],
                ['week', 'This Week'],
                ['7d', '7D'],
                ['month', 'This Month'],
                ['30d', '30D'],
                ['year', 'This Year'],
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
        </div>

        {/* Search & Caller Quick Standing */}
        <div className="lb-search-row">
          <label htmlFor={searchInputId} className="visually-hidden">
            Filter leaderboard members
          </label>
          <input
            id={searchInputId}
            type="search"
            className="text-search-input"
            placeholder="Search member name or @username..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {data?.my_entry && (
          <div className="my-rank-callout">
            <div>
              <span className="muted-tag">Your Standing:</span>{' '}
              <strong>#{data.my_entry.rank}</strong> •{' '}
              <strong>{formatMetricValue(data.my_entry)}</strong>
            </div>
            <button
              type="button"
              className="btn-secondary btn-xs btn-with-icon"
              onClick={() => onOpenCompareGraph([myUserId])}
            >
              <CyberIcon name="chart-up" size={13} />
              <span>My Graph</span>
            </button>
          </div>
        )}
      </section>

      {/* ================= PAGE 1: PODIUM & RANKED CARDS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-podium"
        hidden={activePage !== 'podium'}
      >
        {activePage === 'podium' && (
          <div className="tab-panel-inner">
            <section className="panel-card">{renderMetricAndSortControls()}</section>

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
                        <div className="podium-name">{p.display_name}</div>
                        <div className="podium-lvl">Lvl {p.level}</div>
                        <div className="podium-val">{formatMetricValue(p)}</div>
                        <button
                          type="button"
                          className="btn-secondary btn-xs btn-with-icon"
                          onClick={() =>
                            onOpenCompareGraph(
                              p.user_id === myUserId
                                ? [myUserId]
                                : [myUserId, p.user_id],
                            )
                          }
                        >
                          <CyberIcon name="chart-up" size={12} />
                          <span>Compare</span>
                        </button>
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
                  No members match these filters in this window.
                </p>
              ) : (
                renderMemberCardsList(false)
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 1B: ALL-GAMES DEDICATED LEADERBOARDS ================= */}
      <div
        role="tabpanel"
        aria-labelledby="lb-tab-games"
        hidden={activePage !== 'games'}
      >
        {activePage === 'games' && (
          <div className="tab-panel-inner">
            <section className="panel-card">
              <div className="control-group-label">Select Game or Activity</div>
              <div
                className="filter-scroll-row"
                role="tablist"
                aria-label="Game leaderboards"
              >
                {(
                  [
                    ['triad', 'Symm Triad', 'triad'],
                    ['slots', 'Symm Slots', 'slots'],
                    ['clicker', 'CXP Clicker', 'clicker'],
                    ['steal', 'Steal & Traps', 'steal'],
                    ['trivia', 'Quiz Show', 'quiz'],
                    ['collectors', 'Achiev. & Curios', 'achievements'],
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
                              {r.unique_curios}/64 curios &bull; {r.gifts_sent} gifts sent
                              &bull; +{formatCompactCxp(r.ach_cxp)} bonus CXP
                            </div>
                          </div>
                          <div className="lb-record">
                            <strong className="icon-inline-row">
                              <CyberIcon name="medal" size={14} />
                              <span>
                                {r.ach_count}/{r.ach_total}
                              </span>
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
        hidden={activePage !== 'sources'}
      >
        {activePage === 'sources' && (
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
        hidden={activePage !== 'movers'}
      >
        {activePage === 'movers' && (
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
        hidden={activePage !== 'table'}
      >
        {activePage === 'table' && (
          <div className="tab-panel-inner">
            <section className="panel-card">{renderMetricAndSortControls()}</section>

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
