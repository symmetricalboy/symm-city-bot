import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { memoryApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  MemoryDocumentItem,
  MemoryDossierItem,
  MemoryExplorePayload,
} from '../types'
import { CyberIcon, type CyberIconName } from './CyberIcon'

interface MemoryLibraryViewProps {
  activeTab: 'archive' | 'dossiers'
  onChangeTab: (tab: 'archive' | 'dossiers') => void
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
  activeTab,
  onChangeTab,
  onOpenProfile,
}: MemoryLibraryViewProps) {
  const [data, setData] = useState<MemoryExplorePayload | null>(null)
  const [items, setItems] = useState<MemoryDocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Search & Filter controls
  const [searchInput, setSearchInput] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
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
  } | null>(null)

  // Selected memory reader (shown in split-pane on desktop OR modal dialog on mobile/tablet)
  const [selectedDoc, setSelectedDoc] = useState<MemoryDocumentItem | null>(
    null,
  )
  const [relatedDocs, setRelatedDocs] = useState<MemoryDocumentItem[]>([])
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [mobileModalOpen, setMobileModalOpen] = useState(false)
  const readerDialogRef = useRef<HTMLDialogElement | null>(null)

  // Expanded Citizen Dossier
  const [selectedDossier, setSelectedDossier] =
    useState<MemoryDossierItem | null>(null)

  const PAGE_SIZE = 36

  // Debounce search input for smooth instant search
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
            window.matchMedia('(min-width: 1180px)').matches
          ) {
            // Auto-populate desktop split reader with top result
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

  // Load related memories whenever selectedDoc changes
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
    if (!window.matchMedia('(min-width: 1180px)').matches) {
      setMobileModalOpen(true)
    }
  }

  const handleSurpriseMe = () => {
    triggerHaptic('medium')
    onChangeTab('archive')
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
              onChangeTab('archive')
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
          <strong>TL;DR:</strong> {doc.summary}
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
          <span className="tiny muted">Indexed Memory Tags (tap to search):</span>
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
                  onChangeTab('archive')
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
          <strong>Connected Memories in the AI Brain</strong>
        </div>
        {loadingDetail ? (
          <p className="tiny muted">Tracing neural connections...</p>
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
      {/* Hero Banner */}
      <section className="cyber-hero-card memory-hero-card">
        <img
          src="/assets/banner-memory-vault.webp"
          alt=""
          width={960}
          height={540}
          decoding="async"
          className="cyber-hero-img"
        />
        <div className="cyber-hero-overlay">
          <div className="cyber-hero-top-row">
            <span className="quiz-status-pill live">
              <CyberIcon name="bot" size={13} />
              <span>READ-ONLY NEURAL ARCHIVE</span>
            </span>
            <button
              type="button"
              className="ghost-btn tiny-btn btn-with-icon"
              onClick={handleSurpriseMe}
            >
              <CyberIcon name="shuffle" size={14} />
              <span>Surprise Me!</span>
            </button>
          </div>

          <div className="cyber-hero-title-row">
            <CyberIcon
              name="memories"
              size={48}
              className="cyber-hero-emblem"
            />
            <div>
              <div className="cyber-kicker">
                WHAT @SYMMCITYBOT KNOWS &bull; LONG-TERM MEMORY DB
              </div>
              <h2 className="cyber-hero-title">AI Memory Library</h2>
              <p className="cyber-hero-sub">
                Browse &amp; search the community lore, Bluesky chronicles,
                projects, hot takes, and citizen dossiers stored in the AI
                chatbot&apos;s brain.
              </p>
            </div>
          </div>

          {data && (
            <div className="quiz-hud-strip">
              <span className="quiz-status-pill">
                <CyberIcon name="memories" size={13} />
                <span>
                  {data.stats.total_memories.toLocaleString()} Memories
                </span>
              </span>
              <span className="quiz-status-pill">
                <CyberIcon name="dossiers" size={13} />
                <span>{data.stats.total_dossiers} Citizen Dossiers</span>
              </span>
              <span className="quiz-status-pill">
                <CyberIcon name="search" size={13} />
                <span>
                  {data.stats.total_keywords.toLocaleString()} Indexed Keywords
                </span>
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Search & Top Mode Controls */}
      <section className="panel-card cyber-bracket-card memory-search-bar-card">
        <div className="memory-search-controls-top">
          <div className="memory-search-input-wrap">
            <CyberIcon
              name="search"
              size={17}
              className="memory-search-lead-icon"
            />
            <input
              type="search"
              className="cyber-input memory-search-input"
              placeholder="Search memories, projects, people, inside jokes, guitars, ATProto..."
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

          <div
            className="memory-mode-toggle"
            role="tablist"
            aria-label="Memory Library view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'archive'}
              className={`sub-tab-btn ${activeTab === 'archive' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                onChangeTab('archive')
              }}
            >
              <CyberIcon name="memories" size={15} />
              <span>
                Memories{data ? ` (${data.total_matching})` : ''}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'dossiers'}
              className={`sub-tab-btn ${activeTab === 'dossiers' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                onChangeTab('dossiers')
              }}
            >
              <CyberIcon name="dossiers" size={15} />
              <span>
                Citizen Dossiers{data ? ` (${data.dossiers.length})` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Quick Topic Prompts when idle */}
        {!searchInput && !selectedSubject && activeTab === 'archive' && (
          <div className="memory-quick-topics-row">
            <span className="tiny muted">Try searching:</span>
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
        )}

        {/* Active Filter Indicator Strip */}
        {hasActiveFilter && (
          <div className="memory-active-filters-bar">
            <div className="quiz-pill-wrap">
              {debouncedQuery && (
                <span className="quiz-ans-pill">
                  Query: &ldquo;{debouncedQuery}&rdquo;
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
              {selectedSubject && (
                <span className="quiz-ans-pill">
                  Subject: {selectedSubject.name}
                </span>
              )}
            </div>
            <button
              type="button"
              className="ghost-btn tiny-btn"
              onClick={clearAllFilters}
            >
              Reset Filters
            </button>
          </div>
        )}
      </section>

      {err && (
        <div className="quiz-toast-banner quiz-toast-err">
          <CyberIcon name="error" size={16} />
          <span>{err}</span>
        </div>
      )}

      {/* ==================== VIEW 1: MEMORY ARCHIVE ==================== */}
      {activeTab === 'archive' && (
        <div className="memory-explorer-workspace">
          {/* Facet Rail: Horizontal pills on mobile, sticky left shelf sidebar on desktop */}
          <aside
            className="memory-facets-rail panel-card cyber-bracket-card"
            aria-label="Memory categories and filters"
          >
            <div className="memory-facet-section">
              <div className="memory-facet-heading">LIBRARY SHELVES</div>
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

            <div className="memory-facet-section">
              <div className="memory-facet-heading">SORT &amp; SCOPE</div>
              <div className="filter-scroll-row">
                {(
                  [
                    ['featured', 'Featured'],
                    ['recent', 'Recent'],
                    ['alpha', 'A–Z'],
                    ['random', 'Shuffle'],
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

              <div className="filter-scroll-row">
                {(
                  [
                    ['ALL', 'All'],
                    ['COMMUNITY', 'Community'],
                    ['USER', 'Citizens'],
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

            {data && data.subjects.length > 0 && (
              <div className="memory-facet-section">
                <div className="memory-facet-heading">PEOPLE &amp; TOPICS</div>
                <div className="memory-subjects-cloud">
                  {data.subjects.slice(0, 14).map((subj) => {
                    const isPicked =
                      selectedSubject?.name === subj.subject_name &&
                      selectedSubject?.userId === subj.subject_user_id
                    return (
                      <button
                        key={`${subj.subject_name}-${subj.subject_user_id ?? 'c'}`}
                        type="button"
                        className={`chip-btn ${isPicked ? 'active' : ''}`}
                        onClick={() => {
                          triggerHaptic('select')
                          setSelectedSubject(
                            isPicked
                              ? null
                              : {
                                  name: subj.subject_name,
                                  userId: subj.subject_user_id,
                                },
                          )
                        }}
                      >
                        {subj.subject_name} ({subj.count})
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </aside>

          {/* Main Memory Cards Feed */}
          <div className="memory-results-column">
            {activeShelfObj && (
              <div className="memory-results-header">
                <div>
                  <strong className="icon-inline-row">
                    <CyberIcon
                      name={resolveShelfIcon(activeShelfObj.icon)}
                      size={17}
                    />
                    <span>{activeShelfObj.label}</span>
                  </strong>
                  <span className="tiny muted">
                    {' '}
                    &mdash; {activeShelfObj.tagline}
                  </span>
                </div>
                <span className="tiny muted">
                  Showing {items.length} of {data?.total_matching ?? 0}
                </span>
              </div>
            )}

            {loading && items.length === 0 ? (
              <div className="panel empty-panel">
                <div className="spinner" />
                <p className="muted">Querying AI neural memory index...</p>
              </div>
            ) : items.length === 0 ? (
              <div className="panel empty-panel cyber-bracket-card">
                <CyberIcon name="memories" size={48} />
                <h3>No Matching Memories Found</h3>
                <p className="muted small">
                  The AI brain doesn&apos;t have an entry matching those exact
                  filters yet. Try another keyword or reset filters!
                </p>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={clearAllFilters}
                >
                  Show All Memories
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

                        {doc.keywords.length > 0 && (
                          <div className="memory-doc-tags">
                            {doc.keywords.slice(0, 4).map((kw) => (
                              <span key={kw} className="memory-mini-tag">
                                #{kw}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="memory-doc-foot">
                          <span className="tiny muted">
                            Signal {doc.importance_score.toFixed(1)}
                          </span>
                          <span className="memory-read-cue">
                            Read Entry →
                          </span>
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
                        ? 'Loading More Memories...'
                        : `Load More Memories (${items.length} / ${data.total_matching})`}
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
                  Select any memory card to read its full chronicle and explore
                  connected memories.
                </p>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* ==================== VIEW 2: CITIZEN DOSSIERS ==================== */}
      {activeTab === 'dossiers' && (
        <div className="memory-dossiers-grid">
          {(data?.dossiers ?? []).length === 0 ? (
            <div className="panel empty-panel cyber-bracket-card">
              <CyberIcon name="dossiers" size={48} />
              <h3>No Matching Citizen Dossiers</h3>
              <p className="muted small">
                Clear your search filter to browse all living member dossiers.
              </p>
            </div>
          ) : (
            (data?.dossiers ?? []).map((dos) => {
              const isExpanded = selectedDossier?.user_id === dos.user_id
              return (
                <article
                  key={dos.user_id}
                  className="panel-card cyber-bracket-card memory-dossier-card"
                >
                  <div className="memory-dossier-header">
                    <div className="profile-identity-block">
                      <div className="profile-avatar-monogram">
                        {(dos.display_name || 'C').slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="sub-heading">{dos.display_name}</h3>
                        <div className="tiny muted">
                          {dos.username ? `@${dos.username} • ` : ''}
                          {dos.memory_count} indexed memories
                        </div>
                      </div>
                    </div>

                    <div className="memory-dossier-actions">
                      <button
                        type="button"
                        className="btn-primary btn-xs btn-with-icon"
                        onClick={() => {
                          triggerHaptic('select')
                          setSelectedSubject({
                            name: dos.canonical_name,
                            userId: dos.user_id,
                          })
                          setActiveShelf('all')
                          onChangeTab('archive')
                        }}
                      >
                        <CyberIcon name="memories" size={13} />
                        <span>{dos.memory_count} Memories</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-xs btn-with-icon"
                        onClick={() => onOpenProfile(dos.user_id)}
                      >
                        <CyberIcon name="user" size={13} />
                        <span>Profile</span>
                      </button>
                    </div>
                  </div>

                  {dos.bio_summary && (
                    <p className="memory-dossier-bio">{dos.bio_summary}</p>
                  )}

                  {dos.personality_and_style && (
                    <div className="memory-dossier-vibe">
                      <strong>Chat Vibe &amp; Style:</strong>{' '}
                      {dos.personality_and_style}
                    </div>
                  )}

                  {dos.interests.length > 0 && (
                    <div className="memory-keywords-block">
                      <span className="tiny muted">
                        Known Interests (tap to search memories):
                      </span>
                      <div className="quiz-pill-wrap">
                        {dos.interests
                          .slice(0, isExpanded ? 18 : 7)
                          .map((intr) => (
                            <button
                              key={intr}
                              type="button"
                              className="memory-kw-chip"
                              onClick={() => {
                                triggerHaptic('select')
                                setSearchInput(intr)
                                setDebouncedQuery(intr)
                                setSelectedSubject(null)
                                onChangeTab('archive')
                              }}
                            >
                              {intr}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}

                  {dos.notable_facts.length > 0 && (
                    <div>
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() =>
                          setSelectedDossier(isExpanded ? null : dos)
                        }
                      >
                        {isExpanded
                          ? `▲ Hide Notable Facts (${dos.notable_facts.length})`
                          : `▼ Read Notable Facts (${dos.notable_facts.length})`}
                      </button>
                      {isExpanded && (
                        <ul className="rules-list memory-facts-list">
                          {dos.notable_facts.map((fact, idx) => (
                            <li key={idx}>{fact}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              )
            })
          )}
        </div>
      )}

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
