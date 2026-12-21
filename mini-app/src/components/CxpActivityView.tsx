import { useCallback, useEffect, useState } from 'react'
import { cxpApi } from '../api'
import { triggerHaptic } from '../telegram'
import type { CxpActivityItem, CxpCategoryKey } from '../types'
import { CATEGORY_META, formatCompactCxp } from './CxpGraphsView'
import { CyberDialog } from './CyberDialog'
import { CyberIcon } from './CyberIcon'

interface CxpActivityViewProps {
  onLiveCxpChange?: (newCxp: number) => void
}

const FILTER_CATEGORIES: Array<'all' | CxpCategoryKey> = [
  'all',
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
]

function formatRelativeTime(iso: string): string {
  if (!iso) return ''
  try {
    const dt = new Date(iso)
    const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000))
    if (diffSec < 60) return `${diffSec}s ago`
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
    if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

export function CxpActivityView({ onLiveCxpChange }: CxpActivityViewProps) {
  const [items, setItems] = useState<CxpActivityItem[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [balance, setBalance] = useState<number | null>(null)
  const [category, setCategory] = useState<'all' | CxpCategoryKey>('all')
  const [filterModalOpen, setFilterModalOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const PAGE_SIZE = 50

  const fetchActivity = useCallback(
    async (opts?: { offset?: number; append?: boolean; isRefresh?: boolean }) => {
      const offset = opts?.offset ?? 0
      const append = Boolean(opts?.append)
      if (append) setLoadingMore(true)
      else if (opts?.isRefresh) setRefreshing(true)
      else setLoading(true)
      setErr(null)
      try {
        const res = await cxpApi.activity({
          category,
          limit: PAGE_SIZE,
          offset,
        })
        setBalance(res.cxp)
        setTotalCount(res.total_count)
        onLiveCxpChange?.(res.cxp)
        if (append) {
          setItems((prev) => {
            const seen = new Set(prev.map((x) => x.id))
            const next = [...prev]
            for (const it of res.items) {
              if (!seen.has(it.id)) {
                seen.add(it.id)
                next.push(it)
              }
            }
            return next
          })
        } else {
          setItems(res.items)
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Could not load CXP activity.')
      } finally {
        setLoading(false)
        setRefreshing(false)
        setLoadingMore(false)
      }
    },
    [category, onLiveCxpChange],
  )

  useEffect(() => {
    void fetchActivity({ offset: 0, append: false })
  }, [fetchActivity])

  const hasMore = items.length < totalCount

  return (
    <div className="bento-stage bento-fill cyber-view-enter">
      <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
        <header className="bento-card-header">
          <div className="row-between">
            <div>
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="history" size={20} />
                <span>CXP Activity Log</span>
              </h2>
              <div className="tiny-hint" style={{ marginTop: '0.16rem' }}>
                {totalCount.toLocaleString()} ledger{' '}
                {totalCount === 1 ? 'event' : 'events'}
                {balance !== null
                  ? ` • Balance: ${balance.toLocaleString()} CXP`
                  : ''}
              </div>
            </div>

            <div className="cxp-lb-btn-pair">
              <button
                type="button"
                className={`bento-modal-trigger ${
                  category !== 'all' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setFilterModalOpen(true)
                }}
              >
                <CyberIcon
                  name={
                    category !== 'all'
                      ? CATEGORY_META[category]?.iconName ?? 'history'
                      : 'diamond'
                  }
                  size={13}
                />
                <span>
                  {category === 'all'
                    ? 'Source'
                    : CATEGORY_META[category]?.short ?? category}
                </span>
              </button>

              {category !== 'all' && (
                <button
                  type="button"
                  className="btn-secondary btn-xs"
                  onClick={() => {
                    triggerHaptic('select')
                    setCategory('all')
                  }}
                >
                  Reset
                </button>
              )}

              <button
                type="button"
                className="btn-secondary btn-xs btn-with-icon"
                disabled={refreshing || loading}
                onClick={() => {
                  triggerHaptic('select')
                  void fetchActivity({
                    offset: 0,
                    append: false,
                    isRefresh: true,
                  })
                }}
              >
                <CyberIcon name="refresh" size={13} />
                <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>
          </div>
        </header>

        <div className="bento-scroll-body">
          {err && (
            <div className="error-note icon-inline-row">
              <CyberIcon name="warning" size={15} />
              <span>{err}</span>
            </div>
          )}

          {loading && items.length === 0 ? (
            <p className="muted-copy">Loading live CXP activity...</p>
          ) : items.length === 0 ? (
            <p className="empty-hint">
              No CXP events found for this filter yet. Chat, react, or play
              games to see your live ledger stream here!
            </p>
          ) : (
            <div className="stack-list">
              <div className="cxp-activity-list">
                {items.map((item) => {
                  const meta = CATEGORY_META[item.category] ?? CATEGORY_META.other
                  const isPos = item.delta_cxp > 0
                  const isNeg = item.delta_cxp < 0
                  return (
                    <article
                      key={item.id}
                      className={`cxp-activity-row ${
                        isPos ? 'is-gain' : isNeg ? 'is-loss' : ''
                      }`}
                    >
                      <span
                        className="cxp-activity-icon"
                        style={{ borderColor: `${meta.color}55` }}
                        aria-hidden="true"
                      >
                        <CyberIcon name={meta.iconName} size={18} />
                      </span>
                      <div className="cxp-activity-body">
                        <strong className="cxp-activity-summary">
                          {item.summary}
                        </strong>
                        <span className="tiny-hint">
                          {meta.short} &bull;{' '}
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>
                      <div className="cxp-activity-amount">
                        <strong
                          className={isPos ? 'pos-txt' : isNeg ? 'neg-txt' : ''}
                        >
                          {isPos ? '+' : ''}
                          {item.delta_cxp.toLocaleString()} CXP
                        </strong>
                        <span className="tiny-hint">
                          Bal {formatCompactCxp(item.balance_after)}
                        </span>
                      </div>
                    </article>
                  )
                })}
              </div>

              {hasMore && (
                <button
                  type="button"
                  className="btn-secondary btn-wide"
                  disabled={loadingMore}
                  onClick={() =>
                    void fetchActivity({ offset: items.length, append: true })
                  }
                >
                  {loadingMore ? 'Loading more...' : 'Load Older Activity'}
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ================= MODAL: FILTER BY CXP SOURCE ================= */}
      <CyberDialog
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        title="Filter Activity by Source"
      >
        <div className="filter-scroll-row">
          {FILTER_CATEGORIES.map((ck) => {
            const active = category === ck
            const meta = ck === 'all' ? null : CATEGORY_META[ck]
            return (
              <button
                key={ck}
                type="button"
                className={`mini-filter-btn btn-with-icon ${active ? 'active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setCategory(ck)
                  setFilterModalOpen(false)
                }}
              >
                {meta && <CyberIcon name={meta.iconName} size={13} />}
                <span>{ck === 'all' ? 'All Sources' : meta?.label ?? ck}</span>
              </button>
            )
          })}
        </div>
      </CyberDialog>
    </div>
  )
}
