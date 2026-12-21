import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cxpApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  CxpCategoryKey,
  CxpDirectoryMember,
  CxpHistoryPayload,
  CxpTimeframeKey,
  CxpUserHistorySeries,
} from '../types'
import { CyberDialog } from './CyberDialog'
import { CyberIcon, type CyberIconName } from './CyberIcon'

export type CxpGraphsTab = 'balance' | 'race' | 'daily' | 'sources'

export const SERIES_PALETTE = [
  '#22d3ee', // Cyan
  '#34d399', // Emerald
  '#fbbf24', // Amber
  '#fb7185', // Rose
  '#c084fc', // Violet
  '#fb923c', // Orange
]

export const CATEGORY_META: Record<
  CxpCategoryKey,
  { label: string; short: string; iconName: CyberIconName; color: string }
> = {
  message: { label: 'Chat Messages', short: 'Chat', iconName: 'chat', color: '#38bdf8' },
  ai_chat: { label: 'AI Chat Bonus', short: 'AI Chat', iconName: 'bot', color: '#818cf8' },
  reaction: { label: 'Karma Reactions', short: 'Reacts', iconName: 'heart', color: '#a78bfa' },
  gamble: { label: 'Symm Slots', short: 'Slots', iconName: 'slots', color: '#f59e0b' },
  steal: { label: 'CXP Heists', short: 'Steal', iconName: 'steal', color: '#fb7185' },
  trivia: { label: 'Quiz Show', short: 'Quiz Show', iconName: 'quiz', color: '#34d399' },
  triad: { label: 'Symm Triad', short: 'Triad', iconName: 'triad', color: '#22d3ee' },
  clicker: { label: 'Clicker', short: 'Clicker', iconName: 'clicker', color: '#fb7185' },
  build: { label: 'Districts', short: 'Districts', iconName: 'district-build', color: '#10b981' },
  curio: { label: 'Store', short: 'Store', iconName: 'shop', color: '#e879f9' },
  achievement: { label: 'Achievement Bonuses', short: 'Achiev.', iconName: 'achievements', color: '#fde047' },
  give: { label: 'Member Gifts', short: 'Gifts', iconName: 'gift', color: '#f472b6' },
  admin_give: { label: 'Admin Grants', short: 'Admin', iconName: 'bolt', color: '#facc15' },
  legacy: { label: 'Early History', short: 'Legacy', iconName: 'history', color: '#94a3b8' },
  other: { label: 'Other Adjustments', short: 'Other', iconName: 'diamond', color: '#64748b' },
}

const ALL_CATEGORY_KEYS: CxpCategoryKey[] = [
  'message',
  'ai_chat',
  'reaction',
  'gamble',
  'steal',
  'trivia',
  'triad',
  'clicker',
  'build',
  'curio',
  'achievement',
  'give',
  'admin_give',
  'legacy',
]

interface CxpGraphsViewProps {
  activePage?: CxpGraphsTab
  myUserId: number
  comparedUserIds: number[]
  onChangeComparedUserIds: (ids: number[]) => void
  directory: CxpDirectoryMember[]
  contestActive: boolean
}

