import { useCallback, useEffect, useMemo, useState } from 'react'
import { buildApi } from '../api'
import { triggerHaptic } from '../telegram'
import type {
  BuildBuildingDef,
  BuildCityState,
  BuildRaidResult,
  BuildStatePayload,
  BuildTile,
} from '../types'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import { CyberIcon } from './CyberIcon'

export type BuildSubTab = 'city' | 'raids' | 'upgrades' | 'style' | 'ranks'

interface BuildGameViewProps {
  activePage: BuildSubTab
  myUserId: number
  onLiveCxpChange: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

const DRONE_IMAGES: Record<'scout' | 'emp' | 'siege', string> = {
  scout: '/assets/build-drone-scout.webp',
  emp: '/assets/build-drone-emp.webp',
  siege: '/assets/build-drone-siege.webp',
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

/**
 * Bespoke animated architectural SVG graphics for all 12 buildings on the 6x6 grid.
 */
function BuildingSvgArt({
  type,
  accent,
  level,
}: {
  type: string
  accent: string
  level: number
}) {
  const glowStyle = {
    filter: `drop-shadow(0 0 ${Math.min(10, 4 + level)}px ${accent})`,
  }

  switch (type) {
    case 'solar_array':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="8,32 24,14 40,32 24,40" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <line x1="16" y1="23" x2="32" y2="36" stroke={accent} strokeWidth="1.4" strokeOpacity="0.8" />
          <line x1="32" y1="23" x2="16" y2="36" stroke={accent} strokeWidth="1.4" strokeOpacity="0.8" />
          <circle cx="24" cy="11" r="4" fill={accent} className="build-svg-pulse" />
        </svg>
      )
    case 'fusion_core':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <ellipse cx="24" cy="24" rx="15" ry="7" fill="none" stroke={accent} strokeWidth="2" className="build-svg-spin-slow" />
          <ellipse cx="24" cy="24" rx="7" ry="15" fill="none" stroke={accent} strokeWidth="1.8" strokeOpacity="0.7" />
          <circle cx="24" cy="24" r="6" fill={accent} className="build-svg-pulse" />
        </svg>
      )
    case 'zero_point_spire':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="24,5 34,38 24,43 14,38" fill={accent} fillOpacity="0.26" stroke={accent} strokeWidth="2" />
          <ellipse cx="24" cy="22" rx="14" ry="5" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.5" className="build-svg-pulse" />
          <circle cx="24" cy="14" r="3.2" fill="#ffffff" />
        </svg>
      )
    case 'alloy_foundry':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <rect x="9" y="21" width="30" height="19" rx="3" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <rect x="13" y="10" width="6" height="11" fill={accent} fillOpacity="0.5" stroke={accent} strokeWidth="1.6" />
          <rect x="27" y="13" width="6" height="8" fill={accent} fillOpacity="0.5" stroke={accent} strokeWidth="1.6" />
          <rect x="15" y="28" width="18" height="5" rx="1.5" fill={accent} className="build-svg-pulse" />
        </svg>
      )
    case 'nano_fab':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="24,8 39,17 39,33 24,42 9,33 9,17" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="2" />
          <polygon points="24,15 32,20 32,29 24,34 16,29 16,20" fill={accent} fillOpacity="0.45" className="build-svg-pulse" />
        </svg>
      )
    case 'orbital_lift':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <line x1="24" y1="4" x2="24" y2="41" stroke={accent} strokeWidth="3" />
          <polygon points="12,38 24,28 36,38 24,43" fill={accent} fillOpacity="0.3" stroke={accent} strokeWidth="1.8" />
          <rect x="18" y="12" width="12" height="6" rx="2" fill="#ffffff" className="build-svg-float" />
        </svg>
      )
    case 'hab_tower':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <rect x="13" y="9" width="22" height="32" rx="3" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <rect x="18" y="14" width="4" height="4" fill={accent} />
          <rect x="26" y="14" width="4" height="4" fill={accent} />
          <rect x="18" y="22" width="4" height="4" fill="#ffffff" className="build-svg-pulse" />
          <rect x="26" y="22" width="4" height="4" fill={accent} />
          <rect x="18" y="30" width="12" height="4" fill={accent} fillOpacity="0.8" />
        </svg>
      )
    case 'cyber_bazaar':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="8,20 24,10 40,20 40,38 8,38" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <line x1="8" y1="22" x2="40" y2="22" stroke={accent} strokeWidth="2" />
          <polygon points="24,25 30,31 24,36 18,31" fill="#ffffff" className="build-svg-pulse" />
        </svg>
      )
    case 'data_spire':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="24,6 36,16 32,40 16,40 12,16" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <line x1="18" y1="20" x2="30" y2="20" stroke="#ffffff" strokeWidth="1.8" />
          <line x1="17" y1="27" x2="31" y2="27" stroke={accent} strokeWidth="1.8" className="build-svg-pulse" />
          <line x1="19" y1="34" x2="29" y2="34" stroke="#ffffff" strokeWidth="1.8" />
        </svg>
      )
    case 'symmetry_monument':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <polygon points="24,5 39,24 24,43 9,24" fill={accent} fillOpacity="0.25" stroke={accent} strokeWidth="2" />
          <polygon points="24,13 32,24 24,35 16,24" fill="#ffffff" fillOpacity="0.85" className="build-svg-pulse" />
          <line x1="24" y1="5" x2="24" y2="43" stroke={accent} strokeWidth="1.4" />
        </svg>
      )
    case 'aegis_turret':
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <path d="M24 7 L38 14 V26 C38 34 31 39 24 42 C17 39 10 34 10 26 V14 Z" fill={accent} fillOpacity="0.24" stroke={accent} strokeWidth="2" />
          <circle cx="24" cy="23" r="5" fill={accent} className="build-svg-pulse" />
          <line x1="24" y1="12" x2="24" y2="18" stroke="#ffffff" strokeWidth="2" />
        </svg>
      )
    case 'drone_hangar':
    default:
      return (
        <svg viewBox="0 0 48 48" className="build-tile-svg" style={glowStyle} aria-hidden="true">
          <path d="M8 36 V22 C8 13 15 9 24 9 C33 9 40 13 40 22 V36 Z" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <polygon points="24,18 33,29 24,26 15,29" fill="#ffffff" className="build-svg-float" />
        </svg>
      )
  }
}

