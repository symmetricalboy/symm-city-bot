import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  BuildAttackEdge,
  BuildBudgetDeptKey,
  BuildBuildingDef,
  BuildCategoryKey,
  BuildCityState,
  BuildDistrictState,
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
  | 'style'
  | 'guide'

interface BuildGameViewProps {
  activePage: BuildSubTab
  myUserId: number
  onLiveCxpChange: (newCxp: number) => void
  onNavigateSubTab: (tab: BuildSubTab) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

interface PlannedSquadSlot {
  id: number
  squad_key: string
  lane: number
}

const CITIZEN_TIER_LABELS: Record<number, string> = {
  1: 'Tier 1: Settlers',
  2: 'Tier 2: Technicians (2.4× Tax)',
  3: 'Tier 3: Architects (5.5× Tax)',
}

const BUFF_LABELS: Record<string, string> = {
  overdrive_grid: 'Harmonic Grid Prototype (+25% Yields)',
  expo_boom: 'World Expo Boom (+25% CXP Tax)',
  turret_drill: 'Live-Fire Drill (+35% Turret DPS)',
}

function formatDuration(sec: number): string {
  if (sec <= 0) return 'Ready'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m`
  return `${sec}s`
}

function mapSquadIcon(icon: string): CyberIconName {
  if (
    icon === 'drone-siege' ||
    icon === 'drone-emp' ||
    icon === 'drone-scout' ||
    icon === 'district-raid'
  ) {
    return icon
  }
  return 'drone-scout'
}

export function BuildGameView({
  activePage,
  myUserId: _myUserId,
  onLiveCxpChange,
  onNavigateSubTab,
  onOpenProfile,
  onShowToast,
}: BuildGameViewProps) {
  void _myUserId
  const [data, setData] = useState<BuildStatePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Active District slot in Build (4 = Central Capitol)
  const [selectedSlot, setSelectedSlot] = useState<number>(4)
  const [metroMapOpen, setMetroMapOpen] = useState(false)
  const [modalCoord, setModalCoord] = useState<{ r: number; c: number } | null>(
    null,
  )
  const [moveSource, setMoveSource] = useState<{ r: number; c: number } | null>(
    null,
  )
  const [buildCatFilter, setBuildCatFilter] = useState<'all' | BuildCategoryKey>(
    'all',
  )

  // Build Telemetry & Rename modals
  const [statsModalOpen, setStatsModalOpen] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')

  // Govern sub-tabs & Blueprint preview modal
  const [governTab, setGovernTab] = useState<'desk' | 'budget' | 'rnd'>('desk')
  const [previewBlueprint, setPreviewBlueprint] =
    useState<BuildBuildingDef | null>(null)

  // Style section
  const [styleSection, setStyleSection] = useState<'biomes' | 'cores'>('biomes')

  // Live smooth Tax Vault CXP ticker
  const [liveVaultCxp, setLiveVaultCxp] = useState<number>(0)

  // Raid: Reverse Tower-Defense Tactical Console & Live Replay state
  const [raidLogsOpen, setRaidLogsOpen] = useState(false)
  const [strikeTarget, setStrikeTarget] = useState<{
    user_id: number
    display_name: string
    city: BuildCityState
  } | null>(null)
  const [strikeSlot, setStrikeSlot] = useState<number>(4)
  const [attackEdge, setAttackEdge] = useState<BuildAttackEdge>('north')
  const [plannedSquads, setPlannedSquads] = useState<PlannedSquadSlot[]>([
    { id: 1, squad_key: 'vanguard_mech', lane: 2 },
    { id: 2, squad_key: 'emp_striker', lane: 2 },
    { id: 3, squad_key: 'siphon_raider', lane: 3 },
  ])
  const [selectedOrbitalKey, setSelectedOrbitalKey] = useState<string>('none')
  const [orbitalTarget, setOrbitalTarget] = useState<{ r: number; c: number }>({
    r: 2,
    c: 2,
  })
  const [showTurretRanges, setShowTurretRanges] = useState<boolean>(true)
  const [activeReplay, setActiveReplay] = useState<{
    defender_name: string
    fuel_spent: number
    result: BuildRaidResult
  } | null>(null)
  const [replayFrameIdx, setReplayFrameIdx] = useState<number>(0)
  const [replayFinished, setReplayFinished] = useState<boolean>(false)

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

  // Tick-by-tick Reverse-TD raid replay stepper
  useEffect(() => {
    const frames = activeReplay?.result.frames
    if (!frames || frames.length === 0 || replayFinished) return
    if (replayFrameIdx >= frames.length - 1) {
      const doneTimer = window.setTimeout(() => setReplayFinished(true), 520)
      return () => window.clearTimeout(doneTimer)
    }
    const timer = window.setTimeout(() => {
      setReplayFrameIdx((idx) => Math.min(frames.length - 1, idx + 1))
    }, 390)
    return () => window.clearTimeout(timer)
  }, [activeReplay, replayFinished, replayFrameIdx])

  const buildingMap = useMemo(() => {
    const m = new Map<string, BuildBuildingDef>()
    for (const b of data?.catalog.buildings ?? []) {
      m.set(b.key, b)
    }
    return m
  }, [data?.catalog.buildings])

  const activeDistrict: BuildDistrictState | null = useMemo(() => {
    if (!data) return null
    const found = data.city.districts.find((d) => d.slot === selectedSlot)
    if (found && found.unlocked) return found
    return (
      data.city.districts.find((d) => d.slot === 4) ??
      data.city.districts[0] ??
      null
    )
  }, [data, selectedSlot])

  // Map both anchor cells AND covered 2x2 cells for the active District
  const districtGridMaps = useMemo(() => {
    const tileByCell = new Map<string, BuildTile>()
    const anchorSet = new Set<string>()
    const coveredSecondarySet = new Set<string>()
    for (const t of activeDistrict?.tiles ?? []) {
      const sz = t.size || 1
      anchorSet.add(`${t.r},${t.c}`)
      for (let dr = 0; dr < sz; dr += 1) {
        for (let dc = 0; dc < sz; dc += 1) {
          const key = `${t.r + dr},${t.c + dc}`
          tileByCell.set(key, t)
          if (dr !== 0 || dc !== 0) {
            coveredSecondarySet.add(key)
          }
        }
      }
    }
    return { tileByCell, anchorSet, coveredSecondarySet }
  }, [activeDistrict])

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

  // Rival's currently targeted District in Raid Console
  const rivalTargetDistrict: BuildDistrictState | null = useMemo(() => {
    if (!strikeTarget) return null
    const found = strikeTarget.city.districts.find((d) => d.slot === strikeSlot)
    if (found && found.unlocked) return found
    return (
      strikeTarget.city.districts.find((d) => d.slot === 4 && d.unlocked) ??
      strikeTarget.city.districts.find((d) => d.unlocked) ??
      null
    )
  }, [strikeSlot, strikeTarget])

  const rivalGridMaps = useMemo(() => {
    const tileByCell = new Map<string, BuildTile>()
    const coveredSecondarySet = new Set<string>()
    const turretCells = new Set<string>()
    const shieldCells = new Set<string>()

    for (const t of rivalTargetDistrict?.tiles ?? []) {
      const bdef = buildingMap.get(t.type)
      const sz = t.size || bdef?.size || 1
      for (let dr = 0; dr < sz; dr += 1) {
        for (let dc = 0; dc < sz; dc += 1) {
          const key = `${t.r + dr},${t.c + dc}`
          tileByCell.set(key, t)
          if (dr !== 0 || dc !== 0) coveredSecondarySet.add(key)
        }
      }
      if (t.powered && bdef) {
        if (bdef.turret_dps > 0 && bdef.turret_range > 0) {
          const rng = bdef.turret_range
          for (let rr = Math.max(0, t.r - rng); rr <= Math.min(5, t.r + rng); rr += 1) {
            for (let cc = Math.max(0, t.c - rng); cc <= Math.min(5, t.c + rng); cc += 1) {
              turretCells.add(`${rr},${cc}`)
            }
          }
        }
        if (bdef.shield_dome) {
          for (let rr = Math.max(0, t.r - 1); rr <= Math.min(5, t.r + 1); rr += 1) {
            for (let cc = Math.max(0, t.c - 1); cc <= Math.min(5, t.c + 1); cc += 1) {
              shieldCells.add(`${rr},${cc}`)
            }
          }
        }
      }
    }
    return { tileByCell, coveredSecondarySet, turretCells, shieldCells }
  }, [buildingMap, rivalTargetDistrict])

  if (loading && !data) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card" style={{ textAlign: 'center' }}>
          <p className="muted-copy">Booting Metropolis Grid...</p>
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

  if (!data || !activeDistrict) return null

  const { city, catalog, user } = data
  const unlockedSet = new Set(city.unlocked_blueprints ?? [])
  const unlockedDistricts = city.districts.filter((d) => d.unlocked)

  const modalTile = modalCoord
    ? districtGridMaps.tileByCell.get(`${modalCoord.r},${modalCoord.c}`) ?? null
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

  const vaultFillPct = Math.min(
    100,
    Math.round((liveVaultCxp / Math.max(1, city.vault_cap_cxp)) * 100),
  )

  // Check if a 2x2 structure can fit at modalCoord in activeDistrict
  const canFit2x2AtModal = (() => {
    if (!modalCoord) return false
    if (modalCoord.r > 4 || modalCoord.c > 4) return false
    for (let dr = 0; dr < 2; dr += 1) {
      for (let dc = 0; dc < 2; dc += 1) {
        if (
          districtGridMaps.tileByCell.has(
            `${modalCoord.r + dr},${modalCoord.c + dc}`,
          )
        ) {
          return false
        }
      }
    }
    return true
  })()

  // Calculate total Raid Fuel cost of current planned strike
  const squadDefByKey = new Map(catalog.raid_squads.map((s) => [s.key, s]))
  const orbitalDefByKey = new Map(catalog.raid_orbitals.map((o) => [o.key, o]))
  const plannedFuelCost =
    plannedSquads.reduce(
      (sum, sq) => sum + (squadDefByKey.get(sq.squad_key)?.fuel_cost ?? 0),
      0,
    ) +
    (selectedOrbitalKey !== 'none'
      ? orbitalDefByKey.get(selectedOrbitalKey)?.fuel_cost ?? 0
      : 0)

  const currentReplayFrame =
    activeReplay?.result.frames && activeReplay.result.frames.length > 0
      ? activeReplay.result.frames[
          Math.min(replayFrameIdx, activeReplay.result.frames.length - 1)
        ]
      : null

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------
  const cycleUnlockedDistrict = (delta: -1 | 1) => {
    if (unlockedDistricts.length <= 1) {
      setMetroMapOpen(true)
      return
    }
    triggerHaptic('select')
    const idx = unlockedDistricts.findIndex(
      (d) => d.slot === activeDistrict.slot,
    )
    const nextIdx =
      (idx + delta + unlockedDistricts.length) % unlockedDistricts.length
    setSelectedSlot(unlockedDistricts[nextIdx].slot)
    setMoveSource(null)
    setModalCoord(null)
  }

  const handleCharterDistrict = async (slot: number) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.unlockDistrict(slot)
      applyPayload(res.state)
      setSelectedSlot(slot)
      setMetroMapOpen(false)
      onShowToast(`Chartered ${res.district_name}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Could not charter ward.')
    } finally {
      setBusy(false)
    }
  }

  const handleTileClick = async (r: number, c: number) => {
    triggerHaptic('select')
    if (moveSource) {
      if (moveSource.r === r && moveSource.c === c) {
        setMoveSource(null)
        return
      }
      try {
        setBusy(true)
        const res = await buildApi.move(
          activeDistrict.slot,
          moveSource.r,
          moveSource.c,
          r,
          c,
        )
        applyPayload(res.state)
        setMoveSource(null)
        triggerHaptic('success')
        onShowToast('Structure repositioned — symmetry & adjacency updated.')
      } catch (err) {
        triggerHaptic('error')
        onShowToast(err instanceof Error ? err.message : 'Move failed.')
      } finally {
        setBusy(false)
      }
      return
    }
    const existing = districtGridMaps.tileByCell.get(`${r},${c}`)
    if (existing) {
      setModalCoord({ r: existing.r, c: existing.c })
    } else {
      setModalCoord({ r, c })
    }
  }

  const handleConstruct = async (buildingKey: string) => {
    if (!modalCoord || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.construct(
        activeDistrict.slot,
        modalCoord.r,
        modalCoord.c,
        buildingKey,
      )
      applyPayload(res.state)
      setModalCoord(null)
      const bName = buildingMap.get(buildingKey)?.name || buildingKey
      onShowToast(`Built ${bName} (-${res.cost_alloy.toLocaleString()} Alloy)!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Construction failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleUpgradeTile = async () => {
    if (!modalTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.upgrade(
        activeDistrict.slot,
        modalTile.r,
        modalTile.c,
      )
      applyPayload(res.state)
      onShowToast(`Upgraded to Level ${res.new_level}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Upgrade failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleTilePower = async () => {
    if (!modalTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.togglePower(
        activeDistrict.slot,
        modalTile.r,
        modalTile.c,
      )
      applyPayload(res.state)
      onShowToast(
        res.powered ? 'Structure powered ON.' : 'Structure powered OFF.',
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Power toggle failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleRepair = async (opts: {
    slot?: number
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
    if (!modalTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.demolish(
        activeDistrict.slot,
        modalTile.r,
        modalTile.c,
      )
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
      onShowToast(
        `Harvested +${res.harvested_cxp.toLocaleString()} CXP to your wallet!`,
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Harvest failed.')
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
      onShowToast(`Metropolis renamed to "${res.city_name}"!`)
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Rename failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleSetOrdinance = async (ordinanceKey: string) => {
    if (busy || city.ordinance === ordinanceKey) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.setOrdinance(ordinanceKey)
      applyPayload(res.state)
      const ordName =
        catalog.ordinances.find((o) => o.key === ordinanceKey)?.name ||
        ordinanceKey
      onShowToast(`Enacted Ordinance: ${ordName}`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Ordinance failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleAdjustBudgetChip = async (
    dept: BuildBudgetDeptKey,
    delta: -1 | 1,
  ) => {
    if (busy) return
    const cur = city.budget[dept] ?? 0
    const nextVal = cur + delta
    if (nextVal < 0 || nextVal > 5) return
    if (delta > 0 && city.budget_used_chips >= city.budget_total_chips) return
    const nextBudget: Record<BuildBudgetDeptKey, number> = {
      ...city.budget,
      [dept]: nextVal,
    }
    try {
      setBusy(true)
      triggerHaptic('select')
      const res = await buildApi.setBudget(nextBudget)
      applyPayload(res.state)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Budget update failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleSetCharter = async (slot: number, charterKey: string) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.setCharter(slot, charterKey)
      applyPayload(res.state)
      const cName =
        catalog.district_charters.find((c) => c.key === charterKey)?.name ||
        charterKey
      onShowToast(`Updated Ward Charter: ${cName}`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Charter update failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleResolvePetition = async (
    petitionId: string,
    choiceId: string,
  ) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.resolvePetition(petitionId, choiceId)
      applyPayload(res.state)
      onShowToast(`Mayor Decision: ${res.summary}`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(
        err instanceof Error ? err.message : 'Could not resolve petition.',
      )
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

  const handleClaimRndGrant = async (grantKey: string) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.claimRndGrant(grantKey)
      applyPayload(res.state)
      onShowToast(`R&D Grant Claimed: ${res.grant_name}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Grant failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleOpenRaidPlanner = async (target: BuildRaidTarget) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.scout(target.user_id)
      setStrikeTarget({
        user_id: target.user_id,
        display_name: res.display_name,
        city: res.city,
      })
      const cap = res.city.districts.find((d) => d.slot === 4 && d.unlocked)
      const firstUnlocked =
        cap ?? res.city.districts.find((d) => d.unlocked) ?? null
      setStrikeSlot(firstUnlocked ? firstUnlocked.slot : 4)
      setActiveReplay(null)
      setReplayFrameIdx(0)
      setReplayFinished(false)
      setShowTurretRanges(true)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Scout failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleLaunchReverseTdRaid = async () => {
    if (!strikeTarget || !rivalTargetDistrict || busy) return
    if (plannedSquads.length < 1) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.raid({
        targetUserId: strikeTarget.user_id,
        slot: rivalTargetDistrict.slot,
        attackEdge,
        squads: plannedSquads.map((s) => ({
          squad_key: s.squad_key,
          lane: s.lane,
        })),
        orbital:
          selectedOrbitalKey !== 'none'
            ? {
                power_key: selectedOrbitalKey,
                r: orbitalTarget.r,
                c: orbitalTarget.c,
              }
            : null,
      })
      applyPayload(res.state)
      setShowTurretRanges(false)
      setReplayFrameIdx(0)
      setReplayFinished(
        !res.result.frames || res.result.frames.length === 0,
      )
      setActiveReplay({
        defender_name: res.defender_name,
        fuel_spent: res.fuel_spent,
        result: res.result,
      })
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Assault failed.')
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
      triggerHaptic('medium')
      const res = await buildApi.selectCosmetic(kind, itemKey)
      applyPayload(res.state)
      onShowToast(res.purchased ? 'Style unlocked & equipped!' : 'Equipped!')
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Could not equip style.')
    } finally {
      setBusy(false)
    }
  }

  // ===================================================================
  // 1. DISTRICTS LANDING HUB (3 WIDE PLAY BUTTONS + 2 SUB-BUTTONS)
  // ===================================================================
  if (activePage === 'hub') {
    return (
      <div className="bento-stage bento-fit cyber-view-enter">
        <div className="slots-hub-shell">
          <button
            type="button"
            className="menu-action-card slots-hub-play-card cyber-bracket-card"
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
            className="menu-action-card slots-hub-play-card cyber-bracket-card"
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
            className="menu-action-card slots-hub-play-card cyber-bracket-card"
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

          <div className="slots-hub-grid">
            <button
              type="button"
              className="menu-action-card slots-hub-sub-card cyber-bracket-card"
              style={{ '--menu-card-accent': '#fbbf24' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('style')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="palette"
                  size={28}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Style</span>
            </button>

            <button
              type="button"
              className="menu-action-card slots-hub-sub-card cyber-bracket-card"
              style={{ '--menu-card-accent': '#a78bfa' } as React.CSSProperties}
              onClick={() => {
                triggerHaptic('select')
                onNavigateSubTab('guide')
              }}
            >
              <span className="menu-card-icon-orb" aria-hidden="true">
                <CyberIcon
                  name="info"
                  size={28}
                  color="var(--menu-card-accent)"
                  secondaryColor="var(--menu-card-accent)"
                />
              </span>
              <span className="menu-card-title">Guide</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ===================================================================
  // 2. BUILD SURFACE (9-DISTRICT METROPOLIS + 1x1 & 2x2 SIMCITY GRID)
  // ===================================================================
  if (activePage === 'build') {
    const activeCharterDef = catalog.district_charters.find(
      (c) => c.key === activeDistrict.charter,
    )
    return (
      <div className="build-view-root cyber-view-enter">
        <div className="bento-stage bento-fill">
          <section
            className="panel-card cyber-bracket-card bento-card bento-card-expand dist-build-stage"
            style={
              {
                background: activeBiome?.bg,
                '--build-grid-line': activeBiome?.grid_line,
                '--build-biome-accent': activeBiome?.accent,
              } as React.CSSProperties
            }
          >
            {/* Compact Top Metropolis HUD */}
            <div className="dist-compact-top">
              <div className="dist-top-identity-row">
                <div className="dist-title-cluster">
                  <span
                    className="dist-core-dot"
                    style={{
                      background: activeCoreSkin?.accent || '#34d399',
                      boxShadow: `0 0 10px ${activeCoreSkin?.glow || '#34d399'}`,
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
                    title="Rename Metropolis"
                  >
                    {city.city_name}
                  </button>
                  <span className="pill-badge">Lv.{city.district_level}</span>
                </div>

                <div className="dist-top-actions">
                  {city.damaged_count > 0 && (
                    <button
                      type="button"
                      className="dist-alert-pill"
                      disabled={busy || city.alloy < city.total_repair_alloy}
                      onClick={() => void handleRepair({ repairAll: true })}
                      title="Repair all damaged tiles across your Metropolis"
                    >
                      <CyberIcon name="hammer" size={13} color="#fb7185" />
                      <span>{city.total_repair_alloy}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setMetroMapOpen(true)}
                  >
                    <CyberIcon name="map-grid" size={14} />
                    <span>Map ({city.unlocked_districts_count}/9)</span>
                  </button>
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setStatsModalOpen(true)}
                    aria-label="Open Metropolis Telemetry"
                  >
                    <CyberIcon name="graphs" size={14} />
                  </button>
                </div>
              </div>

              {/* 5-Resource Strip: Power, Food, Alloy, Data, Fuel */}
              <div
                className="dist-res-pill-bar"
                aria-label="Metropolis resources"
              >
                <span
                  className="dist-res-pill"
                  title={`Power: ${city.power_supply} supply / ${city.power_demand} demand (${city.power_ratio_pct}%)`}
                >
                  <CyberIcon
                    name="res-energy"
                    size={14}
                    color={city.power_net >= 0 ? '#fbbf24' : '#fb7185'}
                  />
                  <strong
                    style={{
                      color: city.power_net >= 0 ? '#fde68a' : '#fb7185',
                    }}
                  >
                    {city.power_net >= 0
                      ? `+${city.power_net}`
                      : city.power_net}
                  </strong>
                </span>

                <span
                  className="dist-res-pill"
                  title={`Food: ${city.food_supply} supply / ${city.food_demand} demand (${city.food_tax_mult_pct}% tax modifier)`}
                >
                  <CyberIcon
                    name="res-food"
                    size={14}
                    color={city.food_net >= 0 ? '#4ade80' : '#fb7185'}
                  />
                  <strong
                    style={{
                      color: city.food_net >= 0 ? '#86efac' : '#fb7185',
                    }}
                  >
                    {city.food_net >= 0 ? `+${city.food_net}` : city.food_net}
                  </strong>
                </span>

                <span
                  className="dist-res-pill"
                  title={`Alloy (Build/Upgrade/Expand): +${city.alloy_per_hr.toFixed(0)}/hr (Cap ${city.alloy_cap.toLocaleString()})`}
                >
                  <CyberIcon name="res-alloy" size={14} color="#fb923c" />
                  <strong>{city.alloy.toLocaleString()}</strong>
                </span>

                <span
                  className="dist-res-pill"
                  title={`Data (Blueprints & Patents): +${city.data_per_hr.toFixed(0)}/hr (Cap ${city.data_cap.toLocaleString()})`}
                >
                  <CyberIcon name="res-data" size={14} color="#a78bfa" />
                  <strong>{city.data_pts.toLocaleString()}</strong>
                </span>

                <span
                  className="dist-res-pill"
                  title={`Raid Fuel (Squads & Orbitals): +${city.fuel_per_hr.toFixed(0)}/hr (Cap ${city.fuel_cap.toLocaleString()})`}
                >
                  <CyberIcon name="res-fuel" size={14} color="#f472b6" />
                  <strong>{city.fuel.toLocaleString()}</strong>
                </span>
              </div>

              {/* Slim Tax Vault Harvest Bar */}
              <div className="dist-slim-vault-row">
                <div className="dist-slim-vault-meter">
                  <div className="dist-slim-vault-labels">
                    <span className="icon-inline-row">
                      <CyberIcon name="cxp-coin" size={14} />
                      <strong>
                        {Math.floor(liveVaultCxp).toLocaleString()}
                      </strong>
                      <span className="tiny-hint">
                        / {city.vault_cap_cxp.toLocaleString()} CXP (+
                        {city.cxp_per_hr.toFixed(1)}/h)
                      </span>
                    </span>
                  </div>
                  <div className="build-meter-track">
                    <span
                      className="build-meter-fill"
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

            {/* Active Ward Switcher Strip */}
            <div className="dist-ward-switcher">
              <button
                type="button"
                className="dist-ward-nav-btn"
                onClick={() => cycleUnlockedDistrict(-1)}
                aria-label="Previous chartered ward"
              >
                ‹
              </button>
              <button
                type="button"
                className="dist-ward-center-btn"
                onClick={() => setMetroMapOpen(true)}
              >
                <div className="dist-ward-title-line">
                  <strong style={{ color: activeDistrict.accent }}>
                    {activeDistrict.name}
                  </strong>
                  <span className="pill-badge">
                    {activeCharterDef?.name || 'Mixed-Use'}
                  </span>
                </div>
                <div className="tiny-hint">
                  {activeDistrict.trait_label} • {activeDistrict.population} Pop
                  • {activeDistrict.symmetry_pct}% Sym
                </div>
              </button>
              <button
                type="button"
                className="dist-ward-nav-btn"
                onClick={() => cycleUnlockedDistrict(1)}
                aria-label="Next chartered ward"
              >
                ›
              </button>
            </div>

            {/* Move Mode Banner */}
            {moveSource && (
              <div className="dist-move-banner">
                <span>
                  Tap destination tile to move from ({moveSource.r + 1},{' '}
                  {moveSource.c + 1})
                </span>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  onClick={() => setMoveSource(null)}
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Clean Centered 6x6 Grid with 1x1 & 2x2 Support */}
            <div className="dist-grid-center-stage">
              <div className="build-grid-wrapper dist-dual-axis-grid">
                <div
                  className="build-symmetry-axis"
                  aria-hidden="true"
                  title="Vertical Mirror Axis"
                />
                <div
                  className="build-symmetry-axis-h"
                  aria-hidden="true"
                  title="Horizontal Mirror Axis"
                />
                <div
                  className="build-hex-grid dist-metro-6x6-grid"
                  role="grid"
                  aria-label={`${activeDistrict.name} 6 by 6 grid`}
                >
                  {Array.from({ length: 36 }, (_, idx) => {
                    const r = Math.floor(idx / 6)
                    const c = idx % 6
                    const key = `${r},${c}`
                    if (districtGridMaps.coveredSecondarySet.has(key)) {
                      return null
                    }
                    const tile = districtGridMaps.tileByCell.get(key)
                    const bdef = tile ? buildingMap.get(tile.type) : undefined
                    const isSpan2 = Boolean(tile && tile.size === 2)
                    const isMoveSrc =
                      moveSource?.r === r && moveSource?.c === c
                    const isDamaged = tile && tile.hp < 100

                    return (
                      <button
                        key={key}
                        type="button"
                        className={`build-tile-cell ${
                          tile ? 'is-occupied' : 'is-empty'
                        } ${isSpan2 ? 'is-span-2x2' : ''} ${
                          tile?.is_quad_symmetric
                            ? 'is-quad-sym'
                            : tile?.is_symmetric
                              ? 'is-symmetric'
                              : ''
                        } ${isMoveSrc ? 'is-move-src' : ''} ${
                          isDamaged ? 'is-damaged-tile' : ''
                        } ${tile && !tile.powered ? 'is-unpowered-tile' : ''}`}
                        style={
                          {
                            gridColumn: isSpan2
                              ? `${c + 1} / span 2`
                              : `${c + 1}`,
                            gridRow: isSpan2 ? `${r + 1} / span 2` : `${r + 1}`,
                            '--tile-accent': bdef?.accent || '#34d399',
                          } as React.CSSProperties
                        }
                        onClick={() => void handleTileClick(r, c)}
                        aria-label={
                          tile && bdef
                            ? `Row ${r + 1} Col ${c + 1}: ${bdef.name} Level ${tile.level}`
                            : `Empty plot Row ${r + 1} Col ${c + 1}`
                        }
                      >
                        {tile && bdef ? (
                          <>
                            <DistrictStructureArt
                              type={tile.type}
                              accent={bdef.accent}
                              level={tile.level}
                              hp={tile.hp}
                              powered={tile.powered}
                            />
                            <span className="build-tile-lvl">
                              L{tile.level}
                            </span>
                            {tile.citizen_tier > 0 && (
                              <span
                                className={`dist-citizen-tier-pip tier-${tile.citizen_tier}`}
                                title={CITIZEN_TIER_LABELS[tile.citizen_tier]}
                              >
                                T{tile.citizen_tier}
                              </span>
                            )}
                            {tile.is_polluted &&
                              bdef.category === 'residential' && (
                                <span
                                  className="dist-smog-pip"
                                  title="Polluted by nearby Industry"
                                >
                                  !
                                </span>
                              )}
                            {!tile.powered && (
                              <span
                                className="dist-unpowered-pip"
                                title="Powered OFF"
                              >
                                OFF
                              </span>
                            )}
                            {tile.is_symmetric && (
                              <span
                                className={`build-tile-sym-dot ${
                                  tile.is_quad_symmetric ? 'is-quad-dot' : ''
                                }`}
                                title={
                                  tile.is_quad_symmetric
                                    ? '4-Way Dual-Axis Quad Symmetry!'
                                    : 'Single-Axis Mirror Symmetry'
                                }
                              />
                            )}
                            {isDamaged && (
                              <span
                                className="dist-tile-hp-bar"
                                aria-hidden="true"
                              >
                                <span
                                  className="dist-tile-hp-fill"
                                  style={{ width: `${tile.hp}%` }}
                                />
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="build-tile-plus" aria-hidden="true">
                            +
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* MODAL 1: 3x3 METROPOLIS OVERMAP */}
        <CyberDialog
          open={metroMapOpen}
          onClose={() => setMetroMapOpen(false)}
          title="3×3 Metropolis Overmap"
          badge={`${city.unlocked_districts_count}/9 Chartered • ${city.population.toLocaleString()} Citizens`}
          wide
        >
          <div className="dist-metro-modal-body">
            <div className="dist-bastion-callout">
              <div className="icon-inline-row">
                <CyberIcon
                  name="shield"
                  size={16}
                  color={city.capitol_bastion_active ? '#34d399' : '#94a3b8'}
                />
                <strong>
                  Capitol Perimeter Bastion:{' '}
                  {city.capitol_bastion_active
                    ? 'ACTIVE (+35% Capitol Turret DPS)'
                    : `${city.intact_perimeter_count}/2 Intact Outer Wards`}
                </strong>
              </div>
              <span className="tiny-hint">
                Maintain 3+ undamaged buildings in at least 2 outer Districts to
                fortify your Central Capitol. Pollution stays local to each
                District while Power &amp; Food pool globally!
              </span>
            </div>

            <div className="dist-metro-3x3-grid">
              {city.districts.map((d) => {
                const isCurrent = d.slot === activeDistrict.slot
                const popMet = city.population >= d.min_pop_to_unlock
                const canCharter =
                  !d.unlocked && popMet && city.alloy >= d.unlock_alloy_cost
                return (
                  <article
                    key={d.slot}
                    className={`dist-metro-ward-card ${
                      d.unlocked ? 'is-unlocked' : 'is-locked'
                    } ${isCurrent ? 'is-current' : ''}`}
                    style={
                      { '--tile-accent': d.accent } as React.CSSProperties
                    }
                  >
                    <div className="row-between">
                      <strong style={{ color: d.accent, fontSize: '0.84rem' }}>
                        {d.name}
                      </strong>
                      {d.slot === 4 ? (
                        <span className="pill-badge">CAPITOL</span>
                      ) : d.unlocked ? (
                        <span className="pill-badge">
                          {d.building_count} Tiles
                        </span>
                      ) : (
                        <CyberIcon name="lock" size={13} color="#94a3b8" />
                      )}
                    </div>
                    <span className="tiny-hint">{d.trait_label}</span>

                    {d.unlocked ? (
                      <>
                        <div className="dist-stat-tags">
                          <span className="dist-stat-tag">
                            +{d.cxp_per_hr.toFixed(0)} CXP/h
                          </span>
                          <span className="dist-stat-tag">
                            {d.population} Pop
                          </span>
                          <span className="dist-stat-tag">
                            {d.symmetry_pct}% Sym
                          </span>
                        </div>
                        <button
                          type="button"
                          className={
                            isCurrent
                              ? 'btn-secondary btn-compact'
                              : 'btn-primary btn-compact'
                          }
                          onClick={() => {
                            triggerHaptic('select')
                            setSelectedSlot(d.slot)
                            setMoveSource(null)
                            setModalCoord(null)
                            setMetroMapOpen(false)
                          }}
                        >
                          {isCurrent ? 'Viewing' : 'Enter Ward'}
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="tiny-hint">
                          <span
                            style={{ color: popMet ? '#4ade80' : '#fbbf24' }}
                          >
                            {popMet ? '✓' : '○'} Req {d.min_pop_to_unlock} Pop
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn-primary btn-compact btn-with-icon"
                          disabled={busy || !canCharter}
                          onClick={() => void handleCharterDistrict(d.slot)}
                        >
                          <CyberIcon name="res-alloy" size={12} />
                          <span>Charter • {d.unlock_alloy_cost}</span>
                        </button>
                      </>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        </CyberDialog>

        {/* MODAL 2: STRUCTURE INSPECTOR OR CONSTRUCT BLUEPRINT PICKER */}
        <CyberDialog
          open={modalCoord !== null}
          onClose={() => setModalCoord(null)}
          title={
            modalTile && modalDef
              ? modalDef.name
              : modalCoord
                ? `Build in ${activeDistrict.name} (${modalCoord.r + 1}, ${modalCoord.c + 1})`
                : 'Plot'
          }
          badge={
            modalTile && modalDef
              ? `${modalTile.size === 2 ? '2×2 Wonder • ' : ''}Lv.${modalTile.level}/${catalog.max_building_level} • ${modalTile.hp}% HP`
              : `${city.alloy.toLocaleString()} Alloy Available`
          }
        >
          {modalCoord && modalTile && modalDef ? (
            <div className="dist-inspector-modal-body">
              <div className="dist-struct-hero">
                <div
                  className="dist-struct-hero-svg"
                  style={
                    {
                      '--tile-accent': modalDef.accent,
                    } as React.CSSProperties
                  }
                >
                  <DistrictStructureArt
                    type={modalTile.type}
                    accent={modalDef.accent}
                    level={modalTile.level}
                    hp={modalTile.hp}
                    powered={modalTile.powered}
                    size={64}
                  />
                </div>
                <div className="dist-struct-hero-copy">
                  <p className="muted-copy" style={{ margin: 0 }}>
                    {modalDef.tagline}
                  </p>
                  <div
                    className="tiny-hint"
                    style={{ color: modalDef.accent, marginTop: '0.25rem' }}
                  >
                    {modalDef.rule_tag}
                  </div>
                  <div className="build-hud-badges" style={{ marginTop: 6 }}>
                    {modalTile.is_quad_symmetric ? (
                      <span className="pill-badge" style={{ color: '#fde047' }}>
                        4-Way Quad Symmetry (+60%)
                      </span>
                    ) : modalTile.is_symmetric ? (
                      <span className="pill-badge" style={{ color: '#34d399' }}>
                        Axis Symmetry (+25%)
                      </span>
                    ) : (
                      <span className="pill-badge">Unmirrored</span>
                    )}
                    {modalTile.has_transit && (
                      <span className="pill-badge" style={{ color: '#38bdf8' }}>
                        Transit Line (+12%)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* SimCity Citizen Needs Evolution Checklist (for Housing) */}
              {modalDef.max_citizen_tier > 0 && (
                <div className="dist-needs-box">
                  <div className="row-between">
                    <strong>
                      {CITIZEN_TIER_LABELS[modalTile.citizen_tier] ||
                        'Unpowered Housing'}
                    </strong>
                    <span className="pill-badge">
                      {modalTile.population} Citizens
                    </span>
                  </div>
                  <div className="dist-needs-checklist">
                    <div
                      className={`dist-need-row ${
                        !modalTile.is_polluted ? 'is-met' : 'is-warn'
                      }`}
                    >
                      <CyberIcon name="stat-clean-air" size={14} />
                      <span>
                        {!modalTile.is_polluted
                          ? 'Clean Air (No unbuffered factory smog)'
                          : 'Polluted! Buffer nearby Industry with a Park or Clean-Air Accord'}
                      </span>
                    </div>
                    <div
                      className={`dist-need-row ${
                        modalTile.has_transit ? 'is-met' : ''
                      }`}
                    >
                      <CyberIcon name="stat-transit" size={14} />
                      <span>
                        {modalTile.has_transit
                          ? 'Transit Connected (Unlocks Tier 2 Technicians)'
                          : `Needs Transit: Place Mag-Lev Station or Trade Port in Row ${modalTile.r + 1} or Col ${modalTile.c + 1}`}
                      </span>
                    </div>
                    {modalDef.max_citizen_tier >= 3 && (
                      <>
                        <div
                          className={`dist-need-row ${
                            modalTile.has_service ? 'is-met' : ''
                          }`}
                        >
                          <CyberIcon name="stat-integrity" size={14} />
                          <span>
                            {modalTile.has_service
                              ? 'Civic Service Covered (3×3 Clinic / Precinct / AI Core)'
                              : 'Tier 3 Need: Place Clinic, Precinct, or AI Core within 3×3'}
                          </span>
                        </div>
                        <div
                          className={`dist-need-row ${
                            modalTile.has_culture ? 'is-met' : ''
                          }`}
                        >
                          <CyberIcon name="stat-culture" size={14} />
                          <span>
                            {modalTile.has_culture
                              ? 'Culture Covered (3×3 Holo-Theater / Bio-Dome / Galleria)'
                              : 'Tier 3 Need: Place Holo-Theater, Bio-Dome, or Galleria within 3×3'}
                          </span>
                        </div>
                        <div
                          className={`dist-need-row ${
                            modalTile.is_symmetric ? 'is-met' : ''
                          }`}
                        >
                          <CyberIcon name="stat-symmetry" size={14} />
                          <span>
                            {modalTile.is_symmetric
                              ? 'Mirrored Symmetry (Tier 3 Ready)'
                              : `Tier 3 Need: Mirror ${modalDef.name} across vertical or horizontal axis`}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Live Output Grid */}
              <div className="build-tile-stats-grid">
                <div className="build-mini-stat">
                  <span>Tax Vault</span>
                  <strong className="icon-inline-row">
                    <CyberIcon name="cxp-coin" size={13} />
                    <span>+{modalTile.cxp_per_hr.toFixed(1)}/h</span>
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>Power / Food</span>
                  <strong>
                    {modalDef.power_delta >= 0
                      ? `+${modalDef.power_delta}`
                      : modalDef.power_delta}{' '}
                    ⚡ /{' '}
                    {modalDef.food_delta >= 0
                      ? `+${modalDef.food_delta}`
                      : modalDef.food_delta}{' '}
                    🌾
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>Alloy / Fuel</span>
                  <strong>
                    +{modalTile.alloy_per_hr.toFixed(1)} / +
                    {modalTile.fuel_per_hr.toFixed(1)} /h
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>Data / Turret</span>
                  <strong>
                    +{modalTile.data_per_hr.toFixed(1)}/h •{' '}
                    {modalTile.turret_dps} DPS
                  </strong>
                </div>
              </div>

              {/* Alloy-ONLY Upgrade */}
              {modalTile.level < catalog.max_building_level ? (
                <button
                  type="button"
                  className="btn-primary btn-wide btn-with-icon"
                  disabled={busy || city.alloy < modalTile.upgrade_cost_alloy}
                  onClick={() => void handleUpgradeTile()}
                >
                  <CyberIcon name="res-alloy" size={15} />
                  <span>
                    Upgrade to Lv.{modalTile.level + 1} •{' '}
                    {modalTile.upgrade_cost_alloy.toLocaleString()} Alloy
                  </span>
                </button>
              ) : (
                <div className="pill-badge" style={{ textAlign: 'center' }}>
                  MAX LEVEL ({catalog.max_building_level}) REACHED
                </div>
              )}

              {/* Repair if damaged */}
              {modalTile.hp < 100 && (
                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
                  disabled={busy || city.alloy < modalTile.repair_cost_alloy}
                  onClick={() =>
                    void handleRepair({
                      slot: activeDistrict.slot,
                      r: modalTile.r,
                      c: modalTile.c,
                    })
                  }
                >
                  <CyberIcon name="hammer" size={14} color="#fb7185" />
                  <span>
                    Repair Structure ({modalTile.hp}% → 100%) •{' '}
                    {modalTile.repair_cost_alloy.toLocaleString()} Alloy
                  </span>
                </button>
              )}

              <div className="build-tile-action-row">
                <button
                  type="button"
                  className="btn-secondary btn-compact btn-with-icon"
                  disabled={busy}
                  onClick={() => void handleToggleTilePower()}
                >
                  <CyberIcon name="res-energy" size={14} />
                  <span>{modalTile.powered ? 'Power Off' : 'Power On'}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-compact btn-with-icon"
                  disabled={busy}
                  onClick={() => {
                    setMoveSource({ r: modalTile.r, c: modalTile.c })
                    setModalCoord(null)
                  }}
                >
                  <CyberIcon name="shuffle" size={14} />
                  <span>Move</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-compact btn-with-icon"
                  disabled={busy}
                  onClick={() => void handleDemolishTile()}
                >
                  <CyberIcon name="recycle" size={14} />
                  <span>Demolish (+50%)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="dist-construct-modal-body">
              <div className="dist-inline-res-chips">
                <span className="dist-mini-chip">
                  <CyberIcon name="res-alloy" size={13} color="#fb923c" />
                  <span>{city.alloy.toLocaleString()} Alloy</span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="res-energy" size={13} color="#fbbf24" />
                  <span>
                    {city.power_net >= 0
                      ? `+${city.power_net}`
                      : city.power_net}{' '}
                    Power
                  </span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="res-food" size={13} color="#4ade80" />
                  <span>
                    {city.food_net >= 0 ? `+${city.food_net}` : city.food_net}{' '}
                    Food
                  </span>
                </span>
              </div>

              <div className="filter-scroll-row">
                <button
                  type="button"
                  className={`mini-filter-btn ${
                    buildCatFilter === 'all' ? 'active' : ''
                  }`}
                  onClick={() => setBuildCatFilter('all')}
                >
                  All ({unlockedSet.size})
                </button>
                {catalog.categories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    className={`mini-filter-btn ${
                      buildCatFilter === cat.key ? 'active' : ''
                    }`}
                    onClick={() => setBuildCatFilter(cat.key)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="dist-modal-catalog-list">
                {unlockedConstructList.map((b) => {
                  const fitsHere = b.size === 1 || canFit2x2AtModal
                  const canAfford = city.alloy >= b.alloy_cost && fitsHere
                  return (
                    <div key={b.key} className="build-catalog-card">
                      <div
                        className="build-cat-icon"
                        style={
                          { '--tile-accent': b.accent } as React.CSSProperties
                        }
                      >
                        <DistrictStructureArt
                          type={b.key}
                          accent={b.accent}
                          size={40}
                        />
                      </div>
                      <div className="build-cat-copy">
                        <div className="row-between">
                          <strong>{b.name}</strong>
                          <span className="tiny-hint">
                            {b.alloy_cost.toLocaleString()} Alloy
                          </span>
                        </div>
                        <span
                          className="tiny-hint"
                          style={{ color: b.accent, fontWeight: 700 }}
                        >
                          {b.rule_tag}
                        </span>
                        <div className="dist-stat-tags">
                          {b.power_delta !== 0 && (
                            <span className="dist-stat-tag">
                              {b.power_delta > 0
                                ? `+${b.power_delta}`
                                : b.power_delta}{' '}
                              Power
                            </span>
                          )}
                          {b.food_delta !== 0 && (
                            <span className="dist-stat-tag">
                              {b.food_delta > 0
                                ? `+${b.food_delta}`
                                : b.food_delta}{' '}
                              Food
                            </span>
                          )}
                          {b.base_pop > 0 && (
                            <span className="dist-stat-tag">
                              +{b.base_pop} Pop
                            </span>
                          )}
                          {b.cxp_per_hr > 0 && (
                            <span className="dist-stat-tag">
                              +{b.cxp_per_hr} CXP/h
                            </span>
                          )}
                          {b.alloy_per_hr > 0 && (
                            <span className="dist-stat-tag">
                              +{b.alloy_per_hr} Alloy/h
                            </span>
                          )}
                          {b.data_per_hr > 0 && (
                            <span className="dist-stat-tag">
                              +{b.data_per_hr} Data/h
                            </span>
                          )}
                          {b.fuel_per_hr > 0 && (
                            <span className="dist-stat-tag">
                              +{b.fuel_per_hr} Fuel/h
                            </span>
                          )}
                          {b.turret_dps > 0 && (
                            <span className="dist-stat-tag">
                              {b.turret_dps} DPS
                            </span>
                          )}
                        </div>
                        {b.size === 2 && !fitsHere && (
                          <span
                            className="tiny-hint"
                            style={{ color: '#fb7185' }}
                          >
                            Requires an open 2×2 area (rows 1–5, cols 1–5).
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-primary btn-compact"
                        disabled={busy || !canAfford}
                        onClick={() => void handleConstruct(b.key)}
                      >
                        Build
                      </button>
                    </div>
                  )
                })}

                {lockedConstructList.length > 0 && (
                  <div className="dist-locked-research-note">
                    <span className="icon-inline-row">
                      <CyberIcon
                        name="stat-research"
                        size={15}
                        color="#a78bfa"
                      />
                      <span>
                        {lockedConstructList.length} more blueprint(s)
                        discoverable with Data in Govern → R&amp;D Lab!
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn-secondary btn-compact"
                      onClick={() => {
                        setModalCoord(null)
                        setGovernTab('rnd')
                        onNavigateSubTab('govern')
                      }}
                    >
                      Open R&amp;D
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </CyberDialog>

        {/* MODAL 3: RENAME METROPOLIS */}
        <CyberDialog
          open={editingName}
          onClose={() => setEditingName(false)}
          title="Rename Metropolis"
        >
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <input
              type="text"
              className="cyber-input"
              maxLength={32}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="Enter Metropolis name"
            />
            <div className="row-between">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setEditingName(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy || nameDraft.trim().length < 2}
                onClick={() => void handleSaveName()}
              >
                Save Name
              </button>
            </div>
          </div>
        </CyberDialog>

        {/* MODAL 4: METROPOLIS TELEMETRY */}
        <CyberDialog
          open={statsModalOpen}
          onClose={() => setStatsModalOpen(false)}
          title="Metropolis Telemetry"
          badge={`Lv.${city.district_level} • ${city.prosperity_score.toLocaleString()} Prosperity`}
        >
          <div className="dist-telemetry-grid">
            <div className="build-mini-stat">
              <span>Chartered Wards</span>
              <strong>{city.unlocked_districts_count} / 9 Districts</strong>
            </div>
            <div className="build-mini-stat">
              <span>Population</span>
              <strong>{city.population.toLocaleString()} Citizens</strong>
            </div>
            <div className="build-mini-stat">
              <span>Power Balance</span>
              <strong>
                {city.power_supply} / {city.power_demand} ({city.power_ratio_pct}
                %)
              </strong>
            </div>
            <div className="build-mini-stat">
              <span>Food Balance</span>
              <strong>
                {city.food_supply} / {city.food_demand} (
                {city.food_tax_mult_pct}% Tax)
              </strong>
            </div>
            <div className="build-mini-stat">
              <span>Avg Axis Symmetry</span>
              <strong>{city.symmetry_pct}%</strong>
            </div>
            <div className="build-mini-stat">
              <span>Avg 4-Way Quad Sym</span>
              <strong style={{ color: '#fde047' }}>
                {city.quad_symmetry_pct}%
              </strong>
            </div>
            <div className="build-mini-stat">
              <span>Tax Vault Output</span>
              <strong>+{city.cxp_per_hr.toFixed(1)} CXP/h</strong>
            </div>
            <div className="build-mini-stat">
              <span>Alloy / Data / Fuel</span>
              <strong>
                +{city.alloy_per_hr.toFixed(0)} / +{city.data_per_hr.toFixed(0)}{' '}
                / +{city.fuel_per_hr.toFixed(0)} /h
              </strong>
            </div>
            <div className="build-mini-stat">
              <span>Total CXP Harvested</span>
              <strong>{city.total_cxp_harvested.toLocaleString()} CXP</strong>
            </div>
            <div className="build-mini-stat">
              <span>Raid Record</span>
              <strong>
                {city.raid_wins}W • {city.defenses_won} Defended
              </strong>
            </div>
          </div>
        </CyberDialog>
      </div>
    )
  }

  // ===================================================================
  // 3. GOVERN SURFACE (MAYOR'S DESK, TUG-OF-WAR BUDGET, & EVERGREEN R&D)
  // ===================================================================
  if (activePage === 'govern') {
    const activeBuffEntries = Object.entries(city.active_buffs ?? {})
    const freeBudgetChips = Math.max(
      0,
      city.budget_total_chips - city.budget_used_chips,
    )

    return (
      <div className="bento-stage bento-fill cyber-view-enter">
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <h2 className="section-heading" style={{ margin: 0 }}>
                Govern
              </h2>
              <div className="dist-inline-res-chips">
                <span className="dist-mini-chip">
                  <CyberIcon name="res-data" size={13} color="#a78bfa" />
                  <span>{city.data_pts.toLocaleString()} Data</span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="bank" size={13} color="#38bdf8" />
                  <span>
                    {freeBudgetChips}/{city.budget_total_chips} Chips Free
                  </span>
                </span>
              </div>
            </div>

            <div
              className="slots-customize-tabs"
              role="tablist"
              aria-label="Governance sections"
            >
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'desk'}
                className={`slots-customize-tab ${
                  governTab === 'desk' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('desk')
                }}
              >
                <CyberIcon name="district-govern" size={16} />
                <span>
                  Desk{city.petitions.length > 0 ? ` (${city.petitions.length})` : ''}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'budget'}
                className={`slots-customize-tab ${
                  governTab === 'budget' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('budget')
                }}
              >
                <CyberIcon name="bank" size={16} />
                <span>Budget</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={governTab === 'rnd'}
                className={`slots-customize-tab ${
                  governTab === 'rnd' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setGovernTab('rnd')
                }}
              >
                <CyberIcon name="stat-research" size={16} />
                <span>
                  R&amp;D ({discoveredResearchCount}/{researchableList.length})
                </span>
              </button>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {/* TAB 1: MAYOR'S DESK (LIVE CITY CONDITION + PETITIONS + ORDINANCES) */}
            {governTab === 'desk' && (
              <div className="stack-list">
                {/* Live 4h City Condition */}
                <article
                  className="dist-condition-card"
                  style={
                    {
                      '--tile-accent': city.condition.accent,
                    } as React.CSSProperties
                  }
                >
                  <div className="row-between">
                    <span className="icon-inline-row">
                      <CyberIcon
                        name="broadcast"
                        size={16}
                        color={city.condition.accent}
                      />
                      <strong style={{ color: city.condition.accent }}>
                        City Condition: {city.condition.name}
                      </strong>
                    </span>
                    <span className="pill-badge">
                      {formatDuration(city.condition.remaining_seconds)}
                    </span>
                  </div>
                  <p className="muted-copy" style={{ margin: 0 }}>
                    {city.condition.desc}
                  </p>
                  <span className="tiny-hint" style={{ color: '#e2e8f0' }}>
                    Advisory: {city.condition.tip}
                  </span>
                </article>

                {/* Active Temporary Buffs */}
                {activeBuffEntries.length > 0 && (
                  <div className="dist-active-buffs-strip">
                    {activeBuffEntries.map(([bKey, remSec]) => (
                      <div key={bKey} className="dist-surge-banner" style={{ marginBlockStart: 0 }}>
                        <CyberIcon name="sparkle" size={14} color="#fde047" />
                        <span>
                          {BUFF_LABELS[bKey] || bKey} •{' '}
                          {formatDuration(remSec)} left
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Mayor's Inbox: Civic Petitions */}
                <div className="dist-section-subheader">
                  <strong>
                    Mayor&apos;s Inbox ({city.petitions.length})
                  </strong>
                  <span className="tiny-hint">
                    New citizen dispatches arrive every 45m
                  </span>
                </div>

                {city.petitions.length === 0 ? (
                  <div className="slots-howto-card">
                    <p>
                      All civic petitions on your desk have been resolved. Check
                      back soon for new Metropolis dispatches!
                    </p>
                  </div>
                ) : (
                  city.petitions.map((pet) => (
                    <article
                      key={pet.instance_id}
                      className="build-upgrade-card dist-petition-card"
                      style={
                        { '--tile-accent': pet.accent } as React.CSSProperties
                      }
                    >
                      <div className="row-between">
                        <strong style={{ color: pet.accent }}>
                          {pet.title}
                        </strong>
                        <span className="pill-badge">PETITION</span>
                      </div>
                      <p className="muted-copy" style={{ margin: 0 }}>
                        {pet.prompt}
                      </p>
                      <div className="dist-petition-choices">
                        {pet.choices.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            className="dist-petition-choice-btn"
                            disabled={busy}
                            onClick={() =>
                              void handleResolvePetition(pet.instance_id, ch.id)
                            }
                          >
                            <strong>{ch.label}</strong>
                            <span>{ch.summary}</span>
                          </button>
                        ))}
                      </div>
                    </article>
                  ))
                )}

                {/* City Ordinances (5 Active Laws) */}
                <div
                  className="dist-section-subheader"
                  style={{ marginBlockStart: '0.45rem' }}
                >
                  <strong>City Ordinances (Active Law)</strong>
                  <span className="tiny-hint">
                    Switch laws anytime to adapt to conditions
                  </span>
                </div>

                <div className="build-upgrade-grid">
                  {catalog.ordinances.map((ord) => {
                    const isEnacted = city.ordinance === ord.key
                    return (
                      <article
                        key={ord.key}
                        className={`build-upgrade-card ${
                          isEnacted ? 'is-enacted-card' : ''
                        }`}
                        style={
                          { '--tile-accent': ord.accent } as React.CSSProperties
                        }
                      >
                        <div className="row-between">
                          <strong style={{ color: ord.accent }}>
                            {ord.name}
                          </strong>
                          {isEnacted && (
                            <span className="pill-badge">ENACTED</span>
                          )}
                        </div>
                        <span
                          className="tiny-hint"
                          style={{ color: '#f8fafc', fontWeight: 700 }}
                        >
                          {ord.effect_label}
                        </span>
                        <p className="muted-copy" style={{ margin: 0 }}>
                          {ord.tagline}
                        </p>
                        <button
                          type="button"
                          className={
                            isEnacted
                              ? 'btn-secondary btn-compact'
                              : 'btn-primary btn-compact'
                          }
                          disabled={busy || isEnacted}
                          onClick={() => void handleSetOrdinance(ord.key)}
                        >
                          {isEnacted ? 'Currently Enacted' : 'Enact Ordinance'}
                        </button>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: TUG-OF-WAR MUNICIPAL BUDGET & PER-WARD ZONING CHARTERS */}
            {governTab === 'budget' && (
              <div className="stack-list">
                <div className="slots-howto-card">
                  <div className="row-between">
                    <h3 style={{ margin: 0 }}>
                      Municipal Budget Chips ({city.budget_used_chips} /{' '}
                      {city.budget_total_chips} Allocated)
                    </h3>
                    <span className="pill-badge">
                      {freeBudgetChips} Free
                    </span>
                  </div>
                  <p style={{ marginTop: '0.3rem' }}>
                    Reallocate funding freely across your 4 departments whenever
                    Power, Food, Research, or Defense needs a boost. Chartering
                    every 2 extra Districts grants +1 permanent Budget Chip (up
                    to 10).
                  </p>
                </div>

                {catalog.budget_departments.map((dept) => {
                  const chips = city.budget[dept.key] ?? 0
                  return (
                    <article
                      key={dept.key}
                      className="build-upgrade-card"
                      style={
                        { '--tile-accent': dept.accent } as React.CSSProperties
                      }
                    >
                      <div className="row-between">
                        <strong style={{ color: dept.accent }}>
                          {dept.name}
                        </strong>
                        <div className="dist-budget-controls">
                          <button
                            type="button"
                            className="btn-secondary btn-compact"
                            disabled={busy || chips <= 0}
                            onClick={() =>
                              void handleAdjustBudgetChip(dept.key, -1)
                            }
                            aria-label={`Remove chip from ${dept.name}`}
                          >
                            −
                          </button>
                          <div className="dist-chip-pips" aria-hidden="true">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <span
                                key={n}
                                className={`dist-chip-pip ${
                                  n <= chips ? 'is-on' : ''
                                }`}
                                style={
                                  n <= chips
                                    ? { background: dept.accent }
                                    : undefined
                                }
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            className="btn-primary btn-compact"
                            disabled={
                              busy || chips >= 5 || freeBudgetChips <= 0
                            }
                            onClick={() =>
                              void handleAdjustBudgetChip(dept.key, 1)
                            }
                            aria-label={`Add chip to ${dept.name}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <span className="tiny-hint">{dept.per_chip_label}</span>
                    </article>
                  )
                })}

                <div
                  className="dist-section-subheader"
                  style={{ marginBlockStart: '0.5rem' }}
                >
                  <strong>
                    District Zoning Charters ({unlockedDistricts.length} Active
                    Wards)
                  </strong>
                  <span className="tiny-hint">
                    Specialize each 6×6 District
                  </span>
                </div>

                {unlockedDistricts.map((d) => (
                  <article key={d.slot} className="build-upgrade-card">
                    <div className="row-between">
                      <strong style={{ color: d.accent }}>{d.name}</strong>
                      <span className="tiny-hint">{d.trait_label}</span>
                    </div>
                    <div className="dist-charter-grid">
                      {catalog.district_charters.map((ch) => {
                        const active = d.charter === ch.key
                        return (
                          <button
                            key={ch.key}
                            type="button"
                            className={`dist-charter-pill ${
                              active ? 'is-active' : ''
                            }`}
                            style={
                              {
                                '--tile-accent': ch.accent,
                              } as React.CSSProperties
                            }
                            disabled={busy || active}
                            onClick={() => void handleSetCharter(d.slot, ch.key)}
                            title={ch.effect_label}
                          >
                            <strong>{ch.name}</strong>
                            <span>{ch.effect_label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* TAB 3: R&D LAB (3 EVERGREEN PATENT GRANTS + 19 BLUEPRINTS, DATA-ONLY) */}
            {governTab === 'rnd' && (
              <div className="stack-list">
                <div className="dist-section-subheader">
                  <strong>Evergreen R&amp;D Patent Grants</strong>
                  <span className="tiny-hint">
                    Repeatable Data sinks — turn surplus Data directly into CXP!
                  </span>
                </div>

                <div className="build-upgrade-grid">
                  {catalog.rnd_grants.map((g) => {
                    const canAfford = city.data_pts >= g.data_cost
                    return (
                      <article
                        key={g.key}
                        className="build-upgrade-card"
                        style={
                          { '--tile-accent': g.accent } as React.CSSProperties
                        }
                      >
                        <div className="row-between">
                          <strong style={{ color: g.accent }}>{g.name}</strong>
                          <span className="pill-badge">{g.data_cost} Data</span>
                        </div>
                        <p className="muted-copy" style={{ margin: 0 }}>
                          {g.effect_label}
                        </p>
                        <button
                          type="button"
                          className="btn-primary btn-compact btn-with-icon"
                          disabled={busy || !canAfford}
                          onClick={() => void handleClaimRndGrant(g.key)}
                        >
                          <CyberIcon name="res-data" size={13} />
                          <span>Claim • {g.data_cost} Data</span>
                        </button>
                      </article>
                    )
                  })}
                </div>

                <div
                  className="dist-section-subheader"
                  style={{ marginBlockStart: '0.5rem' }}
                >
                  <strong>
                    Structure Blueprints ({discoveredResearchCount}/
                    {researchableList.length} Discovered)
                  </strong>
                  <span className="tiny-hint">
                    Discover with Data • Build with Alloy
                  </span>
                </div>

                <div className="build-upgrade-grid">
                  {researchableList.map((b) => {
                    const isUnlocked = unlockedSet.has(b.key)
                    const prereqUnlocked =
                      !b.requires_research ||
                      unlockedSet.has(b.requires_research)
                    const prereqName = b.requires_research
                      ? buildingMap.get(b.requires_research)?.name ||
                        b.requires_research
                      : null
                    const canResearch =
                      !isUnlocked &&
                      prereqUnlocked &&
                      city.data_pts >= b.research_data_cost

                    return (
                      <article
                        key={b.key}
                        className="build-upgrade-card"
                        style={
                          { '--tile-accent': b.accent } as React.CSSProperties
                        }
                      >
                        <div className="dist-struct-row">
                          <div className="dist-struct-thumb">
                            <DistrictStructureArt
                              type={b.key}
                              accent={b.accent}
                              size={42}
                            />
                          </div>
                          <div style={{ flex: 1, minInlineSize: 0 }}>
                            <div className="row-between">
                              <strong>{b.name}</strong>
                              <span className="pill-badge">
                                {isUnlocked
                                  ? 'DISCOVERED'
                                  : `Tier ${b.research_tier}`}
                              </span>
                            </div>
                            <span
                              className="tiny-hint"
                              style={{ color: b.accent, fontWeight: 700 }}
                            >
                              {b.rule_tag}
                            </span>
                          </div>
                        </div>

                        {prereqName && !prereqUnlocked && (
                          <div
                            className="tiny-hint icon-inline-row"
                            style={{ color: '#fbbf24' }}
                          >
                            <CyberIcon name="lock" size={12} />
                            <span>Requires {prereqName} first</span>
                          </div>
                        )}

                        <div className="dist-card-btn-row">
                          <button
                            type="button"
                            className="btn-secondary btn-compact"
                            onClick={() => setPreviewBlueprint(b)}
                          >
                            Specs
                          </button>
                          {isUnlocked ? (
                            <span className="pill-badge">Ready to Build</span>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary btn-compact btn-with-icon"
                              disabled={busy || !canResearch}
                              onClick={() => void handleResearch(b.key)}
                            >
                              <CyberIcon name="res-data" size={13} />
                              <span>
                                Discover • {b.research_data_cost} Data
                              </span>
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Blueprint Spec Modal */}
        <CyberDialog
          open={previewBlueprint !== null}
          onClose={() => setPreviewBlueprint(null)}
          title={previewBlueprint?.name || 'Blueprint'}
          badge={
            previewBlueprint
              ? `${previewBlueprint.size === 2 ? '2×2 Wonder • ' : ''}Tier ${previewBlueprint.research_tier}`
              : undefined
          }
        >
          {previewBlueprint && (
            <div className="dist-inspector-modal-body">
              <div className="dist-struct-hero">
                <div className="dist-struct-hero-svg">
                  <DistrictStructureArt
                    type={previewBlueprint.key}
                    accent={previewBlueprint.accent}
                    size={64}
                  />
                </div>
                <div className="dist-struct-hero-copy">
                  <p className="muted-copy" style={{ margin: 0 }}>
                    {previewBlueprint.tagline}
                  </p>
                  <div
                    className="tiny-hint"
                    style={{
                      color: previewBlueprint.accent,
                      fontWeight: 700,
                      marginTop: '0.3rem',
                    }}
                  >
                    {previewBlueprint.rule_tag}
                  </div>
                </div>
              </div>
              <div className="build-tile-stats-grid">
                <div className="build-mini-stat">
                  <span>Build Cost</span>
                  <strong>
                    {previewBlueprint.alloy_cost.toLocaleString()} Alloy
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>Power / Food</span>
                  <strong>
                    {previewBlueprint.power_delta >= 0
                      ? `+${previewBlueprint.power_delta}`
                      : previewBlueprint.power_delta}{' '}
                    ⚡ /{' '}
                    {previewBlueprint.food_delta >= 0
                      ? `+${previewBlueprint.food_delta}`
                      : previewBlueprint.food_delta}{' '}
                    🌾
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>CXP / Pop</span>
                  <strong>
                    +{previewBlueprint.cxp_per_hr}/h • +
                    {previewBlueprint.base_pop} Pop
                  </strong>
                </div>
                <div className="build-mini-stat">
                  <span>Alloy / Data / Fuel</span>
                  <strong>
                    +{previewBlueprint.alloy_per_hr} / +
                    {previewBlueprint.data_per_hr} / +
                    {previewBlueprint.fuel_per_hr}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </CyberDialog>
      </div>
    )
  }

  // ===================================================================
  // 4. RAID SURFACE — INTERACTIVE REVERSE TOWER-DEFENSE ("TOWER OFFENSE")
  // ===================================================================
  if (activePage === 'raid') {
    const rivalUnlockedDistricts =
      strikeTarget?.city.districts.filter((d) => d.unlocked) ?? []

    return (
      <div className="bento-stage bento-fill cyber-view-enter">
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <div className="row-between">
              <div className="icon-inline-row">
                {strikeTarget && (
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    onClick={() => {
                      setStrikeTarget(null)
                      setActiveReplay(null)
                    }}
                  >
                    ← Rivals
                  </button>
                )}
                <h2 className="section-heading" style={{ margin: 0 }}>
                  {strikeTarget
                    ? `Assault: ${strikeTarget.city.city_name}`
                    : 'Raid'}
                </h2>
              </div>

              <div className="dist-inline-res-chips">
                <span className="dist-mini-chip">
                  <CyberIcon name="res-fuel" size={13} color="#f472b6" />
                  <span>{city.fuel.toLocaleString()} Fuel</span>
                </span>
                <span className="dist-mini-chip">
                  <CyberIcon name="clock" size={13} color="#fbbf24" />
                  <span>{formatDuration(city.raid_cooldown_seconds)}</span>
                </span>
                <button
                  type="button"
                  className="bento-modal-trigger"
                  onClick={() => setRaidLogsOpen(true)}
                >
                  <CyberIcon name="history" size={14} />
                  <span>Logs ({data.raid_logs.length})</span>
                </button>
              </div>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {/* MODE A: RIVAL METROPOLIS LIST */}
            {!strikeTarget ? (
              <div className="dist-rival-stack">
                {city.shield_seconds_remaining > 0 && (
                  <div className="dist-surge-banner" style={{ marginBlockStart: 0 }}>
                    <CyberIcon name="shield" size={14} color="#38bdf8" />
                    <span>
                      Post-Raid Truce Shield active (
                      {formatDuration(city.shield_seconds_remaining)}) —
                      launching a raid drops your shield.
                    </span>
                  </div>
                )}

                {data.raid_targets.length === 0 ? (
                  <p className="muted-copy" style={{ textAlign: 'center' }}>
                    No rival Metropolises detected yet. Invite fellow citizens
                    to found their Capitol!
                  </p>
                ) : (
                  data.raid_targets.map((t) => {
                    const shielded = t.shield_seconds_remaining > 0
                    const canPlan = !shielded && !busy
                    return (
                      <article key={t.user_id} className="build-target-card">
                        <div className="row-between">
                          <div className="build-target-who">
                            <CitizenAvatar
                              userId={t.user_id}
                              name={t.display_name}
                              size={36}
                            />
                            <div>
                              <strong>{t.city_name}</strong>
                              <div className="tiny-hint">
                                {onOpenProfile ? (
                                  <button
                                    type="button"
                                    className="link-inline-btn"
                                    onClick={() => onOpenProfile(t.user_id)}
                                  >
                                    {t.display_name}
                                  </button>
                                ) : (
                                  t.display_name
                                )}{' '}
                                • Lv.{t.district_level} ({t.unlocked_districts_count}
                                /9 Wards)
                              </div>
                            </div>
                          </div>
                          <span className="pill-badge">
                            Def {t.defense_power}
                          </span>
                        </div>

                        <div className="build-target-loot-row">
                          <span className="icon-inline-row">
                            <CyberIcon name="cxp-coin" size={13} />
                            <span>
                              Vault ~{t.est_vault_cxp.toLocaleString()} CXP
                            </span>
                          </span>
                          <span className="icon-inline-row">
                            <CyberIcon
                              name="res-alloy"
                              size={13}
                              color="#fb923c"
                            />
                            <span>~{t.est_alloy.toLocaleString()} Alloy</span>
                          </span>
                          <span className="icon-inline-row">
                            <CyberIcon
                              name="res-data"
                              size={13}
                              color="#a78bfa"
                            />
                            <span>~{t.est_data.toLocaleString()} Data</span>
                          </span>
                        </div>

                        <div className="row-between">
                          <span className="tiny-hint">
                            {shielded
                              ? `Truce Shield: ${formatDuration(t.shield_seconds_remaining)}`
                              : 'Scout visible 6×6 grid & deploy lane drones'}
                          </span>
                          <button
                            type="button"
                            className="btn-primary btn-compact btn-with-icon"
                            disabled={!canPlan}
                            onClick={() => void handleOpenRaidPlanner(t)}
                          >
                            <CyberIcon name="crosshair" size={14} />
                            <span>{shielded ? 'Shielded' : 'Plan Assault'}</span>
                          </button>
                        </div>
                      </article>
                    )
                  })
                )}
              </div>
            ) : (
              /* MODE B: INTERACTIVE REVERSE-TD BATTLEFIELD & DEPLOYMENT CONSOLE */
              <div className="dist-td-console">
                {/* 1. Target Ward Selector */}
                <div className="dist-td-ward-strip">
                  {rivalUnlockedDistricts.map((rd) => (
                    <button
                      key={rd.slot}
                      type="button"
                      className={`mini-filter-btn ${
                        rivalTargetDistrict?.slot === rd.slot ? 'active' : ''
                      }`}
                      disabled={Boolean(activeReplay && !replayFinished)}
                      onClick={() => {
                        triggerHaptic('select')
                        setStrikeSlot(rd.slot)
                        setActiveReplay(null)
                      }}
                    >
                      {rd.name} (Def {rd.defense_rating})
                    </button>
                  ))}
                </div>

                {rivalTargetDistrict?.slot === 4 &&
                  strikeTarget.city.capitol_bastion_active && (
                    <div className="dist-surge-banner" style={{ marginBlockStart: 0 }}>
                      <CyberIcon name="shield" size={14} color="#fb7185" />
                      <span>
                        Capitol Bastion Active (+35% Turret DPS)! Raid &amp;
                        damage outer Perimeter Wards first to break this bonus.
                      </span>
                    </div>
                  )}

                {/* 2. Live 6x6 Reverse-TD Battlefield Grid */}
                {rivalTargetDistrict && (
                  <div className="dist-td-stage-wrap">
                    <div className="row-between" style={{ marginBottom: '0.35rem' }}>
                      <span className="tiny-hint">
                        {activeReplay
                          ? replayFinished
                            ? 'Assault Complete!'
                            : `Simulating Tick ${replayFrameIdx + 1} / ${activeReplay.result.frames?.length ?? 1}...`
                          : selectedOrbitalKey !== 'none'
                            ? `Tap any tile to aim Orbital Strike — Locked: (${orbitalTarget.r + 1}, ${orbitalTarget.c + 1})`
                            : `Attacking from ${attackEdge.toUpperCase()} — Lanes L1..L6`}
                      </span>
                      {!activeReplay ? (
                        <button
                          type="button"
                          className="mini-filter-btn"
                          onClick={() => setShowTurretRanges((v) => !v)}
                        >
                          {showTurretRanges ? 'Hide Ranges' : 'Show Ranges'}
                        </button>
                      ) : !replayFinished ? (
                        <button
                          type="button"
                          className="mini-filter-btn"
                          onClick={() => {
                            const total =
                              activeReplay.result.frames?.length ?? 1
                            setReplayFrameIdx(total - 1)
                            setReplayFinished(true)
                          }}
                        >
                          Skip →
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="mini-filter-btn"
                          onClick={() => {
                            setReplayFrameIdx(0)
                            setReplayFinished(false)
                          }}
                        >
                          Replay
                        </button>
                      )}
                    </div>

                    {/* Lane Entry Markers along chosen Attack Edge */}
                    <div
                      className={`dist-td-board-frame edge-${attackEdge}`}
                    >
                      <div className="dist-td-lane-rail" aria-hidden="true">
                        {[0, 1, 2, 3, 4, 5].map((ln) => {
                          const cnt = plannedSquads.filter(
                            (s) => s.lane === ln,
                          ).length
                          return (
                            <span
                              key={ln}
                              className={`dist-td-lane-pill ${
                                cnt > 0 ? 'has-squad' : ''
                              }`}
                            >
                              L{ln + 1}
                              {cnt > 0 ? `×${cnt}` : ''}
                            </span>
                          )
                        })}
                      </div>

                      <div className="dist-td-grid-container">
                        <div className="build-hex-grid dist-metro-6x6-grid">
                          {Array.from({ length: 36 }, (_, idx) => {
                            const r = Math.floor(idx / 6)
                            const c = idx % 6
                            const key = `${r},${c}`
                            if (rivalGridMaps.coveredSecondarySet.has(key)) {
                              return null
                            }
                            const tile = rivalGridMaps.tileByCell.get(key)
                            const bdef = tile
                              ? buildingMap.get(tile.type)
                              : undefined
                            const isSpan2 = Boolean(tile && tile.size === 2)
                            const liveHp =
                              currentReplayFrame?.tile_hps[key] ??
                              tile?.hp ??
                              100
                            const isBreached = Boolean(tile && liveHp <= 22)
                            const inTurretZone =
                              showTurretRanges &&
                              !activeReplay &&
                              rivalGridMaps.turretCells.has(key)
                            const inShieldZone =
                              (showTurretRanges &&
                                !activeReplay &&
                                rivalGridMaps.shieldCells.has(key)) ||
                              Boolean(
                                currentReplayFrame?.shields_up &&
                                  rivalGridMaps.shieldCells.has(key),
                              )
                            const isOrbitalAim =
                              !activeReplay &&
                              selectedOrbitalKey !== 'none' &&
                              orbitalTarget.r === r &&
                              orbitalTarget.c === c

                            return (
                              <button
                                key={key}
                                type="button"
                                className={`build-tile-cell ${
                                  tile ? 'is-occupied' : 'is-empty'
                                } ${isSpan2 ? 'is-span-2x2' : ''} ${
                                  inTurretZone ? 'is-td-turret-zone' : ''
                                } ${inShieldZone ? 'is-td-shield-zone' : ''} ${
                                  isOrbitalAim ? 'is-td-orbital-aim' : ''
                                } ${isBreached ? 'is-td-breached' : ''}`}
                                style={
                                  {
                                    gridColumn: isSpan2
                                      ? `${c + 1} / span 2`
                                      : `${c + 1}`,
                                    gridRow: isSpan2
                                      ? `${r + 1} / span 2`
                                      : `${r + 1}`,
                                    '--tile-accent': bdef?.accent || '#38bdf8',
                                  } as React.CSSProperties
                                }
                                onClick={() => {
                                  if (
                                    !activeReplay &&
                                    selectedOrbitalKey !== 'none'
                                  ) {
                                    triggerHaptic('select')
                                    setOrbitalTarget({ r, c })
                                  }
                                }}
                                aria-label={
                                  tile && bdef
                                    ? `${bdef.name} Lv.${tile.level} (${liveHp}% HP)`
                                    : `Open cell ${r + 1},${c + 1}`
                                }
                              >
                                {tile && bdef ? (
                                  <>
                                    <DistrictStructureArt
                                      type={tile.type}
                                      accent={bdef.accent}
                                      level={tile.level}
                                      hp={liveHp}
                                      powered={tile.powered && !isBreached}
                                    />
                                    <span className="build-tile-lvl">
                                      L{tile.level}
                                    </span>
                                    <span
                                      className="dist-tile-hp-bar"
                                      aria-hidden="true"
                                    >
                                      <span
                                        className="dist-tile-hp-fill"
                                        style={{
                                          width: `${liveHp}%`,
                                          background:
                                            liveHp > 55
                                              ? '#34d399'
                                              : '#fb7185',
                                        }}
                                      />
                                    </span>
                                  </>
                                ) : null}
                                {isOrbitalAim && (
                                  <span
                                    className="dist-orbital-reticle"
                                    aria-hidden="true"
                                  >
                                    ⊕
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>

                        {/* SVG Laser Beams Overlay during Live Playback */}
                        {currentReplayFrame &&
                          currentReplayFrame.lasers.length > 0 && (
                            <svg
                              viewBox="0 0 600 600"
                              className="dist-td-laser-svg"
                              aria-hidden="true"
                            >
                              {currentReplayFrame.lasers.map((ls, i) => (
                                <g key={i}>
                                  <line
                                    x1={ls.from_c * 100 + 50}
                                    y1={ls.from_r * 100 + 50}
                                    x2={ls.to_c * 100 + 50}
                                    y2={ls.to_r * 100 + 50}
                                    stroke={ls.color}
                                    strokeWidth="11"
                                    strokeLinecap="round"
                                    opacity="0.55"
                                  />
                                  <line
                                    x1={ls.from_c * 100 + 50}
                                    y1={ls.from_r * 100 + 50}
                                    x2={ls.to_c * 100 + 50}
                                    y2={ls.to_r * 100 + 50}
                                    stroke="#ffffff"
                                    strokeWidth="3.5"
                                    strokeLinecap="round"
                                  />
                                </g>
                              ))}
                            </svg>
                          )}

                        {/* Moving Drone Tokens Overlay */}
                        {currentReplayFrame &&
                          currentReplayFrame.drones.map((dr) => (
                            <div
                              key={dr.id}
                              className={`dist-td-drone-token ${
                                !dr.alive ? 'is-downed' : ''
                              }`}
                              style={{
                                insetInlineStart: `${((dr.c + 0.5) / 6) * 100}%`,
                                insetBlockStart: `${((dr.r + 0.5) / 6) * 100}%`,
                                borderColor: dr.accent,
                                boxShadow: `0 0 12px ${dr.accent}`,
                              }}
                            >
                              <CyberIcon
                                name={mapSquadIcon(dr.icon)}
                                size={16}
                                color={dr.accent}
                              />
                              <span className="dist-td-drone-hp">
                                <span
                                  style={{
                                    width: `${Math.round(
                                      (dr.hp / Math.max(1, dr.max_hp)) * 100,
                                    )}%`,
                                    background: dr.accent,
                                  }}
                                />
                              </span>
                            </div>
                          ))}

                        {/* Floating Loot / EMP / Breach Bursts */}
                        {currentReplayFrame &&
                          currentReplayFrame.bursts.map((b, bi) => (
                            <div
                              key={`${currentReplayFrame.tick}-${bi}`}
                              className={`dist-td-burst-tag kind-${b.kind}`}
                              style={{
                                insetInlineStart: `${((b.c + 0.5) / 6) * 100}%`,
                                insetBlockStart: `${((b.r + 0.28) / 6) * 100}%`,
                              }}
                            >
                              {b.label}
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. Post-Raid Summary OR Pre-Raid Loadout Controls */}
                {activeReplay ? (
                  <div className="dist-td-outcome-card">
                    <div
                      className={`build-report-banner ${
                        activeReplay.result.attacker_won ? 'is-win' : 'is-loss'
                      }`}
                    >
                      <strong>
                        {activeReplay.result.attacker_won
                          ? 'BREACH SUCCESSFUL — LOOT EXTRACTED!'
                          : 'ASSAULT REPELLED BY DEFENSES'}
                      </strong>
                      <span>
                        Breached {activeReplay.result.tiles_breached ?? 0}{' '}
                        tile(s) • Spent {activeReplay.fuel_spent} Fuel
                      </span>
                    </div>

                    <div className="dist-inline-res-chips">
                      <span className="dist-mini-chip">
                        <CyberIcon name="cxp-coin" size={14} />
                        <strong>
                          +
                          {(
                            activeReplay.result.cxp_looted +
                            activeReplay.result.victory_bonus_cxp
                          ).toLocaleString()}{' '}
                          CXP
                        </strong>
                      </span>
                      <span className="dist-mini-chip">
                        <CyberIcon name="res-alloy" size={14} color="#fb923c" />
                        <strong>
                          +{activeReplay.result.alloy_looted.toLocaleString()}{' '}
                          Alloy
                        </strong>
                      </span>
                      <span className="dist-mini-chip">
                        <CyberIcon name="res-data" size={14} color="#a78bfa" />
                        <strong>
                          +
                          {(
                            activeReplay.result.data_looted ?? 0
                          ).toLocaleString()}{' '}
                          Data
                        </strong>
                      </span>
                    </div>

                    <div className="row-between">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setReplayFrameIdx(0)
                          setReplayFinished(false)
                        }}
                      >
                        Watch Replay Again
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => {
                          setActiveReplay(null)
                          setStrikeTarget(null)
                        }}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="dist-td-planner-controls">
                    {/* Attack Edge Picker */}
                    <div className="dist-td-control-block">
                      <span className="tiny-hint">
                        1. Choose Attack Edge (Direction drones enter):
                      </span>
                      <div className="dist-edge-picker">
                        {(
                          [
                            ['north', 'North ↓'],
                            ['south', 'South ↑'],
                            ['west', 'West →'],
                            ['east', 'East ←'],
                          ] as const
                        ).map(([edgeKey, label]) => (
                          <button
                            key={edgeKey}
                            type="button"
                            className={`mini-filter-btn ${
                              attackEdge === edgeKey ? 'active' : ''
                            }`}
                            onClick={() => {
                              triggerHaptic('select')
                              setAttackEdge(edgeKey)
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Drone Squads + Lane Assignment (1..4 Squads) */}
                    <div className="dist-td-control-block">
                      <div className="row-between">
                        <span className="tiny-hint">
                          2. Assign Drone Squads &amp; Lanes ({plannedSquads.length}
                          /4):
                        </span>
                        {plannedSquads.length < 4 && (
                          <button
                            type="button"
                            className="mini-filter-btn"
                            onClick={() =>
                              setPlannedSquads((prev) => [
                                ...prev,
                                {
                                  id: Date.now(),
                                  squad_key: 'siphon_raider',
                                  lane: 3,
                                },
                              ])
                            }
                          >
                            + Add Squad
                          </button>
                        )}
                      </div>

                      <div className="dist-squad-slots-list">
                        {plannedSquads.map((slotItem, idx) => {
                          const sdef = squadDefByKey.get(slotItem.squad_key)
                          return (
                            <div key={slotItem.id} className="dist-squad-row">
                              <select
                                className="cyber-input dist-squad-select"
                                value={slotItem.squad_key}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setPlannedSquads((prev) =>
                                    prev.map((p, i) =>
                                      i === idx ? { ...p, squad_key: val } : p,
                                    ),
                                  )
                                }}
                                aria-label={`Squad ${idx + 1} unit type`}
                              >
                                {catalog.raid_squads.map((sq) => (
                                  <option key={sq.key} value={sq.key}>
                                    {sq.name} ({sq.fuel_cost} Fuel • {sq.role})
                                  </option>
                                ))}
                              </select>

                              <div className="dist-lane-mini-btns">
                                {[0, 1, 2, 3, 4, 5].map((ln) => (
                                  <button
                                    key={ln}
                                    type="button"
                                    className={`dist-lane-num-btn ${
                                      slotItem.lane === ln ? 'is-on' : ''
                                    }`}
                                    onClick={() =>
                                      setPlannedSquads((prev) =>
                                        prev.map((p, i) =>
                                          i === idx ? { ...p, lane: ln } : p,
                                        ),
                                      )
                                    }
                                  >
                                    L{ln + 1}
                                  </button>
                                ))}
                              </div>

                              {plannedSquads.length > 1 && (
                                <button
                                  type="button"
                                  className="dist-squad-del-btn"
                                  onClick={() =>
                                    setPlannedSquads((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  aria-label="Remove squad"
                                >
                                  ×
                                </button>
                              )}
                              {sdef && (
                                <span className="tiny-hint dist-squad-desc">
                                  {sdef.tagline}
                                </span>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Optional Orbital Support Power */}
                    <div className="dist-td-control-block">
                      <span className="tiny-hint">
                        3. Optional Orbital Support (Strikes target tile on Tick
                        2):
                      </span>
                      <div className="dist-edge-picker">
                        <button
                          type="button"
                          className={`mini-filter-btn ${
                            selectedOrbitalKey === 'none' ? 'active' : ''
                          }`}
                          onClick={() => setSelectedOrbitalKey('none')}
                        >
                          None (0 Fuel)
                        </button>
                        {catalog.raid_orbitals.map((orb) => (
                          <button
                            key={orb.key}
                            type="button"
                            className={`mini-filter-btn ${
                              selectedOrbitalKey === orb.key ? 'active' : ''
                            }`}
                            onClick={() => setSelectedOrbitalKey(orb.key)}
                            title={orb.tagline}
                          >
                            {orb.name} ({orb.fuel_cost} Fuel)
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-primary btn-wide btn-with-icon"
                      disabled={
                        busy ||
                        city.raid_cooldown_seconds > 0 ||
                        city.fuel < plannedFuelCost
                      }
                      onClick={() => void handleLaunchReverseTdRaid()}
                    >
                      <CyberIcon name="res-fuel" size={16} />
                      <span>
                        {city.raid_cooldown_seconds > 0
                          ? `Hangar Rearming (${formatDuration(city.raid_cooldown_seconds)})`
                          : `Launch Assault • ${plannedFuelCost} Fuel`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RAID LOGS MODAL */}
        <CyberDialog
          open={raidLogsOpen}
          onClose={() => setRaidLogsOpen(false)}
          title="Recent Raid Reports"
        >
          {data.raid_logs.length === 0 ? (
            <p className="muted-copy">No raids recorded yet.</p>
          ) : (
            <div className="stack-list">
              {data.raid_logs.map((lg) => (
                <div key={lg.id} className="build-log-row">
                  <div className="row-between">
                    <strong>
                      {lg.attacker_name} → {lg.defender_name}
                    </strong>
                    <span className="pill-badge">
                      {lg.attacker_won ? 'BREACHED' : 'DEFENDED'}
                    </span>
                  </div>
                  <div className="tiny-hint">
                    {lg.attacker_won
                      ? `Looted +${(
                          lg.cxp_looted + lg.victory_bonus_cxp
                        ).toLocaleString()} CXP & +${lg.alloy_looted.toLocaleString()} Alloy`
                      : `Defended! Salvaged +${lg.salvage_alloy.toLocaleString()} Alloy`}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CyberDialog>
      </div>
    )
  }

  // ===================================================================
  // 5. STYLE SURFACE (BIOMES & NEXUS CORES)
  // ===================================================================
  if (activePage === 'style') {
    return (
      <div className="bento-stage bento-fill cyber-view-enter">
        <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
          <div className="bento-card-header">
            <h2 className="section-heading" style={{ margin: 0 }}>
              Style
            </h2>
            <div
              className="slots-customize-tabs"
              style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
              role="tablist"
              aria-label="Metropolis style categories"
            >
              <button
                type="button"
                role="tab"
                aria-selected={styleSection === 'biomes'}
                className={`slots-customize-tab ${
                  styleSection === 'biomes' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setStyleSection('biomes')
                }}
              >
                <CyberIcon name="globe" size={16} />
                <span>Biomes</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={styleSection === 'cores'}
                className={`slots-customize-tab ${
                  styleSection === 'cores' ? 'is-active' : ''
                }`}
                onClick={() => {
                  triggerHaptic('select')
                  setStyleSection('cores')
                }}
              >
                <CyberIcon name="diamond" size={16} />
                <span>Nexus Cores</span>
              </button>
            </div>
          </div>

          <div className="bento-scroll-body slots-subpage-scroll">
            {styleSection === 'biomes' ? (
              <div className="build-cosmetic-grid">
                {catalog.biomes.map((bm) => {
                  const owned = city.unlocked_biomes.includes(bm.key)
                  const equipped = city.equipped_biome === bm.key
                  return (
                    <article
                      key={bm.key}
                      className={`build-cosmetic-card ${
                        equipped ? 'is-equipped' : ''
                      }`}
                      style={{ background: bm.bg, borderColor: bm.grid_line }}
                    >
                      <div className="row-between">
                        <strong style={{ color: bm.accent }}>{bm.name}</strong>
                        <span className="pill-badge">
                          {bm.tier.toUpperCase()}
                        </span>
                      </div>
                      <p className="tiny-hint">{bm.tagline}</p>
                      <button
                        type="button"
                        className={
                          equipped
                            ? 'btn-secondary btn-compact'
                            : 'btn-primary btn-compact'
                        }
                        disabled={
                          busy || equipped || (!owned && user.cxp < bm.cost_cxp)
                        }
                        onClick={() => void handleSelectCosmetic('biome', bm.key)}
                      >
                        {equipped
                          ? 'Equipped'
                          : owned
                            ? 'Equip'
                            : `Unlock • ${bm.cost_cxp.toLocaleString()} CXP`}
                      </button>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="build-cosmetic-grid">
                {catalog.core_skins.map((cs) => {
                  const owned = city.unlocked_cores.includes(cs.key)
                  const equipped = city.equipped_core === cs.key
                  return (
                    <article
                      key={cs.key}
                      className={`build-cosmetic-card ${
                        equipped ? 'is-equipped' : ''
                      }`}
                    >
                      <div className="row-between">
                        <div className="build-core-preview-row">
                          <span
                            className="build-core-swatch"
                            style={{
                              background: cs.accent,
                              boxShadow: `0 0 14px ${cs.glow}`,
                            }}
                          />
                          <strong style={{ color: cs.accent }}>
                            {cs.name}
                          </strong>
                        </div>
                        <span className="pill-badge">
                          {cs.tier.toUpperCase()}
                        </span>
                      </div>
                      <p className="tiny-hint">{cs.tagline}</p>
                      <button
                        type="button"
                        className={
                          equipped
                            ? 'btn-secondary btn-compact'
                            : 'btn-primary btn-compact'
                        }
                        disabled={
                          busy || equipped || (!owned && user.cxp < cs.cost_cxp)
                        }
                        onClick={() => void handleSelectCosmetic('core', cs.key)}
                      >
                        {equipped
                          ? 'Equipped'
                          : owned
                            ? 'Equip'
                            : `Unlock • ${cs.cost_cxp.toLocaleString()} CXP`}
                      </button>
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    )
  }

  // ===================================================================
  // 6. GUIDE SURFACE (DRY SIMCITY + REVERSE-TD INSTRUCTIONAL GLOSSARY)
  // ===================================================================
  return (
    <div className="bento-stage bento-fill cyber-view-enter">
      <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
        <div className="bento-card-header">
          <h2 className="section-heading" style={{ margin: 0 }}>
            Guide
          </h2>
        </div>

        <div className="bento-scroll-body slots-subpage-scroll">
          <div className="slots-howto-stack">
            <div className="slots-howto-card">
              <h3>Overview</h3>
              <p>
                Districts is a multi-ward city builder and tactical raid game.
                You start with a 6×6 Central Capitol and expand outward across a
                3×3 Metropolis map (up to 9 specialized 6×6 Districts, or 324
                tiles). Playing earns CXP passively into your Tax Vault, from
                Mayor Petitions, from R&amp;D Patent Exports, and from raiding
                rival Metropolises. CXP is never spent on buildings, upgrades,
                or raids.
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>One Resource, One Job</h3>
              <p>
                Each resource has one specific function: Power and Food are live
                Metropolis-wide Supply vs. Demand capacities. If Power drops
                below zero, power-consuming buildings throttle down (you can
                also toggle individual buildings off). Maintaining a 15%+ Food
                surplus grants +12% CXP tax. Alloy is spent only to build
                structures, upgrade structures (Lv. 1–5), repair raid damage,
                and charter new Districts. Data is spent only in Govern →
                R&amp;D to discover new Blueprints and claim repeatable Patent
                Grants. Fuel is spent only to deploy Raid drone squads and
                orbital strikes.
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>The 3×3 Metropolis Map &amp; Regional Specialization</h3>
              <p>
                Tap Map (X/9) in Build to view all 9 Districts. As your
                Metropolis Population grows, you can spend Alloy to charter 8
                surrounding wards, each with a permanent terrain bonus (+25%
                Alloy in Iron Crater, +30% Food in Bio-Basin, +30% Data in Cryo
                Summit, +25% CXP in Neon Harbor, etc.). Power and Food share
                globally across all 9 wards, while factory Pollution stays local
                to its own 6×6 District—allowing you to isolate heavy smelters
                in an industrial ward while keeping residential wards spotless.
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>Citizen Evolution: Tiers 1, 2, &amp; 3</h3>
              <p>
                Residential buildings evolve automatically when local SimCity
                needs are satisfied. Tier 1 (Settlers) is the baseline. Tier 2
                (Technicians, 1.5× Pop and 2.4× CXP tax) requires Clean Air (no
                unbuffered factory smog) plus Transit Access (a Mag-Lev Station,
                Cargo Trade Port, or Orbital Skyhook anywhere in the same Row or
                Column). Tier 3 (Architects, 2.2× Pop and 5.5× CXP tax) requires
                Tier 2 plus Civic Service (Clinic, Precinct, AI Core, or
                Cathedral within 3×3), Culture (Holo-Theater, Bio-Dome,
                Galleria, or Cathedral within 3×3), and Axis Symmetry.
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>Spatial Synergies, Symmetry &amp; 2×2 Wonders</h3>
              <p>
                Neighboring structures interact directly: Night Bazaars gain
                +25% CXP for each adjacent Residential tile, Symmetry Parks
                scrub factory smog in a 3×3 area, and Aero-Turbines generate
                extra Power beside open space or Parks. Mirroring matching
                building types across the vertical or horizontal centerline
                grants +25% yield, while 4-way Dual-Axis Quad Symmetry grants
                +60% yield. Late-game R&amp;D unlocks two 2×2 (4-tile)
                Centerpiece Wonders: the Harmonic Cathedral and Orbital Skyhook.
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>Govern: Mayor&apos;s Desk, Budget &amp; Patents</h3>
              <p>
                Govern is your active Mayor&apos;s Desk. Rotating 4-hour City
                Conditions shift global modifiers, and citizen Petitions arrive
                in your Inbox with two-choice dilemmas granting immediate CXP,
                resources, or timed buffs. You can freely shift your pool of
                Budget Chips across 4 departments, set a Metropolis Ordinance,
                assign per-District Zoning Charters, discover 19 advanced
                Blueprints, and spend surplus Data on repeatable Civic Patent
                Exports (+320 CXP straight to your wallet).
              </p>
            </div>

            <div className="slots-howto-card">
              <h3>Raid: Reverse Tower-Defense Lane Assaults</h3>
              <p>
                Tapping Plan Assault on a rival opens their live 6×6 District
                grid so you can inspect their Turret ranges, Shield Domes,
                Bulkhead walls, Power Plants, and Bazaars. Choose an Attack Edge
                (North, South, West, or East), assign 1 to 4 Drone Squads
                (Vanguard Mech tank, EMP Striker turret stunner, fast Siphon
                Raider looter, or splash Breach Bomber) to Lanes L1–L6 using
                Fuel, and optionally aim a Tick-2 Orbital Strike. Destroying a
                ward&apos;s Power Plants collapses its Shield Domes mid-raid.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
