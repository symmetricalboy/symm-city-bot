import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { slotsApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import type {
  SlotBootstrapPayload,
  SlotCabinetSkinDef,
  SlotHypeChestReward,
  SlotPlayerState,
  SlotSpinOutcome,
  SlotSymbolKey,
  SlotUpgradeTrackKey,
  SlotWinningLine,
  SlotWinTier,
} from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'
import { SlotSymbolIcon } from './SlotSymbolIcon'

export type SlotsSubTab = 'play' | 'upgrades' | 'shop' | 'ranks'

interface SlotsGameViewProps {
  activePage: SlotsSubTab
  myUserId?: number
  onLiveCxpChange: (newCxp: number) => void
  onNavigateSubTab: (tab: SlotsSubTab) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

interface SlotCanvasParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  rot: number
  vRot: number
  alpha: number
  decay: number
  color: string
  shape: 'coin' | 'star' | 'rect' | 'diamond'
}

const ALL_SYMBOLS_RING: SlotSymbolKey[] = [
  'seven',
  'cherry',
  'coin',
  'energy',
  'clover',
  'vault',
  'bell',
  'diamond',
]

const DEFAULT_IDLE_GRID: SlotSymbolKey[][] = [
  ['cherry', 'diamond', 'coin'],
  ['seven', 'seven', 'seven'],
  ['energy', 'vault', 'clover'],
]

// Centers of the 3x3 reel grid in normalized 0..300 x 0..240 SVG coordinates
const CELL_X = [50, 150, 250]
const CELL_Y = [40, 120, 200]

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

// -------------------------------------------------------------------
// PROCEDURAL WEBAUDIO ARCADE SLOT SYNTHESIZER
// -------------------------------------------------------------------
let slotAudioCtx: AudioContext | null = null

function getSlotAudio(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!Ctor) return null
    if (!slotAudioCtx) {
      slotAudioCtx = new Ctor()
    }
    if (slotAudioCtx.state === 'suspended') {
      void slotAudioCtx.resume()
    }
    return slotAudioCtx
  } catch {
    return null
  }
}

function playSlotLeverSound() {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime
  // Mechanical solenoid click + upward turbine spin-up
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(140, now)
  osc.frequency.exponentialRampToValueAtTime(420, now + 0.11)
  gain.gain.setValueAtTime(0.16, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.14)
}

function playReelStopSound(reelIdx: number, hasSpecial: boolean) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime

  // Heavy drum lock thud
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  const startFreq = 165 + reelIdx * 28
  osc.frequency.setValueAtTime(startFreq, now)
  osc.frequency.exponentialRampToValueAtTime(52, now + 0.085)
  gain.gain.setValueAtTime(0.24, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.1)

  if (hasSpecial) {
    // Crisp crystal ping when a special/jackpot symbol lands on the reel
    const ping = ctx.createOscillator()
    const pGain = ctx.createGain()
    ping.type = 'sine'
    const pFreq = 880 + reelIdx * 180
    ping.frequency.setValueAtTime(pFreq, now + 0.01)
    pGain.gain.setValueAtTime(0.1, now + 0.01)
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19)
    ping.connect(pGain)
    pGain.connect(ctx.destination)
    ping.start(now + 0.01)
    ping.stop(now + 0.2)
  }
}

function playReelTeaseRiser() {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime
  // Coin-Master style rising drumroll synth ticks over 0.65s
  for (let i = 0; i < 8; i++) {
    const t0 = now + i * 0.075
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(340 + i * 72, t0)
    gain.gain.setValueAtTime(0.075, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.07)
  }
}

function playSlotWinFanfare(tier: SlotWinTier) {
  const ctx = getSlotAudio()
  if (!ctx || tier === 'miss') return
  const now = ctx.currentTime

  if (tier === 'win') {
    ;[523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      const t0 = now + i * 0.055
      osc.frequency.setValueAtTime(freq, t0)
      gain.gain.setValueAtTime(0.13, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.23)
    })
    return
  }

  if (tier === 'big') {
    ;[523.25, 659.25, 783.99, 987.77, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      const t0 = now + i * 0.06
      osc.frequency.setValueAtTime(freq, t0)
      gain.gain.setValueAtTime(0.085, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.29)
    })
    return
  }

  // 'mega', 'raid', or 'jackpot'
  const notes =
    tier === 'jackpot'
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0]
      : [440, 554.37, 659.25, 880, 1108.73, 1318.51]
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = tier === 'jackpot' ? 'sawtooth' : 'triangle'
    const t0 = now + i * 0.062
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(tier === 'jackpot' ? 0.1 : 0.14, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.36)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.38)
  })
}

function playVaultSmashSound(isMega: boolean) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime

  // Hammer impact crunch
  const thud = ctx.createOscillator()
  const tGain = ctx.createGain()
  thud.type = 'sawtooth'
  thud.frequency.setValueAtTime(210, now)
  thud.frequency.exponentialRampToValueAtTime(42, now + 0.12)
  tGain.gain.setValueAtTime(0.22, now)
  tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13)
  thud.connect(tGain)
  tGain.connect(ctx.destination)
  thud.start(now)
  thud.stop(now + 0.14)

  // Coin shower chime
  const chord = isMega
    ? [783.99, 987.77, 1174.66, 1567.98, 1975.53]
    : [659.25, 880, 1046.5, 1318.51]
  chord.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    const t0 = now + 0.04 + i * 0.045
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.13, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.26)
  })
}