export function formatCompactCxp(val: number, signed = false): string {
  const sign = val > 0 && signed ? '+' : val < 0 ? '-' : ''
  const abs = Math.abs(Math.round(val))
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}k`
  return `${sign}${abs.toLocaleString()}`
}

function formatShortDate(ms: number, spanMs: number): string {
  const d = new Date(ms)
  if (spanMs <= 36 * 3600 * 1000) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  if (spanMs > 240 * 86400 * 1000) {
    return d.toLocaleDateString([], { month: 'short', year: '2-digit' })
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function sampleSeriesAt(
  pts: Array<{ t: number; v: number }>,
  targetTs: number,
  stepMode: boolean,
): number {
  if (pts.length === 0) return 0
  if (targetTs <= pts[0].t) return pts[0].v
  if (targetTs >= pts[pts.length - 1].t) return pts[pts.length - 1].v
  let lo = 0
  let hi = pts.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (pts[mid].t <= targetTs) lo = mid
    else hi = mid
  }
  if (stepMode) return pts[lo].v
  const span = pts[hi].t - pts[lo].t
  if (span <= 0) return pts[hi].v
  const frac = (targetTs - pts[lo].t) / span
  return pts[lo].v + (pts[hi].v - pts[lo].v) * frac
}

function symlog(val: number): number {
  const sign = val < 0 ? -1 : 1
  return sign * Math.log10(1 + Math.abs(val) / 100)
}

export function CxpGraphsView({
  activePage = 'balance',
  myUserId,
  comparedUserIds,
  onChangeComparedUserIds,
  directory,
  contestActive,
}: CxpGraphsViewProps) {
  const searchInputId = useId()
  const startDateId = useId()
  const endDateId = useId()

  const [chartMode, setChartMode] = useState<CxpGraphsTab>(activePage)
  useEffect(() => {
    setChartMode(activePage)
  }, [activePage])

  const [timeframe, setTimeframe] = useState<CxpTimeframeKey>('30d')
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date(Date.now() - 30 * 86400_000)
    return d.toISOString().slice(0, 10)
  })
  const [customEnd, setCustomEnd] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  )

  const [balanceMetric, setBalanceMetric] = useState<'balance' | 'pct'>('balance')
  const [useLogScale, setUseLogScale] = useState(false)
  const [stepCurve, setStepCurve] = useState(false)
  const [showAreaFill, setShowAreaFill] = useState(true)
  const [showPeakPins, setShowPeakPins] = useState(true)
  const [dailySplitMode, setDailySplitMode] = useState<'net' | 'diverging'>('net')

  const [enabledCats, setEnabledCats] = useState<Set<CxpCategoryKey>>(
    () => new Set(ALL_CATEGORY_KEYS),
  )
  const allCatsEnabled = enabledCats.size >= ALL_CATEGORY_KEYS.length

  // Modals (<CyberDialog>) replacing inline picker drawer & forced-open <details>
  const [showPicker, setShowPicker] = useState(false)
  const [pickerQuery, setPickerQuery] = useState('')
  const [chartOptionsOpen, setChartOptionsOpen] = useState(false)
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false)

  const [payload, setPayload] = useState<CxpHistoryPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const [scrubFraction, setScrubFraction] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    setScrubFraction(null)
  }, [chartMode])

  const loadHistory = useCallback(
    async (opts?: {
      preset?: 'me_top3' | 'top5' | 'rivals'
      overrideIds?: number[]
    }) => {
      try {
        setLoading(true)
        setErr(null)
        const ids = opts?.overrideIds ?? comparedUserIds
        const res = await cxpApi.history({
          preset: opts?.preset,
          userIds: opts?.preset ? undefined : ids.length > 0 ? ids : [myUserId],
          timeframe: timeframe === 'custom' ? 'all' : timeframe,
          startDate: timeframe === 'custom' ? customStart : undefined,
          endDate: timeframe === 'custom' ? customEnd : undefined,
        })
        setPayload(res)
        setScrubFraction(null)
        if (opts?.preset && res.series.length > 0) {
          onChangeComparedUserIds(res.series.map((s) => s.user.user_id))
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not load CXP history.')
      } finally {
        setLoading(false)
      }
    },
    [
      comparedUserIds,
      myUserId,
      timeframe,
      customStart,
      customEnd,
      onChangeComparedUserIds,
    ],
  )

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  const toggleCategory = (cat: CxpCategoryKey) => {
    triggerHaptic('select')
    setEnabledCats((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) {
        if (next.size === 1) return new Set(ALL_CATEGORY_KEYS)
        next.delete(cat)
      } else {
        next.add(cat)
      }
      return next
    })
  }

  const soloCategory = (cat: CxpCategoryKey) => {
    triggerHaptic('medium')
    setEnabledCats((prev) => {
      if (prev.size === 1 && prev.has(cat)) {
        return new Set(ALL_CATEGORY_KEYS)
      }
      return new Set([cat])
    })
  }

  const filteredDirectory = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase()
    return directory
      .filter((m) => {
        if (!q) return true
        return (
          m.display_name.toLowerCase().includes(q) ||
          (m.username && m.username.toLowerCase().includes(q))
        )
      })
      .slice(0, 30)
  }, [directory, pickerQuery])

  const handleToggleUser = (uid: number) => {
    triggerHaptic('select')
    if (comparedUserIds.includes(uid)) {
      if (comparedUserIds.length <= 1) return
      onChangeComparedUserIds(comparedUserIds.filter((x) => x !== uid))
    } else {
      if (comparedUserIds.length >= 6) return
      onChangeComparedUserIds([...comparedUserIds, uid])
    }
  }

  const effectiveLineMode: 'balance' | 'pct' | 'race' =
    chartMode === 'race' ? 'race' : balanceMetric

  const linePlotData = useMemo(() => {
    if (!payload || payload.series.length === 0) return null
    const minT = payload.min_ts
    const maxT = Math.max(payload.max_ts, minT + 60_000)

    const curves = payload.series.map((s, idx) => {
      const color = SERIES_PALETTE[idx % SERIES_PALETTE.length]
      let pts: Array<{ t: number; v: number }> = []

      if (effectiveLineMode === 'race' && !allCatsEnabled) {
        let cum = 0
        pts.push({ t: minT, v: 0 })
        for (const day of s.daily_series) {
          const dayTs = Date.parse(`${day.date}T12:00:00Z`)
          let dayFilteredDelta = 0
          for (const [ck, dv] of Object.entries(day.by_cat)) {
            if (enabledCats.has(ck as CxpCategoryKey)) {
              dayFilteredDelta += dv ?? 0
            }
          }
          cum += dayFilteredDelta
          if (!Number.isNaN(dayTs)) {
            pts.push({ t: Math.min(maxT, Math.max(minT, dayTs)), v: cum })
          }
        }
        pts.push({ t: maxT, v: cum })
      } else {
        const startB = s.summary.start_balance
        pts = s.trajectory.map((pt) => {
          let val = pt.b
          if (effectiveLineMode === 'race') val = pt.d
          else if (effectiveLineMode === 'pct') {
            val =
              startB > 0 ? ((pt.b - startB) / startB) * 100 : pt.d > 0 ? 100 : 0
          }
          return { t: pt.t, v: val }
        })
      }
      return { series: s, color, pts }
    })

    let rawMinV = Infinity
    let rawMaxV = -Infinity
    for (const c of curves) {
      for (const p of c.pts) {
        if (p.v < rawMinV) rawMinV = p.v
        if (p.v > rawMaxV) rawMaxV = p.v
      }
    }
    if (!Number.isFinite(rawMinV)) {
      rawMinV = 0
      rawMaxV = 100
    }
    if (effectiveLineMode === 'race' || effectiveLineMode === 'pct') {
      rawMinV = Math.min(rawMinV, 0)
      rawMaxV = Math.max(rawMaxV, 0)
    }
    if (rawMaxV === rawMinV) {
      rawMaxV += 50
      rawMinV =
        effectiveLineMode === 'balance' ? Math.max(0, rawMinV - 50) : rawMinV - 50
    }

    const mapYValue = (v: number) => (useLogScale ? symlog(v) : v)
    const mappedMin = mapYValue(rawMinV)
    const mappedMax = mapYValue(rawMaxV)
    const pad = (mappedMax - mappedMin) * 0.08 || 1

    return {
      minT,
      maxT,
      rawMinV,
      rawMaxV,
      yMin: mappedMin - pad,
      yMax: mappedMax + pad,
      mapYValue,
      curves,
    }
  }, [payload, effectiveLineMode, allCatsEnabled, enabledCats, useLogScale])

  const dailyBarData = useMemo(() => {
    if (!payload || payload.series.length === 0) return []
    const allDatesSet = new Set<string>()
    for (const s of payload.series) {
      for (const d of s.daily_series) allDatesSet.add(d.date)
    }
    const sortedDates = Array.from(allDatesSet).sort().slice(-32)
    return sortedDates.map((dateStr) => {
      const perUser = payload.series.map((s, idx) => {
        const found = s.daily_series.find((x) => x.date === dateStr)
        let net = 0
        let gained = 0
        let lost = 0
        if (found) {
          if (allCatsEnabled) {
            net = found.net
            gained = found.gained
            lost = found.lost
          } else {
            for (const [ck, dv] of Object.entries(found.by_cat)) {
              if (enabledCats.has(ck as CxpCategoryKey)) {
                const v = dv ?? 0
                net += v
                if (v > 0) gained += v
                else lost += -v
              }
            }
          }
        }
        return {
          userId: s.user.user_id,
          name: s.user.display_name,
          color: SERIES_PALETTE[idx % SERIES_PALETTE.length],
          net,
          gained,
          lost,
        }
      })
      return { date: dateStr, perUser }
    })
  }, [payload, allCatsEnabled, enabledCats])

  const handlePointerScrub = (clientX: number) => {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const plotLeft = rect.left + (56 / 600) * rect.width
    const plotWidth = ((586 - 56) / 600) * rect.width
    const frac = Math.max(
      0,
      Math.min(1, (clientX - plotLeft) / Math.max(1, plotWidth)),
    )
    setScrubFraction(frac)
  }

  const primaryTimeframeOptions: Array<[CxpTimeframeKey, string]> = [
    ['7d', '7D'],
    ['30d', '30D'],
    ['90d', '90D'],
    ['all', 'All'],
    ...(contestActive
      ? ([['contest', 'Contest']] as Array<[CxpTimeframeKey, string]>)
      : []),
  ]

  const extendedTimeframeOptions: Array<[CxpTimeframeKey, string]> = [
    ['24h', '24 Hours'],
    ['week', 'This Week'],
    ['month', 'This Month'],
    ['year', 'This Year'],
    ['custom', 'Custom Dates'],
  ]

  const activeOptionsCount =
    (useLogScale ? 1 : 0) +
    (stepCurve ? 1 : 0) +
    (!allCatsEnabled ? 1 : 0) +
    (extendedTimeframeOptions.some(([k]) => k === timeframe) ? 1 : 0)

  const renderQuickTimeframeStrip = () => (
    <div className="cxp-lb-btn-pair">
      {primaryTimeframeOptions.map(([tfKey, tfLabel]) => (
        <button
          key={tfKey}
          type="button"
          className={`mini-filter-btn ${timeframe === tfKey ? 'active' : ''}`}
          onClick={() => {
            triggerHaptic('select')
            setTimeframe(tfKey)
          }}
        >
          {tfLabel}
        </button>
      ))}
      {payload && payload.series.length > 0 && (
        <button
          type="button"
          className="bento-modal-trigger chart-mobile-summary-btn"
          onClick={() => {
            triggerHaptic('select')
            setMobileSummaryOpen(true)
          }}
        >
          <CyberIcon name="table" size={13} />
          <span>Summary</span>
        </button>
      )}
    </div>
  )

  const renderComparisonSummaryGrid = (inRail = false) => {
    if (!payload || payload.series.length === 0) return null
    return (
      <div
        className={`compare-summary-grid ${inRail ? 'is-rail-single-col' : ''}`}
      >
        {payload.series.map((s: CxpUserHistorySeries, idx: number) => {
          const color = SERIES_PALETTE[idx % SERIES_PALETTE.length]
          const bestCat = ALL_CATEGORY_KEYS.map(
            (k) => [k, s.categories[k]?.net ?? 0] as const,
          ).sort((a, b) => b[1] - a[1])[0]
          const worstCat = ALL_CATEGORY_KEYS.map(
            (k) => [k, s.categories[k]?.net ?? 0] as const,
          ).sort((a, b) => a[1] - b[1])[0]

          return (
            <div
              key={s.user.user_id}
              className="compare-user-stat-card"
              style={{ borderTop: `3px solid ${color}` }}
            >
              <div className="row-between">
                <strong className="cmp-name" style={{ color }}>
                  {s.user.display_name}
                </strong>
                <span className="muted-tag">Lvl {s.user.level}</span>
              </div>
              <div className="cmp-balance-big">
                {s.user.current_cxp.toLocaleString()} CXP
              </div>
              <div
                className={`cmp-delta-line ${
                  s.summary.net_change > 0
                    ? 'pos-txt'
                    : s.summary.net_change < 0
                      ? 'neg-txt'
                      : ''
                }`}
              >
                {formatCompactCxp(s.summary.net_change, true)} (
                {s.summary.pct_change >= 0 ? '+' : ''}
                {s.summary.pct_change}%)
              </div>
              <div className="cmp-hi-lo">
                <span>Hi: {formatCompactCxp(s.summary.high_balance)}</span>
                <span>Lo: {formatCompactCxp(s.summary.low_balance)}</span>
                <span className="icon-inline-row">
                  <CyberIcon name="bolt" size={12} />
                  <span>{s.summary.event_count}</span>
                </span>
              </div>
              <div className="cmp-sources-mini">
                {bestCat && bestCat[1] > 0 && (
                  <span className="pos-txt icon-inline-row">
                    <span>Top:</span>
                    <CyberIcon
                      name={CATEGORY_META[bestCat[0]].iconName}
                      size={13}
                    />
                    <span>{formatCompactCxp(bestCat[1], true)}</span>
                  </span>
                )}
                {worstCat && worstCat[1] < 0 && (
                  <span className="neg-txt icon-inline-row">
                    <span>Leak:</span>
                    <CyberIcon
                      name={CATEGORY_META[worstCat[0]].iconName}
                      size={13}
                    />
                    <span>{formatCompactCxp(worstCat[1], true)}</span>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  const renderDesktopSummaryPane = () => {
    if (!payload || payload.series.length === 0) return null
    return (
      <aside className="panel-card cyber-bracket-card bento-card chart-desktop-summary-pane">
        <header className="bento-card-header">
          <h3 className="sub-heading icon-inline-row">
            <CyberIcon name="table" size={16} />
            <span>Period Summary ({payload.window_label})</span>
          </h3>
        </header>
        <div className="bento-scroll-body">
          {renderComparisonSummaryGrid(true)}
        </div>
      </aside>
    )
  }

  const renderLineChartStage = () => {
    if (!linePlotData) return null
    const spanMs = linePlotData.maxT - linePlotData.minT
    const activeTs =
      scrubFraction !== null
        ? linePlotData.minT + scrubFraction * spanMs
        : linePlotData.maxT

    return (
      <div className="chart-canvas-box">
        <div className="chart-scrub-readout">
          <span className="scrub-date-tag icon-inline-row">
            {scrubFraction !== null ? (
              <>
                <CyberIcon name="location" size={13} />
                <span>
                  {new Date(activeTs).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            ) : (
              'Touch / drag chart to inspect any moment:'
            )}
          </span>
          <div className="scrub-values-wrap">
            {linePlotData.curves.map((c) => {
              const val = sampleSeriesAt(c.pts, activeTs, stepCurve)
              const formatted =
                effectiveLineMode === 'pct'
                  ? `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`
                  : formatCompactCxp(val, effectiveLineMode === 'race')
              return (
                <span
                  key={c.series.user.user_id}
                  className="scrub-val-pill"
                  style={{ color: c.color }}
                >
                  ● {c.series.user.display_name}: <strong>{formatted}</strong>
                </span>
              )
            })}
          </div>
        </div>

        <div className="chart-svg-viewport-wrap">
          <svg
            ref={svgRef}
            className="cxp-line-svg"
            viewBox="0 0 600 285"
            role="img"
            aria-label={`CXP ${effectiveLineMode} comparison chart for ${linePlotData.curves
              .map((c) => c.series.user.display_name)
              .join(', ')}`}
            onPointerDown={(e) => handlePointerScrub(e.clientX)}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pointerType === 'mouse') {
                handlePointerScrub(e.clientX)
              }
            }}
            onPointerLeave={() => setScrubFraction(null)}
          >
            {(() => {
              const L = 56
              const R = 586
              const T = 18
              const B = 248
              const W = R - L
              const H = B - T
              const {
                minT,
                maxT,
                yMin,
                yMax,
                rawMinV,
                rawMaxV,
                mapYValue,
                curves,
              } = linePlotData
              const spanT = Math.max(1, maxT - minT)
              const spanY = Math.max(1e-6, yMax - yMin)

              const toX = (ts: number) => L + ((ts - minT) / spanT) * W
              const toY = (val: number) =>
                B - ((mapYValue(val) - yMin) / spanY) * H

              const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
                const rawVal = rawMinV + f * (rawMaxV - rawMinV)
                return {
                  val: rawVal,
                  y: useLogScale ? B - f * H : toY(rawVal),
                }
              })

              const zeroY =
                (effectiveLineMode === 'race' || effectiveLineMode === 'pct') &&
                rawMinV <= 0 &&
                rawMaxV >= 0
                  ? toY(0)
                  : null

              const xTicks = [0, 0.33, 0.67, 1].map((f) => ({
                ts: minT + f * spanT,
                x: L + f * W,
              }))

              const scrubTs =
                scrubFraction !== null ? minT + scrubFraction * spanT : null
              const scrubX = scrubTs !== null ? toX(scrubTs) : null

              return (
                <>
                  {yTicks.map((tk, i) => (
                    <g key={i}>
                      <line
                        x1={L}
                        y1={tk.y}
                        x2={R}
                        y2={tk.y}
                        stroke="rgba(148, 163, 184, 0.14)"
                        strokeDasharray="3 4"
                      />
                      <text
                        x={L - 6}
                        y={tk.y + 4}
                        textAnchor="end"
                        className="svg-axis-label"
                      >
                        {useLogScale
                          ? i === 0
                            ? formatCompactCxp(rawMinV)
                            : i === 4
                              ? formatCompactCxp(rawMaxV)
                              : ''
                          : effectiveLineMode === 'pct'
                            ? `${tk.val >= 0 ? '+' : ''}${Math.round(tk.val)}%`
                            : formatCompactCxp(
                                tk.val,
                                effectiveLineMode === 'race',
                              )}
                      </text>
                    </g>
                  ))}

                  {zeroY !== null && (
                    <line
                      x1={L}
                      y1={zeroY}
                      x2={R}
                      y2={zeroY}
                      stroke="rgba(255, 255, 255, 0.35)"
                      strokeWidth="1.2"
                    />
                  )}

                  {xTicks.map((xt, i) => (
                    <text
                      key={i}
                      x={xt.x}
                      y={272}
                      textAnchor={
                        i === 0
                          ? 'start'
                          : i === xTicks.length - 1
                            ? 'end'
                            : 'middle'
                      }
                      className="svg-axis-label"
                    >
                      {formatShortDate(xt.ts, spanT)}
                    </text>
                  ))}

                  {curves.map((c) => {
                    if (c.pts.length === 0) return null
                    const coords: Array<[number, number]> = []
                    c.pts.forEach((p, idx) => {
                      const px = toX(p.t)
                      const py = toY(p.v)
                      if (stepCurve && idx > 0) {
                        const prevY = coords[coords.length - 1][1]
                        coords.push([px, prevY])
                      }
                      coords.push([px, py])
                    })

                    const linePath = coords
                      .map(
                        ([px, py], idx) =>
                          `${idx === 0 ? 'M' : 'L'} ${px.toFixed(1)} ${py.toFixed(1)}`,
                      )
                      .join(' ')

                    const baseLineY = zeroY !== null ? zeroY : B
                    const areaPath = `${linePath} L ${coords[
                      coords.length - 1
                    ][0].toFixed(1)} ${baseLineY.toFixed(1)} L ${coords[0][0].toFixed(
                      1,
                    )} ${baseLineY.toFixed(1)} Z`

                    const hiPt =
                      showPeakPins && effectiveLineMode === 'balance'
                        ? c.pts.reduce((acc, p) => (p.v > acc.v ? p : acc), c.pts[0])
                        : null
                    const loPt =
                      showPeakPins &&
                      effectiveLineMode === 'balance' &&
                      curves.length <= 2
                        ? c.pts.reduce((acc, p) => (p.v < acc.v ? p : acc), c.pts[0])
                        : null

                    return (
                      <g key={c.series.user.user_id}>
                        {showAreaFill && (
                          <path
                            d={areaPath}
                            fill={c.color}
                            fillOpacity={curves.length === 1 ? 0.17 : 0.08}
                          />
                        )}
                        <path
                          d={linePath}
                          fill="none"
                          stroke={c.color}
                          strokeWidth={curves.length === 1 ? 2.6 : 2.2}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        {hiPt && (
                          <circle
                            cx={toX(hiPt.t)}
                            cy={toY(hiPt.v)}
                            r="3.6"
                            fill={c.color}
                            stroke="#090d16"
                            strokeWidth="1.2"
                          />
                        )}
                        {loPt && loPt.v !== hiPt?.v && (
                          <circle
                            cx={toX(loPt.t)}
                            cy={toY(loPt.v)}
                            r="3.2"
                            fill="#090d16"
                            stroke={c.color}
                            strokeWidth="1.5"
                          />
                        )}
                      </g>
                    )
                  })}

                  {scrubX !== null && scrubTs !== null && (
                    <g>
                      <line
                        x1={scrubX}
                        y1={T}
                        x2={scrubX}
                        y2={B}
                        stroke="rgba(255, 255, 255, 0.55)"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                      {curves.map((c) => {
                        const val = sampleSeriesAt(c.pts, scrubTs, stepCurve)
                        return (
                          <circle
                            key={c.series.user.user_id}
                            cx={scrubX}
                            cy={toY(val)}
                            r="4.6"
                            fill={c.color}
                            stroke="#ffffff"
                            strokeWidth="1.6"
                          />
                        )
                      })}
                    </g>
                  )}
                </>
              )
            })()}
          </svg>
        </div>

        {comparedUserIds.length > 1 && (
          <div className="compared-chips-row">
            {(payload?.series ?? []).map((s, idx) => {
              const color = SERIES_PALETTE[idx % SERIES_PALETTE.length]
              return (
                <button
                  key={s.user.user_id}
                  type="button"
                  className="series-user-chip"
                  style={{ borderColor: color }}
                  onClick={() => handleToggleUser(s.user.user_id)}
                  aria-label={`Remove ${s.user.display_name} from comparison`}
                >
                  <span
                    className="series-color-dot"
                    style={{ background: color }}
                    aria-hidden="true"
                  />
                  <span className="series-chip-name">{s.user.display_name}</span>
                  <span className="series-chip-x" aria-hidden="true">
                    <CyberIcon name="close" size={11} />
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="bento-stage bento-fill cxp-stats-bento cyber-view-enter">
      {/* Stationary Top History Command Bar */}
      <section className="panel-card cyber-bracket-card stats-toolbar-card">
        <div className="row-between">
          <h2 className="section-heading icon-inline-row">
            <CyberIcon name="graphs" size={22} />
            <span>
              {chartMode === 'balance' &&
                (balanceMetric === 'pct'
                  ? 'CXP % Growth'
                  : 'CXP Balance History')}
              {chartMode === 'race' && 'Net CXP Race'}
              {chartMode === 'daily' && 'Daily Earned / Spent'}
              {chartMode === 'sources' && 'CXP Sources Breakdown'}
            </span>
          </h2>

          <div className="cxp-lb-btn-pair">
            <button
              type="button"
              className={`bento-modal-trigger ${
                comparedUserIds.length > 1 ? 'is-active' : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                setShowPicker(true)
              }}
            >
              <CyberIcon name="user" size={13} />
              <span>
                {comparedUserIds.length > 1
                  ? `Compare (${comparedUserIds.length})`
                  : 'Compare'}
              </span>
            </button>

            <button
              type="button"
              className={`bento-modal-trigger ${
                activeOptionsCount > 0 ? 'is-active' : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                setChartOptionsOpen(true)
              }}
            >
              <CyberIcon name="sparkle" size={13} />
              <span>Options</span>
              {activeOptionsCount > 0 && (
                <span className="bento-count-chip">{activeOptionsCount}</span>
              )}
            </button>
          </div>
        </div>

        {/* 5 Primary Chart Mode Pills */}
        <div className="filter-scroll-row stats-horizontal-pills">
          <button
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              chartMode === 'balance' && balanceMetric === 'balance'
                ? 'active'
                : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setChartMode('balance')
              setBalanceMetric('balance')
            }}
          >
            <CyberIcon name="cxp-coin" size={13} />
            <span>Balance</span>
          </button>
          <button
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              chartMode === 'balance' && balanceMetric === 'pct' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setChartMode('balance')
              setBalanceMetric('pct')
            }}
          >
            <CyberIcon name="chart-up" size={13} />
            <span>% Growth</span>
          </button>
          <button
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              chartMode === 'race' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setChartMode('race')
            }}
          >
            <CyberIcon name="trophy" size={13} />
            <span>Net Race</span>
          </button>
          <button
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              chartMode === 'daily' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setChartMode('daily')
            }}
          >
            <CyberIcon name="graphs" size={13} />
            <span>Daily Bars</span>
          </button>
          <button
            type="button"
            className={`mini-filter-btn btn-with-icon ${
              chartMode === 'sources' ? 'active' : ''
            }`}
            onClick={() => {
              triggerHaptic('select')
              setChartMode('sources')
            }}
          >
            <CyberIcon name="diamond" size={13} />
            <span>Sources</span>
          </button>
        </div>
      </section>

      {/* ================= PAGE 1 & 2: BALANCE / % GROWTH / NET RACE 2-COL BENTO ================= */}
      {(chartMode === 'balance' || chartMode === 'race') && (
        <div className="bento-fill bento-grid-asymmetric is-chart-split">
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand chart-stage-bento-card">
            <header className="bento-card-header">
              <div className="row-between">
                <span className="tiny-hint">
                  {chartMode === 'race'
                    ? 'All plotted citizens start at 0 CXP at window start'
                    : `Window: ${payload?.window_label ?? timeframe}`}
                  {loading ? ' • Updating...' : ''}
                </span>
                {renderQuickTimeframeStrip()}
              </div>
            </header>

            <div className="chart-stage-bento-body">
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}
              {renderLineChartStage()}
            </div>
          </section>

          {renderDesktopSummaryPane()}
        </div>
      )}

      {/* ================= PAGE 3: DAILY ACTIVITY BARS BENTO ================= */}
      {chartMode === 'daily' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <header className="bento-card-header">
            <div className="row-between">
              <div className="display-toggles-strip">
                <button
                  type="button"
                  aria-pressed={dailySplitMode === 'net'}
                  className={`micro-toggle-chip btn-with-icon ${
                    dailySplitMode === 'net' ? 'on' : ''
                  }`}
                  onClick={() => setDailySplitMode('net')}
                >
                  <CyberIcon name="chart-up" size={13} />
                  <span>Daily Net</span>
                </button>
                <button
                  type="button"
                  aria-pressed={dailySplitMode === 'diverging'}
                  className={`micro-toggle-chip btn-with-icon ${
                    dailySplitMode === 'diverging' ? 'on' : ''
                  }`}
                  onClick={() => setDailySplitMode('diverging')}
                >
                  <CyberIcon name="mirror" size={13} />
                  <span>+Earned vs -Spent</span>
                </button>
              </div>
              {renderQuickTimeframeStrip()}
            </div>
          </header>

          <div className="bento-scroll-body">
            {err && (
              <div className="error-note icon-inline-row">
                <CyberIcon name="warning" size={15} />
                <span>{err}</span>
              </div>
            )}

            {dailyBarData.length === 0 ? (
              <p className="empty-hint">
                No daily CXP activity recorded in this window.
              </p>
            ) : (
              (() => {
                let maxMag = 10
                for (const d of dailyBarData) {
                  for (const u of d.perUser) {
                    if (dailySplitMode === 'net') {
                      maxMag = Math.max(maxMag, Math.abs(u.net))
                    } else {
                      maxMag = Math.max(maxMag, u.gained, u.lost)
                    }
                  }
                }
                return (
                  <div className="daily-bars-list">
                    {dailyBarData
                      .slice()
                      .reverse()
                      .slice(0, 28)
                      .map((row) => (
                        <div key={row.date} className="daily-bar-row">
                          <span className="daily-date-col">
                            {row.date.slice(5)}
                          </span>
                          <div className="daily-user-bars-stack">
                            {row.perUser.map((u) => {
                              if (dailySplitMode === 'net') {
                                const pct = Math.min(
                                  100,
                                  (Math.abs(u.net) / maxMag) * 100,
                                )
                                return (
                                  <div key={u.userId} className="daily-bar-track">
                                    <div
                                      className={`daily-bar-fill ${
                                        u.net >= 0 ? 'pos' : 'neg'
                                      }`}
                                      style={{
                                        width: `${Math.max(2, pct)}%`,
                                        background:
                                          (payload?.series.length ?? 1) > 1
                                            ? u.color
                                            : undefined,
                                      }}
                                    />
                                    <span className="daily-bar-val">
                                      {(payload?.series.length ?? 1) > 1
                                        ? `${u.name.slice(0, 8)}: `
                                        : ''}
                                      {formatCompactCxp(u.net, true)}
                                    </span>
                                  </div>
                                )
                              }
                              const gainPct = Math.min(
                                100,
                                (u.gained / maxMag) * 100,
                              )
                              const lossPct = Math.min(
                                100,
                                (u.lost / maxMag) * 100,
                              )
                              return (
                                <div
                                  key={u.userId}
                                  className="daily-diverging-pair"
                                >
                                  <span className="div-loss-num">
                                    {u.lost > 0
                                      ? `-${formatCompactCxp(u.lost)}`
                                      : ''}
                                  </span>
                                  <div className="div-half div-left">
                                    {u.lost > 0 && (
                                      <div
                                        className="div-bar-loss"
                                        style={{
                                          width: `${Math.max(3, lossPct)}%`,
                                        }}
                                      />
                                    )}
                                  </div>
                                  <div className="div-half div-right">
                                    {u.gained > 0 && (
                                      <div
                                        className="div-bar-gain"
                                        style={{
                                          width: `${Math.max(3, gainPct)}%`,
                                          background:
                                            (payload?.series.length ?? 1) > 1
                                              ? u.color
                                              : undefined,
                                        }}
                                      />
                                    )}
                                  </div>
                                  <span className="div-gain-num">
                                    {u.gained > 0
                                      ? `+${formatCompactCxp(u.gained)}`
                                      : ''}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                )
              })()
            )}
          </div>
        </section>
      )}

      {/* ================= PAGE 4: ECONOMY SOURCES BREAKDOWN 2-COL BENTO ================= */}
      {chartMode === 'sources' && (
        <div className="bento-fill bento-grid-asymmetric is-chart-split">
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <header className="bento-card-header">
              <div className="row-between">
                <span className="tiny-hint">
                  Window: {payload?.window_label ?? timeframe}
                </span>
                {renderQuickTimeframeStrip()}
              </div>
            </header>

            <div className="bento-scroll-body">
              {err && (
                <div className="error-note icon-inline-row">
                  <CyberIcon name="warning" size={15} />
                  <span>{err}</span>
                </div>
              )}

              {payload && (
                <div className="sources-breakdown-list">
                  {ALL_CATEGORY_KEYS.filter((ck) => enabledCats.has(ck)).map(
                    (ck) => {
                      const meta = CATEGORY_META[ck]
                      const hasAny = payload.series.some((s) => {
                        const b = s.categories[ck]
                        return b && (b.gained > 0 || b.lost > 0 || b.net !== 0)
                      })
                      if (!hasAny) return null

                      let maxCatMag = 10
                      for (const s of payload.series) {
                        const b = s.categories[ck]
                        if (b) {
                          maxCatMag = Math.max(
                            maxCatMag,
                            b.gained,
                            b.lost,
                            Math.abs(b.net),
                          )
                        }
                      }

                      return (
                        <div key={ck} className="source-cat-card">
                          <div className="source-cat-header">
                            <strong className="icon-inline-row">
                              <CyberIcon name={meta.iconName} size={16} />
                              <span>{meta.label}</span>
                            </strong>
                          </div>
                          <div className="source-users-stack">
                            {payload.series.map((s, idx) => {
                              const b = s.categories[ck] ?? {
                                net: 0,
                                gained: 0,
                                lost: 0,
                                count: 0,
                              }
                              const color =
                                SERIES_PALETTE[idx % SERIES_PALETTE.length]
                              const gainW = Math.min(
                                100,
                                (b.gained / maxCatMag) * 100,
                              )
                              const lossW = Math.min(
                                100,
                                (b.lost / maxCatMag) * 100,
                              )
                              return (
                                <div
                                  key={s.user.user_id}
                                  className="source-user-row"
                                >
                                  <div className="row-between">
                                    <span
                                      className="source-u-name"
                                      style={{ color }}
                                    >
                                      ● {s.user.display_name}{' '}
                                      <span className="muted-tag">
                                        ({b.count}×)
                                      </span>
                                    </span>
                                    <span
                                      className={`source-net-num ${
                                        b.net > 0
                                          ? 'pos-txt'
                                          : b.net < 0
                                            ? 'neg-txt'
                                            : ''
                                      }`}
                                    >
                                      {formatCompactCxp(b.net, true)} CXP
                                    </span>
                                  </div>
                                  <div className="source-dual-bars">
                                    {b.gained > 0 && (
                                      <div className="src-bar-line">
                                        <span className="src-tag pos-txt">
                                          +Earned
                                        </span>
                                        <div className="src-track">
                                          <div
                                            className="src-fill-gain"
                                            style={{
                                              width: `${Math.max(3, gainW)}%`,
                                            }}
                                          />
                                        </div>
                                        <span className="src-amt">
                                          +{b.gained.toLocaleString()}
                                        </span>
                                      </div>
                                    )}
                                    {b.lost > 0 && (
                                      <div className="src-bar-line">
                                        <span className="src-tag neg-txt">
                                          -Spent
                                        </span>
                                        <div className="src-track">
                                          <div
                                            className="src-fill-loss"
                                            style={{
                                              width: `${Math.max(3, lossW)}%`,
                                            }}
                                          />
                                        </div>
                                        <span className="src-amt">
                                          -{b.lost.toLocaleString()}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    },
                  )}
                </div>
              )}
            </div>
          </section>

          {renderDesktopSummaryPane()}
        </div>
      )}

      {/* ================= MODAL 1: COMPARE CITIZENS PICKER ================= */}
      <CyberDialog
        open={showPicker}
        onClose={() => setShowPicker(false)}
        title={`Compare Citizens (${comparedUserIds.length}/6)`}
      >
        <div className="stack-list">
          <div className="filter-scroll-row">
            <button
              type="button"
              className={`mini-filter-btn btn-with-icon ${
                comparedUserIds.length === 1 && comparedUserIds[0] === myUserId
                  ? 'active'
                  : ''
              }`}
              onClick={() => {
                triggerHaptic('select')
                onChangeComparedUserIds([myUserId])
              }}
            >
              <CyberIcon name="user" size={14} />
              <span>Just Me</span>
            </button>
            <button
              type="button"
              className="mini-filter-btn btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                void loadHistory({ preset: 'me_top3' })
              }}
            >
              <CyberIcon name="rank-1" size={14} />
              <span>Me vs Top 3</span>
            </button>
            <button
              type="button"
              className="mini-filter-btn btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                void loadHistory({ preset: 'rivals' })
              }}
            >
              <CyberIcon name="crossed-swords" size={14} />
              <span>Nearest Rivals</span>
            </button>
            <button
              type="button"
              className="mini-filter-btn btn-with-icon"
              onClick={() => {
                triggerHaptic('select')
                void loadHistory({ preset: 'top5' })
              }}
            >
              <CyberIcon name="trophy" size={14} />
              <span>Top 5</span>
            </button>
          </div>

          <label htmlFor={searchInputId} className="control-group-label">
            Search citizens to plot (up to 6):
          </label>
          <input
            id={searchInputId}
            type="search"
            className="text-search-input"
            value={pickerQuery}
            onChange={(e) => setPickerQuery(e.target.value)}
            placeholder="Type a name or @username..."
          />
          <div className="user-picker-grid">
            {filteredDirectory.map((m) => {
              const active = comparedUserIds.includes(m.user_id)
              return (
                <button
                  key={m.user_id}
                  type="button"
                  aria-pressed={active}
                  className={`picker-member-btn ${active ? 'is-picked' : ''}`}
                  onClick={() => handleToggleUser(m.user_id)}
                >
                  <span className="picker-m-name">
                    {active ? '✓ ' : '+ '}
                    {m.display_name}
                  </span>
                  <span className="picker-m-cxp">
                    {formatCompactCxp(m.total_cxp)}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </CyberDialog>

      {/* ================= MODAL 2: ADVANCED CHART SCALES, DATES & SOURCES ================= */}
      <CyberDialog
        open={chartOptionsOpen}
        onClose={() => setChartOptionsOpen(false)}
        title="Chart Scales, Windows & Source Filters"
      >
        <div className="stack-list">
          {(chartMode === 'balance' || chartMode === 'race') && (
            <div className="control-group-block">
              <span className="control-group-label">Curve &amp; Scale</span>
              <div className="display-toggles-strip">
                <button
                  type="button"
                  aria-pressed={useLogScale}
                  className={`micro-toggle-chip ${useLogScale ? 'on' : ''}`}
                  onClick={() => {
                    triggerHaptic('light')
                    setUseLogScale((v) => !v)
                  }}
                >
                  Scale: {useLogScale ? 'Log₁₀' : 'Linear'}
                </button>
                <button
                  type="button"
                  aria-pressed={stepCurve}
                  className={`micro-toggle-chip ${stepCurve ? 'on' : ''}`}
                  onClick={() => {
                    triggerHaptic('light')
                    setStepCurve((v) => !v)
                  }}
                >
                  Curve: {stepCurve ? 'Step' : 'Smooth'}
                </button>
                <button
                  type="button"
                  aria-pressed={showAreaFill}
                  className={`micro-toggle-chip ${showAreaFill ? 'on' : ''}`}
                  onClick={() => {
                    triggerHaptic('light')
                    setShowAreaFill((v) => !v)
                  }}
                >
                  Area Fill: {showAreaFill ? 'On' : 'Off'}
                </button>
                {chartMode === 'balance' && balanceMetric === 'balance' && (
                  <button
                    type="button"
                    aria-pressed={showPeakPins}
                    className={`micro-toggle-chip ${showPeakPins ? 'on' : ''}`}
                    onClick={() => {
                      triggerHaptic('light')
                      setShowPeakPins((v) => !v)
                    }}
                  >
                    Peak Pins: {showPeakPins ? 'On' : 'Off'}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="control-group-block">
            <span className="control-group-label">
              Timeframe Windows ({payload?.window_label ?? timeframe})
            </span>
            <div className="filter-scroll-row">
              {[...primaryTimeframeOptions, ...extendedTimeframeOptions].map(
                ([tfKey, tfLabel]) => (
                  <button
                    key={tfKey}
                    type="button"
                    className={`mini-filter-btn ${
                      timeframe === tfKey ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setTimeframe(tfKey)
                    }}
                  >
                    {tfLabel}
                  </button>
                ),
              )}
            </div>

            {timeframe === 'custom' && (
              <div className="custom-date-row">
                <div className="date-input-field">
                  <label htmlFor={startDateId}>Start Date</label>
                  <input
                    id={startDateId}
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                  />
                </div>
                <div className="date-input-field">
                  <label htmlFor={endDateId}>End Date</label>
                  <input
                    id={endDateId}
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="control-group-block">
            <div className="row-between">
              <span className="control-group-label">
                Filter CXP Sources (for Net Race, Daily Bars &amp; Sources):
              </span>
              {!allCatsEnabled && (
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => setEnabledCats(new Set(ALL_CATEGORY_KEYS))}
                >
                  Reset All
                </button>
              )}
            </div>
            <div className="filter-scroll-row">
              {ALL_CATEGORY_KEYS.map((ck) => {
                const meta = CATEGORY_META[ck]
                const on = enabledCats.has(ck)
                return (
                  <button
                    key={ck}
                    type="button"
                    aria-pressed={on}
                    className={`mini-filter-btn btn-with-icon ${on ? 'active' : ''}`}
                    onClick={() => toggleCategory(ck)}
                    onDoubleClick={() => soloCategory(ck)}
                  >
                    <CyberIcon name={meta.iconName} size={14} />
                    <span>{meta.short}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </CyberDialog>

      {/* ================= MODAL 3: MOBILE PERIOD COMPARISON SUMMARY ================= */}
      <CyberDialog
        open={mobileSummaryOpen}
        onClose={() => setMobileSummaryOpen(false)}
        title={`Period Comparison (${payload?.window_label ?? timeframe})`}
      >
        {renderComparisonSummaryGrid(false)}
      </CyberDialog>
    </div>
  )
}