export function BuildGameView({
  activePage,
  myUserId,
  onLiveCxpChange,
  onOpenProfile,
  onShowToast,
}: BuildGameViewProps) {
  const [data, setData] = useState<BuildStatePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Interactive 6x6 Grid selection & Move mode
  const [selectedCoord, setSelectedCoord] = useState<{
    r: number
    c: number
  } | null>({ r: 2, c: 2 })
  const [moveSource, setMoveSource] = useState<{ r: number; c: number } | null>(
    null,
  )
  const [buildCatFilter, setBuildCatFilter] = useState<string>('all')

  // Live smooth vault CXP ticker (visual interpolation between refreshes)
  const [liveVaultCxp, setLiveVaultCxp] = useState<number>(0)
  const [harvestBurst, setHarvestBurst] = useState<number | null>(null)

  // City Rename, Battle History, & Mobile Style Switcher Modals
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [raidLogsOpen, setRaidLogsOpen] = useState(false)
  const [styleSection, setStyleSection] = useState<'biomes' | 'cores'>('biomes')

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
      setError(err instanceof Error ? err.message : 'Could not load Build.')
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
          <p className="muted-copy">Booting Neon District Grid...</p>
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
  const selectedTile = selectedCoord
    ? tileByCoord.get(`${selectedCoord.r},${selectedCoord.c}`) ?? null
    : null
  const selectedDef = selectedTile
    ? buildingMap.get(selectedTile.type) ?? null
    : null

  const filteredBuildings = catalog.buildings.filter(
    (b) => buildCatFilter === 'all' || b.category === buildCatFilter,
  )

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
        setSelectedCoord({ r, c })
        setMoveSource(null)
        triggerHaptic('success')
        onShowToast('Repositioned structure! Symmetry recalculated.')
      } catch (err) {
        triggerHaptic('error')
        onShowToast(err instanceof Error ? err.message : 'Move failed.')
      } finally {
        setBusy(false)
      }
      return
    }
    setSelectedCoord({ r, c })
  }

  const handleConstruct = async (buildingKey: string) => {
    if (!selectedCoord || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.construct(
        selectedCoord.r,
        selectedCoord.c,
        buildingKey,
      )
      applyPayload(res.state)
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
    if (!selectedCoord || !selectedTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.upgrade(selectedCoord.r, selectedCoord.c)
      applyPayload(res.state)
      onShowToast(`Upgraded to Level ${res.new_level}!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Upgrade failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleDemolishTile = async () => {
    if (!selectedCoord || !selectedTile || busy) return
    try {
      setBusy(true)
      triggerHaptic('medium')
      const res = await buildApi.demolish(selectedCoord.r, selectedCoord.c)
      applyPayload(res.state)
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
      onShowToast(`12-hour Peace Shield activated!`)
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Shield failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleLaunchRaid = async (targetUserId: number) => {
    if (busy) return
    try {
      setBusy(true)
      triggerHaptic('heavy')
      const res = await buildApi.raid(targetUserId)
      applyPayload(res.state)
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
          ? `Unlocked & equipped new ${kind === 'biome' ? 'City Biome' : 'Nexus Core'}!`
          : `Equipped ${kind === 'biome' ? 'City Biome' : 'Nexus Core'}!`,
      )
    } catch (err) {
      triggerHaptic('error')
      onShowToast(err instanceof Error ? err.message : 'Style update failed.')
    } finally {
      setBusy(false)
    }
  }

  const vaultFillPct = Math.min(
    100,
    Math.round((liveVaultCxp / Math.max(1, city.vault_cap_cxp)) * 100),
  )

  return (
    <div className="build-view-root cyber-view-enter">
      {/* ================= TAB 1: CITY (SYMMETRICAL SINGLE-SCREEN BENTO) ================= */}
      {activePage === 'city' && (
        <div className="build-city-bento">
          {/* District Nexus Command Header + Passive Vault Harvest (Top-Right on Desktop) */}
          <section className="panel-card cyber-bracket-card build-hud-card build-bento-hud">
            <div className="build-hud-top">
              <div
                className="build-nexus-orb"
                style={{
                  borderColor: activeCoreSkin?.accent || '#34d399',
                  boxShadow: `0 0 24px ${activeCoreSkin?.glow || 'rgba(52,211,153,0.5)'}`,
                }}
              >
                <img
                  src="/assets/build-nexus-core.webp"
                  alt=""
                  width={68}
                  height={68}
                  className="build-nexus-img"
                />
              </div>

              <div className="build-hud-identity">
                <div className="build-city-title-row">
                  <h2 className="section-heading">{city.city_name}</h2>
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => {
                      setNameDraft(city.city_name)
                      setEditingName(true)
                    }}
                  >
                    Rename
                  </button>
                </div>

                <div className="build-hud-badges">
                  <span className="pill-badge">
                    District Lvl {city.district_level}
                  </span>
                  <span className="pill-badge">
                    Prosperity {city.prosperity_score.toLocaleString()}
                  </span>
                  <span
                    className={`pill-badge ${city.symmetry_pct >= 80 ? 'gold-pill' : ''}`}
                  >
                    Symmetry {city.symmetry_pct}% (+{city.symmetry_bonus_pct}%)
                  </span>
                </div>
              </div>
            </div>

            {/* Live Resource Strip */}
            <div className="build-resource-strip">
              <div className="build-res-box">
                <span className="tiny-hint">Alloy</span>
                <strong>
                  {city.alloy.toLocaleString()} /{' '}
                  {city.alloy_cap.toLocaleString()}
                </strong>
                <span className="tiny-hint">+{city.alloy_per_hr}/hr</span>
              </div>
              <div className="build-res-box">
                <span className="tiny-hint">Energy</span>
                <strong
                  style={{
                    color: city.energy_net >= 0 ? '#34d399' : '#fb7185',
                  }}
                >
                  {city.energy_net >= 0 ? `+${city.energy_net}` : city.energy_net}
                </strong>
                <span className="tiny-hint">
                  {city.efficiency_pct}% Efficiency
                </span>
              </div>
              <div className="build-res-box">
                <span className="tiny-hint">Passive CXP</span>
                <strong style={{ color: '#fbbf24' }}>
                  +{city.cxp_per_hr}/hr
                </strong>
                <span className="tiny-hint">Pop {city.population}</span>
              </div>
              <div className="build-res-box">
                <span className="tiny-hint">Defense</span>
                <strong style={{ color: '#38bdf8' }}>
                  {city.defense_power} PWR
                </strong>
                <span className="tiny-hint">
                  {city.shield_seconds_remaining > 0
                    ? `Shield ${formatDuration(city.shield_seconds_remaining)}`
                    : 'Unshielded'}
                </span>
              </div>
            </div>

            {/* Passive CXP Vault Harvest Bar */}
            <div className="build-vault-bar-wrap">
              <div className="build-vault-meter-col">
                <div className="row-between">
                  <span className="tiny-hint">
                    City CXP Vault:{' '}
                    <strong>{Math.floor(liveVaultCxp).toLocaleString()}</strong> /{' '}
                    {city.vault_cap_cxp.toLocaleString()} CXP ({vaultFillPct}%)
                  </span>
                  {harvestBurst !== null && (
                    <span className="build-harvest-burst">
                      +{harvestBurst.toLocaleString()} CXP Banked!
                    </span>
                  )}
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
                className="btn-primary btn-wide btn-with-icon build-harvest-btn"
                disabled={busy || liveVaultCxp < 1}
                onClick={() => void handleHarvest()}
              >
                <CyberIcon name="cxp-coin" size={16} />
                <span>
                  {liveVaultCxp >= 1
                    ? `Harvest +${Math.floor(liveVaultCxp).toLocaleString()} CXP`
                    : 'Vault Accruing...'}
                </span>
              </button>
            </div>
          </section>

          {/* 6x6 Neon District Grid (Full Left Column on Desktop) */}
          <section
            className="panel-card build-grid-stage build-bento-grid"
            style={
              {
                background: activeBiome?.bg,
                '--build-grid-line':
                  activeBiome?.grid_line || 'rgba(52,211,153,0.24)',
                '--build-biome-accent': activeBiome?.accent || '#34d399',
              } as React.CSSProperties
            }
          >
              <div className="row-between">
                <span className="tiny-hint">
                  {moveSource
                    ? 'Tap any tile to move/swap structure (tap same tile to cancel)'
                    : '6×6 Neon District • Mirror across center line for Symmetry Bonus'}
                </span>
                <span className="pill-badge">{city.building_count}/36</span>
              </div>

              <div className="build-grid-wrapper">
                {/* Glowing Bilateral Symmetry Mirror Line down the exact center */}
                <div className="build-symmetry-axis" aria-hidden="true" />
                <div className="build-hex-grid">
                  {Array.from({ length: catalog.grid_rows }).map((_, r) =>
                    Array.from({ length: catalog.grid_cols }).map((__, c) => {
                      const tile = tileByCoord.get(`${r},${c}`)
                      const bdef = tile ? buildingMap.get(tile.type) : null
                      const isSelected =
                        selectedCoord?.r === r && selectedCoord?.c === c
                      const isMoveSrc =
                        moveSource?.r === r && moveSource?.c === c
                      return (
                        <button
                          key={`${r}-${c}`}
                          type="button"
                          className={`build-tile-cell ${tile ? 'is-occupied' : 'is-empty'} ${tile?.is_symmetric ? 'is-symmetric' : ''} ${isSelected ? 'is-selected' : ''} ${isMoveSrc ? 'is-move-src' : ''}`}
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
                              ? `Row ${r + 1} Col ${c + 1}: ${bdef.name} Level ${tile.level}`
                              : `Row ${r + 1} Col ${c + 1}: Empty lot`
                          }
                        >
                          {tile && bdef ? (
                            <>
                              <BuildingSvgArt
                                type={tile.type}
                                accent={bdef.accent}
                                level={tile.level}
                              />
                              <span className="build-tile-lvl">
                                L{tile.level}
                              </span>
                              {tile.is_symmetric && (
                                <span
                                  className="build-tile-sym-dot"
                                  title="Bilateral Symmetry Bonus Active"
                                />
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
            </section>

            {/* Tile Inspector / Construction Drawer (Bottom-Right on Desktop) */}
            <section className="panel-card build-inspector-panel build-bento-inspector">
              {selectedCoord && selectedTile && selectedDef ? (
                <div className="build-tile-detail">
                  <div className="row-between">
                    <h3 className="sub-heading">{selectedDef.name}</h3>
                    <span className="pill-badge">
                      Level {selectedTile.level} / {catalog.max_building_level}
                    </span>
                  </div>
                  <p className="tiny-hint">{selectedDef.tagline}</p>

                  <div className="build-tile-stats-grid">
                    <div className="build-mini-stat">
                      <span>CXP/hr</span>
                      <strong>+{selectedTile.cxp_per_hr}</strong>
                    </div>
                    <div className="build-mini-stat">
                      <span>Alloy/hr</span>
                      <strong>+{selectedTile.alloy_per_hr}</strong>
                    </div>
                    <div className="build-mini-stat">
                      <span>Defense</span>
                      <strong>{selectedTile.defense}</strong>
                    </div>
                    <div className="build-mini-stat">
                      <span>Synergy</span>
                      <strong>
                        {selectedTile.is_symmetric ? 'SYM + ' : ''}
                        {selectedTile.synergy_hits} Adj
                      </strong>
                    </div>
                  </div>

                  {selectedTile.level < catalog.max_building_level ? (
                    (() => {
                      const nextCost = calcUpgradeCost(
                        selectedDef,
                        selectedTile.level + 1,
                      )
                      const canAfford =
                        user.cxp >= nextCost.cxp &&
                        city.alloy >= nextCost.alloy
                      return (
                        <button
                          type="button"
                          className="btn-primary btn-wide"
                          disabled={busy || !canAfford}
                          onClick={() => void handleUpgradeTile()}
                        >
                          Upgrade to Lvl {selectedTile.level + 1} (
                          {nextCost.cxp.toLocaleString()} CXP •{' '}
                          {nextCost.alloy.toLocaleString()} Alloy)
                        </button>
                      )
                    })()
                  ) : (
                    <div className="pill-badge gold-pill">MAX LEVEL 10</div>
                  )}

                  <div className="build-tile-action-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={busy}
                      onClick={() => {
                        triggerHaptic('select')
                        setMoveSource(selectedCoord)
                      }}
                    >
                      Move / Swap (Free)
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
              ) : (
                <div className="build-construct-drawer">
                  <div className="row-between">
                    <h3 className="sub-heading">
                      Construct on Tile ({(selectedCoord?.r ?? 0) + 1},{' '}
                      {(selectedCoord?.c ?? 0) + 1})
                    </h3>
                  </div>

                  <div className="filter-scroll-row">
                    <button
                      type="button"
                      className={`mini-filter-btn ${buildCatFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setBuildCatFilter('all')}
                    >
                      All (12)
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

                  <div className="build-catalog-list">
                    {filteredBuildings.map((b) => {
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
                            <BuildingSvgArt
                              type={b.key}
                              accent={b.accent}
                              level={1}
                            />
                          </div>
                          <div className="build-cat-info">
                            <strong>{b.name}</strong>
                            <span className="tiny-hint">{b.tagline}</span>
                            <div className="build-cat-tags">
                              {b.cxp_per_hr > 0 && (
                                <span>+{b.cxp_per_hr} CXP/h</span>
                              )}
                              {b.alloy_per_hr > 0 && (
                                <span>+{b.alloy_per_hr} Alloy/h</span>
                              )}
                              <span>
                                {b.energy_delta >= 0
                                  ? `+${b.energy_delta}`
                                  : b.energy_delta}{' '}
                                E
                              </span>
                              {b.defense > 0 && <span>+{b.defense} Def</span>}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn-primary btn-xs"
                            disabled={busy || !canAfford || !selectedCoord}
                            onClick={() => void handleConstruct(b.key)}
                          >
                            {b.base_cxp_cost} CXP
                            <br />
                            {b.base_alloy_cost} Alloy
                          </button>
                        </article>
                      )
                    })}
                  </div>
                </div>
              )}
            </section>
        </div>
      )}

      {/* ================= TAB 2: RAIDS (SYMMETRICAL 2-COLUMN RTS BENTO) ================= */}
      {activePage === 'raids' && (
        <div className="bento-stage bento-fill bento-compact-h bento-grid-2 mobile-stack-auto">
          {/* Left Pane: Drone Fleet Training & Peace Shield */}
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <div className="row-between">
                <div>
                  <span className="pill-badge">
                    Attack {city.attack_power} PWR • EMP {city.emp_power}
                  </span>
                  <h2 className="section-heading">
                    Drone Hangar ({city.total_drones}/{city.drone_cap})
                  </h2>
                </div>
                {data.raid_logs.length > 0 && (
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setRaidLogsOpen(true)}
                  >
                    <CyberIcon name="history" size={14} />
                    <span>Reports ({data.raid_logs.length})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="bento-scroll-body">
              <div className="build-drone-grid">
                {catalog.drones.map((unit) => {
                  const owned = city.drones[unit.key] ?? 0
                  const freeSlots = Math.max(
                    0,
                    city.drone_cap - city.total_drones,
                  )
                  const can1 =
                    freeSlots >= 1 &&
                    user.cxp >= unit.cxp_cost &&
                    city.alloy >= unit.alloy_cost
                  const can3 =
                    freeSlots >= 3 &&
                    user.cxp >= unit.cxp_cost * 3 &&
                    city.alloy >= unit.alloy_cost * 3
                  return (
                    <article
                      key={unit.key}
                      className="build-drone-card"
                      style={
                        { '--tile-accent': unit.accent } as React.CSSProperties
                      }
                    >
                      <img
                        src={DRONE_IMAGES[unit.key]}
                        alt={unit.name}
                        width={60}
                        height={60}
                        className="build-drone-img"
                      />
                      <div className="build-drone-meta">
                        <div className="row-between">
                          <strong>{unit.name}</strong>
                          <span className="pill-badge">×{owned}</span>
                        </div>
                        <p className="tiny-hint">{unit.tagline}</p>
                        <div className="tiny-hint">
                          ATK {unit.attack} • EMP {unit.emp_power} •{' '}
                          {unit.cxp_cost} CXP + {unit.alloy_cost} Alloy
                        </div>
                      </div>
                      <div className="build-drone-btns">
                        <button
                          type="button"
                          className="btn-primary btn-xs"
                          disabled={busy || !can1}
                          onClick={() => void handleTrainDrone(unit.key, 1)}
                        >
                          Train +1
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
            </div>

            <div className="build-shield-row" style={{ flex: 'none' }}>
              <div>
                <strong>District Peace Shield</strong>
                <p className="tiny-hint">
                  {city.shield_seconds_remaining > 0
                    ? `Active for ${formatDuration(city.shield_seconds_remaining)} — blocks hostile raids.`
                    : `Protect your vault for ${catalog.peace_shield_hours}h (raiding drops shield).`}
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary btn-xs"
                disabled={busy || user.cxp < catalog.peace_shield_cost_cxp}
                onClick={() => void handleActivateShield()}
              >
                Activate ({catalog.peace_shield_cost_cxp.toLocaleString()} CXP)
              </button>
            </div>
          </section>

          {/* Right Pane: Rival Districts Scrollable Target List */}
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <div className="row-between">
                <div>
                  <span className="pill-badge">
                    {city.raid_cooldown_seconds > 0
                      ? `Cooldown: ${formatDuration(city.raid_cooldown_seconds)}`
                      : 'Squad Ready'}
                  </span>
                  <h2 className="section-heading">
                    Rival Districts ({data.raid_targets.length})
                  </h2>
                </div>
              </div>
            </div>

            {data.raid_targets.length === 0 ? (
              <p className="empty-hint">
                No rival districts founded yet — invite @symmcity citizens to
                play Build!
              </p>
            ) : (
              <div className="build-targets-list bento-scroll-body">
                {data.raid_targets.map((t) => {
                  const shielded = t.shield_seconds_remaining > 0
                  const canRaid =
                    !shielded &&
                    city.raid_cooldown_seconds <= 0 &&
                    city.total_drones > 0
                  return (
                    <div key={t.user_id} className="build-target-row">
                      <div className="build-target-info">
                        <strong>{t.display_name}</strong>
                        <span className="tiny-hint">
                          {t.city_name} • Lvl {t.district_level} • Def{' '}
                          {t.defense_power} • Sym {t.symmetry_pct}%
                        </span>
                        <span className="tiny-hint">
                          Est. Vault: ~{t.est_vault_cxp.toLocaleString()} CXP •{' '}
                          ~{t.est_alloy.toLocaleString()} Alloy
                        </span>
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
                          disabled={busy || !canRaid}
                          onClick={() => void handleLaunchRaid(t.user_id)}
                        >
                          {shielded
                            ? `Shield (${formatDuration(t.shield_seconds_remaining)})`
                            : 'Raid'}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ================= TAB 3: UPGRADES (TECH LAB BENTO) ================= */}
      {activePage === 'upgrades' && (
        <div className="bento-stage bento-fit">
          <section className="panel-card cyber-bracket-card bento-card">
            <div className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="bolt" size={20} />
                  <span>District Tech Lab</span>
                </h2>
                <span className="pill-badge">
                  {city.alloy.toLocaleString()} Alloy Available
                </span>
              </div>
            </div>

            <div className="bento-scroll-body">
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
        </div>
      )}

      {/* ================= TAB 4: STYLE (BIOMES & NEXUS CORES BENTO) ================= */}
      {activePage === 'style' && (
        <div className="bento-stage bento-fit">
          <div
            className="segmented-two-switch"
            role="group"
            aria-label="District cosmetics category"
            style={{ flex: 'none' }}
          >
            <button
              type="button"
              aria-pressed={styleSection === 'biomes'}
              className={`mini-filter-btn btn-with-icon ${styleSection === 'biomes' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                setStyleSection('biomes')
              }}
            >
              <CyberIcon name="palette" size={14} />
              <span>City Grid Biomes ({catalog.biomes.length})</span>
            </button>
            <button
              type="button"
              aria-pressed={styleSection === 'cores'}
              className={`mini-filter-btn btn-with-icon ${styleSection === 'cores' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select')
                setStyleSection('cores')
              }}
            >
              <CyberIcon name="crystal" size={14} />
              <span>Nexus Core Skins ({catalog.core_skins.length})</span>
            </button>
          </div>

          {styleSection === 'biomes' ? (
            <section className="panel-card cyber-bracket-card bento-card">
              <div className="bento-card-header">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="palette" size={20} />
                  <span>City Grid Biomes</span>
                </h2>
              </div>
              <div className="bento-scroll-body">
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
              </div>
            </section>
          ) : (
            <section className="panel-card cyber-bracket-card bento-card">
              <div className="bento-card-header">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="crystal" size={20} />
                  <span>Nexus Core Skins</span>
                </h2>
              </div>
              <div className="bento-scroll-body">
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
                          <img
                            src="/assets/build-nexus-core.webp"
                            alt={c.name}
                            width={46}
                            height={46}
                            className="build-core-thumb"
                            style={{ boxShadow: `0 0 18px ${c.glow}` }}
                          />
                          <div>
                            <strong style={{ color: c.accent }}>
                              {c.name}
                            </strong>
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
              </div>
            </section>
          )}
        </div>
      )}

      {/* ================= TAB 5: RANKS (CENTERED SINGLE-COLUMN LEADERBOARD BENTO) ================= */}
      {activePage === 'ranks' && (
        <div className="bento-stage bento-fit">
          <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
            <div className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="trophy" size={20} />
                  <span>Build Leaderboard</span>
                </h2>
                <span className="pill-badge">
                  {data.leaderboard.length} Mayors
                </span>
              </div>
            </div>

            {data.leaderboard.length === 0 ? (
              <p className="empty-hint">
                No districts built yet — place your first buildings to claim #1!
              </p>
            ) : (
              <div className="leaderboard-list bento-scroll-body">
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

      {/* ================= MODAL: RENAME DISTRICT ================= */}
      <CyberDialog
        open={editingName}
        onClose={() => setEditingName(false)}
        badge={<span className="pill-badge">District Identity</span>}
        title="Rename Your District"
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
          <span className="control-group-label">District Name (max 32 chars)</span>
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

      {/* ================= MODAL: RECENT BATTLE REPORTS ================= */}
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
        {data.raid_logs.map((lg) => {
          const iAttacked = lg.attacker_id === myUserId
          const iWon =
            (iAttacked && lg.attacker_won) || (!iAttacked && !lg.attacker_won)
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
        })}
      </CyberDialog>

      {/* ================= MODAL: 3-WAVE BATTLE REPORT ================= */}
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
          battleReport ? `Raid vs. ${battleReport.defender_name}` : 'Battle Report'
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
                <strong>
                  Wave {w.wave}: {w.title}
                </strong>
                <p className="tiny-hint">{w.detail}</p>
              </div>
            ))}
          </div>
        )}
      </CyberDialog>

      {/* ================= MODAL: RIVAL CITY SCOUT ================= */}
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
              Defense {scoutData.city.defense_power} PWR • Symmetry{' '}
              {scoutData.city.symmetry_pct}% • Est. Vault ~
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
                          <BuildingSvgArt
                            type={tile.type}
                            accent={bdef.accent}
                            level={tile.level}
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
