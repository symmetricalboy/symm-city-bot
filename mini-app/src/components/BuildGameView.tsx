import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  BuildBuildingDef,
  BuildCityState,
  BuildRaidDoctrineDef,
  BuildRaidResult,
  BuildRaidTarget,
  BuildStatePayload,
  BuildTile,
} from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import { CyberIcon, type CyberIconName } from './CyberIcon'
import { DistrictStructureArt } from './DistrictStructureArt'

export type BuildSubTab =
  | 'hub'
  | 'build'
  | 'govern'
  | 'raid'
  | 'upgrades'
  | 'style'
  | 'leaderboard'
  | 'guide'

interface BuildGameViewProps {
  activePage: BuildSubTab
  myUserId: number
  onLiveCxpChange: (newCxp: number) => void
  onNavigateSubTab: (tab: BuildSubTab) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

const DRONE_ICON_NAMES: Record<'scout' | 'emp' | 'siege', CyberIconName> = {
  scout: 'drone-scout',
  emp: 'drone-emp',
  siege: 'drone-siege',
}

function calcUpgradeCost(
  bdef: BuildBuildingDef,
  targetLevel: number,
): { cxp: number; alloy: number } {
  if (targetLevel <= 1) {
    return { cxp: bdef.base_cxp_cost, alloy: bdef.base_alloy_cost }
  }
  const scale = 1.3 ** (targetLevel - 1)
  return {
    cxp: Math.max(50, Math.round((bdef.base_cxp_cost * scale) / 10) * 10),
    alloy: Math.max(20, Math.round((bdef.base_alloy_cost * scale) / 5) * 5),
  }
}

function formatDuration(sec: number): string {
  if (sec <= 0) return 'Ready'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return `${sec}s`
}

export function BuildGameView({
  activePage,
  myUserId,
  onLiveCxpChange,
  onNavigateSubTab,
  onOpenProfile,
  onShowToast,
}: BuildGameViewProps) {
  const [data, setData] = useState<BuildStatePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Modal-driven interactive 6x6 Grid selection & Move mode
  const [modalCoord, setModalCoord] = useState<{ r: number; c: number } | null>(
    null,
  )
  const [moveSource, setMoveSource] = useState<{ r: number; c: number } | null>(
    null,
  )
  const [buildCatFilter, setBuildCatFilter] = useState<string>('all')

  // Govern sub-tabs & Blueprint preview modal
  const [governTab, setGovernTab] = useState<
    'projects' | 'overclock' | 'research'
  >('projects')
  const [previewBlueprint, setPreviewBlueprint] =
    useState<BuildBuildingDef | null>(null)

  // Raid modals: Hangar, Raid Briefing (Doctrine selector), Battle Report, Scout, Logs
  const [hangarModalOpen, setHangarModalOpen] = useState(false)
  const [shieldModalOpen, setShieldModalOpen] = useState(false)
  const [raidBriefTarget, setRaidBriefTarget] =
    useState<BuildRaidTarget | null>(null)
  const [selectedDoctrine, setSelectedDoctrine] = useState<
    'siphon' | 'emp_blitz' | 'siege_breaker'
  >('siphon')

  // District Telemetry & Rename modals
  const [statsModalOpen, setStatsModalOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [raidLogsOpen, setRaidLogsOpen] = useState(false)
  const [styleSection, setStyleSection] = useState<'biomes' | 'cores'>('biomes')

  // Live smooth vault CXP ticker
  const [liveVaultCxp, setLiveVaultCxp] = useState<number>(0)
  const [harvestBurst, setHarvestBurst] = useState<number | null>(null)

  // Scout & Battle Report Modals
  const [scoutData, setScoutData] = useState<{
    display_name: string
    city: BuildCityState
  } | null>(null)
  const [battleReport, setBattleReport] = useState<{
    defender_name: string
    result: BuildRaidResult
  } | null>(null)

  const applyPayload = useCallback(
    (payload: BuildStatePayload) => {
      setData(payload)
      setLiveVaultCxp(payload.city.vault_cxp)
      setNameDraft(payload.city.city_name)
      onLiveCxpChange(payload.user.cxp)
    },
    [onLiveCxpChange],
  )

  const loadState = useCallback(async () => {
    try {
      const res = await buildApi.state()
      applyPayload(res)
      setError(null)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load Districts.',
      )
    } finally {
      setLoading(false)
    }
  }, [applyPayload])

  useEffect(() => {
    void loadState()
  }, [loadState])

  // Smooth per-second passive Vault CXP ticker
  useEffect(() => {
    if (!data) return
    const cxpPerSec = data.city.cxp_per_hr / 3600
    const cap = data.city.vault_cap_cxp
    const id = window.setInterval(() => {
      setLiveVaultCxp((cur) => Math.min(cap, cur + cxpPerSec))
    }, 1000)
    return () => window.clearInterval(id)
  }, [data])

  const buildingMap = useMemo(() => {
    const m = new Map<string, BuildBuildingDef>()
    for (const b of data?.catalog.buildings ?? []) {
      m.set(b.key, b)
    }
    return m
  }, [data?.catalog.buildings])

  const tileByCoord = useMemo(() => {
    const m = new Map<string, BuildTile>()
    for (const t of data?.city.tiles ?? []) {
      m.set(`${t.r},${t.c}`, t)
    }
    return m
  }, [data?.city.tiles])

  const activeBiome = useMemo(() => {
    const key = data?.city.equipped_biome || 'neon_asphalt'
    return (
      (data?.catalog.biomes ?? []).find((b) => b.key === key) ??
      data?.catalog.biomes[0] ??
      null
    )
  }, [data?.catalog.biomes, data?.city.equipped_biome])

  const activeCoreSkin = useMemo(() => {
    const key = data?.city.equipped_core || 'emerald_crystal'
    return (
      (data?.catalog.core_skins ?? []).find((c) => c.key === key) ??
      data?.catalog.core_skins[0] ??
      null
    )
  }, [data?.catalog.core_skins, data?.city.equipped_core])

  if (loading && !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card" style={{ textAlign: 'center' }}>
          <p className="muted-copy">Booting District Grid...</p>
        </section>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card" style={{ textAlign: 'center' }}>
          <p className="muted-copy">{error}</p>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void loadState()}
          >
            Retry
          </button>
        </section>
      </div>
    )
  }

  if (!data) return null

  const { city, catalog, user } = data
  const unlockedSet = new Set(city.unlocked_blueprints ?? [])
  const modalTile = modalCoord
    ? tileByCoord.get(`${modalCoord.r},${modalCoord.c}`) ?? null
    : null
  const modalDef = modalTile ? buildingMap.get(modalTile.type) ?? null : null

  const filteredBuildings = catalog.buildings.filter(
    (b) => buildCatFilter === 'all' || b.category === buildCatFilter,
  )
  const unlockedConstructList = filteredBuildings.filter((b) =>
    unlockedSet.has(b.key),
  )
  const lockedConstructList = filteredBuildings.filter(
    (b) => !unlockedSet.has(b.key),
  )

  const researchableList = catalog.buildings.filter((b) => !b.starter)
  const discoveredResearchCount = researchableList.filter((b) =>
    unlockedSet.has(b.key),
  ).length

  const activeDoctrineDef: BuildRaidDoctrineDef | undefined =
    catalog.raid_doctrines?.find((d) => d.key === selectedDoctrine) ??
    catalog.raid_doctrines?.[0]

  const vaultFillPct = Math.min(
    100,
    Math.round((liveVaultCxp / Math.max(1, city.vault_cap_cxp)) * 100),
  )

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------
  const handleTileClick = async (r: number, c: number) => {
    triggerHaptic('select')
    if (moveSource) {
      if (moveSource.r === r && moveSource.c === c) {
        setMoveSource(null)
        return
      }
      try {
        setBusy(true)
        const res = await buildApi.move(moveSource.r, moveSource.c, r, c)
        applyPayload(res.state)
        setMoveSource(null)
        triggerHaptic('success')
        onShowToast('Structure repositioned — symmetry recalculated.')
      } catch (err) {
        triggerHaptic('error')
        onShowToast(err instanceof Error ? err.message : 'Move failed.')
      } finally {
        setBusy(false)
      }
      return
    }
    setModalCoord({ r, c })
  }

  const handleConstruct = async (buildingKey: string) => {
    if (!modalCoord || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.construct(
        modalCoord.r,
        modalCoord.c,
        buildingKey,
      )
      applyPayload(res.state)
      setModalCoord(null)
      const bName = buildingMap.get(buildingKey)?.name || buildingKey
      onShowToast(`Constructed ${bName}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Construction failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleUpgradeTile = async () => {
    if (!modalCoord || !modalTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.upgrade(modalCoord.r, modalCoord.c)
      applyPayload(res.state)
      onShowToast(`Upgraded to Level ${res.new_level}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Upgrade failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleBoostTile = async (r: number, c: number) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.boostTile(r, c)
      applyPayload(res.state)
      onShowToast(
        `Structure Overclocked to Tier ${res.new_boost} (+${res.new_boost * 25}% Capacity)!`,
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Overclock failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleRepair = async (opts: {
    r?: number
    c?: number
    repairAll?: boolean
  }) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.repair(opts)
      applyPayload(res.state)
      onShowToast(
        `Repaired ${res.repaired_count} structure(s) (-${res.alloy_spent.toLocaleString()} Alloy).`,
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Repair failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleDemolishTile = async () => {
    if (!modalCoord || !modalTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.demolish(modalCoord.r, modalCoord.c)
      applyPayload(res.state)
      setModalCoord(null)
      onShowToast(`Demolished (+${res.refund_alloy.toLocaleString()} Alloy).`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Demolish failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleHarvest = async () => {
    if (busy || liveVaultCxp < 1) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.harvest()
      applyPayload(res.state)
      setHarvestBurst(res.harvested_cxp)
      window.setTimeout(() => setHarvestBurst(null), 1800)
      onShowToast(`Harvested +${res.harvested_cxp.toLocaleString()} CXP!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Harvest failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleResearch = async (buildingKey: string) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.research(buildingKey)
      applyPayload(res.state)
      setPreviewBlueprint(null)
      onShowToast(`Blueprint Discovered: ${res.building_name}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Research failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleAllocateProject = async (projectKey: string) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.allocateProject(projectKey)
      applyPayload(res.state)
      onShowToast(`Governance Project advanced to Level ${res.new_level}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Allocation failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveName = async () => {
    const trimmed = nameDraft.trim()
    if (trimmed.length < 2) return
    try {
      setBusy(true)
      const res = await buildApi.rename(trimmed)
      setData((prev) =>
        prev
          ? { ...prev, city: { ...prev.city, city_name: res.city_name } }
          : prev,
      )
      setEditingName(false)
      onShowToast(`District renamed to "${res.city_name}"!`)
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Rename failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleTrainDrone = async (
    unitKey: 'scout' | 'emp' | 'siege',
    count: number,
  ) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.train(unitKey, count)
      applyPayload(res.state)
      onShowToast(`Trained +${res.trained} ${unitKey.toUpperCase()} unit(s)!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Training failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleActivateShield = async () => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.shield()
      applyPayload(res.state)
      setShieldModalOpen(false)
      onShowToast('12-hour Peace Shield activated!')
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Shield failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleLaunchRaid = async () => {
    if (!raidBriefTarget || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.raid(raidBriefTarget.user_id, selectedDoctrine)
      applyPayload(res.state)
      setRaidBriefTarget(null)
      setBattleReport({
        defender_name: res.defender_name,
        result: res.result,
      })
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Raid failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleScoutCity = async (targetUserId: number) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('select')
      const res = await buildApi.scout(targetUserId)
      setScoutData(res)
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Scout failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleBuyTech = async (techKey: string) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.buyTech(techKey)
      applyPayload(res.state)
      onShowToast(`Tech upgraded to Level ${res.new_level}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Tech upgrade failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleSelectCosmetic = async (
    kind: 'biome' | 'core',
    itemKey: string,
  ) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.selectCosmetic(kind, itemKey)
      applyPayload(res.state)
      onShowToast(
        res.purchased
          ? `Unlocked & equipped new ${kind === 'biome' ? 'Grid Biome' : 'Nexus Core'}!`
          : `Equipped ${kind === 'biome' ? 'Grid Biome' : 'Nexus Core'}!`,
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Style update failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bento-stage bento-fill bento-compact-h">
      {/* ================= PAGE 0: DISTRICTS LANDING HUB ================= */}
      {activePage === 'hub' && (
        <div className="slots-hub-shell cyber-view-enter">
          {/* 3 Wide Play Surface Buttons WITH Right-Side Arrows */}
          <button
            type="button"
            className="menu-action-card cyber-bracket-card slots-hub-play-card"
            style={{ '--menu-card-accent': '#34d399' } as React.CSSProperties}
            onClick={() => {
              triggerHaptic('medium')
              onNavigateSubTab('build')
            }}
          >
            <span className="menu-card-icon-orb" aria-hidden="true">
              <CyberIcon
                name="district-build"
                size={32}
                color="var(--menu-card-accent)"
                secondaryColor="var(--menu-card-accent)"
              />
            </span>
            <span className="menu-card-title">Build</span>
            <span className="menu-card-arrow" aria-hidden="true">
              →
            </span>
          </button>

          <button
            type="button"
            className="menu-action-card cyber-bracket-card slots-hub-play-card"
            style={{ '--menu-card-accent': '#38bdf8' } as React.CSSProperties}
            onClick={() => {
              triggerHaptic('medium')
              onNavigateSubTab('govern')
            }}
          >
            <span className="menu-card-icon-orb" aria-hidden="true">
              <CyberIcon
                name="district-govern"
                size={32}
                color="var(--menu-card-accent)"
                secondaryColor="var(--menu-card-accent)"
              />
            </span>
            <span className="menu-card-title">Govern</span>
            <span className="menu-card-arrow" aria-hidden="true">
              →
            </span>
          </button>

          <button
            type="button"
            className="menu-action-card cyber-bracket-card slots-hub-play-card"
            style={{ '--menu-card-accent': '#fb7185' } as React.CSSProperties}
            onClick={() => {
              triggerHaptic('medium')
              onNavigateSubTab('raid')
            }}
          >
            <span className="menu-card-icon-orb" aria-hidden="true">
              <CyberIcon
                name="district-raid"
                size={32}
                color="var(--menu-card-accent)"
                secondaryColor="var(--menu-card-accent)"
              />
            </span>
            <span className="menu-card-title">Raid</span>
            <span className="menu-card-arrow" aria-hidden="true">
              →
            </span>
          </button>

          {/* 2×2 Secondary Buttons WITHOUT Arrows */}
          <div
            className="slots-hub-grid"
            role="navigation"
            aria-label="Districts Menu"
          >
            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#22d3ee' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('upgrades')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="bolt"
                  size={26}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Upgrade</span>
            </button>

            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#fbbf24' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('style')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="palette"
                  size={26}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Style</span>
            </button>

            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#10b981' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('leaderboard')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="trophy"
                  size={26}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Leaderboard</span>
            </button>

            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#a855f7' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('guide')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="info"
                  size={26}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Guide</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= PAGE 1: BUILD (UNCLUTTERED MODAL-DRIVEN 6×6 GRID) ================= */}
      {activePage === 'build' && (
        <section
          className="panel-card cyber-bracket-card bento-card bento-card-expand dist-build-stage"
          style={
            {
              background: activeBiome?.bg,
              '--build-grid-line':
                activeBiome?.grid_line || 'rgba(52,211,153,0.24)',
              '--build-biome-accent': activeBiome?.accent || '#34d399',
            } as React.CSSProperties
          }
        >
          {/* Compact Top Bar: District Name, Telemetry Modal Trigger, Resource Pills, & Vault Harvest */}
          <div className="dist-compact-top">
            <div className="dist-top-identity-row">
              <div className="dist-title-cluster">
                <span
                  className="dist-core-dot"
                  style={{
                    background: activeCoreSkin?.accent || '#34d399',
                    boxShadow: `0 0 12px ${activeCoreSkin?.glow || 'rgba(52,211,153,0.6)'}`,
                  }}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="dist-name-btn"
                  onClick={() => {
                    setNameDraft(city.city_name)
                    setEditingName(true)
                  }}
                  title="Tap to rename district"
                >
                  <span>{city.city_name}</span>
                </button>
              </div>

              <div className="dist-top-actions">
                {city.damaged_count > 0 && (
                  <button
                    type="button"
                    className="dist-alert-pill"
                    disabled={busy || city.alloy < city.total_repair_alloy}
                    onClick={() => void handleRepair({ repairAll: true })}
                    title="Repair all damaged structures"
                  >
                    <CyberIcon name="stat-integrity" size={14} />
                    <span>
                      Repair ({city.total_repair_alloy.toLocaleString()})
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="bento-modal-trigger"
                  onClick={() => setStatsModalOpen(true)}
                >
                  <CyberIcon name="stat-prosperity" size={14} />
                  <span>Lvl {city.district_level} • Stats</span>
                </button>
              </div>
            </div>

            {/* Compact 5-Metric Icon Pill Strip */}
            <div className="dist-res-pill-bar">
              <span className="dist-res-pill" title={`+${city.alloy_per_hr}/hr`}>
                <CyberIcon name="res-alloy" size={14} color="#fb923c" />
                <strong>{city.alloy.toLocaleString()}</strong>
              </span>
              <span className="dist-res-pill" title={`+${city.data_per_hr}/hr`}>
                <CyberIcon name="res-data" size={14} color="#a78bfa" />
                <strong>{city.data_pts.toLocaleString()}</strong>
              </span>
              <span className="dist-res-pill" title={`+${city.plasma_per_hr}/hr`}>
                <CyberIcon name="res-plasma" size={14} color="#f472b6" />
                <strong>{city.plasma.toLocaleString()}</strong>
              </span>
              <span
                className="dist-res-pill"
                title={`Grid Efficiency: ${city.efficiency_pct}%`}
              >
                <CyberIcon
                  name="res-energy"
                  size={14}
                  color={city.energy_net >= 0 ? '#fbbf24' : '#fb7185'}
                />
                <strong
                  style={{
                    color: city.energy_net >= 0 ? '#fde047' : '#fb7185',
                  }}
                >
                  {city.energy_net >= 0
                    ? `+${city.energy_net}`
                    : city.energy_net}
                </strong>
              </span>
              <span
                className="dist-res-pill"
                title={`Single-Axis: ${city.symmetry_pct}% (+${city.symmetry_bonus_pct}%) • Dual-Axis Quad: ${city.quad_symmetry_pct}% (+${city.quad_symmetry_bonus_pct}%)`}
              >
                <CyberIcon name="stat-symmetry" size={14} color="#22d3ee" />
                <strong>{city.symmetry_pct}%</strong>
              </span>
            </div>

            {/* Slim Vault Harvest Row */}
            <div className="dist-slim-vault-row">
              <div className="dist-slim-vault-meter">
                <div className="dist-slim-vault-labels">
                  <span className="icon-inline-row">
                    <CyberIcon name="cxp-coin" size={13} color="#fbbf24" />
                    <span>
                      <strong>{Math.floor(liveVaultCxp).toLocaleString()}</strong>{' '}
                      / {city.vault_cap_cxp.toLocaleString()}
                    </span>
                  </span>
                  <span className="tiny-hint">
                    {harvestBurst !== null
                      ? `+${harvestBurst.toLocaleString()} Banked!`
                      : `+${city.cxp_per_hr}/hr`}
                  </span>
                </div>
                <div className="build-vault-track">
                  <div
                    className="build-vault-fill"
                    style={{ width: `${vaultFillPct}%` }}
                  />
                </div>
              </div>
              <button
                type="button"
                className="btn-primary btn-compact btn-with-icon"
                disabled={busy || liveVaultCxp < 1}
                onClick={() => void handleHarvest()}
              >
                <CyberIcon name="cxp-coin" size={14} />
                <span>Harvest</span>
              </button>
            </div>
          </div>

          {/* Optional Move/Swap Banner */}
          {moveSource && (
            <div className="dist-move-banner">
              <span>
                Tap destination tile to move/swap ({moveSource.r + 1},{' '}
                {moveSource.c + 1})
              </span>
              <button
                type="button"
                className="btn-ghost btn-xs"
                onClick={() => setMoveSource(null)}
              >
                Cancel
              </button>
            </div>
          )}

          {/* Spacious 6×6 Geometric District Grid with Dual Symmetry Axes */}
          <div className="dist-grid-center-stage">
            <div className="build-grid-wrapper dist-dual-axis-grid">
              <div className="build-symmetry-axis" aria-hidden="true" />
              <div className="build-symmetry-axis-h" aria-hidden="true" />
              <div className="build-hex-grid">
                {Array.from({ length: catalog.grid_rows }).map((_, r) =>
                  Array.from({ length: catalog.grid_cols }).map((__, c) => {
                    const tile = tileByCoord.get(`${r},${c}`)
                    const bdef = tile ? buildingMap.get(tile.type) : null
                    const isMoveSrc =
                      moveSource?.r === r && moveSource?.c === c
                    const isDamaged = Boolean(tile && tile.hp < 100)
                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        className={`build-tile-cell ${tile ? 'is-occupied' : 'is-empty'} ${tile?.is_quad_symmetric ? 'is-quad-sym' : tile?.is_symmetric ? 'is-symmetric' : ''} ${isDamaged ? 'is-damaged-tile' : ''} ${isMoveSrc ? 'is-move-src' : ''}`}
                        style={
                          bdef
                            ? ({
                                '--tile-accent': bdef.accent,
                              } as React.CSSProperties)
                            : undefined
                        }
                        onClick={() => void handleTileClick(r, c)}
                        aria-label={
                          tile && bdef
                            ? `Row ${r + 1} Col ${c + 1}: ${bdef.name} Level ${tile.level}${tile.hp < 100 ? `, ${tile.hp}% Integrity` : ''}`
                            : `Row ${r + 1} Col ${c + 1}: Empty lot — tap to construct`
                        }
                      >
                        {tile && bdef ? (
                          <>
                            <DistrictStructureArt
                              type={tile.type}
                              accent={bdef.accent}
                              level={tile.level}
                              boost={tile.boost}
                              hp={tile.hp}
                            />
                            <span className="build-tile-lvl">
                              L{tile.level}
                              {tile.boost > 0 ? `+` : ''}
                            </span>
                            {tile.is_quad_symmetric ? (
                              <span
                                className="build-tile-sym-dot is-quad-dot"
                                title="4-Way Dual-Axis Quad Symmetry Active!"
                              />
                            ) : tile.is_symmetric ? (
                              <span
                                className="build-tile-sym-dot"
                                title="Single-Axis Symmetry Active"
                              />
                            ) : null}
                            {isDamaged && (
                              <span className="dist-tile-hp-bar">
                                <span
                                  className="dist-tile-hp-fill"
                                  style={{ width: `${tile.hp}%` }}
                                />
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="build-tile-plus">+</span>
                        )}
                      </button>
                    )
                  }),
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ================= PAGE 2: GOVERN (PROJECTS, OVERCLOCK & RESEARCH) ================= */}
      {activePage === 'govern' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="district-govern" size={20} />
                <span>Govern</span>
              </h2>
              <div className="dist-inline-res-chips">
                <span className="dist-mini-chip">
                  <CyberIcon name="res-alloy" size={13} color="#fb923c" />
                  <span>{city.alloy.toLocaleString()}</span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="res-data" size={13} color="#a78bfa" />
                  <span>{city.data_pts.toLocaleString()}</span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="res-plasma" size={13} color="#f472b6" />
                  <span>{city.plasma.toLocaleString()}</span>
                </span>
              </div>
            </div>

            {city.surge_seconds_remaining > 0 && (
              <div className="dist-surge-banner">
                <CyberIcon name="bolt" size={14} color="#fde047" />
                <span>
                  High-Capacity Surge Active (+15% all yields) •{' '}
                  {formatDuration(city.surge_seconds_remaining)}
                </span>
              </div>
            )}

            <div
              className="slots-customize-tabs"
              role="tablist"
              aria-label="Governance sections"
            >
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'projects'}
                className={`slots-customize-tab ${governTab === 'projects' ? 'is-active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('projects')
                }}
              >
                <CyberIcon name="district-govern" size={18} />
                <span>Projects</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'overclock'}
                className={`slots-customize-tab ${governTab === 'overclock' ? 'is-active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('overclock')
                }}
              >
                <CyberIcon name="bolt" size={18} />
                <span>Overclock</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'research'}
                className={`slots-customize-tab ${governTab === 'research' ? 'is-active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('research')
                }}
              >
                <CyberIcon name="stat-research" size={18} />
                <span>
                  Research ({discoveredResearchCount}/{researchableList.length})
                </span>
              </button>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {governTab === 'projects' && (
              <div className="build-tech-grid">
                {catalog.govern_projects.map((p) => {
                  const maxed = p.current_level >= p.max_level
                  const canAfford =
                    !maxed &&
                    city.alloy >= p.next_alloy_cost &&
                    city.data_pts >= p.next_data_cost &&
                    city.plasma >= p.next_plasma_cost
                  return (
                    <article
                      key={p.key}
                      className="build-tech-card"
                      style={
                        { '--tile-accent': p.accent } as React.CSSProperties
                      }
                    >
                      <div className="row-between">
                        <strong>{p.name}</strong>
                        <span className="pill-badge">
                          Lvl {p.current_level}/{p.max_level}
                        </span>
                      </div>
                      <p className="tiny-hint">{p.tagline}</p>
                      <p
                        className="tiny-hint"
                        style={{ color: p.accent, fontWeight: 700 }}
                      >
                        {p.effect_label}
                      </p>
                      <div className="build-tech-pips">
                        {Array.from({ length: p.max_level }).map((_, i) => (
                          <span
                            key={i}
                            className={`build-tech-pip ${i < p.current_level ? 'is-filled' : ''}`}
                          />
                        ))}
                      </div>
                      {maxed ? (
                        <span className="pill-badge gold-pill">
                          MAX CAPACITY
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary btn-wide btn-xs"
                          disabled={busy || !canAfford}
                          onClick={() => void handleAllocateProject(p.key)}
                        >
                          Allocate (
                          {[
                            p.next_alloy_cost > 0
                              ? `${p.next_alloy_cost} Alloy`
                              : null,
                            p.next_data_cost > 0
                              ? `${p.next_data_cost} Data`
                              : null,
                            p.next_plasma_cost > 0
                              ? `${p.next_plasma_cost} Plasma`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                          )
                        </button>
                      )}
                    </article>
                  )
                })}
              </div>
            )}

            {governTab === 'overclock' && (
              <div className="dist-overclock-list">
                <p className="tiny-hint" style={{ marginBottom: '0.5rem' }}>
                  Allocate Data &amp; Plasma to specific structures on your grid
                  to permanently boost their output and defense capacity up to
                  +75% (3 tiers).
                </p>
                {city.tiles.length === 0 ? (
                  <p className="empty-hint">
                    No structures built yet — construct buildings on the Build
                    grid first.
                  </p>
                ) : (
                  <div className="build-tech-grid">
                    {city.tiles.map((t) => {
                      const bdef = buildingMap.get(t.type)
                      if (!bdef) return null
                      const maxed = t.boost >= catalog.max_tile_boost_level
                      const canAfford =
                        !maxed &&
                        city.data_pts >= t.next_boost_data_cost &&
                        city.plasma >= t.next_boost_plasma_cost
                      return (
                        <article
                          key={`${t.r}-${t.c}`}
                          className="build-tech-card dist-overclock-card"
                          style={
                            {
                              '--tile-accent': bdef.accent,
                            } as React.CSSProperties
                          }
                        >
                          <div className="dist-struct-row">
                            <div className="dist-struct-thumb">
                              <DistrictStructureArt
                                type={t.type}
                                accent={bdef.accent}
                                level={t.level}
                                boost={t.boost}
                                hp={t.hp}
                              />
                            </div>
                            <div style={{ flex: 1, minInlineSize: 0 }}>
                              <div className="row-between">
                                <strong>{bdef.name}</strong>
                                <span className="pill-badge">
                                  ({t.r + 1},{t.c + 1}) • L{t.level}
                                </span>
                              </div>
                              <div className="tiny-hint">
                                Capacity:{' '}
                                <strong style={{ color: '#fde047' }}>
                                  {100 + t.boost * 25}%
                                </strong>{' '}
                                (Tier {t.boost}/{catalog.max_tile_boost_level})
                              </div>
                            </div>
                          </div>
                          {maxed ? (
                            <span className="pill-badge gold-pill">
                              MAX OVERCLOCK (175%)
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary btn-wide btn-xs"
                              disabled={busy || !canAfford}
                              onClick={() => void handleBoostTile(t.r, t.c)}
                            >
                              Boost to {100 + (t.boost + 1) * 25}% (
                              {t.next_boost_data_cost} Data •{' '}
                              {t.next_boost_plasma_cost} Plasma)
                            </button>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {governTab === 'research' && (
              <div className="build-tech-grid">
                {researchableList.map((b) => {
                  const unlocked = unlockedSet.has(b.key)
                  const prereqUnlocked =
                    !b.requires_research ||
                    unlockedSet.has(b.requires_research)
                  const prereqName = b.requires_research
                    ? buildingMap.get(b.requires_research)?.name ||
                      b.requires_research
                    : null
                  const canAfford =
                    !unlocked &&
                    prereqUnlocked &&
                    city.data_pts >= b.research_data_cost &&
                    city.alloy >= b.research_alloy_cost
                  return (
                    <article
                      key={b.key}
                      className="build-tech-card"
                      style={
                        { '--tile-accent': b.accent } as React.CSSProperties
                      }
                    >
                      <div className="dist-struct-row">
                        <div className="dist-struct-thumb">
                          <DistrictStructureArt
                            type={b.key}
                            accent={b.accent}
                            level={5}
                          />
                        </div>
                        <div style={{ flex: 1, minInlineSize: 0 }}>
                          <div className="row-between">
                            <strong>{b.name}</strong>
                            <span className="pill-badge">
                              Tier {b.research_tier}
                            </span>
                          </div>
                          <p className="tiny-hint">{b.tagline}</p>
                        </div>
                      </div>

                      <div className="dist-stat-tags">
                        {b.cxp_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="cxp-coin" size={12} />+
                            {b.cxp_per_hr}/h
                          </span>
                        )}
                        {b.alloy_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-alloy" size={12} />+
                            {b.alloy_per_hr}/h
                          </span>
                        )}
                        {b.data_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-data" size={12} />+
                            {b.data_per_hr}/h
                          </span>
                        )}
                        {b.plasma_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-plasma" size={12} />+
                            {b.plasma_per_hr}/h
                          </span>
                        )}
                        <span className="dist-stat-tag">
                          <CyberIcon name="res-energy" size={12} />
                          {b.energy_delta >= 0
                            ? `+${b.energy_delta}`
                            : b.energy_delta}
                        </span>
                      </div>

                      <div className="dist-card-btn-row">
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          onClick={() => setPreviewBlueprint(b)}
                        >
                          Inspect
                        </button>
                        {unlocked ? (
                          <span className="pill-badge gold-pill">
                            DISCOVERED
                          </span>
                        ) : !prereqUnlocked ? (
                          <span className="tiny-hint">
                            Requires {prereqName}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            disabled={busy || !canAfford}
                            onClick={() => void handleResearch(b.key)}
                          >
                            Research ({b.research_data_cost} Data •{' '}
                            {b.research_alloy_cost} Alloy)
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= PAGE 3: RAID (MODAL-DRIVEN TACTICAL COMMAND) ================= */}
      {activePage === 'raid' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="district-raid" size={20} />
                <span>Raid</span>
              </h2>
              <span className="pill-badge">
                {city.raid_cooldown_seconds > 0
                  ? `Cooldown ${formatDuration(city.raid_cooldown_seconds)}`
                  : 'Fleet Ready'}
              </span>
            </div>

            {/* Tactical Readiness Strip */}
            <div className="dist-res-pill-bar" style={{ marginTop: '0.55rem' }}>
              <span className="dist-res-pill" title="Fleet Attack Power">
                <CyberIcon name="district-raid" size={14} color="#fb7185" />
                <strong>{city.attack_power} ATK</strong>
              </span>
              <span className="dist-res-pill" title="EMP Suppression">
                <CyberIcon name="drone-emp" size={14} color="#c084fc" />
                <strong>{city.emp_power} EMP</strong>
              </span>
              <span className="dist-res-pill" title="Active Drones / Hangar Cap">
                <CyberIcon name="drone-scout" size={14} color="#22d3ee" />
                <strong>
                  {city.total_drones}/{city.drone_cap}
                </strong>
              </span>
              <span className="dist-res-pill" title="Plasma Fuel Reserves">
                <CyberIcon name="res-plasma" size={14} color="#f472b6" />
                <strong>{city.plasma.toLocaleString()}</strong>
              </span>
              <span className="dist-res-pill" title="Data Telemetry Reserves">
                <CyberIcon name="res-data" size={14} color="#a78bfa" />
                <strong>{city.data_pts.toLocaleString()}</strong>
              </span>
            </div>

            {/* Modal Action Triggers (Keeps Raid Screen Clean on Mobile!) */}
            <div className="dist-raid-toolbar">
              <button
                type="button"
                className="btn-primary btn-compact btn-with-icon"
                onClick={() => setHangarModalOpen(true)}
              >
                <CyberIcon name="drone-scout" size={15} />
                <span>
                  Fleet ({city.total_drones}/{city.drone_cap})
                </span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-compact btn-with-icon"
                onClick={() => setShieldModalOpen(true)}
              >
                <CyberIcon name="shield" size={15} />
                <span>
                  {city.shield_seconds_remaining > 0
                    ? formatDuration(city.shield_seconds_remaining)
                    : 'Shield'}
                </span>
              </button>
              <button
                type="button"
                className="btn-ghost btn-compact btn-with-icon"
                onClick={() => setRaidLogsOpen(true)}
              >
                <CyberIcon name="history" size={15} />
                <span>Reports ({data.raid_logs.length})</span>
              </button>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {data.raid_targets.length === 0 ? (
              <p className="empty-hint">
                No rival districts founded yet — invite @symmcity citizens to
                play Districts!
              </p>
            ) : (
              <div className="dist-rival-stack">
                {data.raid_targets.map((t) => {
                  const shielded = t.shield_seconds_remaining > 0
                  const canPrep =
                    !shielded &&
                    city.raid_cooldown_seconds <= 0 &&
                    city.total_drones > 0
                  return (
                    <article key={t.user_id} className="build-target-row">
                      <div className="build-target-info">
                        <div className="icon-inline-row">
                          <strong>{t.display_name}</strong>
                          <span className="pill-badge">
                            Lvl {t.district_level}
                          </span>
                        </div>
                        <span className="tiny-hint">
                          {t.city_name} • Def {t.defense_power} PWR • Sym{' '}
                          {t.symmetry_pct}%
                        </span>
                        <div className="dist-stat-tags">
                          <span className="dist-stat-tag">
                            <CyberIcon name="cxp-coin" size={12} />~
                            {t.est_vault_cxp.toLocaleString()}
                          </span>
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-alloy" size={12} />~
                            {t.est_alloy.toLocaleString()}
                          </span>
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-data" size={12} />~
                            {(t.est_data ?? 0).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <div className="build-target-actions">
                        <button
                          type="button"
                          className="btn-ghost btn-xs"
                          disabled={busy}
                          onClick={() => void handleScoutCity(t.user_id)}
                        >
                          Scout
                        </button>
                        <button
                          type="button"
                          className="btn-primary btn-xs"
                          disabled={busy || !canPrep}
                          onClick={() => setRaidBriefTarget(t)}
                        >
                          {shielded
                            ? formatDuration(t.shield_seconds_remaining)
                            : 'Strike'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= PAGE 4: UPGRADE (PERMANENT TECH LAB) ================= */}
      {activePage === 'upgrades' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="bolt" size={20} />
                <span>Upgrade</span>
              </h2>
              <span className="dist-mini-chip">
                <CyberIcon name="res-alloy" size={14} color="#fb923c" />
                <span>{city.alloy.toLocaleString()} Alloy</span>
              </span>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            <div className="build-tech-grid">
              {catalog.tech_upgrades.map((t) => {
                const maxed = t.current_level >= t.max_level
                const canAfford =
                  !maxed &&
                  user.cxp >= t.next_cxp_cost &&
                  city.alloy >= t.next_alloy_cost
                return (
                  <article
                    key={t.key}
                    className="build-tech-card"
                    style={
                      { '--tile-accent': t.accent } as React.CSSProperties
                    }
                  >
                    <div className="row-between">
                      <strong>{t.name}</strong>
                      <span className="pill-badge">
                        Lvl {t.current_level}/{t.max_level}
                      </span>
                    </div>
                    <p className="tiny-hint">{t.effect_label}</p>
                    <div className="build-tech-pips">
                      {Array.from({ length: t.max_level }).map((_, i) => (
                        <span
                          key={i}
                          className={`build-tech-pip ${i < t.current_level ? 'is-filled' : ''}`}
                        />
                      ))}
                    </div>
                    {maxed ? (
                      <span className="pill-badge gold-pill">MAXED</span>
                    ) : (
                      <button
                        type="button"
                        className="btn-primary btn-wide btn-xs"
                        disabled={busy || !canAfford}
                        onClick={() => void handleBuyTech(t.key)}
                      >
                        Upgrade ({t.next_cxp_cost.toLocaleString()} CXP •{' '}
                        {t.next_alloy_cost.toLocaleString()} Alloy)
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* ================= PAGE 5: STYLE (BIOMES & NEXUS CORES) ================= */}
      {activePage === 'style' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="palette" size={20} />
                <span>Style</span>
              </h2>
              <span className="pill-badge">
                {styleSection === 'biomes'
                  ? `${city.unlocked_biomes.length}/${catalog.biomes.length} Biomes`
                  : `${city.unlocked_cores.length}/${catalog.core_skins.length} Cores`}
              </span>
            </div>

            <div
              className="slots-customize-tabs"
              style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
              role="tablist"
              aria-label="District style categories"
            >
              <button
                type="button"
                role="tab"
                aria-selected={styleSection === 'biomes'}
                className={`slots-customize-tab ${styleSection === 'biomes' ? 'is-active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setStyleSection('biomes')
                }}
              >
                <CyberIcon name="district-build" size={19} />
                <span>Grid Biomes ({catalog.biomes.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={styleSection === 'cores'}
                className={`slots-customize-tab ${styleSection === 'cores' ? 'is-active' : ''}`}
                onClick={() => {
                  triggerHaptic('select')
                  setStyleSection('cores')
                }}
              >
                <CyberIcon name="crystal" size={19} />
                <span>Nexus Cores ({catalog.core_skins.length})</span>
              </button>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {styleSection === 'biomes' ? (
              <div className="build-cosmetic-grid">
                {catalog.biomes.map((b) => {
                  const unlocked = city.unlocked_biomes.includes(b.key)
                  const equipped = city.equipped_biome === b.key
                  const canAfford = user.cxp >= b.cost_cxp
                  return (
                    <article
                      key={b.key}
                      className={`build-cosmetic-card ${equipped ? 'is-equipped' : ''}`}
                      style={{ background: b.bg, borderColor: b.accent }}
                    >
                      <div className="row-between">
                        <strong style={{ color: b.accent }}>{b.name}</strong>
                        <span className="pill-badge">{b.tier}</span>
                      </div>
                      <p className="tiny-hint">{b.tagline}</p>
                      <button
                        type="button"
                        className={
                          equipped
                            ? 'btn-secondary btn-xs'
                            : 'btn-primary btn-xs'
                        }
                        disabled={
                          busy || equipped || (!unlocked && !canAfford)
                        }
                        onClick={() =>
                          void handleSelectCosmetic('biome', b.key)
                        }
                      >
                        {equipped
                          ? 'Equipped'
                          : unlocked
                            ? 'Equip Biome'
                            : `Unlock (${b.cost_cxp.toLocaleString()} CXP)`}
                      </button>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="build-cosmetic-grid">
                {catalog.core_skins.map((c) => {
                  const unlocked = city.unlocked_cores.includes(c.key)
                  const equipped = city.equipped_core === c.key
                  const canAfford = user.cxp >= c.cost_cxp
                  return (
                    <article
                      key={c.key}
                      className={`build-cosmetic-card ${equipped ? 'is-equipped' : ''}`}
                      style={{ borderColor: c.accent }}
                    >
                      <div className="build-core-preview-row">
                        <span
                          className="slots-sfx-badge-orb"
                          style={{
                            borderColor: c.accent,
                            boxShadow: `0 0 16px ${c.glow}`,
                          }}
                          aria-hidden="true"
                        >
                          <CyberIcon
                            name="crystal"
                            size={22}
                            color={c.accent}
                            secondaryColor={c.accent}
                          />
                        </span>
                        <div>
                          <strong style={{ color: c.accent }}>{c.name}</strong>
                          <p className="tiny-hint">{c.tagline}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={
                          equipped
                            ? 'btn-secondary btn-xs'
                            : 'btn-primary btn-xs'
                        }
                        disabled={
                          busy || equipped || (!unlocked && !canAfford)
                        }
                        onClick={() =>
                          void handleSelectCosmetic('core', c.key)
                        }
                      >
                        {equipped
                          ? 'Equipped'
                          : unlocked
                            ? 'Equip Core'
                            : `Unlock (${c.cost_cxp.toLocaleString()} CXP)`}
                      </button>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= PAGE 6: LEADERBOARD ================= */}
      {activePage === 'leaderboard' && (
        <div className="bento-stage bento-fit">
          <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
            <div className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="trophy" size={20} />
                  <span>Leaderboard</span>
                </h2>
                <span className="pill-badge">
                  {data.leaderboard.length} Mayors
                </span>
              </div>
            </div>

            {data.leaderboard.length === 0 ? (
              <p className="empty-hint">
                No districts built yet — place your first structures to claim
                #1!
              </p>
            ) : (
              <div className="leaderboard-list bento-scroll-body slots-subpage-scroll">
                {data.leaderboard.map((row, idx) => (
                  <div
                    key={row.user_id}
                    className={`lb-row ${Number(row.user_id) === Number(myUserId) ? 'lb-me' : ''}`}
                  >
                    <span className="lb-rank">
                      {idx === 0 ? (
                        <CyberIcon name="rank-1" size={20} />
                      ) : idx === 1 ? (
                        <CyberIcon name="rank-2" size={20} />
                      ) : idx === 2 ? (
                        <CyberIcon name="rank-3" size={20} />
                      ) : (
                        `#${idx + 1}`
                      )}
                    </span>
                    <CitizenAvatar
                      userId={row.user_id}
                      name={row.display_name}
                      size={32}
                    />
                    <div className="lb-user">
                      <div className="lb-name">
                        {onOpenProfile ? (
                          <button
                            type="button"
                            className="inline-profile-link-btn"
                            onClick={() => onOpenProfile(row.user_id)}
                          >
                            {row.display_name}
                          </button>
                        ) : (
                          row.display_name
                        )}
                      </div>
                      <div className="lb-sub">
                        {row.city_name} • Lvl {row.district_level} • Sym{' '}
                        {row.symmetry_pct}% • {row.raid_wins} Raids
                      </div>
                    </div>
                    <div className="lb-record">
                      <strong>{row.prosperity_score.toLocaleString()} PTS</strong>
                      <span>
                        +{row.total_cxp_harvested.toLocaleString()} CXP
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ================= PAGE 7: GUIDE ================= */}
      {activePage === 'guide' && (
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="info" size={20} />
                <span>Guide</span>
              </h2>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            <div className="slots-howto-stack">
              <article className="slots-howto-card">
                <h3>Overview</h3>
                <p>
                  Districts is a city-building, governance, and tactical raid
                  game played on a 6×6 grid. You place geometric structures on
                  tiles to produce resources passively over time, invest those
                  resources in <strong>Govern</strong> to discover new
                  blueprints and boost capacities, and assemble drone fleets in{' '}
                  <strong>Raid</strong> to attack rival districts or defend your
                  own.
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>District Resources</h3>
                <p>
                  Your district manages five core values: <strong>CXP</strong>{' '}
                  (accumulates in your District Vault until you press Harvest to
                  bank it into your main wallet), <strong>Alloy</strong>{' '}
                  (structural metal used to construct, upgrade, and repair
                  buildings), <strong>Data</strong> (used to research new
                  blueprints, run civic projects, and execute telemetry-assisted
                  raids), <strong>Plasma</strong> (high-density fuel required to
                  train drones, launch raid sorties, and overclock structures),
                  and <strong>Energy</strong> (a live grid balance — keeping net
                  Energy positive increases production efficiency up to 110%,
                  while an Energy deficit reduces output).
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Build: Construction, Inspection &amp; Moving</h3>
                <p>
                  On the <strong>Build</strong> screen, tap any empty tile to
                  open the construction modal, or tap any existing structure to
                  inspect its hourly output, upgrade its level (up to Level 10),
                  repair damage, or move/swap it to another tile for free.
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Single-Axis &amp; Dual-Axis Quad Symmetry</h3>
                <p>
                  Two glowing mirror lines divide the 6×6 grid vertically (left
                  to right) and horizontally (top to bottom). Placing the same
                  structure type in mirrored positions across either axis grants
                  a Single-Axis Symmetry bonus (+15% base yield and +18%
                  defense). Mirroring the same structure across{' '}
                  <strong>both axes</strong> simultaneously (all four symmetric
                  quadrants) unlocks <strong>Dual-Axis Quad Symmetry</strong>{' '}
                  (+42% base yield and +35% defense), marked with a gold corner
                  indicator.
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Adjacency Synergies &amp; Layout Archetypes</h3>
                <p>
                  Every structure lists complementary neighbor structures. Each
                  matching orthogonal neighbor (up, down, left, or right) adds a
                  direct output bonus. Multiple district strategies are viable,
                  including Quad-Symmetry commerce cities, high-Data science
                  citadels, Plasma-fueled raid fortresses, and heavy Aegis
                  bastions that farm salvage from attackers.
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Govern: Civic Projects &amp; Structure Overclocking</h3>
                <p>
                  In <strong>Govern → Projects</strong>, you allocate Alloy,
                  Data, and Plasma into four district-wide programs that
                  permanently raise production, vault capacity, defense, or
                  dual-axis resonance (Grid Overdrive also triggers a 4-hour
                  +15% High-Capacity Surge, and Fortification Mandate restores
                  +20% HP to damaged structures). In{' '}
                  <strong>Govern → Overclock</strong>, you allocate Data and
                  Plasma to individual tiles to raise a specific structure&apos;s
                  capacity to 125%, 150%, or 175%.
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Govern: Blueprint Research</h3>
                <p>
                  You begin with 8 starter structures. Building{' '}
                  <strong>Research Labs</strong> generates Data, which you spend
                  in <strong>Govern → Research</strong> alongside Alloy to
                  permanently unlock 8 advanced Tier 1–3 structures (such as
                  Drone Hangars, Nano-Fabricators, Shield &amp; Repair Domes,
                  Symmetry Obelisks, Orbital Skyhooks, and Harmonic Citadels).
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Raid: Fleet Training, Fuel &amp; Strike Doctrines</h3>
                <p>
                  In <strong>Raid</strong>, open <strong>Fleet</strong> to train
                  Scout Drones (high loot extraction), EMP Strikers (Wave 1
                  turret suppression), and Siege Mechs (high breach power and
                  structural damage) using CXP, Alloy, and Plasma. Launching a
                  raid against a rival requires Plasma fuel and lets you choose
                  between three Strike Doctrines: <strong>Vault Siphon</strong>{' '}
                  (extra CXP &amp; Data loot),{' '}
                  <strong>EMP Telemetry Blitz</strong> (spends Data to suppress
                  turrets and reduce casualties), or{' '}
                  <strong>Siege Bombardment</strong> (extra attack power, Alloy
                  plunder, and heavy building damage).
                </p>
              </article>

              <article className="slots-howto-card">
                <h3>Structural Damage, Repairs &amp; Peace Shields</h3>
                <p>
                  Successful raids (and heavy Siege Bombardments) damage 1 to 4
                  structures in the defending district, lowering their integrity
                  (HP). Damaged structures run at reduced efficiency (down to
                  50% minimum) until repaired with Alloy. Placing{' '}
                  <strong>Aegis Plasma Turrets</strong> next to key structures
                  reduces incoming structural damage by 35%, and{' '}
                  <strong>Nano-Fabricators</strong> /{' '}
                  <strong>Shield &amp; Repair Domes</strong> lower repair costs.
                  Being successfully raided grants an automatic 8-hour Peace
                  Shield, or you can purchase a 12-hour Peace Shield manually
                  (launching a raid drops your active shield).
                </p>
              </article>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
       *  MODALS (KEEPING MOBILE SCREENS CLEAN & UNCLUTTERED)
       * ===================================================================== */}

      {/* 1. CONSTRUCT OR INSPECT TILE MODAL */}
      <CyberDialog
        open={Boolean(modalCoord)}
        onClose={() => setModalCoord(null)}
        wide={!modalTile}
        badge={
          modalCoord ? (
            <span className="pill-badge">
              Tile ({modalCoord.r + 1}, {modalCoord.c + 1})
              {modalTile ? ` • Level ${modalTile.level}` : ' • Empty Lot'}
            </span>
          ) : undefined
        }
        title={
          modalTile && modalDef
            ? modalDef.name
            : 'Construct Structure'
        }
      >
        {modalCoord && modalTile && modalDef ? (
          <div className="dist-inspector-modal-body">
            <div className="dist-struct-hero">
              <div className="dist-struct-hero-svg">
                <DistrictStructureArt
                  type={modalTile.type}
                  accent={modalDef.accent}
                  level={modalTile.level}
                  boost={modalTile.boost}
                  hp={modalTile.hp}
                  size={68}
                />
              </div>
              <div style={{ flex: 1, minInlineSize: 0 }}>
                <p className="tiny-hint">{modalDef.tagline}</p>
                <div className="dist-stat-tags" style={{ marginTop: '0.4rem' }}>
                  <span className="dist-stat-tag">
                    <CyberIcon name="stat-integrity" size={12} />
                    HP {modalTile.hp}%
                  </span>
                  <span className="dist-stat-tag">
                    <CyberIcon name="bolt" size={12} />
                    Cap {100 + modalTile.boost * 25}%
                  </span>
                  <span className="dist-stat-tag">
                    <CyberIcon name="stat-symmetry" size={12} />
                    {modalTile.is_quad_symmetric
                      ? 'Dual-Axis Quad!'
                      : modalTile.is_symmetric
                        ? '1-Axis Sym'
                        : 'Unsymmetrical'}{' '}
                    • {modalTile.synergy_hits} Adj
                  </span>
                </div>
              </div>
            </div>

            <div className="build-tile-stats-grid">
              <div className="build-mini-stat">
                <span className="icon-inline-row">
                  <CyberIcon name="cxp-coin" size={12} />
                  <span>CXP/hr</span>
                </span>
                <strong>+{modalTile.cxp_per_hr}</strong>
              </div>
              <div className="build-mini-stat">
                <span className="icon-inline-row">
                  <CyberIcon name="res-alloy" size={12} />
                  <span>Alloy/hr</span>
                </span>
                <strong>+{modalTile.alloy_per_hr}</strong>
              </div>
              <div className="build-mini-stat">
                <span className="icon-inline-row">
                  <CyberIcon name="res-data" size={12} />
                  <span>Data/hr</span>
                </span>
                <strong>+{modalTile.data_per_hr}</strong>
              </div>
              <div className="build-mini-stat">
                <span className="icon-inline-row">
                  <CyberIcon name="res-plasma" size={12} />
                  <span>Plasma/hr</span>
                </span>
                <strong>+{modalTile.plasma_per_hr}</strong>
              </div>
            </div>

            {modalTile.hp < 100 && (
              <button
                type="button"
                className="btn-secondary btn-wide btn-with-icon"
                disabled={busy || city.alloy < modalTile.repair_cost_alloy}
                onClick={() =>
                  void handleRepair({ r: modalCoord.r, c: modalCoord.c })
                }
              >
                <CyberIcon name="stat-integrity" size={15} />
                <span>
                  Repair to 100% ({modalTile.repair_cost_alloy.toLocaleString()}{' '}
                  Alloy)
                </span>
              </button>
            )}

            {modalTile.level < catalog.max_building_level ? (
              (() => {
                const nextCost = calcUpgradeCost(
                  modalDef,
                  modalTile.level + 1,
                )
                const canAfford =
                  user.cxp >= nextCost.cxp && city.alloy >= nextCost.alloy
                return (
                  <button
                    type="button"
                    className="btn-primary btn-wide"
                    disabled={busy || !canAfford}
                    onClick={() => void handleUpgradeTile()}
                  >
                    Upgrade to Lvl {modalTile.level + 1} (
                    {nextCost.cxp.toLocaleString()} CXP •{' '}
                    {nextCost.alloy.toLocaleString()} Alloy)
                  </button>
                )
              })()
            ) : (
              <div className="pill-badge gold-pill">MAX LEVEL 10</div>
            )}

            {modalTile.boost < catalog.max_tile_boost_level && (
              <button
                type="button"
                className="btn-secondary btn-wide"
                disabled={
                  busy ||
                  city.data_pts < modalTile.next_boost_data_cost ||
                  city.plasma < modalTile.next_boost_plasma_cost
                }
                onClick={() =>
                  void handleBoostTile(modalCoord.r, modalCoord.c)
                }
              >
                Overclock to {100 + (modalTile.boost + 1) * 25}% (
                {modalTile.next_boost_data_cost} Data •{' '}
                {modalTile.next_boost_plasma_cost} Plasma)
              </button>
            )}

            <div className="build-tile-action-row">
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => {
                  triggerHaptic('select')
                  setMoveSource(modalCoord)
                  setModalCoord(null)
                }}
              >
                Move / Swap
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={busy}
                onClick={() => void handleDemolishTile()}
              >
                Demolish (+50% Alloy)
              </button>
            </div>
          </div>
        ) : modalCoord ? (
          <div className="dist-construct-modal-body">
            <div className="filter-scroll-row">
              <button
                type="button"
                className={`mini-filter-btn ${buildCatFilter === 'all' ? 'active' : ''}`}
                onClick={() => setBuildCatFilter('all')}
              >
                All ({catalog.buildings.length})
              </button>
              {catalog.categories.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  className={`mini-filter-btn ${buildCatFilter === cat.key ? 'active' : ''}`}
                  onClick={() => setBuildCatFilter(cat.key)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="dist-modal-catalog-list">
              {unlockedConstructList.map((b) => {
                const canAfford =
                  user.cxp >= b.base_cxp_cost &&
                  city.alloy >= b.base_alloy_cost
                return (
                  <article
                    key={b.key}
                    className="build-catalog-card"
                    style={
                      { '--tile-accent': b.accent } as React.CSSProperties
                    }
                  >
                    <div className="build-cat-icon">
                      <DistrictStructureArt
                        type={b.key}
                        accent={b.accent}
                        level={1}
                      />
                    </div>
                    <div className="build-cat-info">
                      <strong>{b.name}</strong>
                      <span className="tiny-hint">{b.tagline}</span>
                      <div className="dist-stat-tags">
                        {b.cxp_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="cxp-coin" size={11} />+
                            {b.cxp_per_hr}/h
                          </span>
                        )}
                        {b.alloy_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-alloy" size={11} />+
                            {b.alloy_per_hr}/h
                          </span>
                        )}
                        {b.data_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-data" size={11} />+
                            {b.data_per_hr}/h
                          </span>
                        )}
                        {b.plasma_per_hr > 0 && (
                          <span className="dist-stat-tag">
                            <CyberIcon name="res-plasma" size={11} />+
                            {b.plasma_per_hr}/h
                          </span>
                        )}
                        <span className="dist-stat-tag">
                          <CyberIcon name="res-energy" size={11} />
                          {b.energy_delta >= 0
                            ? `+${b.energy_delta}`
                            : b.energy_delta}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary btn-xs"
                      disabled={busy || !canAfford}
                      onClick={() => void handleConstruct(b.key)}
                    >
                      {b.base_cxp_cost} CXP
                      <br />
                      {b.base_alloy_cost} Alloy
                    </button>
                  </article>
                )
              })}

              {lockedConstructList.length > 0 && (
                <div className="dist-locked-research-note">
                  <span>
                    {lockedConstructList.length} advanced blueprint(s) awaiting
                    discovery.
                  </span>
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    onClick={() => {
                      setModalCoord(null)
                      setGovernTab('research')
                      onNavigateSubTab('govern')
                    }}
                  >
                    Open Research →
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </CyberDialog>

      {/* 2. DISTRICT TELEMETRY & STATS MODAL */}
      <CyberDialog
        open={statsModalOpen}
        onClose={() => setStatsModalOpen(false)}
        badge={
          <span className="pill-badge">
            District Level {city.district_level} • {city.building_count}/36 Tiles
          </span>
        }
        title={`${city.city_name} Telemetry`}
      >
        <div className="dist-telemetry-grid">
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="stat-prosperity" size={13} color="#fde047" />
              <span>Prosperity</span>
            </span>
            <strong>{city.prosperity_score.toLocaleString()}</strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="res-pop" size={13} color="#34d399" />
              <span>Population</span>
            </span>
            <strong>{city.population.toLocaleString()}</strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="stat-symmetry" size={13} color="#22d3ee" />
              <span>1-Axis Symmetry</span>
            </span>
            <strong>
              {city.symmetry_pct}% (+{city.symmetry_bonus_pct}%)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="stat-symmetry" size={13} color="#fde047" />
              <span>Dual-Axis Quad</span>
            </span>
            <strong>
              {city.quad_symmetry_pct}% (+{city.quad_symmetry_bonus_pct}%)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="res-alloy" size={13} color="#fb923c" />
              <span>Alloy</span>
            </span>
            <strong>
              {city.alloy.toLocaleString()}/{city.alloy_cap.toLocaleString()} (+
              {city.alloy_per_hr}/h)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="res-data" size={13} color="#a78bfa" />
              <span>Data</span>
            </span>
            <strong>
              {city.data_pts.toLocaleString()}/{city.data_cap.toLocaleString()}{' '}
              (+{city.data_per_hr}/h)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="res-plasma" size={13} color="#f472b6" />
              <span>Plasma</span>
            </span>
            <strong>
              {city.plasma.toLocaleString()}/{city.plasma_cap.toLocaleString()}{' '}
              (+{city.plasma_per_hr}/h)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="res-energy" size={13} color="#fbbf24" />
              <span>Energy Grid</span>
            </span>
            <strong>
              +{city.energy_prod} / -{city.energy_used} ({city.efficiency_pct}%
              Eff)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="shield" size={13} color="#38bdf8" />
              <span>Defense Power</span>
            </span>
            <strong>
              {city.defense_power} PWR (-{city.damage_shield_pct}% Raid Dmg)
            </strong>
          </div>
          <div className="build-mini-stat">
            <span className="icon-inline-row">
              <CyberIcon name="district-raid" size={13} color="#fb7185" />
              <span>Record</span>
            </span>
            <strong>
              {city.raid_wins}W / {city.defenses_won} Defended
            </strong>
          </div>
        </div>
      </CyberDialog>

      {/* 3. BLUEPRINT PREVIEW MODAL (GOVERN -> RESEARCH) */}
      <CyberDialog
        open={Boolean(previewBlueprint)}
        onClose={() => setPreviewBlueprint(null)}
        badge={
          previewBlueprint ? (
            <span className="pill-badge">
              Tier {previewBlueprint.research_tier} Blueprint
            </span>
          ) : undefined
        }
        title={previewBlueprint?.name || 'Blueprint Details'}
      >
        {previewBlueprint && (
          <div className="dist-inspector-modal-body">
            <div className="dist-struct-hero">
              <div className="dist-struct-hero-svg">
                <DistrictStructureArt
                  type={previewBlueprint.key}
                  accent={previewBlueprint.accent}
                  level={7}
                  size={72}
                />
              </div>
              <p className="tiny-hint">{previewBlueprint.tagline}</p>
            </div>
            <div className="tiny-hint">
              <strong>Build Cost:</strong> {previewBlueprint.base_cxp_cost} CXP
              + {previewBlueprint.base_alloy_cost} Alloy
            </div>
            <div className="tiny-hint">
              <strong>Synergizes With:</strong>{' '}
              {previewBlueprint.synergy_with
                .map((k) => buildingMap.get(k)?.name || k)
                .join(', ')}
            </div>
          </div>
        )}
      </CyberDialog>

      {/* 4. DRONE HANGAR & TRAINING MODAL (RAID) */}
      <CyberDialog
        open={hangarModalOpen}
        onClose={() => setHangarModalOpen(false)}
        wide
        badge={
          <span className="pill-badge">
            Fleet {city.total_drones}/{city.drone_cap} • ATK {city.attack_power}{' '}
            • EMP {city.emp_power}
          </span>
        }
        title="Drone Hangar"
      >
        <div className="build-drone-grid">
          {catalog.drones.map((unit) => {
            const owned = city.drones[unit.key] ?? 0
            const freeSlots = Math.max(0, city.drone_cap - city.total_drones)
            const pCost = unit.plasma_cost ?? 0
            const can1 =
              freeSlots >= 1 &&
              user.cxp >= unit.cxp_cost &&
              city.alloy >= unit.alloy_cost &&
              city.plasma >= pCost
            const can3 =
              freeSlots >= 3 &&
              user.cxp >= unit.cxp_cost * 3 &&
              city.alloy >= unit.alloy_cost * 3 &&
              city.plasma >= pCost * 3
            return (
              <article
                key={unit.key}
                className="build-drone-card"
                style={{ '--tile-accent': unit.accent } as React.CSSProperties}
              >
                <span
                  className="slots-sfx-badge-orb"
                  style={{ borderColor: unit.accent }}
                  aria-hidden="true"
                >
                  <CyberIcon
                    name={DRONE_ICON_NAMES[unit.key]}
                    size={24}
                    color={unit.accent}
                    secondaryColor={unit.accent}
                  />
                </span>
                <div className="build-drone-meta">
                  <div className="row-between">
                    <strong>{unit.name}</strong>
                    <span className="pill-badge">×{owned}</span>
                  </div>
                  <p className="tiny-hint">{unit.tagline}</p>
                  <div className="tiny-hint">
                    ATK {unit.attack} • EMP {unit.emp_power} • {unit.cxp_cost}{' '}
                    CXP + {unit.alloy_cost} Alloy + {pCost} Plasma
                  </div>
                </div>
                <div className="build-drone-btns">
                  <button
                    type="button"
                    className="btn-primary btn-xs"
                    disabled={busy || !can1}
                    onClick={() => void handleTrainDrone(unit.key, 1)}
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-xs"
                    disabled={busy || !can3}
                    onClick={() => void handleTrainDrone(unit.key, 3)}
                  >
                    +3
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </CyberDialog>

      {/* 5. PEACE SHIELD MODAL (RAID) */}
      <CyberDialog
        open={shieldModalOpen}
        onClose={() => setShieldModalOpen(false)}
        badge={<span className="pill-badge">Aegis Perimeter</span>}
        title="District Peace Shield"
        footer={
          <button
            type="button"
            className="btn-primary btn-wide"
            disabled={busy || user.cxp < catalog.peace_shield_cost_cxp}
            onClick={() => void handleActivateShield()}
          >
            Activate {catalog.peace_shield_hours}h Shield (
            {catalog.peace_shield_cost_cxp.toLocaleString()} CXP)
          </button>
        }
      >
        <p className="muted-copy">
          {city.shield_seconds_remaining > 0
            ? `Your district is currently protected for ${formatDuration(city.shield_seconds_remaining)}. Re-activating resets the full ${catalog.peace_shield_hours}-hour duration.`
            : `Protects your Vault resources and structures from hostile raids for ${catalog.peace_shield_hours} hours. Launching an offensive raid drops your active shield.`}
        </p>
      </CyberDialog>

      {/* 6. TACTICAL STRIKE BRIEFING MODAL (DOCTRINE & FUEL SELECTION) */}
      <CyberDialog
        open={Boolean(raidBriefTarget)}
        onClose={() => setRaidBriefTarget(null)}
        badge={
          raidBriefTarget ? (
            <span className="pill-badge">
              Your {city.attack_power} ATK vs {raidBriefTarget.defense_power}{' '}
              DEF
            </span>
          ) : undefined
        }
        title={
          raidBriefTarget
            ? `Strike ${raidBriefTarget.display_name}`
            : 'Strike Briefing'
        }
        footer={
          raidBriefTarget && activeDoctrineDef ? (
            <button
              type="button"
              className="btn-primary btn-wide"
              disabled={
                busy ||
                city.plasma < activeDoctrineDef.launch_plasma_cost ||
                city.data_pts < activeDoctrineDef.launch_data_cost
              }
              onClick={() => void handleLaunchRaid()}
            >
              Launch {activeDoctrineDef.name} (
              {activeDoctrineDef.launch_plasma_cost} Plasma
              {activeDoctrineDef.launch_data_cost > 0
                ? ` • ${activeDoctrineDef.launch_data_cost} Data`
                : ''}
              )
            </button>
          ) : undefined
        }
      >
        {raidBriefTarget && (
          <div className="dist-inspector-modal-body">
            <div className="tiny-hint">
              Est. Loot Pool: ~{raidBriefTarget.est_vault_cxp.toLocaleString()}{' '}
              CXP • ~{raidBriefTarget.est_alloy.toLocaleString()} Alloy • ~
              {(raidBriefTarget.est_data ?? 0).toLocaleString()} Data
            </div>
            <div className="dist-doctrine-list">
              {(catalog.raid_doctrines ?? []).map((doc) => {
                const active = selectedDoctrine === doc.key
                const affordable =
                  city.plasma >= doc.launch_plasma_cost &&
                  city.data_pts >= doc.launch_data_cost
                return (
                  <button
                    key={doc.key}
                    type="button"
                    className={`dist-doctrine-card ${active ? 'is-active' : ''}`}
                    style={
                      { '--tile-accent': doc.accent } as React.CSSProperties
                    }
                    onClick={() => setSelectedDoctrine(doc.key)}
                  >
                    <div className="row-between">
                      <strong style={{ color: doc.accent }}>{doc.name}</strong>
                      <span className="pill-badge">
                        {doc.launch_plasma_cost} Plasma
                        {doc.launch_data_cost > 0
                          ? ` + ${doc.launch_data_cost} Data`
                          : ''}
                      </span>
                    </div>
                    <p className="tiny-hint">{doc.tagline}</p>
                    {!affordable && (
                      <span className="tiny-hint" style={{ color: '#fb7185' }}>
                        Insufficient fuel/telemetry reserves
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </CyberDialog>

      {/* 7. RENAME DISTRICT MODAL */}
      <CyberDialog
        open={editingName}
        onClose={() => setEditingName(false)}
        badge={<span className="pill-badge">District Identity</span>}
        title="Rename District"
        footer={
          <>
            <button
              type="button"
              className="btn-ghost btn-compact"
              onClick={() => setEditingName(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary btn-compact"
              disabled={busy || nameDraft.trim().length < 2}
              onClick={() => void handleSaveName()}
            >
              Save Name
            </button>
          </>
        }
      >
        <label className="control-group-block">
          <span className="control-group-label">
            District Name (max 32 chars)
          </span>
          <input
            type="text"
            className="text-search-input"
            maxLength={32}
            autoFocus
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleSaveName()
              }
            }}
          />
        </label>
      </CyberDialog>

      {/* 8. RECENT BATTLE REPORTS MODAL */}
      <CyberDialog
        open={raidLogsOpen}
        onClose={() => setRaidLogsOpen(false)}
        badge={
          <span className="pill-badge">
            {data.raid_logs.length} Recent Skirmishes
          </span>
        }
        title="Recent Battle Reports"
      >
        {data.raid_logs.length === 0 ? (
          <p className="muted-copy">No raid skirmishes recorded yet.</p>
        ) : (
          data.raid_logs.map((lg) => {
            const iAttacked = lg.attacker_id === myUserId
            const iWon =
              (iAttacked && lg.attacker_won) ||
              (!iAttacked && !lg.attacker_won)
            return (
              <div
                key={lg.id}
                className={`build-log-row ${iWon ? 'is-win' : 'is-loss'}`}
              >
                <div>
                  <strong>
                    {iAttacked
                      ? `Raided ${lg.defender_name}`
                      : `Defended vs. ${lg.attacker_name}`}
                  </strong>
                  <div className="tiny-hint">
                    {lg.attacker_won
                      ? `Breach! +${(lg.cxp_looted + lg.victory_bonus_cxp).toLocaleString()} CXP • +${lg.alloy_looted.toLocaleString()} Alloy`
                      : `Repelled! Defender salvaged +${lg.salvage_alloy.toLocaleString()} Alloy`}
                  </div>
                </div>
                <span className="pill-badge">{iWon ? 'VICTORY' : 'DEFEAT'}</span>
              </div>
            )
          })
        )}
      </CyberDialog>

      {/* 9. 3-WAVE BATTLE REPORT MODAL (WITH STRUCTURAL DAMAGE LIST) */}
      <CyberDialog
        open={Boolean(battleReport)}
        onClose={() => setBattleReport(null)}
        badge={
          battleReport ? (
            <span
              className={`pill-badge ${battleReport.result.attacker_won ? 'gold-pill' : ''}`}
            >
              {battleReport.result.attacker_won
                ? 'RAID VICTORY!'
                : 'RAID REPELLED'}
            </span>
          ) : undefined
        }
        title={
          battleReport
            ? `Raid vs. ${battleReport.defender_name}`
            : 'Battle Report'
        }
        footer={
          <button
            type="button"
            className="btn-primary btn-wide"
            onClick={() => setBattleReport(null)}
          >
            Close Report
          </button>
        }
      >
        {battleReport && (
          <div className="build-battle-waves" style={{ marginBlock: 0 }}>
            {battleReport.result.waves.map((w) => (
              <div key={w.wave} className="build-wave-card">
                <strong>{w.title}</strong>
                <p className="tiny-hint">{w.detail}</p>
              </div>
            ))}
            {(battleReport.result.damaged_structures ?? []).length > 0 && (
              <div className="build-wave-card">
                <strong>Structural Bombardment</strong>
                {(battleReport.result.damaged_structures ?? []).map((ds, i) => (
                  <div key={i} className="tiny-hint">
                    • {ds.name} ({ds.r + 1},{ds.c + 1}): {ds.hp_before}% →{' '}
                    {ds.hp_after}% HP
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CyberDialog>

      {/* 10. RIVAL DISTRICT SCOUT MODAL */}
      <CyberDialog
        open={Boolean(scoutData)}
        onClose={() => setScoutData(null)}
        badge={
          scoutData ? (
            <span className="pill-badge">
              Scout Recon • Lvl {scoutData.city.district_level}
            </span>
          ) : undefined
        }
        title={
          scoutData
            ? `${scoutData.display_name} — ${scoutData.city.city_name}`
            : 'Scout Recon'
        }
        footer={
          <button
            type="button"
            className="btn-primary btn-wide"
            onClick={() => setScoutData(null)}
          >
            Done Scouting
          </button>
        }
      >
        {scoutData && (
          <>
            <p className="tiny-hint">
              Defense {scoutData.city.defense_power} PWR • 1-Axis Sym{' '}
              {scoutData.city.symmetry_pct}% • Quad Sym{' '}
              {scoutData.city.quad_symmetry_pct}% • Vault ~
              {Math.floor(scoutData.city.vault_cxp).toLocaleString()} CXP
            </p>
            <div className="build-hex-grid is-scout-mini">
              {Array.from({ length: catalog.grid_rows }).map((_, r) =>
                Array.from({ length: catalog.grid_cols }).map((__, c) => {
                  const tile = scoutData.city.tiles.find(
                    (t) => t.r === r && t.c === c,
                  )
                  const bdef = tile ? buildingMap.get(tile.type) : null
                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`build-tile-cell ${tile ? 'is-occupied' : 'is-empty'}`}
                      style={
                        bdef
                          ? ({
                              '--tile-accent': bdef.accent,
                            } as React.CSSProperties)
                          : undefined
                      }
                    >
                      {tile && bdef && (
                        <>
                          <DistrictStructureArt
                            type={tile.type}
                            accent={bdef.accent}
                            level={tile.level}
                            boost={tile.boost}
                            hp={tile.hp}
                          />
                          <span className="build-tile-lvl">L{tile.level}</span>
                        </>
                      )}
                    </div>
                  )
                }),
              )}
            </div>
          </>
        )}
      </CyberDialog>
    </div>
  )
}
