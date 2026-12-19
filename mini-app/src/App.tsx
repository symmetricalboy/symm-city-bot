import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  connectMatchWebSocket,
  cxpApi,
  extractRequestedMatchId,
  extractStartParam,
  triadApi,
} from './api'
import { CxpGraphsView } from './components/CxpGraphsView'
import { CxpLeaderboardView } from './components/CxpLeaderboardView'
import { DuelBoardView } from './components/DuelBoardView'
import { TriadCardView } from './components/TriadCardView'
import { triggerHaptic } from './telegram'
import { formatRank } from './triadPreview'
import type {
  BootstrapPayload,
  CardTheme,
  CatalogCard,
  CxpDirectoryMember,
  OwnedCard,
  TriadMatch,
} from './types'

type TopSection = 'games' | 'graphs' | 'leaderboard'
type ActiveGame = 'triad' | null
type ActiveTab = 'arena' | 'deck' | 'shop' | 'ranks'

const RARITY_LABELS: Record<number, string> = {
  0: 'Recruit',
  1: 'Common',
  2: 'Uncommon',
  3: 'Rare',
  4: 'Epic',
  5: 'Legendary',
}

export function App() {
  const [boot, setBoot] = useState<BootstrapPayload | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [topSection, setTopSection] = useState<TopSection>(() => {
    const sp = extractStartParam()
    if (sp === 'graphs' || sp === 'history' || sp === 'chart') return 'graphs'
    if (sp === 'leaderboard' || sp === 'ranks' || sp === 'lb') return 'leaderboard'
    return 'games'
  })
  const [activeGame, setActiveGame] = useState<ActiveGame>(() => {
    const sp = extractStartParam()
    if (
      extractRequestedMatchId() !== null ||
      sp.startsWith('triad') ||
      sp.startsWith('match_')
    ) {
      return 'triad'
    }
    return null
  })
  const [tab, setTab] = useState<ActiveTab>('arena')
  const [currentMatch, setCurrentMatch] = useState<TriadMatch | null>(null)
  const [busyAction, setBusyAction] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [showRules, setShowRules] = useState(false)

  // Shared CXP Comparison & Member Directory State
  const [comparedUserIds, setComparedUserIds] = useState<number[]>([])
  const [cxpDirectory, setCxpDirectory] = useState<CxpDirectoryMember[]>([])
  const [contestActive, setContestActive] = useState(false)

  // Deck & Collection filters
  const [selectedDeckSlot, setSelectedDeckSlot] = useState<number | null>(null)
  const [binderView, setBinderView] = useState<'owned' | 'all'>('owned')
  const [rarityFilter, setRarityFilter] = useState<number | 'ALL'>('ALL')
  const [themeFilter, setThemeFilter] = useState<CardTheme | 'ALL'>('ALL')

  // Modals (<dialog> elements following Modern Web Guidance)
  const [inspectedOwned, setInspectedOwned] = useState<{
    cat: CatalogCard
    instances: OwnedCard[]
  } | null>(null)
  const inspectDialogRef = useRef<HTMLDialogElement | null>(null)

  const [packReveal, setPackReveal] = useState<{
    packName: string
    cards: Array<{ owned: OwnedCard; cat: CatalogCard; revealed: boolean }>
  } | null>(null)
  const packDialogRef = useRef<HTMLDialogElement | null>(null)

  const handledDeepLinkRef = useRef(false)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 3400)
  }, [])

  // Sync Telegram WebApp viewport & theme
  useEffect(() => {
    const tg = window.Telegram?.WebApp
    if (!tg) return
    tg.ready()
    tg.expand()
    const syncTheme = () => {
      if (tg.colorScheme === 'light' || tg.colorScheme === 'dark') {
        document.documentElement.style.colorScheme = tg.colorScheme
      }
    }
    syncTheme()
    tg.onEvent('themeChanged', syncTheme)
    return () => tg.offEvent('themeChanged', syncTheme)
  }, [])

  const catalogByKey = useMemo(() => {
    const map = new Map<string, CatalogCard>()
    for (const c of boot?.catalog ?? []) {
      map.set(c.card_key, c)
    }
    return map
  }, [boot?.catalog])

  const refreshBootstrap = useCallback(
    async (preserveCompletedMatch = false) => {
      try {
        const data = await triadApi.bootstrap()
        setBoot(data)
        setLoadErr(null)
        if (data.profile.just_granted_starter) {
          showToast('🎁 Welcome! Claimed your free 8-card Symm Triad Starter Kit!')
        }
        setCurrentMatch((prev) => {
          if (preserveCompletedMatch && prev?.status === 'completed') {
            return prev
          }
          return data.active_match ?? null
        })
        if (
          data.active_match &&
          ['active', 'claiming'].includes(data.active_match.status)
        ) {
          setTopSection('games')
          setActiveGame('triad')
        }
        setComparedUserIds((prev) =>
          prev.length > 0 ? prev : [data.profile.user.user_id],
        )
        return data
      } catch (err) {
        setLoadErr(err instanceof Error ? err.message : 'Could not connect to server.')
        return null
      } finally {
        setLoading(false)
      }
    },
    [showToast],
  )

  useEffect(() => {
    void refreshBootstrap()
    // Preload member directory silently so CXP Graphs user picker works immediately
    void cxpApi
      .leaderboard({ limit: 80 })
      .then((res) => {
        setCxpDirectory(res.directory)
        setContestActive(res.contest.active)
      })
      .catch(() => {})
  }, [refreshBootstrap])

  // Handle incoming group-chat deep link (`?match=42` or `start_param=match_42`)!
  useEffect(() => {
    if (!boot || handledDeepLinkRef.current) return
    const reqMatchId = extractRequestedMatchId()
    handledDeepLinkRef.current = true
    if (!reqMatchId) return

    void (async () => {
      try {
        setBusyAction(true)
        setTopSection('games')
        setActiveGame('triad')
        const snap = await triadApi.getMatch(reqMatchId)
        const m = snap.match
        const myId = boot.profile.user.user_id
        if (m.status === 'open' && Number(m.challenger_id) !== Number(myId)) {
          const joined = await triadApi.joinMatch(reqMatchId)
          triggerHaptic('success')
          setCurrentMatch(joined.match)
          setTab('arena')
          showToast(`⚔️ Joined Match #${reqMatchId} vs. ${joined.match.challenger_name}!`)
        } else {
          setCurrentMatch(m)
          setTab('arena')
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Match unavailable.')
      } finally {
        setBusyAction(false)
      }
    })()
  }, [boot, showToast])

  // Subscribe to WebSocket room + fallback 3.5s polling while in an open/active/claiming match
  useEffect(() => {
    if (
      !currentMatch ||
      !['open', 'active', 'claiming'].includes(currentMatch.status)
    ) {
      return
    }
    const mid = currentMatch.id
    const stopWs = connectMatchWebSocket(
      mid,
      (updated) => {
        setCurrentMatch(updated)
        if (updated.status === 'completed') {
          void refreshBootstrap(true)
        }
      },
      () => {
        setCurrentMatch(null)
        void refreshBootstrap()
      },
    )

    const pollId = window.setInterval(async () => {
      try {
        const res = await triadApi.getMatch(mid)
        if (res.match.status === 'cancelled' || res.match.status === 'expired') {
          setCurrentMatch(null)
          void refreshBootstrap()
        } else {
          setCurrentMatch(res.match)
          if (res.match.status === 'completed') {
            void refreshBootstrap(true)
          }
        }
      } catch {
        // Ignore transient poll error
      }
    }, 3500)

    return () => {
      stopWs()
      window.clearInterval(pollId)
    }
  }, [currentMatch?.id, currentMatch?.status, refreshBootstrap])

  // Poll open lobby matches every 8s when idling on Symm Triad Arena tab
  useEffect(() => {
    if (
      !boot ||
      topSection !== 'games' ||
      activeGame !== 'triad' ||
      tab !== 'arena' ||
      currentMatch
    ) {
      return
    }
    const id = window.setInterval(async () => {
      try {
        const lob = await triadApi.lobby()
        setBoot((prev) =>
          prev
            ? {
                ...prev,
                open_matches: lob.open_matches,
                leaderboard: lob.leaderboard,
                profile: {
                  ...prev.profile,
                  user: { ...prev.profile.user, cxp: lob.cxp },
                },
              }
            : prev,
        )
        if (lob.active_match) {
          setCurrentMatch(lob.active_match)
        }
      } catch {
        // Ignore
      }
    }, 8000)
    return () => window.clearInterval(id)
  }, [boot, topSection, activeGame, tab, currentMatch])

  // Sync native <dialog> modals
  useEffect(() => {
    const dlg = inspectDialogRef.current
    if (!dlg) return
    if (inspectedOwned) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [inspectedOwned])

  useEffect(() => {
    const dlg = packDialogRef.current
    if (!dlg) return
    if (packReveal) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [packReveal])

  const ownedById = useMemo(() => {
    const map = new Map<number, OwnedCard>()
    for (const c of boot?.profile.cards ?? []) {
      map.set(c.instance_id, c)
    }
    return map
  }, [boot?.profile.cards])

  const groupedOwnedByKey = useMemo(() => {
    const map = new Map<string, OwnedCard[]>()
    for (const c of boot?.profile.cards ?? []) {
      const arr = map.get(c.card_key) ?? []
      arr.push(c)
      map.set(c.card_key, arr)
    }
    return map
  }, [boot?.profile.cards])

  const uniqueCollectibleCount = useMemo(() => {
    let cnt = 0
    for (const key of groupedOwnedByKey.keys()) {
      const cat = catalogByKey.get(key)
      if (cat && cat.rarity >= 1) cnt++
    }
    return cnt
  }, [groupedOwnedByKey, catalogByKey])

  const deckIds = boot?.profile.deck_card_ids ?? []

  const handleDirectoryLoaded = useCallback(
    (dir: CxpDirectoryMember[], isContestActive: boolean) => {
      setCxpDirectory(dir)
      setContestActive(isContestActive)
    },
    [],
  )

  const handleToggleCompareUser = useCallback(
    (uid: number) => {
      setComparedUserIds((prev) => {
        if (prev.includes(uid)) {
          return prev.length <= 1 ? prev : prev.filter((x) => x !== uid)
        }
        return prev.length >= 6 ? prev : [...prev, uid]
      })
    },
    [],
  )

  const leadDeckCard = useMemo(() => {
    const cards = boot?.profile.cards ?? []
    const firstId = boot?.profile.deck_card_ids?.[0]
    const ow = firstId ? ownedById.get(firstId) : cards[0]
    const ct = ow ? catalogByKey.get(ow.card_key) : null
    return ow && ct ? { ...ct, is_foil: ow.is_foil } : null
  }, [boot?.profile.deck_card_ids, boot?.profile.cards, ownedById, catalogByKey])

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------

  const handleStartMatch = async (opts: {
    mode: 'pvp' | 'practice'
    npcDifficulty?: 'casual' | 'tactician' | 'architect'
    postToGroup?: boolean
  }) => {
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const res = await triadApi.createMatch(opts)
      setCurrentMatch(res.match)
      if (res.posted_to_group) {
        showToast('📢 Open Duel Invite posted to @symmcity!')
      }
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Failed to start duel.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleJoinOpenMatch = async (matchId: number) => {
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const res = await triadApi.joinMatch(matchId)
      setCurrentMatch(res.match)
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Could not join duel.')
      void refreshBootstrap()
    } finally {
      setBusyAction(false)
    }
  }

  const handleSwapDeckCard = async (newInstanceId: number, explicitSlot?: number) => {
    if (!boot) return
    const cur = [...boot.profile.deck_card_ids]
    if (cur.includes(newInstanceId)) {
      const idx = cur.indexOf(newInstanceId)
      setSelectedDeckSlot(selectedDeckSlot === idx ? null : idx)
      return
    }
    let slot = explicitSlot ?? selectedDeckSlot
    if (slot === null || slot === undefined) {
      // Replace the weakest currently-equipped slot by default
      let weakestIdx = 4
      let weakestScore = Infinity
      cur.forEach((cid, i) => {
        const ow = ownedById.get(cid)
        const ct = ow ? catalogByKey.get(ow.card_key) : null
        const sc = (ct?.rarity ?? 0) * 100 + (ct?.stat_sum ?? 0)
        if (sc <= weakestScore) {
          weakestScore = sc
          weakestIdx = i
        }
      })
      slot = weakestIdx
    }
    cur[slot] = newInstanceId
    try {
      setBusyAction(true)
      triggerHaptic('select')
      const saved = await triadApi.saveDeck(cur)
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              profile: { ...prev.profile, deck_card_ids: saved.deck_card_ids },
            }
          : prev,
      )
      setSelectedDeckSlot(null)
      showToast('✅ 5-Card Match Deck updated!')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update deck.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleAutoBestDeck = async () => {
    if (!boot) return
    const sorted = [...boot.profile.cards].sort((a, b) => {
      const ca = catalogByKey.get(a.card_key)
      const cb = catalogByKey.get(b.card_key)
      const ra = ca?.rarity ?? 0
      const rb = cb?.rarity ?? 0
      if (rb !== ra) return rb - ra
      const sa = ca?.stat_sum ?? 0
      const sb = cb?.stat_sum ?? 0
      if (sb !== sa) return sb - sa
      return Number(b.is_foil) - Number(a.is_foil)
    })
    // Prefer 5 distinct card_keys first when available!
    const picked: number[] = []
    const seenKeys = new Set<string>()
    for (const c of sorted) {
      if (picked.length >= 5) break
      if (!seenKeys.has(c.card_key)) {
        seenKeys.add(c.card_key)
        picked.push(c.instance_id)
      }
    }
    for (const c of sorted) {
      if (picked.length >= 5) break
      if (!picked.includes(c.instance_id)) picked.push(c.instance_id)
    }
    if (picked.length < 5) return
    try {
      setBusyAction(true)
      triggerHaptic('medium')
      const saved = await triadApi.saveDeck(picked)
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              profile: { ...prev.profile, deck_card_ids: saved.deck_card_ids },
            }
          : prev,
      )
      showToast('⚡ Equipped your highest-power 5-card deck!')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not auto-equip deck.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleBuyPack = async (packType: 'street' | 'harmonic' | 'vault', packName: string) => {
    try {
      setBusyAction(true)
      triggerHaptic('heavy')
      const res = await triadApi.buyPack(packType)
      const revealCards = res.pulled_cards
        .map((owned) => {
          const cat = catalogByKey.get(owned.card_key)
          return cat ? { owned, cat, revealed: false } : null
        })
        .filter((x): x is { owned: OwnedCard; cat: CatalogCard; revealed: boolean } =>
          Boolean(x),
        )
      setPackReveal({ packName, cards: revealCards })
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Pack purchase failed.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleScrapInstance = async (instanceId: number) => {
    try {
      setBusyAction(true)
      const res = await triadApi.scrapCard(instanceId)
      triggerHaptic('success')
      showToast(`♻️ Scrapped duplicate for +${res.refund_cxp.toLocaleString()} CXP!`)
      setInspectedOwned(null)
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Scrap failed.')
    } finally {
      setBusyAction(false)
    }
  }

  const handleFuseCardKey = async (cardKey: string) => {
    try {
      setBusyAction(true)
      const res = await triadApi.fuseCard(cardKey)
      triggerHaptic('heavy')
      const createdNames = res.created_cards
        .map((c) => {
          const cat = catalogByKey.get(c.card_key)
          return `${cat?.name ?? c.card_key}${c.is_foil ? ' (✨FOIL)' : ''}`
        })
        .join(' + ')
      showToast(`✨ Symmetrized! Forged ${createdNames}!`)
      setInspectedOwned(null)
      await refreshBootstrap()
    } catch (err) {
      triggerHaptic('error')
      showToast(err instanceof Error ? err.message : 'Fusion failed.')
    } finally {
      setBusyAction(false)
    }
  }

  // -------------------------------------------------------------------
  // LOADING / AUTH ERROR STATES
  // -------------------------------------------------------------------
  if (loading) {
    return (
      <main className="loading-screen">
        <div className="spinner-orb">🏙️</div>
        <p className="muted-copy">Connecting to symm.city...</p>
      </main>
    )
  }

  if (loadErr || !boot) {
    return (
      <main className="loading-screen">
        <section className="panel-card auth-gate-card">
          <div className="logo-big">🏙️</div>
          <h1>symm.city</h1>
          <p className="muted-copy">
            {loadErr ||
              'Launch the symm.city Mini App inside Telegram via @symmcitybot to view live CXP graphs, leaderboards, and play Symm Triad.'}
          </p>
          <a
            className="btn-primary btn-wide"
            href="https://t.me/symmcitybot?startapp"
          >
            🚀 Open in @symmcitybot
          </a>
        </section>
      </main>
    )
  }

  const { profile } = boot
  const myUserId = profile.user.user_id
  const collectibleCatalog = boot.catalog.filter((c) => c.rarity >= 1)

  const filteredBinderCards = collectibleCatalog.filter((cat) => {
    if (binderView === 'owned' && !groupedOwnedByKey.has(cat.card_key)) {
      return false
    }
    if (rarityFilter !== 'ALL' && cat.rarity !== rarityFilter) return false
    if (themeFilter !== 'ALL' && cat.theme !== themeFilter) return false
    return true
  })

  const isInTriad = topSection === 'games' && activeGame === 'triad'
  const isFullScreenDuel = Boolean(
    isInTriad && currentMatch && tab === 'arena' && currentMatch.status !== 'open',
  )

  return (
    <div className={`miniapp-root ${isFullScreenDuel ? 'in-live-duel' : ''}`}>
      {/* Persistent Top Community Hub HUD (hidden during live full-screen duel to fit 100dvh cleanly) */}
      {!isFullScreenDuel && (
        <header className="hud-header">
          <div className="hud-identity">
            <span className="hud-logo">🏙️</span>
            <div>
              <div className="hud-title">symm.city</div>
              <div className="hud-sub">
                {profile.user.display_name || profile.user.username || 'Member'} • Lvl{' '}
                {profile.level}
              </div>
            </div>
          </div>

          <div className="hud-stats">
            {isInTriad && (
              <span className="hud-chip">
                🃏 {uniqueCollectibleCount}/128
              </span>
            )}
            <button
              type="button"
              className="hud-cxp-pill hud-cxp-btn"
              onClick={() => {
                triggerHaptic('select')
                setTopSection('graphs')
              }}
            >
              ✨ {profile.user.cxp.toLocaleString()} CXP
            </button>
          </div>
        </header>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}

      {/* 1. LIVE DUEL VIEW (when inside Games -> Symm Triad -> Arena with an open/active/completed match) */}
      {isInTriad && currentMatch && tab === 'arena' ? (
        <main
          className={`main-scroll-area ${isFullScreenDuel ? 'duel-viewport-main' : ''}`}
        >
          {!isFullScreenDuel && (
            <div className="triad-subnav-bar">
              <button
                type="button"
                className="back-games-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setActiveGame(null)
                }}
              >
                ← Games
              </button>
              <span className="triad-subnav-title">🃏 Symm Triad Lobby</span>
            </div>
          )}
          <DuelBoardView
            match={currentMatch}
            myUserId={myUserId}
            anomalies={boot.anomalies}
            busyAction={busyAction}
            onPlayMove={async (cid, r, c) => {
              try {
                setBusyAction(true)
                const res = await triadApi.playMove(currentMatch.id, cid, r, c)
                setCurrentMatch(res.match)
                if (res.match.status === 'completed') {
                  void refreshBootstrap(true)
                }
              } catch (err) {
                triggerHaptic('error')
                showToast(err instanceof Error ? err.message : 'Invalid move.')
              } finally {
                setBusyAction(false)
              }
            }}
            onClaimTrophy={async (cid) => {
              try {
                setBusyAction(true)
                const res = await triadApi.claimTrophy(currentMatch.id, cid)
                setCurrentMatch(res.match)
                void refreshBootstrap(true)
              } catch (err) {
                triggerHaptic('error')
                showToast(err instanceof Error ? err.message : 'Claim failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onPostInviteToGroup={async () => {
              try {
                setBusyAction(true)
                await triadApi.postInviteToGroup(currentMatch.id)
                setCurrentMatch((m) => (m ? { ...m, group_message_id: 1 } : m))
                showToast('📢 Open Duel Invite posted to @symmcity!')
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Could not post invite.')
              } finally {
                setBusyAction(false)
              }
            }}
            onCancelOpenMatch={async () => {
              try {
                setBusyAction(true)
                await triadApi.cancelMatch(currentMatch.id)
                setCurrentMatch(null)
                void refreshBootstrap()
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Cancel failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onForfeitMatch={async () => {
              try {
                setBusyAction(true)
                const res = await triadApi.forfeitMatch(currentMatch.id)
                setCurrentMatch(res.match)
                if (res.match.status === 'completed') {
                  void refreshBootstrap(true)
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Forfeit failed.')
              } finally {
                setBusyAction(false)
              }
            }}
            onExitCompletedMatch={() => {
              setCurrentMatch(null)
              void refreshBootstrap()
            }}
          />
        </main>
      ) : (
        <main className="main-scroll-area">
          {/* Global Active Match Resume Banner whenever browsing outside the active board */}
          {currentMatch && currentMatch.status !== 'completed' && (
            <button
              type="button"
              className="resume-duel-banner"
              onClick={() => {
                setTopSection('games')
                setActiveGame('triad')
                setTab('arena')
              }}
            >
              ⚔️ Symm Triad Match #{currentMatch.id} is{' '}
              {currentMatch.status.toUpperCase()} — Tap to return to duel!
            </button>
          )}

          {/* ================= TOP SECTION 1: GAMES MENU & NESTED SYMM TRIAD ================= */}
          {topSection === 'games' && activeGame === null && (
            <div className="tab-panel-inner">
              <section className="panel-card hero-duel-card">
                <span className="pill-badge">symm.city Arcade</span>
                <h2 className="section-heading">🎮 Community Games</h2>
                <p className="muted-copy">
                  Play tactical games with members of <strong>@symmcity</strong>, win
                  hefty CXP payouts, and collect rare trophies.
                </p>

                {/* Flagship Game Entry: Symm Triad */}
                <div className="game-launcher-card">
                  <div className="game-launcher-top">
                    {leadDeckCard && (
                      <div className="game-launcher-thumb">
                        <TriadCardView card={leadDeckCard} />
                      </div>
                    )}
                    <div className="game-launcher-meta">
                      <div className="row-between">
                        <h3 className="game-launcher-title">🃏 Symm Triad</h3>
                        {boot.open_matches.length > 0 && (
                          <span className="open-duels-live-pill">
                            ⚔️ {boot.open_matches.length} Open!
                          </span>
                        )}
                      </div>
                      <p className="game-launcher-desc">
                        3×3 tactical card duels inspired by Triple Triad. Trigger
                        Symmetry Flips &amp; Ripple Combos, open CXP packs, and steal a
                        card for keeps when you win!
                      </p>
                      <div className="game-launcher-stats">
                        <span>📚 {uniqueCollectibleCount}/128 Cards</span>
                        <span>
                          ⚔️ {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                        </span>
                        <span>🏴‍☠️ {profile.stats.cards_stolen} Stolen</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    onClick={() => {
                      triggerHaptic('medium')
                      setActiveGame('triad')
                      setTab('arena')
                    }}
                  >
                    ⚔️ Enter Symm Triad Arena
                  </button>

                  <div className="game-quick-shortcuts">
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setActiveGame('triad')
                        setTab('deck')
                      }}
                    >
                      🃏 Deck &amp; Binder
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setActiveGame('triad')
                        setTab('shop')
                      }}
                    >
                      📦 Pack Shop
                    </button>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        triggerHaptic('select')
                        setActiveGame('triad')
                        setTab('ranks')
                      }}
                    >
                      🏆 Duelists
                    </button>
                  </div>
                </div>

                {/* Future Games Teaser */}
                <div className="game-coming-soon-card">
                  <span className="coming-soon-icon" aria-hidden="true">
                    🕹️
                  </span>
                  <div>
                    <strong>More symm.city Games Coming Soon</strong>
                    <p className="tiny-hint">
                      Chat arcade classics (`🎰 /gamble`, `🥷 /steal`, `❓ /trivia`)
                      also report directly into the CXP Graphs &amp; Leaderboards tabs!
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* Nested Symm Triad Sub-Navigation + 4 Sub-Tabs */}
          {isInTriad && (
            <>
              <div className="triad-subnav-bar">
                <button
                  type="button"
                  className="back-games-btn"
                  onClick={() => {
                    triggerHaptic('select')
                    setActiveGame(null)
                  }}
                >
                  ← Games
                </button>
                <div
                  className="triad-sub-tablist"
                  role="tablist"
                  aria-label="Symm Triad sections"
                >
                  {(
                    [
                      ['arena', '⚔️ Arena'],
                      ['deck', '🃏 Deck'],
                      ['shop', '📦 Packs'],
                      ['ranks', '🏆 Ranks'],
                    ] as const
                  ).map(([tKey, tLbl]) => (
                    <button
                      key={tKey}
                      id={`tab-btn-${tKey}`}
                      type="button"
                      role="tab"
                      aria-selected={tab === tKey}
                      className="triad-subtab-btn"
                      onClick={() => {
                        triggerHaptic('select')
                        setTab(tKey)
                      }}
                    >
                      {tLbl}
                    </button>
                  ))}
                </div>
              </div>

          {/* TAB 1: ARENA */}
          <div
            role="tabpanel"
            aria-labelledby="tab-btn-arena"
            hidden={tab !== 'arena'}
          >
            <div className="tab-panel-inner">
              {/* Primary PvP Challenge Card */}
              <section className="panel-card hero-duel-card">
                <div className="hero-top-row">
                  <div>
                    <span className="pill-badge">PvP High-Stakes Arena</span>
                    <h2 className="section-heading">Challenge @symmcity</h2>
                  </div>
                  <div className="record-mini">
                    {profile.stats.pvp_wins}W-{profile.stats.pvp_losses}L
                    {profile.stats.pvp_draws ? `-${profile.stats.pvp_draws}D` : ''}
                  </div>
                </div>
                <p className="muted-copy">
                  Winner steals <strong>1 card for keeps</strong> from the opponent&apos;s
                  match deck and earns <strong>+1,200 to +2,000 CXP</strong>{' '}
                  <em>(+350 CXP runner-up reward)</em>!
                </p>

                <div className="cta-stack">
                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    disabled={busyAction}
                    onClick={() =>
                      void handleStartMatch({ mode: 'pvp', postToGroup: true })
                    }
                  >
                    📢 Post Open Invite to @symmcity Chat
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-wide"
                    disabled={busyAction}
                    onClick={() =>
                      void handleStartMatch({ mode: 'pvp', postToGroup: false })
                    }
                  >
                    ➕ Create Lobby Invite (In-App Only)
                  </button>
                </div>
              </section>

              {/* Open Community Challenges */}
              <section className="panel-card">
                <div className="row-between">
                  <h3 className="sub-heading">
                    ⚔️ Open Duel Invites ({boot.open_matches.length})
                  </h3>
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => void refreshBootstrap()}
                  >
                    ↻ Refresh
                  </button>
                </div>

                {boot.open_matches.length === 0 ? (
                  <p className="empty-hint">
                    No open invites waiting right now — tap{' '}
                    <strong>Post Open Invite</strong> above to rally the chat!
                  </p>
                ) : (
                  <div className="open-invites-list">
                    {boot.open_matches.map((m) => {
                      const anom = boot.anomalies[m.anomaly]
                      const isMine = Number(m.challenger_id) === Number(myUserId)
                      return (
                        <div key={m.id} className="invite-row-item">
                          <div>
                            <div className="invite-host">
                              {m.challenger_name}{' '}
                              <span className="muted-tag">#{m.id}</span>
                            </div>
                            <div className="invite-anom">
                              🌀 {anom?.name ?? m.anomaly} ({anom?.short})
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn-primary btn-compact"
                            disabled={busyAction}
                            onClick={() =>
                              isMine
                                ? setCurrentMatch(m)
                                : void handleJoinOpenMatch(m.id)
                            }
                          >
                            {isMine ? 'Open' : '⚔️ Accept'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Solo Practice vs. City Bot */}
              <section className="panel-card">
                <span className="pill-badge">No Card Loss • Earn Practice CXP</span>
                <h3 className="sub-heading">🤖 Solo Practice vs. City Bot</h3>
                <p className="muted-copy">
                  Sharpen your Symmetry Flips anytime without risking your cards, and
                  earn CXP on every completed match:
                </p>
                <div className="practice-tier-grid">
                  <button
                    type="button"
                    className="practice-card-btn"
                    disabled={busyAction}
                    onClick={() =>
                      void handleStartMatch({
                        mode: 'practice',
                        npcDifficulty: 'casual',
                      })
                    }
                  >
                    <strong>Cadet Bot</strong>
                    <span>★1–★2 Deck</span>
                    <span className="prac-reward">+120 / +40 CXP</span>
                  </button>
                  <button
                    type="button"
                    className="practice-card-btn"
                    disabled={busyAction}
                    onClick={() =>
                      void handleStartMatch({
                        mode: 'practice',
                        npcDifficulty: 'tactician',
                      })
                    }
                  >
                    <strong>Tactician Bot</strong>
                    <span>★2–★4 Deck</span>
                    <span className="prac-reward">+175 / +50 CXP</span>
                  </button>
                  <button
                    type="button"
                    className="practice-card-btn"
                    disabled={busyAction}
                    onClick={() =>
                      void handleStartMatch({
                        mode: 'practice',
                        npcDifficulty: 'architect',
                      })
                    }
                  >
                    <strong>Architect Bot</strong>
                    <span>★3–★5 Minimax</span>
                    <span className="prac-reward">+250 / +65 CXP</span>
                  </button>
                </div>
              </section>

              {/* Collapsible Rules Guide */}
              <section className="panel-card">
                <button
                  type="button"
                  className="rules-toggle-btn"
                  onClick={() => setShowRules((v) => !v)}
                >
                  <span>📖 How Symm Triad Works</span>
                  <span>{showRules ? '▲' : '▼'}</span>
                </button>
                {showRules && (
                  <ul className="rules-list">
                    <li>
                      <strong>Basic Capture:</strong> Place a card on the 3×3 grid. Any
                      adjacent opponent card whose touching number is lower than yours
                      flips to your color (`A` = 10).
                    </li>
                    <li>
                      <strong>✦ Symmetry Flip + Ripple Combo:</strong> If your placed
                      card matches equal numbers (`Your Edge == Neighbor Edge`) on{' '}
                      <strong>2 or more</strong> touching sides, matching opponent cards
                      flip instantly — and trigger a chain-reaction{' '}
                      <strong>Ripple Combo</strong>!
                    </li>
                    <li>
                      <strong>↔ / ↕ Axis Resonance:</strong> Horizontally symmetric
                      cards (`Left == Right`) gain <code>+1</code> Left/Right in the
                      center column; vertically symmetric cards (`Top == Bottom`) gain{' '}
                      <code>+1</code> Top/Bottom in the center row!
                    </li>
                    <li>
                      <strong>10-Point Score &amp; Overtime:</strong> Second player&apos;s
                      unplayed 5th card counts as 1 point (scores total 10). A{' '}
                      <code>5–5</code> tie launches 1 round of{' '}
                      <strong>Sudden Symmetry Overtime</strong>!
                    </li>
                  </ul>
                )}
              </section>
            </div>
          </div>

          {/* TAB 2: DECK & 128-CARD BINDER */}
          <div
            role="tabpanel"
            aria-labelledby="tab-btn-deck"
            hidden={tab !== 'deck'}
          >
            <div className="tab-panel-inner">
              <section className="panel-card">
                <div className="row-between">
                  <div>
                    <h3 className="sub-heading">⚔️ Active 5-Card Match Deck</h3>
                    <p className="tiny-hint">
                      {selectedDeckSlot !== null
                        ? `Tap any owned card below to swap into Slot ${selectedDeckSlot + 1}:`
                        : 'Tap a deck card to view & swap it, or tap Auto-Best 5:'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={busyAction}
                    onClick={() => void handleAutoBestDeck()}
                  >
                    ⚡ Auto-Best 5
                  </button>
                </div>

                {selectedDeckSlot !== null && (() => {
                  const selInst = ownedById.get(deckIds[selectedDeckSlot])
                  const selCat = selInst ? catalogByKey.get(selInst.card_key) : null
                  if (!selCat) return null
                  return (
                    <div className="selected-card-hero deck-selected-hero">
                      <span className="peek-owner-tag">SLOT {selectedDeckSlot + 1}</span>
                      <span className="selected-card-big-title">{selCat.name}</span>
                      <span className="selected-card-big-stars" aria-hidden="true">
                        {selCat.rarity > 0 ? '★'.repeat(selCat.rarity) : '◇'}
                      </span>
                    </div>
                  )
                })()}

                <div className="active-deck-strip">
                  {deckIds.map((instId, idx) => {
                    const owned = ownedById.get(instId)
                    const cat = owned ? catalogByKey.get(owned.card_key) : null
                    if (!owned || !cat) return null
                    return (
                      <div key={instId} className="deck-slot-cell">
                        <TriadCardView
                          card={{ ...cat, is_foil: owned.is_foil }}
                          selected={selectedDeckSlot === idx}
                          onClick={() => {
                            triggerHaptic('select')
                            setSelectedDeckSlot(selectedDeckSlot === idx ? null : idx)
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              </section>

              {/* Collection Filters & 128-Card Binder */}
              <section className="panel-card">
                <div className="row-between">
                  <h3 className="sub-heading">
                    📚 Card Binder ({uniqueCollectibleCount}/128 Unique •{' '}
                    {profile.cards.length} Owned)
                  </h3>
                  <div className="toggle-pill-group">
                    <button
                      type="button"
                      className={`mini-filter-btn ${binderView === 'owned' ? 'active' : ''}`}
                      onClick={() => setBinderView('owned')}
                    >
                      Owned
                    </button>
                    <button
                      type="button"
                      className={`mini-filter-btn ${binderView === 'all' ? 'active' : ''}`}
                      onClick={() => setBinderView('all')}
                    >
                      All 128
                    </button>
                  </div>
                </div>

                <div className="filter-scroll-row">
                  {(['ALL', 5, 4, 3, 2, 1] as const).map((r) => (
                    <button
                      key={String(r)}
                      type="button"
                      className={`mini-filter-btn ${rarityFilter === r ? 'active' : ''}`}
                      onClick={() => setRarityFilter(r)}
                    >
                      {r === 'ALL' ? 'All ★' : `${'★'.repeat(r)}`}
                    </button>
                  ))}
                </div>

                <div className="filter-scroll-row">
                  {(['ALL', 'GEOMETRY', 'SYNTH', 'ARCADE', 'CYBER', 'LORE'] as const).map(
                    (th) => (
                      <button
                        key={th}
                        type="button"
                        className={`mini-filter-btn ${themeFilter === th ? 'active' : ''}`}
                        onClick={() => setThemeFilter(th)}
                      >
                        {th === 'ALL' ? 'All Themes' : th}
                      </button>
                    ),
                  )}
                </div>

                <div className="binder-card-grid">
                  {filteredBinderCards.map((cat) => {
                    const copies = groupedOwnedByKey.get(cat.card_key) ?? []
                    const isOwned = copies.length > 0
                    const hasFoil = copies.some((c) => c.is_foil)
                    const equippedCopy = copies.find((c) =>
                      deckIds.includes(c.instance_id),
                    )

                    if (!isOwned) {
                      return (
                        <div key={cat.card_key} className="unowned-dex-slot">
                          <span className="dex-num">
                            #{String(cat.card_number).padStart(3, '0')}
                          </span>
                          <span className="dex-stars">{'★'.repeat(cat.rarity)}</span>
                          <span className="dex-unknown">???</span>
                          <span className="dex-theme">{cat.theme}</span>
                        </div>
                      )
                    }

                    // Pick an unequipped copy if swapping into deck, else first copy
                    const swapCandidate =
                      copies.find((c) => !deckIds.includes(c.instance_id)) ?? copies[0]

                    return (
                      <div key={cat.card_key} className="binder-grid-cell">
                        <TriadCardView
                          card={{ ...cat, is_foil: hasFoil }}
                          countBadge={copies.length}
                          inDeck={Boolean(equippedCopy)}
                          onClick={() => {
                            if (selectedDeckSlot !== null) {
                              void handleSwapDeckCard(swapCandidate.instance_id)
                            } else {
                              triggerHaptic('light')
                              setInspectedOwned({ cat, instances: copies })
                            }
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* TAB 3: PACK SHOP */}
          <div
            role="tabpanel"
            aria-labelledby="tab-btn-shop"
            hidden={tab !== 'shop'}
          >
            <div className="tab-panel-inner">
              <section className="panel-card">
                <span className="pill-badge">128 Season-1 Collectibles • 6–12% Foil Rate</span>
                <h2 className="section-heading">📦 CXP Card Pack Shop</h2>
                <p className="muted-copy">
                  Spend CXP to expand your arsenal! Extra duplicates protect your prized
                  cards in PvP or fuse 3-into-1 Prismatic Foil + Rarity Upgrade.
                </p>

                <div className="pack-shop-list">
                  {boot.packs.map((p) => {
                    const canAfford = profile.user.cxp >= p.cost_cxp
                    return (
                      <div
                        key={p.pack_type}
                        className={`pack-tier-card pack-${p.pack_type}`}
                      >
                        <div className="pack-visual-icon">
                          {p.pack_type === 'vault'
                            ? '✨'
                            : p.pack_type === 'harmonic'
                              ? '💠'
                              : '📦'}
                        </div>
                        <div className="pack-info">
                          <div className="pack-title-row">
                            <h4>{p.name}</h4>
                            <span className="pack-count-pill">
                              {p.card_count} Cards
                            </span>
                          </div>
                          <p className="pack-desc">{p.description}</p>
                          {p.pack_type === 'vault' && (
                            <div className="pity-meter">
                              ★5 Pity Counter: {profile.stats.vault_pity}/12 Vaults
                            </div>
                          )}
                          <button
                            type="button"
                            className="btn-primary btn-wide"
                            disabled={busyAction || !canAfford}
                            onClick={() => void handleBuyPack(p.pack_type, p.name)}
                          >
                            {canAfford
                              ? `Open for ${p.cost_cxp.toLocaleString()} CXP`
                              : `Need ${p.cost_cxp.toLocaleString()} CXP`}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* TAB 4: COMMUNITY RANKINGS */}
          <div
            role="tabpanel"
            aria-labelledby="tab-btn-ranks"
            hidden={tab !== 'ranks'}
          >
            <div className="tab-panel-inner">
              <section className="panel-card">
                <h2 className="section-heading">🏆 Symm Triad Duelists</h2>
                <p className="muted-copy">
                  Your Stats: <strong>{profile.stats.pvp_wins}W</strong> /{' '}
                  <strong>{profile.stats.pvp_losses}L</strong> •{' '}
                  <strong>{profile.stats.cards_stolen}</strong> Cards Stolen •{' '}
                  <strong>{uniqueCollectibleCount}/128</strong> Dex
                </p>

                <div className="leaderboard-list">
                  {boot.leaderboard.map((row, idx) => (
                    <div
                      key={row.user_id}
                      className={`lb-row ${Number(row.user_id) === Number(myUserId) ? 'lb-me' : ''}`}
                    >
                      <span className="lb-rank">
                        {idx === 0
                          ? '🥇'
                          : idx === 1
                            ? '🥈'
                            : idx === 2
                              ? '🥉'
                              : `#${idx + 1}`}
                      </span>
                      <div className="lb-user">
                        <div className="lb-name">{row.display_name}</div>
                        <div className="lb-sub">
                          🃏 {row.cards_stolen} stolen • 📚 {row.unique_cards}/128 cards
                        </div>
                      </div>
                      <div className="lb-record">
                        <strong>
                          {row.pvp_wins}W-{row.pvp_losses}L
                        </strong>
                        <span>{row.practice_wins} bot W</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
            </>
          )}

          {/* ================= TOP SECTION 2: INTERACTIVE CXP GRAPHS & COMPARE ================= */}
          {topSection === 'graphs' && (
            <CxpGraphsView
              myUserId={myUserId}
              comparedUserIds={comparedUserIds}
              onChangeComparedUserIds={setComparedUserIds}
              directory={cxpDirectory}
              contestActive={contestActive}
            />
          )}

          {/* ================= TOP SECTION 3: INTERACTIVE CXP LEADERBOARDS ================= */}
          {topSection === 'leaderboard' && (
            <CxpLeaderboardView
              myUserId={myUserId}
              comparedUserIds={comparedUserIds}
              onToggleCompareUser={handleToggleCompareUser}
              onOpenCompareGraph={(ids) => {
                if (ids && ids.length > 0) {
                  setComparedUserIds(ids.slice(0, 6))
                }
                setTopSection('graphs')
              }}
              onDirectoryLoaded={handleDirectoryLoaded}
            />
          )}
        </main>
      )}

      {/* Bottom Accessible Top-Level Navigation Bar (Games | CXP Graphs | Leaderboards) */}
      {!isFullScreenDuel && (
        <nav className="bottom-tabbar-shell" aria-label="symm.city Mini App sections">
          <div
            className="bottom-tablist top-three-tablist"
            role="tablist"
            aria-label="symm.city Mini App sections"
          >
            {(
              [
                ['games', '🎮', 'Games'],
                ['graphs', '📈', 'CXP Graphs'],
                ['leaderboard', '🏆', 'Leaderboards'],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                id={`top-nav-${key}`}
                type="button"
                role="tab"
                aria-selected={topSection === key}
                className="bottom-tab-btn"
                onClick={() => {
                  triggerHaptic('select')
                  setTopSection(key)
                }}
              >
                <span className="tab-icon" aria-hidden="true">
                  {icon}
                </span>
                <span className="tab-label">{label}</span>
              </button>
            ))}
          </div>
        </nav>
      )}

      {/* Native <dialog> Modal: Card Lore, Provenance, Equip, Fuse & Scrap Inspector */}
      <dialog
        ref={inspectDialogRef}
        className="triad-modal"
        aria-labelledby="inspect-card-title"
        onClose={() => setInspectedOwned(null)}
      >
        {inspectedOwned && (
          <div className="modal-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">
                #{String(inspectedOwned.cat.card_number).padStart(3, '0')} •{' '}
                {RARITY_LABELS[inspectedOwned.cat.rarity]} • {inspectedOwned.cat.theme}
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close card details"
                onClick={() => setInspectedOwned(null)}
              >
                ✕
              </button>
            </div>

            <div className="inspect-card-stage">
              <TriadCardView
                card={{
                  ...inspectedOwned.cat,
                  is_foil: inspectedOwned.instances.some((i) => i.is_foil),
                }}
              />
            </div>

            <h1 id="inspect-card-title" className="modal-heading">
              {inspectedOwned.cat.name}
            </h1>
            <p className="flavor-quote">“{inspectedOwned.cat.flavor_text}”</p>

            <div className="stat-breakdown-row">
              <span>Top {formatRank(inspectedOwned.cat.top)}</span>
              <span>Right {formatRank(inspectedOwned.cat.right)}</span>
              <span>Bottom {formatRank(inspectedOwned.cat.bottom)}</span>
              <span>Left {formatRank(inspectedOwned.cat.left)}</span>
              <span>Power {inspectedOwned.cat.stat_sum}</span>
            </div>

            {inspectedOwned.cat.symmetry_type !== 'NONE' && (
              <div className="resonance-note">
                ✦ <strong>{inspectedOwned.cat.symmetry_type} SYMMETRY:</strong> Gains{' '}
                <code>+1</code> Axis Resonance on matching center lines!
              </div>
            )}

            {/* Provenance of owned copies */}
            <div className="copies-list">
              <div className="copies-heading">
                Owned Copies ({inspectedOwned.instances.length}):
              </div>
              {inspectedOwned.instances.map((inst, i) => {
                const isEquipped = deckIds.includes(inst.instance_id)
                const stolenLabel = inst.stolen_from_username
                  ? `@${inst.stolen_from_username}`
                  : inst.stolen_from_name
                return (
                  <div key={inst.instance_id} className="copy-item-row">
                    <div className="copy-meta">
                      <strong>Copy #{i + 1}</strong>
                      {inst.is_foil && <span className="foil-pill">✨ FOIL</span>}
                      {isEquipped && <span className="equipped-tag">In Deck</span>}
                      {stolenLabel && (
                        <span className="stolen-tag">
                          🏴‍☠️ Stolen from {stolenLabel}
                          {inst.stolen_count > 1 ? ` (${inst.stolen_count}×)` : ''}
                        </span>
                      )}
                    </div>
                    <div className="copy-actions">
                      {!isEquipped && (
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          disabled={busyAction}
                          onClick={() => {
                            setInspectedOwned(null)
                            void handleSwapDeckCard(inst.instance_id)
                          }}
                        >
                          Equip
                        </button>
                      )}
                      {inspectedOwned.cat.rarity >= 1 && profile.cards.length > 5 && (
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busyAction}
                          onClick={() => void handleScrapInstance(inst.instance_id)}
                        >
                          ♻️ +
                          {Math.round(
                            (boot.scrap_values[String(inspectedOwned.cat.rarity)] ??
                              45) * (inst.is_foil ? 1.5 : 1),
                          )}{' '}
                          CXP
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {inspectedOwned.instances.length >= 3 &&
              inspectedOwned.cat.rarity >= 1 && (
                <button
                  type="button"
                  className="btn-primary btn-wide"
                  disabled={busyAction}
                  onClick={() => void handleFuseCardKey(inspectedOwned.cat.card_key)}
                >
                  ✨ Symmetrize Fuse (3 Copies → Foil + ★
                  {Math.min(5, inspectedOwned.cat.rarity + 1)} Card!)
                </button>
              )}
          </div>
        )}
      </dialog>

      {/* Native <dialog> Modal: Interactive Pack Opening Reveal */}
      <dialog
        ref={packDialogRef}
        className="triad-modal pack-reveal-dialog"
        aria-labelledby="pack-reveal-title"
        onClose={() => setPackReveal(null)}
      >
        {packReveal && (
          <div className="modal-inner">
            <span className="pill-badge gold-pill">✨ Pack Opened!</span>
            <h1 id="pack-reveal-title" className="modal-heading">
              {packReveal.packName}
            </h1>
            <p className="muted-copy">
              Tap each card to flip and reveal your pulls:
            </p>

            <div className="pack-pull-grid">
              {packReveal.cards.map((entry, idx) =>
                entry.revealed ? (
                  <div
                    key={entry.owned.instance_id}
                    className="revealed-card-slot flip-basic"
                  >
                    <TriadCardView
                      card={{ ...entry.cat, is_foil: entry.owned.is_foil }}
                    />
                    <div className="external-card-caption">{entry.cat.name}</div>
                  </div>
                ) : (
                  <button
                    key={entry.owned.instance_id}
                    type="button"
                    className={`card-back-mystery rarity-glow-${entry.cat.rarity}`}
                    onClick={() => {
                      triggerHaptic(entry.cat.rarity >= 4 ? 'heavy' : 'medium')
                      setPackReveal((prev) =>
                        prev
                          ? {
                              ...prev,
                              cards: prev.cards.map((c, j) =>
                                j === idx ? { ...c, revealed: true } : c,
                              ),
                            }
                          : prev,
                      )
                    }}
                  >
                    <span className="mystery-glyph">🏙️</span>
                    <span className="mystery-tap">TAP TO FLIP</span>
                  </button>
                ),
              )}
            </div>

            <div className="cta-stack">
              {packReveal.cards.some((c) => !c.revealed) ? (
                <button
                  type="button"
                  className="btn-secondary btn-wide"
                  onClick={() => {
                    triggerHaptic('heavy')
                    setPackReveal((prev) =>
                      prev
                        ? {
                            ...prev,
                            cards: prev.cards.map((c) => ({
                              ...c,
                              revealed: true,
                            })),
                          }
                        : prev,
                    )
                  }}
                >
                  ✨ Reveal All Cards
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary btn-wide"
                  onClick={() => setPackReveal(null)}
                >
                  🙌 Collect &amp; Continue
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}

export default App
