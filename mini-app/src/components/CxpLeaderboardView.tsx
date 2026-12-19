import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { cxpApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CATEGORY_META, formatCompactCxp } from './CxpGraphsView'
import type {
  CxpCategoryKey,
  CxpDirectoryMember,
  CxpLeaderboardMetric,
  CxpLeaderboardPayload,
  CxpLeaderboardRow,
  CxpTimeframeKey,
} from '../types'

interface CxpLeaderboardViewProps {
  myUserId: number
  comparedUserIds: number[]
  onToggleCompareUser: (userId: number) => void
  onOpenCompareGraph: (userIds?: number[]) => void
  onDirectoryLoaded: (
    directory: CxpDirectoryMember[],
    contestActive: boolean,
  ) => void
}

type LeaderboardViewStyle = 'podium' | 'stacked' | 'table'

const SOURCE_STACK_KEYS: CxpCategoryKey[] = [
  'message',
  'reaction',
  'gamble',
  'steal',
  'trivia',
  'triad',
  'give',
  'admin_give',
  'legacy',
]

export function CxpLeaderboardView({
  myUserId,
  comparedUserIds,
  onToggleCompareUser,
  onOpenCompareGraph,
  onDirectoryLoaded,
}: CxpLeaderboardViewProps) {
  const searchInputId = useId()

  const [timeframe, setTimeframe] = useState<CxpTimeframeKey>('all')
  const [category, setCategory] = useState<'all' | CxpCategoryKey>('all')
  const [metric, setMetric] = useState<CxpLeaderboardMetric>('auto')
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc')
  const [includeAdmins, setIncludeAdmins] = useState(true)
  const [viewStyle, setViewStyle] = useState<LeaderboardViewStyle>('podium')
  const [searchQuery, setSearchQuery] = useState('')

  const [data, setData] = useState<CxpLeaderboardPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const fetchBoard = useCallback(async () => {
    try {
      setLoading(true)
      setErr(null)
      const res = await cxpApi.leaderboard({
        timeframe,
        category,
        metric,
        sortDir,
        includeAdmins,
        limit: 120,
      })
      setData(res)
      onDirectoryLoaded(res.directory, res.contest.active)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load leaderboard.')
    } finally {
      setLoading(false)
    }
  }, [timeframe, category, metric, sortDir, includeAdmins, onDirectoryLoaded])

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

  return (
    <div className="tab-panel-inner">
      {/* Floating Multi-Compare Action Pill */}
      {comparedUserIds.length >= 2 && (
        <div className="compare-ready-banner">
          <span>
            📊 <strong>{comparedUserIds.length}</strong> members selected to compare
          </span>
          <button
            type="button"
            className="btn-primary btn-compact"
            onClick={() => {
              triggerHaptic('medium')
              onOpenCompareGraph()
            }}
          >
            📈 Plot Together
          </button>
        </div>
      )}

      {/* 1. Community Economy Pulse + Interactive Toggles */}
      <section className="panel-card">
        <div className="row-between">
          <div>
            <span className="pill-badge">
              {data ? `${data.totals.ranked_members} Ranked Members` : 'Loading...'}
            </span>
            <h2 className="section-heading">🏆 CXP Leaderboards</h2>
          </div>
          <button
            type="button"
            className="btn-text"
            onClick={() => {
              triggerHaptic('light')
              void fetchBoard()
            }}
          >
            ↻ Refresh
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
          <div className="control-group-label">
            Timeframe: {data?.window_label ?? timeframe}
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
                  ? ([['contest', '🏁 Contest']] as Array<[CxpTimeframeKey, string]>)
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

        {/* Ranking Metric & Sort Direction */}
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
                ['auto', '✨ Auto'],
                ['total_balance', '💰 Total CXP'],
                ['net_change', '📈 Net Δ'],
                ['gained', '🟢 +Earned'],
                ['lost', '🔴 -Spent'],
                ['activity_count', '⚡ Activity'],
              ] as const
            ).map(([mKey, mLbl]) => (
              <button
                key={mKey}
                type="button"
                className={`mini-filter-btn ${metric === mKey ? 'active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setMetric(mKey)
                }}
              >
                {mLbl}
              </button>
            ))}
          </div>
        </div>

        {/* Economy Source Filter */}
        <div className="control-group-block">
          <div className="control-group-label">Filter by CXP Source</div>
          <div className="filter-scroll-row">
            <button
              type="button"
              className={`mini-filter-btn ${category === 'all' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                setCategory('all')
              }}
            >
              🌐 All Sources
            </button>
            {(
              [
                'message',
                'reaction',
                'gamble',
                'steal',
                'trivia',
                'triad',
                'give',
              ] as CxpCategoryKey[]
            ).map((ck) => (
              <button
                key={ck}
                type="button"
                className={`mini-filter-btn ${category === ck ? 'active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setCategory(ck)
                }}
              >
                {CATEGORY_META[ck].icon} {CATEGORY_META[ck].short}
              </button>
            ))}
          </div>
        </div>

        {/* View Style & Admin Filter Toggles */}
        <div className="display-toggles-strip">
          {(
            [
              ['podium', '🥇 Podium + Cards'],
              ['stacked', '📊 Source Bars'],
              ['table', '📋 Table'],
            ] as const
          ).map(([vKey, vLbl]) => (
            <button
              key={vKey}
              type="button"
              aria-pressed={viewStyle === vKey}
              className={`micro-toggle-chip ${viewStyle === vKey ? 'on' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                setViewStyle(vKey)
              }}
            >
              {vLbl}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={!includeAdmins}
            className={`micro-toggle-chip ${!includeAdmins ? 'on' : ''}`}
            onClick={() => {
              triggerHaptic('light')
              setIncludeAdmins((v) => !v)
            }}
          >
            {includeAdmins ? '👥 Admins Shown' : '🏅 Non-Admins Only'}
          </button>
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
              className="btn-secondary btn-xs"
              onClick={() => onOpenCompareGraph([myUserId])}
            >
              📈 My Graph
            </button>
          </div>
        )}
      </section>

      {/* 2. Top-3 Visual Podium (when in Podium view) */}
      {viewStyle === 'podium' && topThree.length >= 2 && (
        <section className="panel-card podium-panel">
          <div className="podium-columns">
            {[topThree[1], topThree[0], topThree[2]].map((p, slotIdx) => {
              if (!p) return <div key={slotIdx} className="podium-col-empty" />
              const place = slotIdx === 1 ? 1 : slotIdx === 0 ? 2 : 3
              const medal = place === 1 ? '🥇' : place === 2 ? '🥈' : '🥉'
              return (
                <div
                  key={p.user_id}
                  className={`podium-col podium-place-${place}`}
                >
                  <div className="podium-medal">{medal}</div>
                  <div className="podium-name">{p.display_name}</div>
                  <div className="podium-lvl">Lvl {p.level}</div>
                  <div className="podium-val">{formatMetricValue(p)}</div>
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    onClick={() =>
                      onOpenCompareGraph(
                        p.user_id === myUserId ? [myUserId] : [myUserId, p.user_id],
                      )
                    }
                  >
                    📈 Compare
                  </button>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* 3A. Cards / Source Composition Bars View */}
      {viewStyle !== 'table' && (
        <section className="panel-card">
          {err && <div className="error-note">⚠️ {err}</div>}
          {filteredEntries.length === 0 && !loading ? (
            <p className="empty-hint">No members match these filters in this window.</p>
          ) : (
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
                  <div
                    key={row.user_id}
                    className={`cxp-lb-card ${isMe ? 'lb-me' : ''}`}
                  >
                    <div className="cxp-lb-top">
                      <span className="lb-rank">
                        {row.rank === 1 && sortDir === 'desc'
                          ? '🥇'
                          : row.rank === 2 && sortDir === 'desc'
                            ? '🥈'
                            : row.rank === 3 && sortDir === 'desc'
                              ? '🥉'
                              : `#${row.rank}`}
                      </span>

                      <div className="cxp-lb-identity">
                        <div className="lb-name">
                          {row.display_name}{' '}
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
                        <strong className="cxp-lb-metric">
                          {formatMetricValue(row)}
                        </strong>
                        <div className="cxp-lb-btn-pair">
                          <button
                            type="button"
                            aria-pressed={inCompare}
                            className={`btn-xs ${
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
                            {inCompare ? '✓' : '+'}📈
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

                    {/* Visual Progress or Stacked Source Composition Bar */}
                    {viewStyle === 'stacked' && totalCatGained > 0 ? (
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
                              <span key={ck} style={{ color: CATEGORY_META[ck].color }}>
                                {CATEGORY_META[ck].icon} {formatCompactCxp(g)}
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
          )}
        </section>
      )}

      {/* 3B. Semantic Compact Data Table View (Modern Web Guidance accessible <table>) */}
      {viewStyle === 'table' && (
        <section className="panel-card">
          <div className="table-scroll-region" role="region" aria-label="CXP Leaderboard Table" tabIndex={0}>
            <table className="cxp-compact-table">
              <caption className="visually-hidden">
                CXP Leaderboard ({data?.window_label ?? 'All-Time'}) ranked by {metricLabel}
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Member</th>
                  <th scope="col">{metricLabel}</th>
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
                      <td className="td-num">{formatMetricValue(row)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() =>
                            onOpenCompareGraph(
                              isMe ? [myUserId] : [myUserId, row.user_id],
                            )
                          }
                          aria-label={`Compare ${row.display_name} on CXP graph`}
                        >
                          📈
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
  )
}
