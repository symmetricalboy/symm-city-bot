import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { memoryApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  MemoryCitizenFilterItem,
  MemoryDocumentItem,
  MemoryExplorePayload,
} from '../types'
import { CyberIcon, type CyberIconName } from './CyberIcon'

export interface MemoryUserFilterPreset {
  userId: number
  displayName: string
  initialQuery?: string
}

interface MemoryLibraryViewProps {
  initialUserFilter?: MemoryUserFilterPreset | null
  onConsumeInitialUserFilter?: () => void
  onOpenProfile: (userId: number) => void
}

const QUICK_TOPIC_IDEAS = [
  'Symmetris',
  'Wristy',
  'ATProto',
  'Bluesky',
  'Smartwatches',
  'Guitar',
  'Philosophy',
  'Jackpot',
]

function resolveShelfIcon(raw?: string): CyberIconName {
  switch (raw) {
    case 'memories':
      return 'memories'
    case 'sparkle':
      return 'sparkle'
    case 'bot':
      return 'bot'
    case 'profile':
      return 'profile'
    case 'star':
      return 'star'
    case 'flame':
      return 'flame'
    case 'clock':
      return 'clock'
    case 'chat':
      return 'chat'
    default:
      return 'memories'
  }
}

function formatMemoryDate(iso?: string | null): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}