export function SlotsGameView({
  activePage,
  myUserId,
  onLiveCxpChange,
  onNavigateSubTab,
  onOpenProfile,
  onShowToast,
}: SlotsGameViewProps) {
  // -------------------------------------------------------------------
  // ALL HOOKS UNCONDITIONALLY AT TOP OF COMPONENT
  // -------------------------------------------------------------------
  const [boot, setBoot] = useState<SlotBootstrapPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busyShop, setBusyShop] = useState(false)

  // Slot machine reel & control state
  const [grid, setGrid] = useState<SlotSymbolKey[][]>(DEFAULT_IDLE_GRID)
  const [reelSpinning, setReelSpinning] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ])
  const [reelBouncing, setReelBouncing] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ])
  const [reel3Teasing, setReel3Teasing] = useState(false)
  const [selectedMulti, setSelectedMulti] = useState<number>(1)
  const [betPerSpin, setBetPerSpin] = useState<number>(100)
  const [customBetDraft, setCustomBetDraft] = useState<string>('100')
  const [turboMode, setTurboMode] = useState<boolean>(false)
  const [autoSpin, setAutoSpin] = useState<boolean>(false)
  const [wagerModalOpen, setWagerModalOpen] = useState<boolean>(false)
  const [milestonesModalOpen, setMilestonesModalOpen] = useState<boolean>(false)
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('symm_slots_muted') === '1'
    } catch {
      return false
    }
  })

  // Active spin result presentation
  const [activeWinningLines, setActiveWinningLines] = useState<
    SlotWinningLine[]
  >([])
  const [winBanner, setWinBanner] = useState<{
    tier: SlotWinTier
    headline: string
    subline: string
  } | null>(null)
  const [recentChests, setRecentChests] = useState<SlotHypeChestReward[]>([])

  // Live 1s countdown ticker for next Spin Generator batch drop
  const [liveCountdownSec, setLiveCountdownSec] = useState<number>(0)

  // Modals (<dialog> per Modern Web Guidance)
  const [showPaytable, setShowPaytable] = useState(false)
  const paytableDialogRef = useRef<HTMLDialogElement | null>(null)

  const raidDialogRef = useRef<HTMLDialogElement | null>(null)
  const [completedRaidSummary, setCompletedRaidSummary] = useState<{
    totalCxp: number
    multiplier: number
    safes: Array<{
      index: number
      cxp: number
      tier: 'standard' | 'gold' | 'mega'
      missed?: boolean
    }>
  } | null>(null)
  const [busyRaidPick, setBusyRaidPick] = useState(false)

  // Refs for timers, fast-slam stop, & 60fps canvas coin explosion
  const spinInFlightRef = useRef(false)
  const slamRequestedRef = useRef(false)
  const pendingTimersRef = useRef<number[]>([])
  const pendingOutcomeRef = useRef<{
    spin: SlotSpinOutcome
    nextState: SlotPlayerState
  } | null>(null)
  const autoSpinRef = useRef(false)
  autoSpinRef.current = autoSpin
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  const cabinetRef = useRef<HTMLElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const particlesRef = useRef<SlotCanvasParticle[]>([])

  const clearPendingTimers = useCallback(() => {
    for (const tid of pendingTimersRef.current) {
      window.clearTimeout(tid)
    }
    pendingTimersRef.current = []
  }, [])

  useEffect(() => {
    return () => {
      clearPendingTimers()
    }
  }, [clearPendingTimers])

  const loadSlotsState = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true)
        const res = await slotsApi.state()
        setBoot(res)
        setErr(null)
        setLiveCountdownSec(res.state.next_drop_sec)
        if (!silent && res.state.last_bet_cxp && res.state.last_bet_cxp > 0) {
          setBetPerSpin(res.state.last_bet_cxp)
          setCustomBetDraft(String(res.state.last_bet_cxp))
        }
        onLiveCxpChange(res.state.cxp)
      } catch (e) {
        if (!silent) {
          setErr(e instanceof Error ? e.message : 'Could not load Symm Slots.')
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [onLiveCxpChange],
  )

  useEffect(() => {
    void loadSlotsState(false)
  }, [loadSlotsState])

  // Stop Auto-Spin if leaving the Machine sub-tab
  useEffect(() => {
    if (activePage !== 'play' && autoSpin) {
      setAutoSpin(false)
    }
  }, [activePage, autoSpin])

  // 1-second Spin Generator countdown timer; refreshes state automatically when batch drops!
  useEffect(() => {
    if (!boot) return
    const { spins, bank_capacity } = boot.state
    if (spins >= bank_capacity) {
      setLiveCountdownSec(0)
      return
    }
    const id = window.setInterval(() => {
      setLiveCountdownSec((prev) => {
        if (prev <= 1) {
          if (!spinInFlightRef.current) {
            void loadSlotsState(true)
          }
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [boot, loadSlotsState])

  // Sync native <dialog> modals
  useEffect(() => {
    const dlg = paytableDialogRef.current
    if (!dlg) return
    if (showPaytable) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [showPaytable])

  const hasOpenRaidModal = Boolean(
    boot?.state.pending_raid || completedRaidSummary,
  )
  useEffect(() => {
    const dlg = raidDialogRef.current
    if (!dlg) return
    if (hasOpenRaidModal) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [hasOpenRaidModal])

  // 60fps Coin & Glitter Particle Canvas Loop
  useEffect(() => {
    let rafId = 0
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches

    const step = () => {
      const canvas = canvasRef.current
      if (canvas) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const dpr = window.devicePixelRatio || 1
          const rect = canvas.getBoundingClientRect()
          const tw = Math.max(1, Math.round(rect.width * dpr))
          const th = Math.max(1, Math.round(rect.height * dpr))
          if (canvas.width !== tw || canvas.height !== th) {
            canvas.width = tw
            canvas.height = th
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, rect.width, rect.height)

          const arr = particlesRef.current
          for (let i = arr.length - 1; i >= 0; i--) {
            const p = arr[i]
            p.x += p.vx
            p.y += p.vy
            p.vy += 0.24
            p.vx *= 0.986
            p.rot += p.vRot
            p.alpha -= reduceMotion ? p.decay * 2.6 : p.decay

            if (p.alpha <= 0.02) {
              arr.splice(i, 1)
              continue
            }

            ctx.save()
            ctx.globalAlpha = Math.max(0, p.alpha)
            ctx.translate(p.x, p.y)
            ctx.rotate(p.rot)

            if (p.shape === 'coin') {
              ctx.fillStyle = '#facc15'
              ctx.strokeStyle = '#fef08a'
              ctx.lineWidth = 1.4
              ctx.beginPath()
              ctx.ellipse(
                0,
                0,
                p.size * 1.15,
                p.size * (0.65 + 0.35 * Math.abs(Math.cos(p.rot * 2))),
                0,
                0,
                Math.PI * 2,
              )
              ctx.fill()
              ctx.stroke()
            } else if (p.shape === 'diamond') {
              ctx.fillStyle = p.color
              ctx.beginPath()
              ctx.moveTo(0, -p.size * 1.35)
              ctx.lineTo(p.size * 0.95, 0)
              ctx.lineTo(0, p.size * 1.35)
              ctx.lineTo(-p.size * 0.95, 0)
              ctx.closePath()
              ctx.fill()
            } else if (p.shape === 'rect') {
              ctx.fillStyle = p.color
              ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size)
            } else {
              ctx.fillStyle = p.color
              ctx.beginPath()
              const outer = p.size * 1.35
              const inner = p.size * 0.5
              for (let s = 0; s < 8; s++) {
                const r = s % 2 === 0 ? outer : inner
                const a = (s * Math.PI) / 4
                if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
                else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
              }
              ctx.closePath()
              ctx.fill()
            }
            ctx.restore()
          }
        }
      }
      rafId = window.requestAnimationFrame(step)
    }

    rafId = window.requestAnimationFrame(step)
    return () => window.cancelAnimationFrame(rafId)
  }, [])

  const spawnCoinExplosion = useCallback((tier: SlotWinTier) => {
    if (tier === 'miss') return
    const rect = cabinetRef.current?.getBoundingClientRect()
    const cx = (rect?.width ?? 320) / 2
    const cy = (rect?.height ?? 340) * 0.44
    const count =
      tier === 'jackpot'
        ? 84
        : tier === 'mega' || tier === 'raid'
          ? 56
          : tier === 'big'
            ? 36
            : 20
    const speedMul =
      tier === 'jackpot' ? 1.65 : tier === 'mega' || tier === 'raid' ? 1.38 : 1.05
    const colors = [
      '#fde047',
      '#22d3ee',
      '#f472b6',
      '#34d399',
      '#c084fc',
      '#fb7185',
      '#ffffff',
    ]
    const shapes: SlotCanvasParticle['shape'][] = [
      'coin',
      'coin',
      'star',
      'diamond',
      'rect',
    ]

    for (let i = 0; i < count; i++) {
      if (particlesRef.current.length > 260) {
        particlesRef.current.shift()
      }
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4
      const spd = (2.5 + Math.random() * 6.2) * speedMul
      particlesRef.current.push({
        x: cx + (Math.random() - 0.5) * 60,
        y: cy + (Math.random() - 0.5) * 30,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 2.6,
        size: 4 + Math.random() * 4.4,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.25,
        alpha: 1,
        decay: 0.015 + Math.random() * 0.013,
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: shapes[i % shapes.length],
      })
    }
  }, [])

  const skinMap = useMemo(() => {
    const m = new Map<string, SlotCabinetSkinDef>()
    for (const s of boot?.catalog.skins ?? []) m.set(s.key, s)
    return m
  }, [boot?.catalog.skins])

  const finalizeSpinReveal = useCallback(
    (
      spin: SlotSpinOutcome,
      nextState: SlotPlayerState,
      milestonesUnlockedCount: number,
      firstMilestoneText?: string,
    ) => {
      clearPendingTimers()
      setGrid(spin.grid)
      setReelSpinning([false, false, false])
      setReel3Teasing(false)
      setReelBouncing([false, false, true])
      const bounceEnd = window.setTimeout(() => {
        setReelBouncing([false, false, false])
      }, 240)
      pendingTimersRef.current.push(bounceEnd)

      setBoot((prev) => (prev ? { ...prev, state: nextState } : prev))
      setLiveCountdownSec(nextState.next_drop_sec)
      onLiveCxpChange(nextState.cxp)
      setActiveWinningLines(spin.winning_lines)

      if (spin.hype_chests.length > 0) {
        setRecentChests(spin.hype_chests)
      }

      if (spin.win_tier !== 'miss') {
        if (!mutedRef.current) {
          playSlotWinFanfare(spin.win_tier)
        }
        triggerHaptic(
          spin.win_tier === 'jackpot' ||
            spin.win_tier === 'mega' ||
            spin.win_tier === 'raid'
            ? 'heavy'
            : 'success',
        )
        spawnCoinExplosion(spin.win_tier)

        const extras: string[] = []
        if (spin.free_spins_won > 0) {
          extras.push(`+${spin.free_spins_won} FREE SPINS!`)
        }
        if (spin.triggers_raid) {
          extras.push('PIGGY VAULT RAID!')
        }
        if (spin.hype_chests.length > 0) {
          const chestCxp = spin.hype_chests.reduce((a, c) => a + c.cxp, 0)
          const chestSpins = spin.hype_chests.reduce(
            (a, c) => a + c.free_spins,
            0,
          )
          extras.push(
            `Hype Chest +${chestCxp} CXP & +${chestSpins} Spins!`,
          )
        }

        const netStr =
          spin.net_cxp_delta >= 0
            ? `Net +${spin.net_cxp_delta.toLocaleString()} CXP`
            : `Net ${spin.net_cxp_delta.toLocaleString()} CXP`
        const headline =
          spin.win_tier === 'jackpot'
            ? `777 JACKPOT! +${spin.payout_cxp.toLocaleString()} CXP (${netStr})!`
            : spin.win_tier === 'raid'
              ? `VAULT RAID +${spin.payout_cxp.toLocaleString()} CXP!`
              : spin.win_tier === 'mega'
                ? `MEGA WIN! +${spin.payout_cxp.toLocaleString()} CXP (${netStr})!`
                : spin.win_tier === 'big'
                  ? `BIG WIN! +${spin.payout_cxp.toLocaleString()} CXP (${netStr})!`
                  : `Payout +${spin.payout_cxp.toLocaleString()} CXP (${netStr})`

        const lineDesc =
          extras.length > 0
            ? extras.join(' • ')
            : `${spin.winning_lines.length} Winning ${
                spin.winning_lines.length === 1 ? 'Line' : 'Lines'
              } (${spin.total_multiplier}x)`

        setWinBanner({
          tier: spin.win_tier,
          headline,
          subline: lineDesc,
        })
      } else if (spin.hype_chests.length > 0) {
        const chest = spin.hype_chests[0]
        if (!mutedRef.current) playSlotWinFanfare('big')
        spawnCoinExplosion('big')
        setWinBanner({
          tier: 'big',
          headline: `${chest.chest_name}!`,
          subline: `+${chest.cxp.toLocaleString()} CXP & +${chest.free_spins} Free Spins!`,
        })
      } else {
        setWinBanner({
          tier: 'miss',
          headline: `-${spin.total_bet_cxp.toLocaleString()} CXP Wagered`,
          subline: `No paylines matched • +${spin.hype_gained} Hype toward ${nextState.hype.chest_name}`,
        })
      }

      if (milestonesUnlockedCount > 0 && firstMilestoneText) {
        onShowToast(firstMilestoneText)
      }

      // Pause Auto-Spin if a Piggy Vault Raid opened, spins hit 0, or CXP can no longer cover the wager
      if (
        spin.triggers_raid ||
        nextState.spins <= 0 ||
        nextState.cxp < spin.bet_per_spin
      ) {
        setAutoSpin(false)
      }

      spinInFlightRef.current = false
      pendingOutcomeRef.current = null
      slamRequestedRef.current = false
    },
    [clearPendingTimers, onLiveCxpChange, onShowToast, spawnCoinExplosion],
  )

  const handlePullSpin = useCallback(async () => {
    if (!boot) return

    // If reels are already spinning and the server response has arrived, tapping again SLAM-STOPS immediately!
    if (spinInFlightRef.current) {
      slamRequestedRef.current = true
      if (pendingOutcomeRef.current) {
        const { spin, nextState } = pendingOutcomeRef.current
        if (!mutedRef.current) playReelStopSound(2, false)
        finalizeSpinReveal(spin, nextState, 0)
      }
      return
    }

    if (boot.state.pending_raid) {
      setAutoSpin(false)
      return
    }

    const availSpins = boot.state.spins
    if (availSpins <= 0) {
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(
        'Out of spins! Wait for your Spin Generator recharge or claim your Daily Drop.',
      )
      return
    }

    // Auto-clamp selected multiplier down to the highest affordable gear for both spins and CXP
    const options = boot.catalog.multi_options
    const minBet = boot.catalog.min_bet_per_spin || 10
    const maxBet = boot.catalog.max_bet_per_spin || 2500
    const cleanBet = Math.max(minBet, Math.min(maxBet, Math.round(betPerSpin || 10)))
    if (cleanBet !== betPerSpin) {
      setBetPerSpin(cleanBet)
      setCustomBetDraft(String(cleanBet))
    }

    let effectiveMulti = selectedMulti
    if (effectiveMulti > availSpins) {
      const affordable = [...options].reverse().find((m) => m <= availSpins) ?? 1
      effectiveMulti = affordable
      setSelectedMulti(affordable)
    }

    const totalWagerCxp = cleanBet * effectiveMulti
    if (boot.state.cxp < totalWagerCxp) {
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(
        `Need ${totalWagerCxp.toLocaleString()} CXP for a ${cleanBet.toLocaleString()} x ${effectiveMulti}x bet (you have ${boot.state.cxp.toLocaleString()} CXP). Lower your Bet/Spin!`,
      )
      return
    }

    spinInFlightRef.current = true
    slamRequestedRef.current = false
    pendingOutcomeRef.current = null
    clearPendingTimers()

    setActiveWinningLines([])
    setWinBanner(null)
    setRecentChests([])
    setReel3Teasing(false)
    setReelBouncing([false, false, false])
    setReelSpinning([true, true, true])

    // Optimistically decrement displayed spins immediately on lever pull
    setBoot((prev) =>
      prev
        ? {
            ...prev,
            state: {
              ...prev.state,
              spins: Math.max(0, prev.state.spins - effectiveMulti),
            },
          }
        : prev,
    )

    triggerHaptic('medium')
    if (!mutedRef.current) {
      playSlotLeverSound()
    }

    const startedAt = performance.now()
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches
    const fast = turboMode || reduceMotion

    try {
      const res = await slotsApi.spin(effectiveMulti, cleanBet)
      const { spin, state: nextState, new_milestones } = res
      pendingOutcomeRef.current = { spin, nextState }

      const msText =
        new_milestones.length > 0
          ? `Milestone: ${new_milestones[0].name} (+${new_milestones[0].reward_cxp} CXP & +${new_milestones[0].reward_spins} Spins)!`
          : undefined

      if (slamRequestedRef.current) {
        if (!mutedRef.current) playReelStopSound(2, false)
        finalizeSpinReveal(spin, nextState, new_milestones.length, msText)
        return
      }

      const elapsed = performance.now() - startedAt
      const t1 = Math.max(30, (fast ? 150 : 390) - elapsed)
      const t2 = t1 + (fast ? 120 : 310)
      const teaseExtra = !fast && spin.reel3_tease ? 640 : 0
      const t3 = t2 + (fast ? 130 : 320) + teaseExtra

      const specialSet = new Set<SlotSymbolKey>([
        'energy',
        'vault',
        'diamond',
        'seven',
      ])

      const timer1 = window.setTimeout(() => {
        setGrid((prev) => [
          [spin.grid[0][0], prev[0][1], prev[0][2]],
          [spin.grid[1][0], prev[1][1], prev[1][2]],
          [spin.grid[2][0], prev[2][1], prev[2][2]],
        ])
        setReelSpinning([false, true, true])
        setReelBouncing([true, false, false])
        const hasSpec =
          specialSet.has(spin.grid[0][0]) ||
          specialSet.has(spin.grid[1][0]) ||
          specialSet.has(spin.grid[2][0])
        triggerHaptic('light')
        if (!mutedRef.current) playReelStopSound(0, hasSpec)
      }, t1)

      const timer2 = window.setTimeout(() => {
        setGrid((prev) => [
          [spin.grid[0][0], spin.grid[0][1], prev[0][2]],
          [spin.grid[1][0], spin.grid[1][1], prev[1][2]],
          [spin.grid[2][0], spin.grid[2][1], prev[2][2]],
        ])
        setReelSpinning([false, false, true])
        setReelBouncing([false, true, false])
        const hasSpec =
          specialSet.has(spin.grid[0][1]) ||
          specialSet.has(spin.grid[1][1]) ||
          specialSet.has(spin.grid[2][1])
        triggerHaptic(spin.reel3_tease ? 'medium' : 'light')
        if (!mutedRef.current) playReelStopSound(1, hasSpec)

        if (!fast && spin.reel3_tease) {
          setReel3Teasing(true)
          if (!mutedRef.current) playReelTeaseRiser()
        }
      }, t2)

      const timer3 = window.setTimeout(() => {
        const hasSpec =
          specialSet.has(spin.grid[0][2]) ||
          specialSet.has(spin.grid[1][2]) ||
          specialSet.has(spin.grid[2][2])
        if (!mutedRef.current) playReelStopSound(2, hasSpec)
        finalizeSpinReveal(spin, nextState, new_milestones.length, msText)
      }, t3)

      pendingTimersRef.current.push(timer1, timer2, timer3)
    } catch (e) {
      spinInFlightRef.current = false
      setReelSpinning([false, false, false])
      setReel3Teasing(false)
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Spin failed.')
      void loadSlotsState(true)
    }
  }, [
    betPerSpin,
    boot,
    clearPendingTimers,
    finalizeSpinReveal,
    loadSlotsState,
    onShowToast,
    selectedMulti,
    turboMode,
  ])

  // Auto-Spin loop driver
  const isSpinningAny = reelSpinning[0] || reelSpinning[1] || reelSpinning[2]
  useEffect(() => {
    if (
      !autoSpin ||
      activePage !== 'play' ||
      isSpinningAny ||
      spinInFlightRef.current ||
      !boot ||
      boot.state.pending_raid ||
      completedRaidSummary
    ) {
      return
    }
    if (boot.state.spins <= 0) {
      setAutoSpin(false)
      return
    }
    const delay = turboMode ? 420 : winBanner ? 1150 : 650
    const id = window.setTimeout(() => {
      if (autoSpinRef.current && !spinInFlightRef.current) {
        void handlePullSpin()
      }
    }, delay)
    return () => window.clearTimeout(id)
  }, [
    activePage,
    autoSpin,
    boot,
    completedRaidSummary,
    handlePullSpin,
    isSpinningAny,
    turboMode,
    winBanner,
  ])

  // -------------------------------------------------------------------
  // LOADING / ERROR GUARD (NO HOOKS BELOW THIS LINE!)
  // -------------------------------------------------------------------
  if (loading && !boot) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Powering up Symm Slots neon reels...</p>
        </section>
      </div>
    )
  }

  if (err || !boot) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <div className="error-note icon-inline-row">
            <CyberIcon name="warning" size={16} />
            <span>{err || 'Could not load Symm Slots.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadSlotsState(false)}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const { state, catalog } = boot
  const activeSkin =
    skinMap.get(state.equipped_skin) ?? catalog.skins[0]

  const spinFillPct = Math.min(
    100,
    (state.spins / Math.max(1, state.bank_capacity)) * 100,
  )
  const isSpinBankOvercharged = state.spins > state.bank_capacity
  const isSpinBankFull = state.spins >= state.bank_capacity

  const winningCellSet = new Set<string>()
  for (const wl of activeWinningLines) {
    for (const [r, c] of wl.cells) {
      winningCellSet.add(`${r}-${c}`)
    }
  }
  const hasWinningOverlay = activeWinningLines.length > 0 && !isSpinningAny

  const effectivePullMulti =
    state.spins > 0 && selectedMulti > state.spins
      ? ([...catalog.multi_options].reverse().find((m) => m <= state.spins) ?? 1)
      : selectedMulti
  const minBetAllowed = catalog.min_bet_per_spin || 10
  const maxBetAllowed = catalog.max_bet_per_spin || 2500
  const clampedBetPerSpin = Math.max(
    minBetAllowed,
    Math.min(maxBetAllowed, Math.round(betPerSpin || 10)),
  )
  const totalWagerCxp = clampedBetPerSpin * effectivePullMulti
  const canAffordWager = state.cxp >= totalWagerCxp
  const currentStakeValue = Math.round(totalWagerCxp * state.juice_mult)
  const betChips = catalog.bet_options ?? [
    10, 25, 50, 100, 250, 500, 1000, 2500,
  ]

  const handleToggleMute = () => {
    const next = !muted
    setMuted(next)
    try {
      window.localStorage.setItem('symm_slots_muted', next ? '1' : '0')
    } catch {
      // Ignore
    }
  }

  const handlePickVaultSafe = async (vaultIndex: number) => {
    if (busyRaidPick || !state.pending_raid) return
    try {
      setBusyRaidPick(true)
      const prevSafes = state.pending_raid.safes
      const res = await slotsApi.raid(vaultIndex)
      const hitMega = res.picked.some((p) => p.tier === 'mega')
      triggerHaptic(hitMega || res.raid_completed ? 'heavy' : 'medium')
      if (!muted) {
        playVaultSmashSound(hitMega)
      }

      if (res.raid_completed) {
        // Merge opened safes + missed safe so player can admire the full 4-safe reveal!
        const openedMap = new Map<
          number,
          { cxp: number; tier: 'standard' | 'gold' | 'mega'; missed?: boolean }
        >()
        for (const s of prevSafes) {
          if (s.opened && s.cxp !== null && s.tier !== null) {
            openedMap.set(s.index, { cxp: s.cxp, tier: s.tier })
          }
        }
        for (const p of res.picked) {
          openedMap.set(p.index, { cxp: p.cxp, tier: p.tier })
        }
        for (const m of res.missed_safes) {
          openedMap.set(m.index, { cxp: m.cxp, tier: m.tier, missed: true })
        }
        const merged = [0, 1, 2, 3].map((i) => ({
          index: i,
          cxp: openedMap.get(i)?.cxp ?? 0,
          tier: openedMap.get(i)?.tier ?? 'standard',
          missed: openedMap.get(i)?.missed,
        }))
        setCompletedRaidSummary({
          totalCxp: res.total_raid_cxp,
          multiplier: state.pending_raid.multiplier,
          safes: merged,
        })
        spawnCoinExplosion('raid')
      }

      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
      onLiveCxpChange(res.state.cxp)

      if (res.new_milestones.length > 0) {
        const m = res.new_milestones[0]
        onShowToast(
          `Milestone: ${m.name} (+${m.reward_cxp} CXP & +${m.reward_spins} Spins)!`,
        )
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Vault smash failed.')
    } finally {
      setBusyRaidPick(false)
    }
  }

  const handleCloseCompletedRaid = () => {
    setCompletedRaidSummary(null)
  }

  const handleBuyUpgrade = async (track: SlotUpgradeTrackKey) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      const res = await slotsApi.upgrade(track)
      triggerHaptic('heavy')
      if (!muted) playSlotWinFanfare('big')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      setLiveCountdownSec(res.state.next_drop_sec)
      onLiveCxpChange(res.state.cxp)
      const spinBonusMsg =
        res.bonus_spins > 0 ? ` (+${res.bonus_spins} Bonus Spins!)` : ''
      onShowToast(
        `Upgraded to ${res.tier_name} (Lv.${res.new_level})${spinBonusMsg}!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Upgrade failed.')
    } finally {
      setBusyShop(false)
    }
  }

  const handleClaimDailyDrop = async () => {
    if (busyShop || !state.daily_drop_available) return
    try {
      setBusyShop(true)
      const res = await slotsApi.dailyDrop()
      triggerHaptic('heavy')
      if (!muted) playSlotWinFanfare('mega')
      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
      setLiveCountdownSec(res.state.next_drop_sec)
      onShowToast(
        `Daily Spin Drop! Claimed +${res.spins_added} FREE Spins!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Daily drop unavailable.')
    } finally {
      setBusyShop(false)
    }
  }

  const handleEquipSkin = async (skinKey: string) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      const res = await slotsApi.skin(skinKey)
      triggerHaptic(res.purchased ? 'heavy' : 'select')
      if (!muted) playSlotWinFanfare(res.purchased ? 'big' : 'win')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      onLiveCxpChange(res.state.cxp)
      if (res.purchased) {
        onShowToast('Unlocked & equipped new Slot Cabinet Skin!')
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not equip skin.')
    } finally {
      setBusyShop(false)
    }
  }

  const renderWagerAndMultiControls = (idPrefix: string) => (
    <>
      <div className="slots-bet-selector-box">
        <div className="row-between">
          <span className="multispin-label">
            BET / SPIN ({minBetAllowed}–{maxBetAllowed.toLocaleString()} CXP)
          </span>
          <div className="slots-custom-bet-wrap">
            <label
              htmlFor={`${idPrefix}-custom-bet-input`}
              className="visually-hidden"
            >
              Custom CXP bet per spin
            </label>
            <input
              id={`${idPrefix}-custom-bet-input`}
              type="number"
              inputMode="numeric"
              min={minBetAllowed}
              max={maxBetAllowed}
              disabled={isSpinningAny}
              className="slots-custom-bet-input"
              value={customBetDraft}
              onChange={(e) => {
                setCustomBetDraft(e.target.value)
                const parsed = parseInt(e.target.value, 10)
                if (!Number.isNaN(parsed) && parsed > 0) {
                  setBetPerSpin(
                    Math.max(minBetAllowed, Math.min(maxBetAllowed, parsed)),
                  )
                }
              }}
              onBlur={() => {
                setCustomBetDraft(String(clampedBetPerSpin))
              }}
            />
            <span className="tiny-hint">CXP</span>
          </div>
        </div>
        <div
          className="filter-scroll-row slots-bet-chips-row"
          role="group"
          aria-label="Bet per spin quick presets"
        >
          {betChips.map((bVal) => {
            const isSel = clampedBetPerSpin === bVal
            const tooHigh = state.cxp < bVal
            return (
              <button
                key={bVal}
                type="button"
                className={`mini-filter-btn ${isSel ? 'active' : ''}`}
                disabled={isSpinningAny || tooHigh}
                aria-pressed={isSel}
                onClick={() => {
                  triggerHaptic('select')
                  setBetPerSpin(bVal)
                  setCustomBetDraft(String(bVal))
                }}
              >
                {bVal >= 1000 ? `${bVal / 1000}K` : bVal}
              </button>
            )
          })}
        </div>
      </div>

      <div className="slots-multispin-bar">
        <div className="row-between">
          <span className="multispin-label">MULTI-SPIN</span>
        </div>
        <div
          className="multispin-pills"
          role="group"
          aria-label="Multi-Spin multiplier"
        >
          {catalog.multi_options.map((m) => {
            const isSelected = effectivePullMulti === m
            const cantAfford = state.spins > 0 && m > state.spins
            return (
              <button
                key={m}
                type="button"
                className={`multispin-pill-btn ${isSelected ? 'active' : ''}`}
                disabled={isSpinningAny || cantAfford}
                aria-pressed={isSelected}
                onClick={() => {
                  triggerHaptic('select')
                  setSelectedMulti(m)
                }}
              >
                {m}×
              </button>
            )
          })}
        </div>
      </div>
    </>
  )

  return (
    <div className="bento-stage bento-fill bento-compact-h">
      {/* ================= PAGE 1: SYMM SLOTS ARCADE CABINET (SYMMETRICAL 2-COLUMN BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-play"
        className="bento-tabpanel"
        hidden={activePage !== 'play'}
      >
        {activePage === 'play' && (
          <div className="slots-machine-bento">
            {/* Compact Mobile Top HUD (Spins + Hype in 1 slim non-shifting card; hidden on Desktop where Right Column shows full bento cards) */}
            <section className="panel-card slots-mobile-compact-hud">
              <div className="row-between">
                <span className="slots-spin-count-line">
                  <CyberIcon name="bolt" size={14} />
                  <strong>{state.spins.toLocaleString()}</strong>/
                  {state.bank_capacity} Spins
                  {!isSpinBankFull && !isSpinBankOvercharged && (
                    <span className="spin-status-tag regen">
                      +{state.regen_batch} in {formatCountdown(liveCountdownSec)}
                    </span>
                  )}
                </span>
                {state.daily_drop_available ? (
                  <button
                    type="button"
                    className="btn-primary btn-xs piggy-collect-pulse btn-with-icon"
                    disabled={busyShop}
                    onClick={() => void handleClaimDailyDrop()}
                  >
                    <CyberIcon name="gift" size={12} />
                    <span>Free Drop!</span>
                  </button>
                ) : (
                  <span className="tiny-hint">
                    Hype {state.hype.points}/{state.hype.target}
                  </span>
                )}
              </div>
              <progress
                className="slots-native-progress hype-progress"
                value={state.hype.points}
                max={state.hype.target}
                aria-label="Hype Frenzy Chest progress"
              />
            </section>

            {/* LEFT BENTO COLUMN: 3D ARCADE SLOT REELS CABINET */}
            <section
              ref={cabinetRef}
              className={`panel-card slots-cabinet-shell slots-bento-cabinet ${
                winBanner?.tier === 'jackpot'
                  ? 'cabinet-jackpot-flash'
                  : reel3Teasing
                    ? 'cabinet-tease-glow'
                    : ''
              }`}
              style={
                {
                  '--slot-frame': activeSkin.frame_grad,
                  '--slot-accent': activeSkin.accent_color,
                  '--slot-glow': activeSkin.glow_color,
                  '--slot-reel-bg': activeSkin.reel_tint,
                } as React.CSSProperties
              }
            >
              <canvas
                ref={canvasRef}
                className="slots-particle-canvas"
                aria-hidden="true"
              />

              {/* Marquee Top Bar */}
              <div className="slots-marquee-bar">
                <button
                  type="button"
                  className="slots-hud-pill-btn btn-with-icon"
                  onClick={() => {
                    triggerHaptic('light')
                    setShowPaytable(true)
                  }}
                >
                  <CyberIcon name="book" size={13} />
                  <span>Paytable</span>
                </button>

                <div className="slots-stake-badge">
                  WAGER <strong>{totalWagerCxp.toLocaleString()} CXP</strong>
                  {state.juice_mult > 1
                    ? ` • ${currentStakeValue.toLocaleString()} PAY`
                    : ''}
                </div>

                <button
                  type="button"
                  className="slots-hud-pill-btn"
                  onClick={handleToggleMute}
                  aria-label={
                    muted
                      ? 'Unmute slot machine sounds'
                      : 'Mute slot machine sounds'
                  }
                >
                  <CyberIcon
                    name={muted ? 'speaker-mute' : 'speaker'}
                    size={15}
                  />
                </button>
              </div>

              {/* Marquee Bulb Lights */}
              <div className="slots-bulb-row" aria-hidden="true">
                {Array.from({ length: 11 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`slots-marquee-bulb ${
                      isSpinningAny || Boolean(winBanner) ? 'bulb-chasing' : ''
                    }`}
                    style={{ animationDelay: `${(idx % 3) * 0.14}s` }}
                  />
                ))}
              </div>

              {/* 3x3 CYLINDRICAL REEL WINDOW + 5-PAYLINE LASER SVG OVERLAY */}
              <div className="slots-bezel-frame">
                <div className="slots-reels-viewport">
                  {[0, 1, 2].map((colIdx) => {
                    const spinning = reelSpinning[colIdx]
                    const bouncing = reelBouncing[colIdx]
                    const teasing = colIdx === 2 && reel3Teasing
                    return (
                      <div
                        key={colIdx}
                        className={`slot-reel-drum ${
                          spinning ? 'is-spinning' : ''
                        } ${bouncing ? 'is-bouncing' : ''} ${
                          teasing ? 'is-teasing-reel' : ''
                        }`}
                      >
                        {spinning ? (
                          <div
                            className={`slot-spinning-strip strip-col-${colIdx}`}
                            aria-hidden="true"
                          >
                            {[...ALL_SYMBOLS_RING, ...ALL_SYMBOLS_RING].map(
                              (symKey, sIdx) => (
                                <div
                                  key={`${colIdx}-${sIdx}`}
                                  className="slot-symbol-cell spinning-blur-cell"
                                >
                                  <SlotSymbolIcon symbol={symKey} />
                                </div>
                              ),
                            )}
                          </div>
                        ) : (
                          <div className="slot-static-column">
                            {[0, 1, 2].map((rowIdx) => {
                              const symKey = grid[rowIdx][colIdx]
                              const cellKey = `${rowIdx}-${colIdx}`
                              const isWinCell =
                                hasWinningOverlay &&
                                winningCellSet.has(cellKey)
                              const isDimmed =
                                hasWinningOverlay && !isWinCell
                              return (
                                <div
                                  key={cellKey}
                                  className={`slot-symbol-cell ${
                                    isWinCell ? 'is-winning-cell' : ''
                                  } ${isDimmed ? 'is-dimmed-cell' : ''}`}
                                >
                                  <SlotSymbolIcon
                                    symbol={symKey}
                                    label={symKey}
                                  />
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {hasWinningOverlay && (
                    <svg
                      viewBox="0 0 300 240"
                      preserveAspectRatio="none"
                      className="slots-payline-svg"
                      aria-hidden="true"
                    >
                      {activeWinningLines.map((wl, idx) => {
                        const pts = wl.cells
                          .map(([r, c]) => `${CELL_X[c]},${CELL_Y[r]}`)
                          .join(' ')
                        return (
                          <g key={`${wl.line_index}-${idx}`}>
                            <polyline
                              points={pts}
                              fill="none"
                              stroke={wl.color}
                              strokeWidth="8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              opacity="0.32"
                            />
                            <polyline
                              points={pts}
                              fill="none"
                              stroke={wl.color}
                              strokeWidth="3.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            {wl.cells.map(([r, c], ci) => (
                              <circle
                                key={ci}
                                cx={CELL_X[c]}
                                cy={CELL_Y[r]}
                                r="5.5"
                                fill="#ffffff"
                                stroke={wl.color}
                                strokeWidth="2.5"
                              />
                            ))}
                          </g>
                        )
                      })}
                    </svg>
                  )}
                </div>
              </div>

              {/* Dynamic Win / Tease Ticker Readout */}
              <div
                className={`slots-readout-banner ${
                  winBanner ? `tier-${winBanner.tier}` : ''
                }`}
                role="status"
                aria-live="polite"
              >
                {reel3Teasing ? (
                  <div className="readout-tease-text icon-inline-row">
                    <CyberIcon name="bolt" size={16} />
                    <span>BIG HIT INCOMING... COME ON REEL 3!!</span>
                    <CyberIcon name="bolt" size={16} />
                  </div>
                ) : winBanner ? (
                  <>
                    <div className="readout-win-headline">
                      {winBanner.headline}
                    </div>
                    <div className="readout-win-subline">
                      {winBanner.subline}
                    </div>
                  </>
                ) : isSpinningAny ? (
                  <div className="readout-idle-text">
                    Spinning {effectivePullMulti}× (
                    {currentStakeValue.toLocaleString()} CXP stake) — tap SPIN
                    to slam-stop!
                  </div>
                ) : (
                  <div className="readout-idle-text">
                    5 Paylines Active • Hit 3 Piggy Vaults for 3-Hammer Raid!
                  </div>
                )}
              </div>

              {/* Mobile One-Tap Wager & Multi-Spin Modal Launcher (keeps mobile cabinet 100% single-screen!) */}
              <button
                type="button"
                className="slots-mobile-wager-btn"
                disabled={isSpinningAny}
                onClick={() => {
                  triggerHaptic('select')
                  setWagerModalOpen(true)
                }}
              >
                <span>
                  Bet: <strong>{clampedBetPerSpin.toLocaleString()} CXP</strong>{' '}
                  • Multi: <strong>{effectivePullMulti}×</strong>
                </span>
                <span className="bento-modal-trigger">Adjust Bet &amp; Multi</span>
              </button>

              {/* GIANT 3D SPIN DECK + TURBO & AUTO CONTROLS */}
              <div className="slots-controls-deck">
                <button
                  type="button"
                  className={`slots-aux-toggle ${turboMode ? 'is-on' : ''}`}
                  aria-pressed={turboMode}
                  onClick={() => {
                    triggerHaptic('select')
                    setTurboMode((v) => !v)
                  }}
                >
                  <CyberIcon name="bolt" size={16} />
                  <span>Turbo</span>
                </button>

                {state.spins > 0 || isSpinningAny ? (
                  <button
                    type="button"
                    disabled={!isSpinningAny && !canAffordWager}
                    className={`slots-spin-btn ${
                      isSpinningAny ? 'is-slam-mode' : ''
                    } ${!isSpinningAny && !canAffordWager ? 'is-empty-spins' : ''}`}
                    onClick={() => void handlePullSpin()}
                  >
                    <span className="slots-spin-gloss" aria-hidden="true" />
                    <span className="slots-spin-main-label">
                      {isSpinningAny
                        ? 'SLAM STOP'
                        : !canAffordWager
                          ? 'LOWER BET'
                          : effectivePullMulti > 1
                            ? `BET & SPIN ${effectivePullMulti}×`
                            : 'BET & SPIN'}
                    </span>
                    <span className="slots-spin-sub-label">
                      {isSpinningAny
                        ? 'Tap to reveal'
                        : !canAffordWager
                          ? `Need ${totalWagerCxp.toLocaleString()} CXP`
                          : `-${totalWagerCxp.toLocaleString()} CXP & ${effectivePullMulti} ${
                              effectivePullMulti === 1 ? 'Spin' : 'Spins'
                            }`}
                    </span>
                  </button>
                ) : state.daily_drop_available ? (
                  <button
                    type="button"
                    className="slots-spin-btn is-empty-spins"
                    disabled={busyShop}
                    onClick={() => void handleClaimDailyDrop()}
                  >
                    <span className="slots-spin-gloss" aria-hidden="true" />
                    <span className="slots-spin-main-label">DAILY SPINS</span>
                    <span className="slots-spin-sub-label">
                      Claim +8–15 Free Spins Now!
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="slots-spin-btn is-empty-spins"
                    onClick={() => {
                      triggerHaptic('select')
                      onNavigateSubTab('upgrades')
                    }}
                  >
                    <span className="slots-spin-gloss" aria-hidden="true" />
                    <span className="slots-spin-main-label">RECHARGING</span>
                    <span className="slots-spin-sub-label">
                      +{state.regen_batch} Spins in{' '}
                      {formatCountdown(liveCountdownSec)}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className={`slots-aux-toggle ${autoSpin ? 'is-auto-live' : ''}`}
                  disabled={state.spins <= 0 && !autoSpin}
                  onClick={() => {
                    triggerHaptic('medium')
                    setAutoSpin((prev) => !prev)
                  }}
                >
                  <CyberIcon name={autoSpin ? 'pause' : 'refresh'} size={15} />
                  <span>{autoSpin ? 'Stop' : 'Auto'}</span>
                </button>
              </div>
            </section>

            {/* RIGHT BENTO COLUMN (DESKTOP): SYMMETRICAL ENERGY/HYPE + WAGER/MULTISPIN COMMAND DECK */}
            <div className="slots-bento-side">
              <section className="panel-card cyber-bracket-card slots-energy-card">
                <div className="row-between">
                  <div className="slots-spin-count-line">
                    <span className="spin-bolt-icon" aria-hidden="true">
                      <CyberIcon name="bolt" size={16} />
                    </span>
                    <span className="spin-count-numbers">
                      <strong>{state.spins.toLocaleString()}</strong> /{' '}
                      {state.bank_capacity} Spins
                    </span>
                    {isSpinBankOvercharged ? (
                      <span className="spin-status-tag overcharged">
                        OVERCHARGED
                      </span>
                    ) : isSpinBankFull ? (
                      <span className="spin-status-tag full">FULL</span>
                    ) : (
                      <span className="spin-status-tag regen">
                        +{state.regen_batch} in{' '}
                        {formatCountdown(liveCountdownSec)}
                      </span>
                    )}
                  </div>

                  {state.daily_drop_available && (
                    <button
                      type="button"
                      className="btn-primary btn-xs piggy-collect-pulse btn-with-icon"
                      disabled={busyShop}
                      onClick={() => void handleClaimDailyDrop()}
                    >
                      <CyberIcon name="gift" size={13} />
                      <span>Free Drop!</span>
                    </button>
                  )}
                </div>

                <div className="slots-energy-track" aria-hidden="true">
                  <div
                    className={`slots-energy-fill ${
                      isSpinBankOvercharged ? 'is-overcharged' : ''
                    }`}
                    style={{ width: `${spinFillPct}%` }}
                  />
                </div>

                <div
                  className="row-between"
                  style={{
                    paddingBlockStart: '0.45rem',
                    borderBlockStart: '1px solid var(--card-border)',
                  }}
                >
                  <div className="slots-hype-title">
                    <span className="hype-chest-badge" aria-hidden="true">
                      <CyberIcon name="gift" size={18} />
                    </span>
                    <div>
                      <div className="hype-name-line">
                        <strong>{state.hype.chest_name}</strong>
                        <span className="hype-stage-pill">
                          Stage {state.hype.stage_number}
                        </span>
                      </div>
                      <div className="hype-reward-sub">
                        {recentChests.length > 0 ? (
                          <span className="pos-txt">
                            Popped +{recentChests[0].cxp.toLocaleString()} CXP &amp; +
                            {recentChests[0].free_spins} Spins!
                          </span>
                        ) : (
                          <>
                            Prize:{' '}
                            <strong>
                              +{state.hype.reward_cxp.toLocaleString()} CXP
                            </strong>{' '}
                            + <strong>+{state.hype.reward_spins} Spins</strong>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="hype-pts-readout">
                    {state.hype.points} / {state.hype.target}
                  </div>
                </div>

                <label htmlFor="slots-hype-progress" className="visually-hidden">
                  Hype Frenzy Chest progress
                </label>
                <progress
                  id="slots-hype-progress"
                  className="slots-native-progress hype-progress"
                  value={state.hype.points}
                  max={state.hype.target}
                />
              </section>

              <section className="panel-card cyber-bracket-card slots-bento-wager-card">
                <div className="row-between">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="cxp-coin" size={17} />
                    <span>Wager &amp; Multi-Spin</span>
                  </h3>
                  <span className="pill-badge">
                    Total: {totalWagerCxp.toLocaleString()} CXP
                  </span>
                </div>
                {renderWagerAndMultiControls('desktop')}
              </section>
            </div>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: 5 UPGRADE TRACKS (STATIONARY BENTO + MILESTONES MODAL) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-upgrades"
        className="bento-tabpanel"
        hidden={activePage !== 'upgrades'}
      >
        {activePage === 'upgrades' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <div className="row-between">
                <div>
                  <span className="pill-badge">Permanent Machine Upgrades</span>
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="bolt" size={20} />
                    <span>Upgrade Symm Slots</span>
                  </h2>
                </div>
                <button
                  type="button"
                  className="bento-modal-trigger"
                  onClick={() => setMilestonesModalOpen(true)}
                >
                  <CyberIcon name="trophy" size={14} />
                  <span>
                    Milestones ({state.claimed_milestones.length}/
                    {catalog.milestones.length})
                  </span>
                </button>
              </div>
            </div>

            <div className="bento-scroll-body">
              <div className="clicker-upgrades-list">
                {(
                  ['regen', 'bank', 'juice', 'luck', 'raid'] as const
                ).map((trackKey) => {
                  const track = catalog.upgrades[trackKey]
                  const lvlMap: Record<SlotUpgradeTrackKey, number> = {
                    regen: state.regen_level,
                    bank: state.bank_level,
                    juice: state.juice_level,
                    luck: state.luck_level,
                    raid: state.raid_level,
                  }
                  const curLvl = lvlMap[trackKey]
                  const curTier = track.tiers[curLvl]
                  const nextTier = track.tiers[curLvl + 1]
                  const isMaxed = !nextTier
                  const canAfford = nextTier ? state.cxp >= nextTier.cost : false

                  return (
                    <article key={trackKey} className="upgrade-track-card">
                      <div className="row-between">
                        <div className="upgrade-track-title">
                          <span className="upgrade-icon" aria-hidden="true">
                            <CyberTokenIcon token={track.icon} size={22} />
                          </span>
                          <div>
                            <h3 className="sub-heading">{track.name}</h3>
                            <div className="tiny-hint">
                              Lv.{curLvl}/{track.tiers.length - 1} •{' '}
                              {curTier.name}
                            </div>
                          </div>
                        </div>
                        <span className="upgrade-stat-badge">
                          {curTier.value_label}
                        </span>
                      </div>

                      <p className="upgrade-desc">{track.description}</p>

                      <div className="upgrade-pips-row" aria-hidden="true">
                        {track.tiers.slice(1).map((t) => (
                          <span
                            key={t.level}
                            className={`upgrade-pip ${
                              curLvl >= t.level ? 'filled' : ''
                            }`}
                          />
                        ))}
                      </div>

                      {isMaxed ? (
                        <div className="maxed-pill-banner icon-inline-row">
                          <CyberIcon name="sparkle" size={14} />
                          <span>MAX LEVEL REACHED</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary btn-wide"
                          disabled={busyShop || !canAfford}
                          onClick={() => void handleBuyUpgrade(trackKey)}
                        >
                          {canAfford
                            ? `Upgrade → ${nextTier.value_label} (${nextTier.cost.toLocaleString()} CXP)`
                            : `Need ${nextTier.cost.toLocaleString()} CXP (Next: ${nextTier.value_label})`}
                        </button>
                      )}
                    </article>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 3: DAILY DROP & CABINET SKINS (SYMMETRICAL 2-COLUMN BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-shop"
        className="bento-tabpanel"
        hidden={activePage !== 'shop'}
      >
        {activePage === 'shop' && (
          <div className="bento-grid-asymmetric bento-fill mobile-stack-auto">
            <section className="panel-card slots-daily-drop-card cyber-bracket-card bento-card">
              <span className="pill-badge gold-pill-inline">
                0 CXP &bull; Daily Reset 00:00 UTC
              </span>
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="gift" size={20} />
                <span>Daily Lucky Spin Drop</span>
              </h2>
              <p className="muted-copy">
                Claim <strong>+8 to +15 Free Spins</strong> every day &mdash;
                stacks right on top of your Spin Bank! Passive spins also
                recharge automatically (+{state.regen_batch} every{' '}
                {state.regen_interval_min}m).
              </p>
              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                style={{ marginBlockStart: 'auto' }}
                disabled={busyShop || !state.daily_drop_available}
                onClick={() => void handleClaimDailyDrop()}
              >
                <CyberIcon
                  name={state.daily_drop_available ? 'gift' : 'check'}
                  size={16}
                />
                <span>
                  {state.daily_drop_available
                    ? 'Claim Free Daily Spins!'
                    : 'Claimed Today — Come Back Tomorrow!'}
                </span>
              </button>
            </section>

            <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
              <div className="bento-card-header">
                <div className="row-between">
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="palette" size={20} />
                    <span>Arcade Cabinet Skins</span>
                  </h2>
                  <span className="pill-badge">
                    {state.unlocked_skins.length}/{catalog.skins.length} Owned
                  </span>
                </div>
              </div>
              <div className="bento-scroll-body">
                <div className="cosmetic-grid">
                  {catalog.skins.map((sk) => {
                    const owned = state.unlocked_skins.includes(sk.key)
                    const equipped = state.equipped_skin === sk.key
                    const canAfford = state.cxp >= sk.cost
                    return (
                      <article
                        key={sk.key}
                        className={`cosmetic-item-card ${
                          equipped ? 'is-equipped' : ''
                        }`}
                      >
                        <div className="cosmetic-preview-row">
                          <span
                            className="mini-button-swatch"
                            style={{
                              background: sk.frame_grad,
                              boxShadow: `0 0 12px ${sk.glow_color}`,
                            }}
                            aria-hidden="true"
                          />
                          <div className="cosmetic-meta">
                            <strong>{sk.name}</strong>
                            <span className="tiny-hint">{sk.tagline}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={
                            equipped
                              ? 'btn-secondary btn-compact'
                              : 'btn-primary btn-compact'
                          }
                          disabled={
                            busyShop || equipped || (!owned && !canAfford)
                          }
                          onClick={() => void handleEquipSkin(sk.key)}
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip'
                              : canAfford
                                ? `Unlock (${sk.cost.toLocaleString()} CXP)`
                                : `Need ${sk.cost.toLocaleString()} CXP`}
                        </button>
                      </article>
                    )
                  })}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 4: SYMM SLOTS LEADERBOARD (CENTERED BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-ranks"
        className="bento-tabpanel"
        hidden={activePage !== 'ranks'}
      >
        {activePage === 'ranks' && (
          <div className="bento-stage bento-fit">
            <section className="panel-card cyber-bracket-card leaderboard-centered-panel bento-card">
              <div className="bento-card-header">
                <div className="row-between">
                  <h2 className="section-heading icon-inline-row">
                    <CyberIcon name="trophy" size={20} />
                    <span>Symm Slots Leaderboard</span>
                  </h2>
                  <span className="pill-badge">
                    {boot.leaderboard.length} Rollers
                  </span>
                </div>
              </div>
              {boot.leaderboard.length === 0 ? (
                <p className="empty-hint">
                  No spins recorded yet — pull the lever to take #1!
                </p>
              ) : (
                <div className="leaderboard-list bento-scroll-body">
                  {boot.leaderboard.map((row, idx) => (
                    <div
                      key={row.user_id}
                      className={`lb-row ${
                        myUserId && Number(row.user_id) === Number(myUserId)
                          ? 'lb-me'
                          : ''
                      }`}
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
                          {row.total_spins_spent.toLocaleString()} spins &bull;{' '}
                          {row.total_jackpots} jackpots &bull; {row.total_raids}{' '}
                          raids
                        </div>
                      </div>
                      <div className="lb-record">
                        <strong>+{row.total_won_cxp.toLocaleString()} CXP</strong>
                        <span>
                          Best: +{row.biggest_win_cxp.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= NATIVE <dialog>: 3-HAMMER PIGGY VAULT RAID MINI-GAME ================= */}
      <dialog
        ref={raidDialogRef}
        className="triad-modal slots-raid-dialog"
        aria-labelledby="slots-raid-title"
        onCancel={(e) => {
          // Prevent accidental Esc dismiss while hammers remain so players see & smash their vaults
          if (state.pending_raid && state.pending_raid.picks_left > 0) {
            e.preventDefault()
          }
        }}
        onClose={() => {
          if (!state.pending_raid) {
            handleCloseCompletedRaid()
          }
        }}
      >
        {(state.pending_raid || completedRaidSummary) && (
          <div className="modal-inner">
            <span className="pill-badge gold-pill icon-inline-row">
              <CyberIcon name="piggy-vault" size={14} />
              <span>
                3-IN-A-ROW VAULT BONUS &bull;{' '}
                {state.pending_raid?.multiplier ??
                  completedRaidSummary?.multiplier ??
                  1}
                x MULTI
              </span>
            </span>
            <h1 id="slots-raid-title" className="modal-heading icon-inline-row">
              <CyberIcon name="hammer" size={20} />
              <span>
                {completedRaidSummary
                  ? `Vault Cracked! +${completedRaidSummary.totalCxp.toLocaleString()} CXP!`
                  : `Smash ${state.pending_raid?.picks_left ?? 0} Piggy ${
                      state.pending_raid?.picks_left === 1 ? 'Vault' : 'Vaults'
                    }!`}
              </span>
            </h1>
            <p className="muted-copy">
              {completedRaidSummary
                ? 'Every smashed safe paid straight into your CXP balance!'
                : 'Tap any armored Piggy Safe below to crack it open for instant bonus CXP:'}
            </p>

            <div className="vault-raid-grid">
              {(completedRaidSummary
                ? completedRaidSummary.safes.map((s) => ({
                    index: s.index,
                    opened: !s.missed,
                    missed: Boolean(s.missed),
                    cxp: s.cxp,
                    tier: s.tier,
                  }))
                : (state.pending_raid?.safes ?? []).map((s) => ({
                    index: s.index,
                    opened: s.opened,
                    missed: false,
                    cxp: s.cxp,
                    tier: s.tier,
                  }))
              ).map((safe) => {
                if (safe.opened || safe.missed) {
                  return (
                    <div
                      key={safe.index}
                      className={`vault-safe-tile is-cracked tier-${
                        safe.tier ?? 'standard'
                      } ${safe.missed ? 'is-missed-safe' : ''}`}
                    >
                      <span className="vault-tier-pill">
                        {safe.missed
                          ? 'Unpicked'
                          : safe.tier === 'mega'
                            ? 'MEGA SAFE!'
                            : safe.tier === 'gold'
                              ? 'GOLD SAFE'
                              : 'CRACKED'}
                      </span>
                      <div className="vault-prize-num">
                        +{(safe.cxp ?? 0).toLocaleString()} CXP
                      </div>
                    </div>
                  )
                }
                return (
                  <button
                    key={safe.index}
                    type="button"
                    className="vault-safe-tile is-sealed"
                    disabled={busyRaidPick}
                    onClick={() => void handlePickVaultSafe(safe.index)}
                  >
                    <div className="vault-safe-svg-wrap">
                      <SlotSymbolIcon symbol="vault" />
                    </div>
                    <span className="vault-smash-cta icon-inline-row">
                      <CyberIcon name="hammer" size={13} />
                      <span>SMASH #{safe.index + 1}</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {state.pending_raid && state.pending_raid.picks_left > 0 ? (
              <div className="cta-stack">
                <div className="raid-running-total">
                  Loot So Far:{' '}
                  <strong>
                    +{state.pending_raid.total_won.toLocaleString()} CXP
                  </strong>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
                  disabled={busyRaidPick}
                  onClick={() => void handlePickVaultSafe(-1)}
                >
                  <CyberIcon name="bolt" size={15} />
                  <span>Smash All Remaining ({state.pending_raid.picks_left})</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                autoFocus
                onClick={handleCloseCompletedRaid}
              >
                <CyberIcon name="cxp-coin" size={16} />
                <span>
                  Collect +
                  {(completedRaidSummary?.totalCxp ?? 0).toLocaleString()} CXP &amp;
                  Continue
                </span>
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* ================= NATIVE <dialog>: CUSTOM SVG PAYTABLE & RULES ================= */}
      <dialog
        ref={paytableDialogRef}
        className="triad-modal slots-paytable-dialog"
        aria-labelledby="slots-paytable-title"
        onClose={() => setShowPaytable(false)}
      >
        {showPaytable && (
          <div className="modal-inner slots-paytable-inner">
            <div className="inspect-header-row">
              <span className="pill-badge">
                {effectivePullMulti}× Multi • {currentStakeValue.toLocaleString()}{' '}
                CXP Stake
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Close paytable"
                onClick={() => setShowPaytable(false)}
              >
                <CyberIcon name="close" size={16} />
              </button>
            </div>

            <h1 id="slots-paytable-title" className="modal-heading">
              Symm Slots Paytable
            </h1>
            <p className="tiny-hint">
              Each spin deducts your chosen{' '}
              <strong>{clampedBetPerSpin.toLocaleString()} CXP/spin</strong>{' '}
              wager (<strong>{totalWagerCxp.toLocaleString()} CXP</strong> total at{' '}
              <strong>{effectivePullMulti}× Multi-Spin</strong>) and scales all 5
              paylines &amp; Piggy Vault Raids with your Reel Juice boost. Spending
              more spins per turn (<strong>2×–25×</strong>) also boosts your
              payline alignment &amp; jackpot odds (up to <strong>+26%</strong> at
              25×):
            </p>

            <div className="paytable-symbol-list">
              {[...catalog.symbols].reverse().map((sym) => {
                const threeCxp = Math.max(
                  1,
                  Math.round(currentStakeValue * sym.three_mult),
                )
                const pairCxp =
                  sym.pair_mult > 0
                    ? Math.max(1, Math.round(currentStakeValue * sym.pair_mult))
                    : 0
                return (
                  <div key={sym.key} className="paytable-row">
                    <div className="paytable-icon-cell">
                      <SlotSymbolIcon symbol={sym.key} />
                    </div>
                    <div className="paytable-info-cell">
                      <strong>{sym.name}</strong>
                      <span className="tiny-hint">{sym.desc}</span>
                    </div>
                    <div className="paytable-mult-cell">
                      <div className="pt-three">
                        3×: <strong>+{threeCxp.toLocaleString()}</strong>
                        {sym.special === 'free_spins' && (
                          <span className="pt-special-tag">
                            {' '}
                            +{(sym.free_spins_base ?? 3) * effectivePullMulti}{' '}
                            Spins
                          </span>
                        )}
                        {sym.special === 'vault_raid' && (
                          <span className="pt-special-tag"> + RAID</span>
                        )}
                      </div>
                      {pairCxp > 0 && (
                        <div className="pt-pair">
                          2×: +{pairCxp.toLocaleString()} CXP
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              onClick={() => setShowPaytable(false)}
            >
              <CyberIcon name="slots" size={18} />
              <span>Back to Reels</span>
            </button>
          </div>
        )}
      </dialog>

      {/* ================= MODAL: MOBILE WAGER & MULTI-SPIN ADJUSTER ================= */}
      <CyberDialog
        open={wagerModalOpen}
        onClose={() => setWagerModalOpen(false)}
        badge={
          <span className="pill-badge">
            Total Wager: {totalWagerCxp.toLocaleString()} CXP
          </span>
        }
        title="Bet & Multi-Spin"
        footer={
          <button
            type="button"
            className="btn-primary btn-wide"
            onClick={() => setWagerModalOpen(false)}
          >
            Lock Wager ({totalWagerCxp.toLocaleString()} CXP)
          </button>
        }
      >
        {renderWagerAndMultiControls('modal')}
      </CyberDialog>

      {/* ================= MODAL: SLOT BONUS MILESTONES ================= */}
      <CyberDialog
        open={milestonesModalOpen}
        onClose={() => setMilestonesModalOpen(false)}
        wide
        badge={
          <span className="pill-badge">
            {state.claimed_milestones.length}/{catalog.milestones.length}{' '}
            Unlocked
          </span>
        }
        title="Slot Bonus Milestones"
      >
        <div className="milestones-grid">
          {catalog.milestones.map((ms) => {
            const unlocked = state.claimed_milestones.includes(ms.key)
            return (
              <div
                key={ms.key}
                className={`milestone-tile ${unlocked ? 'unlocked' : ''}`}
              >
                <span className="ms-icon" aria-hidden="true">
                  {unlocked ? (
                    <CyberTokenIcon
                      token={ms.icon}
                      fallback="medal"
                      size={20}
                    />
                  ) : (
                    <CyberIcon name="lock" size={18} />
                  )}
                </span>
                <div className="ms-body">
                  <strong>{ms.name}</strong>
                  <span className="tiny-hint">{ms.desc}</span>
                </div>
                <span className="ms-reward">
                  +{ms.reward_cxp} CXP
                  <br />+{ms.reward_spins} Spins
                </span>
              </div>
            )
          })}
        </div>
      </CyberDialog>
    </div>
  )
}