export function MemoryLibraryView({
  initialUserFilter = null,
  onConsumeInitialUserFilter,
  onOpenProfile,
}: MemoryLibraryViewProps) {
  const citizenSearchId = useId()
  const [data, setData] = useState<MemoryExplorePayload | null>(null)
  const [items, setItems] = useState<MemoryDocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Search & Filter controls
  const [searchInput, setSearchInput] = useState(
    () => initialUserFilter?.initialQuery ?? '',
  )
  const [debouncedQuery, setDebouncedQuery] = useState(
    () => initialUserFilter?.initialQuery ?? '',
  )
  const [activeShelf, setActiveShelf] = useState<string>('all')
  const [activeScope, setActiveScope] = useState<'ALL' | 'COMMUNITY' | 'USER'>(
    'ALL',
  )
  const [sortBy, setSortBy] = useState<
    'featured' | 'recent' | 'alpha' | 'random'
  >('featured')
  const [shuffleNonce, setShuffleNonce] = useState(0)
  const [selectedSubject, setSelectedSubject] = useState<{
    name: string
    userId: number | null
  } | null>(() =>
    initialUserFilter
      ? {
          name: initialUserFilter.displayName,
          userId: initialUserFilter.userId,
        }
      : null,
  )

  // Searchable Citizen Filter Drawer
  const [showCitizenPicker, setShowCitizenPicker] = useState(false)
  const [citizenQuery, setCitizenQuery] = useState('')

  // Selected memory reader (split-pane on desktop >= 1180px OR modal dialog on smaller viewports)
  const [selectedDoc, setSelectedDoc] = useState<MemoryDocumentItem | null>(
    null,
  )
  const [relatedDocs, setRelatedDocs] = useState<MemoryDocumentItem[]>([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [mobileModalOpen, setMobileModalOpen] = useState(false)
  const readerDialogRef = useRef<HTMLDialogElement | null>(null)

  const PAGE_SIZE = 36

  // Apply incoming Citizen Profile -> Memory Library deep-link preset
  useEffect(() => {
    if (!initialUserFilter) return
    setSelectedSubject({
      name: initialUserFilter.displayName,
      userId: initialUserFilter.userId,
    })
    setActiveShelf('all')
    setActiveScope('ALL')
    const nextQ = initialUserFilter.initialQuery ?? ''
    setSearchInput(nextQ)
    setDebouncedQuery(nextQ)
    onConsumeInitialUserFilter?.()
  }, [initialUserFilter, onConsumeInitialUserFilter])

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim())
    }, 220)
    return () => window.clearTimeout(t)
  }, [searchInput])

  const fetchMemories = useCallback(
    async (offset = 0, append = false) => {
      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }
      setErr(null)
      try {
        const res = await memoryApi.explore({
          q: debouncedQuery,
          shelf: activeShelf,
          scope: activeScope,
          subjectUserId: selectedSubject?.userId ?? undefined,
          subjectName:
            selectedSubject && selectedSubject.userId === null
              ? selectedSubject.name
              : undefined,
          sort: sortBy,
          limit: PAGE_SIZE,
          offset,
        })
        setData(res)
        if (append) {
          setItems((prev) => {
            const seen = new Set(prev.map((p) => p.id))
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
          if (
            res.items.length > 0 &&
            window.matchMedia('(min-width: 1180px)').matches &&
            document.documentElement.getAttribute('data-tg-desktop') !== 'true'
          ) {
            setSelectedDoc((cur) => {
              if (cur && res.items.some((x) => x.id === cur.id)) return cur
              return res.items[0]
            })
          }
        }
      } catch (e) {
        setErr(
          e instanceof Error
            ? e.message
            : 'Could not load AI Memory Library.',
        )
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [
      debouncedQuery,
      activeShelf,
      activeScope,
      selectedSubject,
      sortBy,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      shuffleNonce,
    ],
  )

  useEffect(() => {
    void fetchMemories(0, false)
  }, [fetchMemories])

  // Load connected memories whenever selectedDoc changes
  useEffect(() => {
    if (!selectedDoc) {
      setRelatedDocs([])
      return
    }
    let cancelled = false
    setLoadingDetail(true)
    void memoryApi
      .item(selectedDoc.id)
      .then((res) => {
        if (cancelled) return
        setSelectedDoc(res.item)
        setRelatedDocs(res.related)
      })
      .catch(() => {
        if (!cancelled) setRelatedDocs([])
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDoc?.id])

  // Sync mobile native <dialog>
  useEffect(() => {
    const dlg = readerDialogRef.current
    if (!dlg) return
    if (mobileModalOpen && selectedDoc) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [mobileModalOpen, selectedDoc])

  const openMemoryCard = (doc: MemoryDocumentItem) => {
    triggerHaptic('light')
    setSelectedDoc(doc)
    const isDesktopSplit =
      window.matchMedia('(min-width: 1180px)').matches &&
      document.documentElement.getAttribute('data-tg-desktop') !== 'true'
    if (!isDesktopSplit) {
      setMobileModalOpen(true)
    }
  }

  const handleSurpriseMe = () => {
    triggerHaptic('medium')
    setActiveShelf('all')
    setSelectedSubject(null)
    setSearchInput('')
    setDebouncedQuery('')
    setSortBy('random')
    setShuffleNonce((n) => n + 1)
  }

  const clearAllFilters = () => {
    triggerHaptic('select')
    setSearchInput('')
    setDebouncedQuery('')
    setActiveShelf('all')
    setActiveScope('ALL')
    setSelectedSubject(null)
    setSortBy('featured')
  }

  const citizensDirectory: MemoryCitizenFilterItem[] = useMemo(() => {
    if (data?.citizens && data.citizens.length > 0) return data.citizens
    return (data?.subjects ?? [])
      .filter((s) => s.subject_user_id !== null && s.subject_user_id > 0)
      .map((s) => ({
        user_id: s.subject_user_id!,
        display_name: s.subject_name,
        username: null,
        memory_count: s.count,
      }))
  }, [data?.citizens, data?.subjects])

  const filteredCitizens = useMemo(() => {
    const q = citizenQuery.trim().toLowerCase()
    if (!q) return citizensDirectory
    return citizensDirectory.filter(
      (c) =>
        c.display_name.toLowerCase().includes(q) ||
        (c.username && c.username.toLowerCase().includes(q)),
    )
  }, [citizensDirectory, citizenQuery])

  const activeShelfObj = useMemo(
    () =>
      data?.shelves.find((s) => s.key === activeShelf) ??
      data?.shelves[0] ??
      null,
    [data?.shelves, activeShelf],
  )

  const hasActiveFilter =
    Boolean(debouncedQuery) ||
    activeShelf !== 'all' ||
    activeScope !== 'ALL' ||
    selectedSubject !== null

  const renderReaderBody = (doc: MemoryDocumentItem, isModal: boolean) => (
    <div className="memory-reader-content">
      <div className="memory-reader-top-badges">
        <span className="pill-badge icon-inline-row">
          <CyberIcon name={resolveShelfIcon(doc.shelf_icon)} size={13} />
          <span>{doc.shelf_label}</span>
        </span>
        <span className="memory-scope-tag">
          {doc.scope === 'COMMUNITY' ? 'COMMUNITY LORE' : doc.category_label}
        </span>
        {isModal && (
          <button
            type="button"
            className="modal-close-btn"
            aria-label="Close memory reader"
            onClick={() => setMobileModalOpen(false)}
          >
            ✕
          </button>
        )}
      </div>

      <h2 className="memory-reader-title">{doc.title}</h2>

      <div className="memory-reader-subject-bar">
        <div className="icon-inline-row">
          <CyberIcon
            name={doc.scope === 'COMMUNITY' ? 'city-crest' : 'profile'}
            size={16}
          />
          <span>Subject:</span>
          <button
            type="button"
            className="inline-profile-link"
            onClick={() => {
              triggerHaptic('select')
              setSelectedSubject({
                name: doc.subject_name,
                userId: doc.subject_user_id,
              })
              if (isModal) setMobileModalOpen(false)
            }}
          >
            {doc.subject_name}
          </button>
        </div>

        {doc.subject_user_id && (
          <button
            type="button"
            className="ghost-btn tiny-btn btn-with-icon"
            onClick={() => {
              if (isModal) setMobileModalOpen(false)
              onOpenProfile(doc.subject_user_id!)
            }}
          >
            <CyberIcon name="user" size={13} />
            <span>Citizen Profile</span>
          </button>
        )}
      </div>

      {doc.summary && (
        <div className="memory-reader-summary-callout">
          <strong>Summary:</strong> {doc.summary}
        </div>
      )}

      <div className="memory-reader-prose">
        <p>{doc.content || doc.summary}</p>
      </div>

      <div className="memory-reader-meta-foot">
        <span>Signal Rating: {doc.importance_score.toFixed(1)} / 10</span>
        {doc.updated_at && (
          <span>Indexed {formatMemoryDate(doc.updated_at)}</span>
        )}
      </div>

      {doc.keywords.length > 0 && (
        <div className="memory-keywords-block">
          <span className="tiny muted">Tags (tap to search):</span>
          <div className="quiz-pill-wrap">
            {doc.keywords.map((kw) => (
              <button
                key={kw}
                type="button"
                className="memory-kw-chip"
                onClick={() => {
                  triggerHaptic('select')
                  setSearchInput(kw)
                  setDebouncedQuery(kw)
                  if (isModal) setMobileModalOpen(false)
                }}
              >
                #{kw}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="memory-related-block">
        <div className="icon-heading">
          <CyberIcon name="sparkle" size={15} />
          <strong>Connected Memories</strong>
        </div>
        {loadingDetail ? (
          <p className="tiny muted">Finding connected memories...</p>
        ) : relatedDocs.length === 0 ? (
          <p className="tiny muted">No additional linked entries.</p>
        ) : (
          <div className="memory-related-list">
            {relatedDocs.map((rel) => (
              <button
                key={rel.id}
                type="button"
                className="memory-related-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setSelectedDoc(rel)
                }}
              >
                <div className="memory-related-head">
                  <span className="icon-inline-row">
                    <CyberIcon
                      name={resolveShelfIcon(rel.shelf_icon)}
                      size={13}
                    />
                    <strong>{rel.title}</strong>
                  </span>
                  <span className="tiny muted">{rel.subject_name}</span>
                </div>
                <span className="memory-related-sum">{rel.summary}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="memory-library-shell cyber-view-enter">
      {/* Clean Search & Citizen Filter Card */}
      <section className="panel-card cyber-bracket-card memory-search-bar-card">
        <div className="row-between">
          <h2 className="section-heading icon-inline-row">
            <CyberIcon name="memories" size={22} />
            <span>
              AI Memory Library
              {data ? ` (${data.stats.total_memories.toLocaleString()})` : ''}
            </span>
          </h2>
          <div className="cxp-lb-btn-pair">
            <button
              type="button"
              className={`btn-secondary btn-xs btn-with-icon ${
                selectedSubject?.userId ? 'active' : ''
              }`}
              aria-expanded={showCitizenPicker}
              onClick={() => {
                triggerHaptic('select')
                setShowCitizenPicker((v) => !v)
              }}
            >
              <CyberIcon name={showCitizenPicker ? 'close' : 'user'} size={13} />
              <span>
                {showCitizenPicker
                  ? 'Close'
                  : selectedSubject
                    ? selectedSubject.name
                    : 'Filter by Citizen'}
              </span>
            </button>
            <button
              type="button"
              className="btn-secondary btn-xs btn-with-icon"
              onClick={handleSurpriseMe}
            >
              <CyberIcon name="shuffle" size={13} />
              <span>Random</span>
            </button>
          </div>
        </div>

        <div className="memory-search-input-wrap">
          <CyberIcon
            name="search"
            size={17}
            className="memory-search-lead-icon"
          />
          <input
            type="search"
            className="cyber-input memory-search-input"
            placeholder="Search lore, projects, inside jokes, guitars, ATProto..."
            aria-label="Search the AI chatbot memory library"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {searchInput && (
            <button
              type="button"
              className="memory-search-clear-btn"
              aria-label="Clear search query"
              onClick={() => {
                setSearchInput('')
                setDebouncedQuery('')
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Searchable Citizen Filter Drawer */}
        {showCitizenPicker && (
          <div className="target-picker-panel">
            <label htmlFor={citizenSearchId} className="control-group-label">
              Filter memories associated with a citizen:
            </label>
            <input
              id={citizenSearchId}
              type="search"
              className="text-search-input"
              placeholder="Search citizen name or @username..."
              value={citizenQuery}
              onChange={(e) => setCitizenQuery(e.target.value)}
            />
            <div className="target-member-scroll">
              <button
                type="button"
                className={`target-member-row ${
                  selectedSubject === null ? 'is-selected' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setSelectedSubject(null)
                  setShowCitizenPicker(false)
                }}
              >
                <strong>All Citizens &amp; Community Lore</strong>
                <span className="muted-tag">
                  {data?.stats.total_memories ?? ''}
                </span>
              </button>
              {filteredCitizens.slice(0, 50).map((cit) => {
                const isSel = selectedSubject?.userId === cit.user_id
                return (
                  <button
                    key={cit.user_id}
                    type="button"
                    className={`target-member-row ${isSel ? 'is-selected' : ''}`}
                    onClick={() => {
                      triggerHaptic('select')
                      setSelectedSubject({
                        name: cit.display_name,
                        userId: cit.user_id,
                      })
                      setShowCitizenPicker(false)
                    }}
                  >
                    <div>
                      <strong>{cit.display_name}</strong>
                      {cit.username ? (
                        <span className="muted-tag"> @{cit.username}</span>
                      ) : null}
                    </div>
                    <span className="target-cxp-tag">
                      {cit.memory_count}{' '}
                      {cit.memory_count === 1 ? 'memory' : 'memories'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Active Citizen Filter Callout with Direct Link to Profile */}
        {selectedSubject && (
          <div className="compare-ready-banner">
            <span className="icon-inline-row">
              <CyberIcon
                name={selectedSubject.userId ? 'profile' : 'city-crest'}
                size={16}
              />
              <span>
                Filtered to: <strong>{selectedSubject.name}</strong>
              </span>
            </span>
            <div className="cxp-lb-btn-pair">
              {selectedSubject.userId && (
                <button
                  type="button"
                  className="btn-secondary btn-xs btn-with-icon"
                  onClick={() => onOpenProfile(selectedSubject.userId!)}
                >
                  <CyberIcon name="user" size={12} />
                  <span>Citizen Dossier</span>
                </button>
              )}
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => {
                  triggerHaptic('select')
                  setSelectedSubject(null)
                }}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Active Search / Shelf Reset Bar */}
        {hasActiveFilter && !selectedSubject && (
          <div className="memory-active-filters-bar">
            <div className="quiz-pill-wrap">
              {debouncedQuery && (
                <span className="quiz-ans-pill">
                  Search: &ldquo;{debouncedQuery}&rdquo;
                </span>
              )}
              {activeShelf !== 'all' && activeShelfObj && (
                <span className="quiz-ans-pill">
                  Shelf: {activeShelfObj.label}
                </span>
              )}
              {activeScope !== 'ALL' && (
                <span className="quiz-ans-pill">Scope: {activeScope}</span>
              )}
            </div>
            <button
              type="button"
              className="ghost-btn tiny-btn"
              onClick={clearAllFilters}
            >
              Reset
            </button>
          </div>
        )}

        {/* Progressive Disclosure: Sort, Scope & Quick Topic Ideas */}
        <details className="cyber-disclosure">
          <summary className="cyber-disclosure-summary">
            <span>Sort Order &amp; Topic Suggestions</span>
          </summary>
          <div className="cyber-disclosure-body">
            <div className="control-group-block">
              <span className="control-group-label">Sort Memories By</span>
              <div className="filter-scroll-row">
                {(
                  [
                    ['featured', 'Featured'],
                    ['recent', 'Most Recent'],
                    ['alpha', 'Title A–Z'],
                    ['random', 'Random Shuffle'],
                  ] as const
                ).map(([sKey, sLbl]) => (
                  <button
                    key={sKey}
                    type="button"
                    className={`mini-filter-btn ${sortBy === sKey ? 'active' : ''}`}
                    onClick={() => {
                      triggerHaptic('select')
                      setSortBy(sKey)
                      if (sKey === 'random') setShuffleNonce((n) => n + 1)
                    }}
                  >
                    {sLbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group-block">
              <span className="control-group-label">Memory Scope</span>
              <div className="filter-scroll-row">
                {(
                  [
                    ['ALL', 'All Memories'],
                    ['COMMUNITY', 'Community Lore Only'],
                    ['USER', 'Citizen Memories Only'],
                  ] as const
                ).map(([scKey, scLbl]) => (
                  <button
                    key={scKey}
                    type="button"
                    className={`mini-filter-btn ${
                      activeScope === scKey ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setActiveScope(scKey)
                    }}
                  >
                    {scLbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="control-group-block">
              <span className="control-group-label">Topic Suggestions</span>
              <div className="memory-quick-topics-row">
                {QUICK_TOPIC_IDEAS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      triggerHaptic('select')
                      setSearchInput(topic)
                      setDebouncedQuery(topic)
                    }}
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </details>
      </section>

      {err && (
        <div className="quiz-toast-banner quiz-toast-err">
          <CyberIcon name="error" size={16} />
          <span>{err}</span>
        </div>
      )}

      {/* ==================== MEMORY ARCHIVE WORKSPACE ==================== */}
      <div className="memory-explorer-workspace">
        {/* Category Shelves: Horizontal pills on mobile, sticky left shelf sidebar on desktop */}
        <aside
          className="memory-facets-rail panel-card cyber-bracket-card"
          aria-label="Memory shelves"
        >
          <div className="memory-facet-section">
            <div className="memory-facet-heading">CATEGORIES</div>
            <div className="memory-shelves-list">
              {(data?.shelves ?? []).map((sh) => {
                const isActive = activeShelf === sh.key
                return (
                  <button
                    key={sh.key}
                    type="button"
                    className={`memory-shelf-btn ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      triggerHaptic('select')
                      setActiveShelf(sh.key)
                    }}
                  >
                    <span className="icon-inline-row">
                      <CyberIcon
                        name={resolveShelfIcon(sh.icon)}
                        size={16}
                      />
                      <span className="memory-shelf-lbl">{sh.label}</span>
                    </span>
                    <span className="memory-shelf-cnt">{sh.count}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </aside>

        {/* Main Memory Cards Feed */}
        <div className="memory-results-column">
          {activeShelfObj && (
            <div className="memory-results-header">
              <strong className="icon-inline-row">
                <CyberIcon
                  name={resolveShelfIcon(activeShelfObj.icon)}
                  size={17}
                />
                <span>{activeShelfObj.label}</span>
              </strong>
              <span className="tiny muted">
                {items.length} of {data?.total_matching ?? 0} entries
              </span>
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="panel empty-panel">
              <div className="spinner" />
              <p className="muted">Searching AI memory index...</p>
            </div>
          ) : items.length === 0 ? (
            <div className="panel empty-panel cyber-bracket-card">
              <CyberIcon name="memories" size={44} />
              <h3>No Matching Memories Found</h3>
              <p className="muted small">
                Try clearing a filter or searching a different keyword.
              </p>
              <button
                type="button"
                className="primary-btn"
                onClick={clearAllFilters}
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <>
              <div className="memory-cards-grid">
                {items.map((doc) => {
                  const isSelected = selectedDoc?.id === doc.id
                  return (
                    <article
                      key={doc.id}
                      className={`memory-doc-card cyber-bracket-card ${
                        isSelected ? 'is-selected' : ''
                      }`}
                    >
                      <div className="memory-doc-card-top">
                        <span className="memory-cat-badge icon-inline-row">
                          <CyberIcon
                            name={resolveShelfIcon(doc.shelf_icon)}
                            size={13}
                          />
                          <span>{doc.shelf_label}</span>
                        </span>
                        <span className="memory-subject-pill">
                          {doc.subject_name}
                        </span>
                      </div>

                      <h3 className="memory-doc-title">
                        <button
                          type="button"
                          className="memory-card-open-btn"
                          onClick={() => openMemoryCard(doc)}
                        >
                          {doc.title}
                        </button>
                      </h3>

                      <p className="memory-doc-summary">
                        {doc.summary || doc.content}
                      </p>

                      <div className="memory-doc-foot">
                        <span className="tiny muted">
                          {doc.updated_at ? formatMemoryDate(doc.updated_at) : ''}
                        </span>
                        <span className="memory-read-cue">Read →</span>
                      </div>
                    </article>
                  )
                })}
              </div>

              {data && items.length < data.total_matching && (
                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
                  disabled={loadingMore}
                  onClick={() => void fetchMemories(items.length, true)}
                >
                  <CyberIcon name="refresh" size={15} />
                  <span>
                    {loadingMore
                      ? 'Loading...'
                      : `Load More (${items.length} / ${data.total_matching})`}
                  </span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Desktop Split-Pane Memory Reader (visible >= 1180px) */}
        <aside
          className="memory-desktop-reader panel-card cyber-bracket-card"
          aria-label="Selected memory reader"
        >
          {selectedDoc ? (
            renderReaderBody(selectedDoc, false)
          ) : (
            <div className="empty-panel">
              <CyberIcon name="memories" size={44} />
              <p className="muted small">
                Select any memory card to read the full entry and see connected
                memories.
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Mobile / Tablet Native <dialog> Reader Modal */}
      <dialog
        ref={readerDialogRef}
        className="triad-modal memory-reader-dialog"
        aria-label="Memory details"
        onClose={() => setMobileModalOpen(false)}
        onClick={(e) => {
          if (e.target === readerDialogRef.current) {
            setMobileModalOpen(false)
          }
        }}
      >
        {selectedDoc && (
          <div className="modal-inner memory-modal-inner">
            {renderReaderBody(selectedDoc, true)}
          </div>
        )}
      </dialog>
    </div>
  )
}
