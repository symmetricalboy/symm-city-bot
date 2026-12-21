import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { slotsApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import type {
  SlotBootstrapPayload,
  SlotCabinetSkinDef,
  SlotPlayerState,
  SlotProfileKey,
  SlotRareDropReward,
  SlotReelThemeKey,
  SlotSfxKey,
  SlotSpinOutcome,
  SlotSymbolKey,
  SlotUpgradeTrackKey,
  SlotWinningLine,
  SlotWinTier,
} from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'
import { SlotSymbolIcon } from './SlotSymbolIcon'

export type SlotsSubTab =
  | 'hub'
  | 'play'
  | 'upgrades'
  | 'customize'
  | 'leaderboard'
  | 'howto'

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

const PROFILE_ORDER: SlotProfileKey[] = ['steady', 'arcade', 'degen']

// Centers of the 3x3 reel grid in normalized 0..300 x 0..240 SVG coordinates
const CELL_X = [50, 150, 250]
const CELL_Y = [40, 120, 200]
const LOCKED_BET_PER_SPIN = 250
const HOLD_FOR_AUTO_MS = 460
const DOUBLE_PROMPT_DURATION_MS = 3600

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const m = Math.floor(s / 60)
  const rem = s % 60
  return `${m}:${String(rem).padStart(2, '0')}`
}

function formatDailyCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

function computeSecondsUntilUtcMidnight(): number {
  const now = new Date()
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  )
  return Math.max(1, Math.floor((nextMidnight - now.getTime()) / 1000))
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

let activeSlotSfxPack: SlotSfxKey = 'arcade_synth'

function setActiveSlotSfxPack(pack: SlotSfxKey) {
  activeSlotSfxPack = pack
}

function getSfxPalette(pack: SlotSfxKey = activeSlotSfxPack) {
  switch (pack) {
    case 'chiptune_8bit':
      return {
        leverWave: 'square' as OscillatorType,
        leverStart: 220,
        leverEnd: 880,
        stopWave: 'square' as OscillatorType,
        stopBase: 210,
        stopEnd: 74,
        winWave: 'square' as OscillatorType,
        bigWave: 'square' as OscillatorType,
        jackpotWave: 'square' as OscillatorType,
        pitchMul: 1.15,
        stepDur: 0.042,
        noteDecay: 0.14,
      }
    case 'vegas_mech':
      return {
        leverWave: 'sawtooth' as OscillatorType,
        leverStart: 95,
        leverEnd: 240,
        stopWave: 'sawtooth' as OscillatorType,
        stopBase: 120,
        stopEnd: 38,
        winWave: 'triangle' as OscillatorType,
        bigWave: 'triangle' as OscillatorType,
        jackpotWave: 'sawtooth' as OscillatorType,
        pitchMul: 0.92,
        stepDur: 0.065,
        noteDecay: 0.28,
      }
    case 'cosmic_lofi':
      return {
        leverWave: 'sine' as OscillatorType,
        leverStart: 180,
        leverEnd: 360,
        stopWave: 'sine' as OscillatorType,
        stopBase: 145,
        stopEnd: 58,
        winWave: 'sine' as OscillatorType,
        bigWave: 'sine' as OscillatorType,
        jackpotWave: 'triangle' as OscillatorType,
        pitchMul: 0.85,
        stepDur: 0.082,
        noteDecay: 0.42,
      }
    case 'arcade_synth':
    default:
      return {
        leverWave: 'triangle' as OscillatorType,
        leverStart: 140,
        leverEnd: 420,
        stopWave: 'triangle' as OscillatorType,
        stopBase: 165,
        stopEnd: 52,
        winWave: 'triangle' as OscillatorType,
        bigWave: 'square' as OscillatorType,
        jackpotWave: 'sawtooth' as OscillatorType,
        pitchMul: 1.0,
        stepDur: 0.055,
        noteDecay: 0.24,
      }
  }
}

function playSlotLeverSound(isFever = false, packOverride?: SlotSfxKey) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const p = getSfxPalette(packOverride)
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = isFever ? 'sawtooth' : p.leverWave
  osc.frequency.setValueAtTime(
    isFever ? p.leverStart * 1.45 : p.leverStart,
    now,
  )
  osc.frequency.exponentialRampToValueAtTime(
    isFever ? p.leverEnd * 1.45 : p.leverEnd,
    now + 0.12,
  )
  gain.gain.setValueAtTime(
    p.leverWave === 'square' ? 0.095 : isFever ? 0.13 : 0.15,
    now,
  )
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.15)
}

function playReelStopSound(
  reelIdx: number,
  hasSpecial: boolean,
  packOverride?: SlotSfxKey,
) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const p = getSfxPalette(packOverride)
  const now = ctx.currentTime

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = p.stopWave
  const startFreq = p.stopBase + reelIdx * 28
  osc.frequency.setValueAtTime(startFreq, now)
  osc.frequency.exponentialRampToValueAtTime(p.stopEnd, now + 0.085)
  gain.gain.setValueAtTime(p.stopWave === 'square' ? 0.13 : 0.22, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.1)

  if (hasSpecial) {
    const ping = ctx.createOscillator()
    const pGain = ctx.createGain()
    ping.type = p.winWave
    const pFreq = (880 + reelIdx * 180) * p.pitchMul
    ping.frequency.setValueAtTime(pFreq, now + 0.01)
    pGain.gain.setValueAtTime(p.winWave === 'square' ? 0.075 : 0.1, now + 0.01)
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19)
    ping.connect(pGain)
    pGain.connect(ctx.destination)
    ping.start(now + 0.01)
    ping.stop(now + 0.2)
  }
}

function playReelTeaseRiser(packOverride?: SlotSfxKey) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const p = getSfxPalette(packOverride)
  const now = ctx.currentTime
  for (let i = 0; i < 9; i++) {
    const t0 = now + i * 0.072
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = p.jackpotWave
    osc.frequency.setValueAtTime((320 + i * 78) * p.pitchMul, t0)
    gain.gain.setValueAtTime(0.07, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.07)
  }
}

function playStickyRespinServo(packOverride?: SlotSfxKey) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const p = getSfxPalette(packOverride)
  const now = ctx.currentTime
  ;[280, 440, 660].forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = p.bigWave
    const t0 = now + idx * p.stepDur
    osc.frequency.setValueAtTime(freq * p.pitchMul, t0)
    osc.frequency.exponentialRampToValueAtTime(freq * p.pitchMul * 1.35, t0 + 0.09)
    gain.gain.setValueAtTime(0.085, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.12)
  })
}

function playSlotWinFanfare(
  tier: SlotWinTier,
  pitchSemitones = 0,
  packOverride?: SlotSfxKey,
) {
  const ctx = getSlotAudio()
  if (!ctx || tier === 'miss') return
  const pack = packOverride ?? activeSlotSfxPack
  const p = getSfxPalette(pack)
  const now = ctx.currentTime
  const pitchMul =
    Math.pow(2, Math.min(8, Math.max(0, pitchSemitones)) / 12) * p.pitchMul

  if (tier === 'win') {
    const baseNotes =
      pack === 'cosmic_lofi'
        ? [440, 523.25, 659.25, 783.99]
        : [523.25, 659.25, 783.99]
    baseNotes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = p.winWave
      const t0 = now + i * p.stepDur
      osc.frequency.setValueAtTime(freq * pitchMul, t0)
      gain.gain.setValueAtTime(p.winWave === 'square' ? 0.08 : 0.13, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + p.noteDecay)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + p.noteDecay + 0.02)
    })
    return
  }

  if (tier === 'big') {
    const notes =
      pack === 'vegas_mech'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
        : [523.25, 659.25, 783.99, 987.77, 1046.5]
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = p.bigWave
      const t0 = now + i * p.stepDur
      osc.frequency.setValueAtTime(freq * pitchMul, t0)
      gain.gain.setValueAtTime(p.bigWave === 'square' ? 0.08 : 0.12, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + p.noteDecay + 0.06)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + p.noteDecay + 0.08)
    })
    return
  }

  const notes =
    tier === 'jackpot'
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0]
      : [440, 554.37, 659.25, 880, 1108.73, 1318.51]
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = tier === 'jackpot' ? p.jackpotWave : p.winWave
    const t0 = now + i * p.stepDur
    osc.frequency.setValueAtTime(freq * pitchMul, t0)
    gain.gain.setValueAtTime(tier === 'jackpot' ? 0.095 : 0.13, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + p.noteDecay + 0.12)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + p.noteDecay + 0.14)
  })
}

function playSfxPackPreview(pack: SlotSfxKey) {
  playSlotLeverSound(false, pack)
  window.setTimeout(() => {
    playReelStopSound(1, true, pack)
  }, 150)
  window.setTimeout(() => {
    playSlotWinFanfare('big', 0, pack)
  }, 310)
}

function playPrismFlipSound(won: boolean) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime
  const notes = won
    ? [587.33, 739.99, 880, 1174.66, 1479.98]
    : [311.13, 233.08, 155.56]
  notes.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = won ? 'triangle' : 'sawtooth'
    const t0 = now + idx * (won ? 0.05 : 0.085)
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(won ? 0.14 : 0.12, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.25)
  })
}

function playMythicDropFanfare() {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime
  ;[659.25, 830.61, 987.77, 1318.51, 1661.22, 1975.53].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    const t0 = now + i * 0.065
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0.14, t0)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + 0.44)
  })
}

function playSmugTaxBloop() {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(540, now)
  osc.frequency.exponentialRampToValueAtTime(980, now + 0.09)
  osc.frequency.exponentialRampToValueAtTime(410, now + 0.22)
  gain.gain.setValueAtTime(0.11, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.25)
}

function playVaultSmashSound(isMega: boolean) {
  const ctx = getSlotAudio()
  if (!ctx) return
  const now = ctx.currentTime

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
  const [stickyRespinActive, setStickyRespinActive] = useState(false)
  const [activeStackedWildCol, setActiveStackedWildCol] = useState<number | null>(
    null,
  )
  const [activeScatterCells, setActiveScatterCells] = useState<[number, number][]>(
    [],
  )
  const [cabinetShakeTier, setCabinetShakeTier] = useState<
    'big' | 'mega' | 'jackpot' | null
  >(null)

  const [selectedMulti, setSelectedMulti] = useState<number>(1)
  const [selectedProfile, setSelectedProfile] = useState<SlotProfileKey>('arcade')
  const [paytableProfile, setPaytableProfile] = useState<SlotProfileKey>('arcade')
  const [turboMode, setTurboMode] = useState<boolean>(false)
  const [autoSpin, setAutoSpin] = useState<boolean>(false)
  const [customizeCategory, setCustomizeCategory] = useState<
    'cabinets' | 'reels' | 'sounds'
  >('cabinets')
  const [rareDropSpotlight, setRareDropSpotlight] =
    useState<SlotRareDropReward | null>(null)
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

  // Voluntary 3.6s "Double or Dust?" flashing trigger & Prism Coin Flip modal
  const [doublePromptLeftMs, setDoublePromptLeftMs] = useState<number>(0)
  const [doubleModalOpen, setDoubleModalOpen] = useState<boolean>(false)
  const [busyDoubleFlip, setBusyDoubleFlip] = useState<boolean>(false)
  const [flipAnimatingSide, setFlipAnimatingSide] = useState<
    'gold' | 'cyan' | null
  >(null)
  const [lastFlipFeedback, setLastFlipFeedback] = useState<{
    won: boolean
    outcomeSide: 'gold' | 'cyan'
    payoutCxp: number
    flipsDone: number
    flipsLeft: number
  } | null>(null)

  // Live 1s countdown tickers (Spin Generator, Daily UTC Reset, & 15m Community Hot Hour)
  const [liveCountdownSec, setLiveCountdownSec] = useState<number>(0)
  const [dailyResetSec, setDailyResetSec] = useState<number>(0)
  const [hotHourSec, setHotHourSec] = useState<number>(0)

  // Modals (<dialog> per Modern Web Guidance)
  const [showPaytable, setShowPaytable] = useState(false)
  const paytableDialogRef = useRef<HTMLDialogElement | null>(null)
  const doubleDialogRef = useRef<HTMLDialogElement | null>(null)

  const raidDialogRef = useRef<HTMLDialogElement | null>(null)
  const [completedRaidSummary, setCompletedRaidSummary] = useState<{
    totalCxp: number
    multiplier: number
    hotHourIgnited: boolean
    safes: Array<{
      index: number
      cxp: number
      tier: 'standard' | 'gold' | 'mega'
      missed?: boolean
    }>
  } | null>(null)
  const [busyRaidPick, setBusyRaidPick] = useState(false)

  // Refs for timers, fast-slam stop, win-chain pitch escalator & 60fps canvas coin explosion
  const spinInFlightRef = useRef(false)
  const slamRequestedRef = useRef(false)
  const pendingTimersRef = useRef<number[]>([])
  const pendingOutcomeRef = useRef<{
    spin: SlotSpinOutcome
    nextState: SlotPlayerState
  } | null>(null)
  const winChainRef = useRef(0)
  const autoSpinRef = useRef(false)
  autoSpinRef.current = autoSpin
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const holdAutoTimerRef = useRef<number | null>(null)
  const holdAutoTriggeredRef = useRef(false)

  const clearHoldAutoTimer = useCallback(() => {
    if (holdAutoTimerRef.current !== null) {
      window.clearTimeout(holdAutoTimerRef.current)
      holdAutoTimerRef.current = null
    }
  }, [])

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
      clearHoldAutoTimer()
    }
  }, [clearHoldAutoTimer, clearPendingTimers])

  const loadSlotsState = useCallback(
    async (silent = false) => {
      try {
        if (!silent) setLoading(true)
        const res = await slotsApi.state()
        setBoot(res)
        setErr(null)
        setSelectedProfile(res.state.selected_profile || 'arcade')
        setLiveCountdownSec(res.state.next_drop_sec)
        setHotHourSec(res.state.community?.hot_hour_remaining_sec ?? 0)
        setDailyResetSec(
          res.state.daily_drop_available
            ? 0
            : res.state.daily_drop_reset_sec && res.state.daily_drop_reset_sec > 0
              ? res.state.daily_drop_reset_sec
              : computeSecondsUntilUtcMidnight(),
        )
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

  // Periodically refresh community progressive pot when idle on Play tab
  useEffect(() => {
    if (activePage !== 'play') return
    const id = window.setInterval(() => {
      if (!spinInFlightRef.current && !doubleModalOpen) {
        void loadSlotsState(true)
      }
    }, 18000)
    return () => window.clearInterval(id)
  }, [activePage, doubleModalOpen, loadSlotsState])

  // Stop Auto-Spin if leaving the Machine sub-tab
  useEffect(() => {
    if (activePage !== 'play' && autoSpin) {
      setAutoSpin(false)
    }
  }, [activePage, autoSpin])

  // Sync active SFX pack with player state
  useEffect(() => {
    if (boot?.state.equipped_sfx) {
      setActiveSlotSfxPack(boot.state.equipped_sfx)
    }
  }, [boot?.state.equipped_sfx])

  // 1-second Spin Generator countdown timer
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

  // 1-second Daily Free Spins reset countdown timer
  useEffect(() => {
    if (!boot || boot.state.daily_drop_available) {
      setDailyResetSec(0)
      return
    }
    const id = window.setInterval(() => {
      setDailyResetSec((prev) => {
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
  }, [boot?.state.daily_drop_available, loadSlotsState])

  // 1-second Community Hot Hour countdown timer
  useEffect(() => {
    if (hotHourSec <= 0) return
    const id = window.setInterval(() => {
      setHotHourSec((prev) => {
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
  }, [hotHourSec > 0, loadSlotsState])

  // 80ms ticker for the 3.6-second flashing "Double or Dust?" prompt
  useEffect(() => {
    if (doublePromptLeftMs <= 0 || doubleModalOpen) return
    const id = window.setInterval(() => {
      setDoublePromptLeftMs((prev) => Math.max(0, prev - 80))
    }, 80)
    return () => window.clearInterval(id)
  }, [doublePromptLeftMs > 0, doubleModalOpen])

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

  useEffect(() => {
    const dlg = doubleDialogRef.current
    if (!dlg) return
    if (doubleModalOpen) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [doubleModalOpen])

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

  const spawnCoinExplosion = useCallback(
    (tier: SlotWinTier, smugPalette = false) => {
      if (tier === 'miss' && !smugPalette) return
      const rect = cabinetRef.current?.getBoundingClientRect()
      const cx = (rect?.width ?? 320) / 2
      const cy = (rect?.height ?? 340) * 0.44
      const count =
        tier === 'jackpot'
          ? 92
          : tier === 'mega' || tier === 'raid'
            ? 60
            : tier === 'big'
              ? 38
              : 22
      const speedMul =
        tier === 'jackpot'
          ? 1.68
          : tier === 'mega' || tier === 'raid'
            ? 1.38
            : 1.06
      const colors = smugPalette
        ? ['#00ff66', '#ff00a0', '#fde047', '#22d3ee']
        : [
            '#fde047',
            '#22d3ee',
            '#f472b6',
            '#34d399',
            '#c084fc',
            '#fb7185',
            '#ffffff',
          ]
      const shapes: SlotCanvasParticle['shape'][] = smugPalette
        ? ['rect', 'rect', 'star', 'diamond']
        : ['coin', 'coin', 'star', 'diamond', 'rect']

      for (let i = 0; i < count; i++) {
        if (particlesRef.current.length > 280) {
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
    },
    [],
  )

  const skinMap = useMemo(() => {
    const m = new Map<string, SlotCabinetSkinDef>()
    for (const s of boot?.catalog.skins ?? []) m.set(s.key, s)
    return m
  }, [boot?.catalog.skins])

  const triggerHitStopAndShake = useCallback((tier: SlotWinTier) => {
    if (tier === 'jackpot') {
      setCabinetShakeTier('jackpot')
    } else if (tier === 'mega' || tier === 'raid') {
      setCabinetShakeTier('mega')
    } else if (tier === 'big') {
      setCabinetShakeTier('big')
    } else {
      return
    }
    const tid = window.setTimeout(() => {
      setCabinetShakeTier(null)
    }, 440)
    pendingTimersRef.current.push(tid)
  }, [])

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
      setStickyRespinActive(false)
      setActiveStackedWildCol(spin.stacked_wild_col)
      setActiveScatterCells(
        spin.scatter_count >= 3 ? spin.scatter_cells : [],
      )
      setReelBouncing([false, false, true])
      const bounceEnd = window.setTimeout(() => {
        setReelBouncing([false, false, false])
      }, 240)
      pendingTimersRef.current.push(bounceEnd)

      setBoot((prev) => (prev ? { ...prev, state: nextState } : prev))
      setSelectedProfile(nextState.selected_profile || 'arcade')
      setLiveCountdownSec(nextState.next_drop_sec)
      setHotHourSec(nextState.community?.hot_hour_remaining_sec ?? 0)
      onLiveCxpChange(nextState.cxp)
      setActiveWinningLines(spin.winning_lines)

      if (spin.win_tier !== 'miss' || spin.pity_triggered) {
        winChainRef.current = Math.min(8, winChainRef.current + 1)
      } else {
        winChainRef.current = 0
      }

      const feverPitch =
        spin.active_fever_mult >= 10
          ? 6
          : spin.active_fever_mult >= 5
            ? 4
            : spin.active_fever_mult >= 3
              ? 2
              : spin.active_fever_mult >= 2
                ? 1
                : 0
      const pitchStep = Math.min(8, winChainRef.current - 1 + feverPitch)

      if (
        spin.win_tier !== 'miss' ||
        spin.progressive_won_cxp > 0 ||
        spin.pity_chest_cxp > 0
      ) {
        const effTier: SlotWinTier =
          spin.progressive_won_cxp > 0
            ? 'jackpot'
            : spin.win_tier === 'miss'
              ? 'big'
              : spin.win_tier

        if (!mutedRef.current) {
          playSlotWinFanfare(effTier, Math.max(0, pitchStep))
        }
        triggerHaptic(
          effTier === 'jackpot' || effTier === 'mega' || effTier === 'raid'
            ? 'heavy'
            : 'success',
        )
        triggerHitStopAndShake(effTier)
        spawnCoinExplosion(effTier, spin.symm_tax_triggered)

        const extras: string[] = []
        if (spin.progressive_won_cxp > 0) {
          extras.push(
            `COMMUNITY POT +${spin.progressive_won_cxp.toLocaleString()} CXP!`,
          )
        }
        if (spin.fever_spins_awarded > 0) {
          extras.push(`+${spin.fever_spins_awarded} FEVER OVERDRIVE SPINS!`)
        }
        if (spin.fever_extra_spins_won > 0) {
          extras.push(`+${spin.fever_extra_spins_won} EXTRA FEVER SPINS!`)
        }
        if (spin.triggers_raid) {
          extras.push('PIGGY VAULT RAID!')
        }
        if (spin.pity_triggered && spin.pity_chest_cxp > 0) {
          extras.push(
            `100% PITY BREACH +${spin.pity_chest_cxp.toLocaleString()} CXP!`,
          )
        }
        if (spin.hot_hour_bonus_spin > 0) {
          extras.push(`+${spin.hot_hour_bonus_spin} Hot Hour Spin!`)
        }
        if (spin.symm_tax_triggered) {
          extras.push('symm took 1 CXP tax')
        }

        const totalGross =
          spin.payout_cxp + spin.pity_chest_cxp + spin.progressive_won_cxp
        const netStr = spin.is_fever_spin
          ? `FREE FEVER ${spin.active_fever_mult}×`
          : spin.net_cxp_delta >= 0
            ? `Net +${spin.net_cxp_delta.toLocaleString()} CXP`
            : `Net ${spin.net_cxp_delta.toLocaleString()} CXP`

        const headline =
          spin.progressive_won_cxp > 0
            ? `COMMUNITY JACKPOT! +${totalGross.toLocaleString()} CXP!`
            : effTier === 'jackpot'
              ? `777 JACKPOT! +${totalGross.toLocaleString()} CXP (${netStr})!`
              : effTier === 'raid'
                ? `VAULT RAID +${totalGross.toLocaleString()} CXP!`
                : spin.fever_spins_awarded > 0
                  ? `FEVER OVERDRIVE! ${spin.fever_spins_awarded} FREE SPINS!`
                  : effTier === 'mega'
                    ? `MEGA WIN! +${totalGross.toLocaleString()} CXP (${netStr})!`
                    : effTier === 'big'
                      ? `BIG WIN! +${totalGross.toLocaleString()} CXP (${netStr})!`
                      : `Payout +${totalGross.toLocaleString()} CXP (${netStr})`

        const lineDesc =
          extras.length > 0
            ? extras.join(' • ')
            : `${spin.winning_lines.length} Winning ${
                spin.winning_lines.length === 1 ? 'Line' : 'Lines'
              } (${spin.total_multiplier}×)`

        setWinBanner({
          tier: effTier,
          headline,
          subline: lineDesc,
        })
      } else {
        const nextPityPct = Math.min(
          100,
          Math.floor(nextState.pity.points / Math.max(1, spin.multiplier)),
        )
        setWinBanner({
          tier: 'miss',
          headline: spin.is_fever_spin
            ? `Fever Spin Whiff • Multiplier Reset → 2×`
            : `-${spin.total_bet_cxp.toLocaleString()} CXP Wagered`,
          subline: spin.is_fever_spin
            ? `${nextState.bonus_mode.spins_left} Free Fever Spins remaining`
            : spin.pity_gained_pct > 0
              ? `Dry-Streak Pity +${spin.pity_gained_pct}% → ${nextPityPct}% Charged`
              : `Pity Surge at ${nextPityPct}%`,
        })
      }

      if (spin.symm_tax_triggered) {
        if (!mutedRef.current) playSmugTaxBloop()
        onShowToast(
          'Smug Confetti Protocol: symm personally confiscated 1 CXP from your jackpot for structural symmetry.',
        )
      }

      if (spin.rare_drop) {
        if (!mutedRef.current) playMythicDropFanfare()
        setRareDropSpotlight(spin.rare_drop)
        setAutoSpin(false)
      } else if (milestonesUnlockedCount > 0 && firstMilestoneText) {
        onShowToast(firstMilestoneText)
      }

      // Trigger 3.6s flashing "Double or Dust?" prompt on eligible mid-sized+ wins when Auto-Spin is off
      if (
        nextState.pending_double_up &&
        !autoSpinRef.current &&
        !spin.triggers_raid &&
        !nextState.bonus_mode.active
      ) {
        setDoublePromptLeftMs(DOUBLE_PROMPT_DURATION_MS)
        setLastFlipFeedback(null)
      } else {
        setDoublePromptLeftMs(0)
      }

      // Pause Auto-Spin if a Vault Raid opened, Fever just triggered (let player feel the shift or keep spinning), or broke
      if (
        spin.triggers_raid ||
        (!nextState.bonus_mode.active &&
          (nextState.spins <= 0 || nextState.cxp < LOCKED_BET_PER_SPIN))
      ) {
        setAutoSpin(false)
      }

      spinInFlightRef.current = false
      pendingOutcomeRef.current = null
      slamRequestedRef.current = false
    },
    [
      clearPendingTimers,
      onLiveCxpChange,
      onShowToast,
      spawnCoinExplosion,
      triggerHitStopAndShake,
    ],
  )

  const handlePullSpin = useCallback(async () => {
    if (!boot) return

    // Slam-stop immediately if already spinning and server outcome is ready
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

    const inFever = boot.state.bonus_mode.active
    const availSpins = boot.state.spins

    if (!inFever && availSpins <= 0) {
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(
        'Out of spins! Wait for your Spin Generator recharge or claim your Daily Drop.',
      )
      return
    }

    const options = boot.catalog.multi_options
    let effectiveMulti = inFever
      ? boot.state.bonus_mode.locked_spin_multi
      : selectedMulti

    if (!inFever && effectiveMulti > availSpins) {
      const affordable = [...options].reverse().find((m) => m <= availSpins) ?? 1
      effectiveMulti = affordable
      setSelectedMulti(affordable)
    }

    const totalWagerCxp = inFever ? 0 : LOCKED_BET_PER_SPIN * effectiveMulti
    if (!inFever && boot.state.cxp < totalWagerCxp) {
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(
        `Need ${totalWagerCxp.toLocaleString()} CXP for a ${effectiveMulti}× spin (you have ${boot.state.cxp.toLocaleString()} CXP).`,
      )
      return
    }

    spinInFlightRef.current = true
    slamRequestedRef.current = false
    pendingOutcomeRef.current = null
    clearPendingTimers()

    setDoublePromptLeftMs(0)
    setActiveWinningLines([])
    setActiveStackedWildCol(null)
    setActiveScatterCells([])
    setStickyRespinActive(false)
    setCabinetShakeTier(null)
    setWinBanner(null)
    setReel3Teasing(false)
    setReelBouncing([false, false, false])
    setReelSpinning([true, true, true])

    if (!inFever) {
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
    }

    triggerHaptic('medium')
    if (!mutedRef.current) {
      playSlotLeverSound(inFever)
    }

    const startedAt = performance.now()
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches
    const fast = turboMode || reduceMotion

    try {
      const res = await slotsApi.spin(effectiveMulti, selectedProfile)
      const { spin, state: nextState } = res
      pendingOutcomeRef.current = { spin, nextState }

      const new_milestones: never[] = []
      const msText: string | undefined = undefined

      if (slamRequestedRef.current) {
        if (!mutedRef.current) playReelStopSound(2, false)
        finalizeSpinReveal(spin, nextState, new_milestones.length, msText)
        return
      }

      const elapsed = performance.now() - startedAt
      const t1 = Math.max(30, (fast ? 145 : 380) - elapsed)
      const t2 = t1 + (fast ? 115 : 300)
      const teaseExtra = !fast && spin.reel3_tease ? 680 : 0
      const t3 = t2 + (fast ? 125 : 310) + teaseExtra

      const specialSet = new Set<SlotSymbolKey>([
        'energy',
        'vault',
        'diamond',
        'seven',
      ])

      const firstPassGrid =
        !fast && spin.near_miss_respin && spin.pre_respin_grid
          ? spin.pre_respin_grid
          : spin.grid

      const timer1 = window.setTimeout(() => {
        setGrid((prev) => [
          [firstPassGrid[0][0], prev[0][1], prev[0][2]],
          [firstPassGrid[1][0], prev[1][1], prev[1][2]],
          [firstPassGrid[2][0], prev[2][1], prev[2][2]],
        ])
        setReelSpinning([false, true, true])
        setReelBouncing([true, false, false])
        const hasSpec =
          specialSet.has(firstPassGrid[0][0]) ||
          specialSet.has(firstPassGrid[1][0]) ||
          specialSet.has(firstPassGrid[2][0])
        triggerHaptic('light')
        if (!mutedRef.current) playReelStopSound(0, hasSpec)
      }, t1)

      const timer2 = window.setTimeout(() => {
        setGrid((prev) => [
          [firstPassGrid[0][0], firstPassGrid[0][1], prev[0][2]],
          [firstPassGrid[1][0], firstPassGrid[1][1], prev[1][2]],
          [firstPassGrid[2][0], firstPassGrid[2][1], prev[2][2]],
        ])
        setReelSpinning([false, false, true])
        setReelBouncing([false, true, false])
        const hasSpec =
          specialSet.has(firstPassGrid[0][1]) ||
          specialSet.has(firstPassGrid[1][1]) ||
          specialSet.has(firstPassGrid[2][1])
        triggerHaptic(spin.reel3_tease ? 'medium' : 'light')
        if (!mutedRef.current) playReelStopSound(1, hasSpec)

        if (!fast && spin.reel3_tease) {
          setReel3Teasing(true)
          if (!mutedRef.current) playReelTeaseRiser()
        }
      }, t2)

      if (!fast && spin.near_miss_respin && spin.pre_respin_grid) {
        // Near-Miss Sticky Respin choreography: lock near-miss on Reel 3 briefly, fire servo nudge, respin Reel 3!
        const timer3NearMiss = window.setTimeout(() => {
          setGrid(firstPassGrid)
          setReelSpinning([false, false, false])
          setReel3Teasing(false)
          setReelBouncing([false, false, true])
          setStickyRespinActive(true)
          triggerHaptic('medium')
          if (!mutedRef.current) {
            playReelStopSound(2, false)
            playStickyRespinServo()
          }
        }, t3)

        const timer4RespinStart = window.setTimeout(() => {
          setReelBouncing([false, false, false])
          setReelSpinning([false, false, true])
        }, t3 + 310)

        const timer5RespinDone = window.setTimeout(() => {
          const hasSpec =
            specialSet.has(spin.grid[0][2]) ||
            specialSet.has(spin.grid[1][2]) ||
            specialSet.has(spin.grid[2][2])
          if (!mutedRef.current) playReelStopSound(2, hasSpec)
          finalizeSpinReveal(spin, nextState, new_milestones.length, msText)
        }, t3 + 760)

        pendingTimersRef.current.push(
          timer1,
          timer2,
          timer3NearMiss,
          timer4RespinStart,
          timer5RespinDone,
        )
      } else {
        const timer3 = window.setTimeout(() => {
          const hasSpec =
            specialSet.has(spin.grid[0][2]) ||
            specialSet.has(spin.grid[1][2]) ||
            specialSet.has(spin.grid[2][2])
          if (!mutedRef.current) playReelStopSound(2, hasSpec)
          finalizeSpinReveal(spin, nextState, new_milestones.length, msText)
        }, t3)

        pendingTimersRef.current.push(timer1, timer2, timer3)
      }
    } catch (e) {
      spinInFlightRef.current = false
      setReelSpinning([false, false, false])
      setReel3Teasing(false)
      setStickyRespinActive(false)
      setAutoSpin(false)
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Spin failed.')
      void loadSlotsState(true)
    }
  }, [
    boot,
    clearPendingTimers,
    finalizeSpinReveal,
    loadSlotsState,
    onShowToast,
    selectedMulti,
    selectedProfile,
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
      completedRaidSummary ||
      doubleModalOpen ||
      Boolean(rareDropSpotlight)
    ) {
      return
    }
    if (!boot.state.bonus_mode.active && boot.state.spins <= 0) {
      setAutoSpin(false)
      return
    }
    const delay = turboMode ? 400 : winBanner ? 1100 : 620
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
    doubleModalOpen,
    handlePullSpin,
    isSpinningAny,
    rareDropSpotlight,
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
  const activeSkin = skinMap.get(state.equipped_skin) ?? catalog.skins[0]
  const activeReelTheme: SlotReelThemeKey =
    state.equipped_reel_theme || 'arcade_gloss'
  const activeSfx: SlotSfxKey = state.equipped_sfx || 'arcade_synth'
  const inFever = state.bonus_mode.active
  const activeProfileDef =
    catalog.profiles[selectedProfile] ?? catalog.profiles.arcade
  const paytableProfileDef =
    catalog.profiles[paytableProfile] ?? activeProfileDef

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
  const scatterCellSet = new Set<string>(
    activeScatterCells.map(([r, c]) => `${r}-${c}`),
  )
  const hasWinningOverlay =
    (activeWinningLines.length > 0 || activeScatterCells.length >= 3) &&
    !isSpinningAny

  const effectivePullMulti = inFever
    ? state.bonus_mode.locked_spin_multi
    : state.spins > 0 && selectedMulti > state.spins
      ? ([...catalog.multi_options].reverse().find((m) => m <= state.spins) ?? 1)
      : selectedMulti

  const lockedBetPerSpin = catalog.locked_bet_per_spin || LOCKED_BET_PER_SPIN
  const totalWagerCxp = inFever ? 0 : lockedBetPerSpin * effectivePullMulti
  const canAffordWager = inFever || state.cxp >= totalWagerCxp
  const hotBoostMul = hotHourSec > 0 ? 1.025 : 1.0
  const currentStakeValue = Math.round(
    lockedBetPerSpin * effectivePullMulti * state.juice_mult * hotBoostMul,
  )
  const dailyDropSpinsCount = state.daily_drop_spins ?? 10

  // Pity Surge percentage at active Multi-Spin gear (100% invariant per CXP wagered!)
  const pityPctForGear = Math.min(
    100,
    Math.floor(state.pity.points / Math.max(1, effectivePullMulti)),
  )
  const pityChestForGear = Math.round(
    activeProfileDef.pity_chest_mult *
      lockedBetPerSpin *
      effectivePullMulti *
      state.raid_mult,
  )
  const isPityHot = pityPctForGear >= 75 && pityPctForGear < 100
  const isPityPrimed = pityPctForGear >= 100

  const showDoubleBanner =
    doublePromptLeftMs > 0 &&
    Boolean(state.pending_double_up) &&
    !isSpinningAny &&
    !inFever

  const handleSelectVolatility = async (profKey: SlotProfileKey) => {
    if (isSpinningAny || inFever || profKey === selectedProfile) return
    triggerHaptic('select')
    setSelectedProfile(profKey)
    try {
      const res = await slotsApi.selectProfile(profKey)
      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
    } catch {
      // Keep local selection; spin endpoint also validates & persists profile
    }
  }

  const handleCycleMultiSpin = () => {
    if (inFever) return
    const allOpts = catalog.multi_options
    const usableOpts =
      state.spins > 0
        ? allOpts.filter(
            (m) =>
              m === 1 || (m <= state.spins && state.cxp >= m * lockedBetPerSpin),
          )
        : allOpts
    const pool = usableOpts.length > 0 ? usableOpts : [1]
    const curIdx = pool.indexOf(effectivePullMulti)
    const nextMulti = pool[(curIdx + 1) % pool.length] ?? 1
    triggerHaptic('select')
    setSelectedMulti(nextMulti)
  }

  const handleSpinBtnPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    clearHoldAutoTimer()
    holdAutoTriggeredRef.current = false
    if (
      !autoSpinRef.current &&
      !inFever &&
      (state.spins <= 0 || !canAffordWager)
    ) {
      return
    }
    holdAutoTimerRef.current = window.setTimeout(() => {
      holdAutoTimerRef.current = null
      holdAutoTriggeredRef.current = true
      const nextAuto = !autoSpinRef.current
      setAutoSpin(nextAuto)
      triggerHaptic(nextAuto ? 'heavy' : 'medium')
      onShowToast(nextAuto ? 'Auto-Spin ON' : 'Auto-Spin OFF')
      if (nextAuto && !spinInFlightRef.current) {
        void handlePullSpin()
      }
    }, HOLD_FOR_AUTO_MS)
  }

  const handleSpinBtnPointerEnd = () => {
    clearHoldAutoTimer()
  }

  const handleSpinBtnClick = () => {
    if (holdAutoTriggeredRef.current) {
      holdAutoTriggeredRef.current = false
      return
    }
    if (autoSpin) {
      setAutoSpin(false)
      triggerHaptic('medium')
      if (isSpinningAny) {
        void handlePullSpin()
      }
      return
    }
    void handlePullSpin()
  }

  const handleToggleMute = () => {
    const next = !muted
    setMuted(next)
    try {
      window.localStorage.setItem('symm_slots_muted', next ? '1' : '0')
    } catch {
      // Ignore
    }
  }

  const handleOpenDoubleModal = () => {
    if (!state.pending_double_up) return
    triggerHaptic('medium')
    setDoublePromptLeftMs(0)
    setLastFlipFeedback(null)
    setDoubleModalOpen(true)
  }

  const handleDoubleAction = async (
    action: 'flip' | 'collect',
    choice: 'gold' | 'cyan' = 'gold',
  ) => {
    if (busyDoubleFlip) return
    try {
      setBusyDoubleFlip(true)
      if (action === 'flip') {
        setFlipAnimatingSide(choice)
        triggerHaptic('medium')
      }
      const res = await slotsApi.doubleUp(action, choice)
      if (action === 'flip') {
        await new Promise((r) => window.setTimeout(r, 380))
      }
      setFlipAnimatingSide(null)
      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
      onLiveCxpChange(res.state.cxp)

      if (action === 'collect') {
        triggerHaptic('light')
        setDoubleModalOpen(false)
        setLastFlipFeedback(null)
        onShowToast(
          `Banked +${res.payout_cxp.toLocaleString()} CXP safely!`,
        )
        return
      }

      const won = Boolean(res.won)
      if (!muted) playPrismFlipSound(won)
      triggerHaptic(won ? 'heavy' : 'error')

      if (won) {
        spawnCoinExplosion(res.flips_done >= 2 ? 'jackpot' : 'mega')
        setLastFlipFeedback({
          won: true,
          outcomeSide: res.outcome_side || choice,
          payoutCxp: res.payout_cxp,
          flipsDone: res.flips_done,
          flipsLeft: res.flips_left,
        })
        setWinBanner({
          tier: res.flips_done >= 2 ? 'jackpot' : 'mega',
          headline: `DOUBLED (${res.flips_done}/3)! +${res.payout_cxp.toLocaleString()} CXP!`,
          subline:
            res.flips_left > 0
              ? `${res.flips_left} prism flips left or bank now!`
              : 'MAX 3/3 (8×) PRISM FLIP BANKED!',
        })
        if (res.flips_left <= 0) {
          onShowToast(
            `8× MAX DOUBLE-UP! Banked +${res.payout_cxp.toLocaleString()} CXP!`,
          )
        }
      } else {
        setLastFlipFeedback({
          won: false,
          outcomeSide: res.outcome_side || (choice === 'gold' ? 'cyan' : 'gold'),
          payoutCxp: 0,
          flipsDone: res.flips_done,
          flipsLeft: 0,
        })
        setWinBanner({
          tier: 'miss',
          headline: 'DUSTED ON PRISM FLIP!',
          subline: '50/50 coin landed the other way — spin to charge back!',
        })
      }
    } catch (e) {
      setFlipAnimatingSide(null)
      setDoubleModalOpen(false)
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Double-up expired.')
      void loadSlotsState(true)
    } finally {
      setBusyDoubleFlip(false)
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
          hotHourIgnited: Boolean(res.hot_hour_ignited),
          safes: merged,
        })
        spawnCoinExplosion('raid')
      }

      setBoot((prev) => (prev ? { ...prev, state: res.state } : prev))
      setHotHourSec(res.state.community?.hot_hour_remaining_sec ?? 0)
      onLiveCxpChange(res.state.cxp)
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
      setDailyResetSec(
        res.state.daily_drop_reset_sec && res.state.daily_drop_reset_sec > 0
          ? res.state.daily_drop_reset_sec
          : computeSecondsUntilUtcMidnight(),
      )
      onShowToast(`Claimed +${res.spins_added} FREE Spins!`)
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

  const handleEquipReelTheme = async (themeKey: string) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      const res = await slotsApi.reelTheme(themeKey)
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
        onShowToast('Unlocked & equipped new Reel Art Theme!')
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(
        e instanceof Error ? e.message : 'Could not equip reel theme.',
      )
    } finally {
      setBusyShop(false)
    }
  }

  const handleEquipSfx = async (sfxKey: SlotSfxKey) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      const res = await slotsApi.sfx(sfxKey)
      setActiveSlotSfxPack(sfxKey)
      triggerHaptic(res.purchased ? 'heavy' : 'select')
      if (!muted) playSfxPackPreview(sfxKey)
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
        onShowToast('Unlocked & equipped new Sound Effects Pack!')
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(
        e instanceof Error ? e.message : 'Could not equip sound pack.',
      )
    } finally {
      setBusyShop(false)
    }
  }

  const unlockedReelThemes = state.unlocked_reel_themes || ['arcade_gloss']
  const unlockedSfxPacks = state.unlocked_sfx || ['arcade_synth']
  const reelThemesList = catalog.reel_themes || []
  const sfxPacksList = catalog.sfx_packs || []

  return (
    <div className="bento-stage bento-fill bento-compact-h">
      {/* ================= PAGE 0: SYMM SLOTS LANDING HUB ================= */}
      {activePage === 'hub' && (
        <div className="slots-hub-shell cyber-view-enter">
          <button
            type="button"
            className="menu-action-card cyber-bracket-card slots-hub-play-card"
            style={{ '--menu-card-accent': '#f472b6' } as React.CSSProperties}
            onClick={() => {
              triggerHaptic('medium')
              onNavigateSubTab('play')
            }}
          >
            <span className="menu-card-icon-orb" aria-hidden="true">
              <CyberIcon
                name="nav-slots"
                size={32}
                color="var(--menu-card-accent)"
                secondaryColor="var(--menu-card-accent)"
              />
            </span>
            <span className="menu-card-title">Play</span>
            <span className="menu-card-arrow" aria-hidden="true">
              →
            </span>
          </button>

          <div
            className="slots-hub-grid"
            role="navigation"
            aria-label="Slots Menu"
          >
            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#38bdf8' } as React.CSSProperties}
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
                onNavigateSubTab('customize')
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
              <span className="menu-card-title">Customize</span>
            </button>

            <button
              type="button"
              className="menu-action-card cyber-bracket-card slots-hub-sub-card"
              style={{ '--menu-card-accent': '#34d399' } as React.CSSProperties}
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
                onNavigateSubTab('howto')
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

      {/* ================= PAGE 1: SYMM SLOTS ARCADE CABINET ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-play"
        className="bento-tabpanel"
        hidden={activePage !== 'play'}
      >
        {activePage === 'play' && (
          <div className="slots-machine-bento">
            {/* TOP SOCIAL FOMO + PITY / FEVER OVERDRIVE DUAL-STATUS CARD */}
            <section
              className={`panel-card cyber-bracket-card slots-hype-card slots-top-hype-bar ${
                inFever
                  ? 'is-fever-bar'
                  : isPityPrimed
                    ? 'is-pity-primed-bar'
                    : isPityHot
                      ? 'is-pity-hot-bar'
                      : ''
              }`}
            >
              {/* Row 1: Live Progressive Community Pot & 15-Minute Hot Hour */}
              <div className="slots-fomo-strip">
                <div className="slots-prog-pot-pill" title={
                  state.community.last_winner_name
                    ? `Last cracked by ${state.community.last_winner_name} (+${state.community.last_won_cxp.toLocaleString()} CXP)`
                    : '1.5% of every spin across symm.city feeds this live 777 jackpot!'
                }>
                  <CyberIcon name="trophy" size={13} />
                  <span className="prog-pot-label">COMMUNITY POT</span>
                  <strong className="prog-pot-amount">
                    {state.community.pot_cxp.toLocaleString()} CXP
                  </strong>
                </div>

                {hotHourSec > 0 ? (
                  <span
                    className="slots-hothour-pill is-live"
                    title={
                      state.community.hot_hour_triggered_by
                        ? `Ignited by ${state.community.hot_hour_triggered_by}! +2.5% payouts & bonus spin sparks!`
                        : '15-minute community-wide Hot Hour active!'
                    }
                  >
                    <CyberIcon name="flame" size={12} />
                    <span>
                      HOT HOUR +{state.community.hot_hour_boost_pct}% &bull;{' '}
                      {formatCountdown(hotHourSec)}
                    </span>
                  </span>
                ) : state.community.last_winner_name ? (
                  <span className="slots-hothour-pill is-idle">
                    Last: {state.community.last_winner_name} (+
                    {state.community.last_won_cxp.toLocaleString()})
                  </span>
                ) : (
                  <span className="slots-hothour-pill is-idle">
                    +{state.community.skim_pct}% Live 777 Pot
                  </span>
                )}
              </div>

              {/* Row 2: Either Active FEVER OVERDRIVE Ladder OR Dry-Streak Pity Surge Bar */}
              {inFever ? (
                <div className="slots-fever-status-wrap">
                  <div className="row-between">
                    <div className="hype-name-line">
                      <CyberIcon name="bolt" size={16} />
                      <strong className="fever-title-txt">
                        FEVER OVERDRIVE
                      </strong>
                      <span className="fever-spins-pill">
                        {state.bonus_mode.spins_left} FREE{' '}
                        {state.bonus_mode.spins_left === 1 ? 'SPIN' : 'SPINS'}
                      </span>
                    </div>
                    <div className="fever-mult-ladder" aria-label="Fever win multiplier ladder">
                      {catalog.fever_mult_ladder.map((stepMul) => (
                        <span
                          key={stepMul}
                          className={`fever-ladder-rung ${
                            state.bonus_mode.current_mult === stepMul
                              ? 'is-active'
                              : state.bonus_mode.current_mult > stepMul
                                ? 'is-passed'
                                : ''
                          }`}
                        >
                          {stepMul}×
                        </span>
                      ))}
                    </div>
                  </div>
                  <label
                    htmlFor="slots-fever-progress"
                    className="visually-hidden"
                  >
                    Fever Overdrive multiplier charge
                  </label>
                  <progress
                    id="slots-fever-progress"
                    className="slots-native-progress fever-progress"
                    value={state.bonus_mode.current_mult}
                    max={10}
                  />
                </div>
              ) : (
                <>
                  <div className="row-between">
                    <div className="slots-hype-title">
                      <span className="hype-chest-badge" aria-hidden="true">
                        <CyberIcon
                          name={isPityPrimed ? 'bolt' : 'flame'}
                          size={17}
                        />
                      </span>
                      <div>
                        <div className="hype-name-line">
                          <strong>Dry-Streak Pity Surge</strong>
                          <span
                            className={`hype-stage-pill ${
                              isPityPrimed
                                ? 'is-primed'
                                : isPityHot
                                  ? 'is-hot'
                                  : ''
                            }`}
                          >
                            {isPityPrimed
                              ? 'GUARANTEED NEXT!'
                              : isPityHot
                                ? 'ALMOST THERE'
                                : `+${activeProfileDef.whiff_pity_gain}% / whiff`}
                          </span>
                        </div>
                        <div className="hype-reward-sub">
                          100% forces <strong>Raid / Fever / Wild Stack</strong>{' '}
                          + <strong>+{pityChestForGear.toLocaleString()} CXP</strong>
                        </div>
                      </div>
                    </div>
                    <div
                      className={`hype-pts-readout ${
                        isPityPrimed ? 'is-primed' : isPityHot ? 'is-hot' : ''
                      }`}
                    >
                      {pityPctForGear}%
                    </div>
                  </div>

                  <label
                    htmlFor="slots-pity-progress"
                    className="visually-hidden"
                  >
                    Dry-Streak Pity Surge progress
                  </label>
                  <progress
                    id="slots-pity-progress"
                    className={`slots-native-progress ${
                      isPityPrimed
                        ? 'pity-primed'
                        : isPityHot
                          ? 'pity-hot'
                          : 'hype-progress'
                    }`}
                    value={pityPctForGear}
                    max={100}
                  />
                </>
              )}
            </section>

            {/* 3D ARCADE SLOT REELS CABINET */}
            <section
              ref={cabinetRef}
              className={`panel-card slots-cabinet-shell slots-bento-cabinet ${
                inFever ? 'cabinet-fever-overdrive' : ''
              } ${
                winBanner?.tier === 'jackpot'
                  ? 'cabinet-jackpot-flash'
                  : reel3Teasing || stickyRespinActive
                    ? 'cabinet-tease-glow'
                    : ''
              } ${cabinetShakeTier ? `cabinet-shake-${cabinetShakeTier}` : ''}`}
              style={
                {
                  '--slot-frame': inFever
                    ? 'linear-gradient(155deg, #00ffcc 0%, #c084fc 50%, #ff00a0 100%)'
                    : activeSkin.frame_grad,
                  '--slot-accent': inFever
                    ? '#00ffcc'
                    : activeSkin.accent_color,
                  '--slot-glow': inFever
                    ? 'rgba(0, 255, 204, 0.58)'
                    : activeSkin.glow_color,
                  '--slot-reel-bg': inFever ? '#100726' : activeSkin.reel_tint,
                } as React.CSSProperties
              }
            >
              <canvas
                ref={canvasRef}
                className="slots-particle-canvas"
                aria-hidden="true"
              />

              {/* Marquee Top Bar: Paytable | +XX FREE SPINS! (or Cooldown Timer) | Mute */}
              <div className="slots-marquee-bar">
                <button
                  type="button"
                  className="slots-hud-pill-btn btn-with-icon"
                  onClick={() => {
                    triggerHaptic('light')
                    setPaytableProfile(selectedProfile)
                    setShowPaytable(true)
                  }}
                >
                  <CyberIcon name="book" size={13} />
                  <span>Paytable</span>
                </button>

                {state.daily_drop_available ? (
                  <button
                    type="button"
                    className="slots-top-freespins-btn is-available piggy-collect-pulse"
                    disabled={busyShop}
                    onClick={() => void handleClaimDailyDrop()}
                  >
                    +{dailyDropSpinsCount} FREE SPINS!
                  </button>
                ) : (
                  <button
                    type="button"
                    className="slots-top-freespins-btn is-cooldown"
                    disabled
                    aria-label={`Next daily free spins available in ${formatDailyCountdown(
                      dailyResetSec,
                    )}`}
                    title="Daily free spins reset at 00:00 UTC"
                  >
                    <CyberIcon name="clock" size={12} />
                    <span>{formatDailyCountdown(dailyResetSec)}</span>
                  </button>
                )}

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

              {/* 3 IDENTICAL-EV VOLATILITY CABINET TIER SWITCHER */}
              <div
                className="slots-volatility-bar"
                role="group"
                aria-label="Cabinet volatility tier"
              >
                {PROFILE_ORDER.map((pk) => {
                  const pdef = catalog.profiles[pk]
                  if (!pdef) return null
                  const isSel = selectedProfile === pk
                  return (
                    <button
                      key={pk}
                      type="button"
                      disabled={isSpinningAny || inFever}
                      aria-pressed={isSel}
                      className={`slots-vol-pill vol-${pk} ${
                        isSel ? 'is-selected' : ''
                      }`}
                      style={
                        {
                          '--vol-accent': pdef.accent,
                        } as React.CSSProperties
                      }
                      onClick={() => void handleSelectVolatility(pk)}
                    >
                      <span className="vol-pill-top">
                        <span>{pdef.name}</span>
                      </span>
                      <span className="vol-pill-sub">{pdef.ceiling_label}</span>
                    </button>
                  )
                })}
              </div>

              {/* 3x3 CYLINDRICAL REEL WINDOW + 5-PAYLINE LASER SVG OVERLAY */}
              <div className="slots-bezel-frame">
                <div className="slots-reels-viewport">
                  {[0, 1, 2].map((colIdx) => {
                    const spinning = reelSpinning[colIdx]
                    const bouncing = reelBouncing[colIdx]
                    const teasing = colIdx === 2 && reel3Teasing
                    const isStickyLocked = stickyRespinActive && colIdx < 2
                    const isStackedWild =
                      !spinning && activeStackedWildCol === colIdx
                    return (
                      <div
                        key={colIdx}
                        className={`slot-reel-drum ${
                          spinning ? 'is-spinning' : ''
                        } ${bouncing ? 'is-bouncing' : ''} ${
                          teasing ? 'is-teasing-reel' : ''
                        } ${isStickyLocked ? 'is-sticky-locked' : ''} ${
                          isStackedWild ? 'is-stacked-wild-col' : ''
                        }`}
                      >
                        {spinning ? (
                          <div
                            className={`slot-spinning-strip strip-col-${colIdx} ${
                              teasing ? 'is-slow-roll' : ''
                            }`}
                            aria-hidden="true"
                          >
                            {[...ALL_SYMBOLS_RING, ...ALL_SYMBOLS_RING].map(
                              (symKey, sIdx) => (
                                <div
                                  key={`${colIdx}-${sIdx}`}
                                  className="slot-symbol-cell spinning-blur-cell"
                                >
                                  <SlotSymbolIcon
                                    symbol={symKey}
                                    theme={activeReelTheme}
                                  />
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
                                (winningCellSet.has(cellKey) ||
                                  scatterCellSet.has(cellKey))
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
                                    theme={activeReelTheme}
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

                  {hasWinningOverlay && activeWinningLines.length > 0 && (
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

              {/* Dynamic Payout / Tease / 3.6s Flashing DOUBLE OR DUST Readout Display (strict fixed height) */}
              <div
                className={`slots-readout-banner ${
                  showDoubleBanner
                    ? 'is-double-prompt'
                    : winBanner
                      ? `tier-${winBanner.tier}`
                      : ''
                }`}
                role="status"
                aria-live="polite"
              >
                {stickyRespinActive ? (
                  <div className="readout-tease-text icon-inline-row">
                    <CyberIcon name="bolt" size={16} />
                    <span>NEAR-MISS STICKY RESPIN ON REEL 3!!</span>
                    <CyberIcon name="bolt" size={16} />
                  </div>
                ) : reel3Teasing ? (
                  <div className="readout-tease-text icon-inline-row">
                    <CyberIcon name="bolt" size={16} />
                    <span>SLOW-ROLL TEASE... COME ON REEL 3!!</span>
                    <CyberIcon name="bolt" size={16} />
                  </div>
                ) : showDoubleBanner && state.pending_double_up ? (
                  <div className="slots-double-inline-bar">
                    <div className="double-inline-copy">
                      <strong>
                        +{state.pending_double_up.amount.toLocaleString()} CXP
                        WON!
                      </strong>
                      <span>
                        Flip for +
                        {state.pending_double_up.next_win_amount.toLocaleString()}{' '}
                        CXP?
                      </span>
                    </div>
                    <button
                      type="button"
                      className="slots-double-flash-btn"
                      onClick={handleOpenDoubleModal}
                    >
                      <CyberIcon name="cxp-coin" size={14} />
                      <span>DOUBLE OR DUST?</span>
                    </button>
                    <div
                      className="slots-double-fuse"
                      style={{
                        transform: `scaleX(${Math.max(
                          0,
                          doublePromptLeftMs / DOUBLE_PROMPT_DURATION_MS,
                        )})`,
                      }}
                      aria-hidden="true"
                    />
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
                    {inFever
                      ? `FEVER OVERDRIVE ${state.bonus_mode.current_mult}× (${effectivePullMulti}× stake) — tap to slam!`
                      : `Spinning ${activeProfileDef.name} ${effectivePullMulti}× (${currentStakeValue.toLocaleString()} CXP stake) — tap to slam!`}
                  </div>
                ) : (
                  <div className="readout-idle-text">
                    {activeProfileDef.name}: {activeProfileDef.hit_rate_label}{' '}
                    &bull; {activeProfileDef.ceiling_label}
                  </div>
                )}
              </div>

              {/* SPIN COUNTER BAR BELOW THE PAYOUT DISPLAY BOX */}
              <div className="slots-cabinet-spin-bar">
                <div className="row-between">
                  <div className="slots-spin-count-line">
                    <span className="spin-bolt-icon" aria-hidden="true">
                      <CyberIcon name="bolt" size={15} />
                    </span>
                    <span className="spin-count-numbers">
                      <strong>{state.spins.toLocaleString()}</strong> /{' '}
                      {state.bank_capacity} Spins
                    </span>
                  </div>
                  {inFever ? (
                    <span className="spin-status-tag fever-free">
                      FEVER SPINS FREE!
                    </span>
                  ) : isSpinBankOvercharged ? (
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
                <div className="slots-energy-track" aria-hidden="true">
                  <div
                    className={`slots-energy-fill ${
                      isSpinBankOvercharged ? 'is-overcharged' : ''
                    }`}
                    style={{ width: `${spinFillPct}%` }}
                  />
                </div>
              </div>

              {/* SQUARE TURBO | TALLER BET & SPIN / FEVER SPIN (HOLD FOR AUTO) | SQUARE MULTI-SPIN CYCLER */}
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
                  <CyberIcon name="bolt" size={18} />
                  <span>Turbo</span>
                </button>

                {inFever || state.spins > 0 || isSpinningAny ? (
                  <button
                    type="button"
                    disabled={!isSpinningAny && !canAffordWager && !autoSpin}
                    className={`slots-spin-btn ${
                      isSpinningAny ? 'is-slam-mode' : ''
                    } ${inFever && !isSpinningAny ? 'is-fever-btn' : ''} ${
                      !isSpinningAny && !canAffordWager ? 'is-empty-spins' : ''
                    } ${autoSpin ? 'is-auto-active' : ''}`}
                    onPointerDown={handleSpinBtnPointerDown}
                    onPointerUp={handleSpinBtnPointerEnd}
                    onPointerCancel={handleSpinBtnPointerEnd}
                    onPointerLeave={handleSpinBtnPointerEnd}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={handleSpinBtnClick}
                  >
                    <span className="slots-spin-gloss" aria-hidden="true" />
                    <span className="slots-spin-main-label">
                      {isSpinningAny
                        ? 'SLAM STOP'
                        : inFever
                          ? `FEVER SPIN ${state.bonus_mode.current_mult}×`
                          : !canAffordWager
                            ? `NEED ${totalWagerCxp.toLocaleString()}`
                            : effectivePullMulti > 1
                              ? `BET & SPIN ${effectivePullMulti}×`
                              : 'BET & SPIN'}
                    </span>
                    <span className="slots-spin-sub-label">
                      {isSpinningAny
                        ? 'Tap to reveal'
                        : inFever
                          ? `FREE • ${state.bonus_mode.spins_left} Overdrive left`
                          : !canAffordWager
                            ? `${totalWagerCxp.toLocaleString()} CXP required`
                            : `-${totalWagerCxp.toLocaleString()} CXP & ${effectivePullMulti} ${
                                effectivePullMulti === 1 ? 'Spin' : 'Spins'
                              }`}
                    </span>
                    <span className="slots-spin-hold-label">
                      {autoSpin ? 'AUTO ON • STOP' : 'HOLD FOR AUTO'}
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
                    <span className="slots-spin-main-label">
                      +{dailyDropSpinsCount} FREE SPINS!
                    </span>
                    <span className="slots-spin-sub-label">
                      Tap to claim daily spins
                    </span>
                    <span className="slots-spin-hold-label">HOLD FOR AUTO</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="slots-spin-btn is-empty-spins"
                    disabled
                  >
                    <span className="slots-spin-gloss" aria-hidden="true" />
                    <span className="slots-spin-main-label">RECHARGING</span>
                    <span className="slots-spin-sub-label">
                      +{state.regen_batch} Spins in{' '}
                      {formatCountdown(liveCountdownSec)}
                    </span>
                    <span className="slots-spin-hold-label">HOLD FOR AUTO</span>
                  </button>
                )}

                <button
                  type="button"
                  className={`slots-aux-toggle slots-multi-cycle-btn ${
                    effectivePullMulti > 1 ? 'is-multi-on' : ''
                  }`}
                  disabled={isSpinningAny || inFever}
                  aria-label={`Multi-Spin ${effectivePullMulti}x. Tap to cycle multiplier.`}
                  onClick={handleCycleMultiSpin}
                >
                  <span className="slots-multi-cycle-val">
                    {effectivePullMulti}×
                  </span>
                  <span>{inFever ? 'Locked' : 'Multi'}</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: 5 UPGRADE TRACKS ================= */}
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
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="bolt" size={20} />
                  <span>Upgrade</span>
                </h2>
              </div>
            </div>

            <div className="bento-scroll-body slots-subpage-scroll">
              <div className="clicker-upgrades-list">
                {(
                  ['regen', 'bank', 'juice', 'luck', 'raid', 'radar'] as const
                ).map((trackKey) => {
                  const track = catalog.upgrades[trackKey]
                  if (!track) return null
                  const lvlMap: Record<SlotUpgradeTrackKey, number> = {
                    regen: state.regen_level,
                    bank: state.bank_level,
                    juice: state.juice_level,
                    luck: state.luck_level,
                    raid: state.raid_level,
                    radar: state.radar_level ?? 0,
                  }
                    const curLvl = lvlMap[trackKey]
                    const curTier = track.tiers[curLvl]
                    const nextTier = track.tiers[curLvl + 1]
                    const isMaxed = !nextTier
                    const canAfford = nextTier
                      ? state.cxp >= nextTier.cost
                      : false

                    return (
                      <article key={trackKey} className="upgrade-track-card">
                        <div className="row-between">
                          <div className="upgrade-track-title">
                            <span className="upgrade-icon" aria-hidden="true">
                              {trackKey === 'juice' ? (
                                <CyberIcon name="reel-juice" size={22} />
                              ) : trackKey === 'radar' ? (
                                <CyberIcon name="chase-radar" size={22} />
                              ) : (
                                <CyberTokenIcon token={track.icon} size={22} />
                              )}
                            </span>
                            <div>
                              <h3 className="sub-heading">{track.name}</h3>
                              <div className="tiny-hint">
                                Lv.{curLvl}/{track.tiers.length - 1} &bull;{' '}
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
                  },
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 3: CUSTOMIZE (CABINETS, REEL THEMES, SOUND EFFECTS) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-customize"
        className="bento-tabpanel"
        hidden={activePage !== 'customize'}
      >
        {activePage === 'customize' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="palette" size={20} />
                  <span>Customize</span>
                </h2>
                <span className="pill-badge">
                  {customizeCategory === 'cabinets'
                    ? `${state.unlocked_skins.length}/${catalog.skins.length} Cabinets`
                    : customizeCategory === 'reels'
                      ? `${unlockedReelThemes.length}/${reelThemesList.length} Reels`
                      : `${unlockedSfxPacks.length}/${sfxPacksList.length} Sounds`}
                </span>
              </div>
              <div
                className="slots-customize-tabs"
                role="tablist"
                aria-label="Customize categories"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={customizeCategory === 'cabinets'}
                  className={`slots-customize-tab ${
                    customizeCategory === 'cabinets' ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setCustomizeCategory('cabinets')
                  }}
                >
                  <CyberIcon name="slot-cabinet" size={19} />
                  <span>Cabinets ({catalog.skins.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={customizeCategory === 'reels'}
                  className={`slots-customize-tab ${
                    customizeCategory === 'reels' ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setCustomizeCategory('reels')
                  }}
                >
                  <CyberIcon name="slot-reels" size={19} />
                  <span>Reels ({reelThemesList.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={customizeCategory === 'sounds'}
                  className={`slots-customize-tab ${
                    customizeCategory === 'sounds' ? 'is-active' : ''
                  }`}
                  onClick={() => {
                    triggerHaptic('select')
                    setCustomizeCategory('sounds')
                  }}
                >
                  <CyberIcon name="speaker" size={19} />
                  <span>Sounds ({sfxPacksList.length})</span>
                </button>
              </div>
            </div>

            <div className="bento-scroll-body slots-subpage-scroll">
              {customizeCategory === 'cabinets' && (
                <div className="cosmetic-grid">
                  {catalog.skins.map((sk) => {
                    const owned = state.unlocked_skins.includes(sk.key)
                    const equipped = state.equipped_skin === sk.key
                    const isDropOnly = Boolean(sk.reel_drop_only)
                    const canAfford = !isDropOnly && state.cxp >= sk.cost
                    return (
                      <article
                        key={sk.key}
                        className={`cosmetic-item-card ${
                          equipped ? 'is-equipped' : ''
                        } ${isDropOnly ? 'is-reel-drop-skin' : ''}`}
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
                            <div className="icon-inline-row">
                              <strong>{sk.name}</strong>
                              {isDropOnly && (
                                <span className="reel-drop-exclusive-pill">
                                  REEL DROP
                                </span>
                              )}
                            </div>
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
                            busyShop ||
                            equipped ||
                            (!owned && (isDropOnly || !canAfford))
                          }
                          onClick={() => void handleEquipSkin(sk.key)}
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip'
                              : isDropOnly
                                ? 'Win on Reels Only'
                                : canAfford
                                  ? `Unlock (${sk.cost.toLocaleString()} CXP)`
                                  : `Need ${sk.cost.toLocaleString()} CXP`}
                        </button>
                      </article>
                    )
                  })}
                </div>
              )}

              {customizeCategory === 'reels' && (
                <div className="cosmetic-grid">
                  {reelThemesList.map((rt) => {
                    const owned = unlockedReelThemes.includes(rt.key)
                    const equipped = activeReelTheme === rt.key
                    const canAfford = state.cxp >= rt.cost
                    return (
                      <article
                        key={rt.key}
                        className={`cosmetic-item-card slots-reel-theme-card ${
                          equipped ? 'is-equipped' : ''
                        }`}
                      >
                        <div
                          className="slots-reel-theme-preview"
                          style={{ background: rt.preview_bg }}
                          aria-hidden="true"
                        >
                          {(
                            ['seven', 'diamond', 'cherry', 'vault'] as const
                          ).map((symKey) => (
                            <span
                              key={symKey}
                              className="slots-reel-theme-preview-cell"
                            >
                              <SlotSymbolIcon symbol={symKey} theme={rt.key} />
                            </span>
                          ))}
                        </div>
                        <div className="cosmetic-meta">
                          <strong>{rt.name}</strong>
                          <span className="tiny-hint">{rt.tagline}</span>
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
                          onClick={() => void handleEquipReelTheme(rt.key)}
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip'
                              : canAfford
                                ? `Unlock (${rt.cost.toLocaleString()} CXP)`
                                : `Need ${rt.cost.toLocaleString()} CXP`}
                        </button>
                      </article>
                    )
                  })}
                </div>
              )}

              {customizeCategory === 'sounds' && (
                <div className="cosmetic-grid">
                  {sfxPacksList.map((sp) => {
                    const owned = unlockedSfxPacks.includes(sp.key)
                    const equipped = activeSfx === sp.key
                    const canAfford = state.cxp >= sp.cost
                    return (
                      <article
                        key={sp.key}
                        className={`cosmetic-item-card slots-sfx-card ${
                          equipped ? 'is-equipped' : ''
                        }`}
                      >
                        <div className="cosmetic-preview-row">
                          <span
                            className="slots-sfx-badge-orb"
                            style={{ borderColor: sp.accent_color }}
                            aria-hidden="true"
                          >
                            <CyberIcon name="speaker" size={20} />
                          </span>
                          <div className="cosmetic-meta">
                            <strong>{sp.name}</strong>
                            <span className="tiny-hint">{sp.tagline}</span>
                          </div>
                        </div>
                        <div className="slots-sfx-actions">
                          <button
                            type="button"
                            className="btn-secondary btn-compact slots-sfx-preview-btn"
                            onClick={() => {
                              triggerHaptic('select')
                              playSfxPackPreview(sp.key)
                            }}
                          >
                            <CyberIcon name="speaker" size={14} />
                            <span>Preview</span>
                          </button>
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
                            onClick={() => void handleEquipSfx(sp.key)}
                          >
                            {equipped
                              ? 'Equipped'
                              : owned
                                ? 'Equip'
                                : canAfford
                                  ? `Unlock (${sp.cost.toLocaleString()} CXP)`
                                  : `Need ${sp.cost.toLocaleString()} CXP`}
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
      </div>

      {/* ================= PAGE 4: SYMM SLOTS LEADERBOARD (CENTERED BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-leaderboard"
        className="bento-tabpanel"
        hidden={activePage !== 'leaderboard'}
      >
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
                    {boot.leaderboard.length} Rollers
                  </span>
                </div>
              </div>
              {boot.leaderboard.length === 0 ? (
                <p className="empty-hint">
                  No spins recorded yet — pull the lever to take #1!
                </p>
              ) : (
                <div className="leaderboard-list bento-scroll-body slots-subpage-scroll">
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

      {/* ================= PAGE 5: HOW TO PLAY ================= */}
      <div
        role="tabpanel"
        aria-labelledby="slots-tab-howto"
        className="bento-tabpanel"
        hidden={activePage !== 'howto'}
      >
        {activePage === 'howto' && (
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
                  <h3>Basic Rules</h3>
                  <p>
                    A slot machine displays a 3×3 grid made up of three vertical
                    columns (called reels) filled with symbols. When you press{' '}
                    <strong>SPIN</strong>, you wager{' '}
                    <strong>{lockedBetPerSpin.toLocaleString()} CXP</strong> and
                    spend <strong>1 Spin</strong> from your Spin Bank. The three
                    reels rotate and stop on random symbols. If matching symbols
                    line up along a valid payline, or if enough special symbols
                    appear, you win CXP or enter a bonus round. If no winning
                    pattern lands, the wagered CXP is lost.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Paylines</h3>
                  <p>
                    There are 5 paylines across the 3×3 grid: the top row, the
                    middle row, the bottom row, the top-left to bottom-right
                    diagonal, and the bottom-left to top-right diagonal.
                    Matching 3 identical symbols along any payline awards a
                    payout. Depending on the selected cabinet, some higher-value
                    symbols also pay a smaller amount when 2 matching symbols
                    land on the left and center reels of a payline.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Spin Bank &amp; Daily Free Spins</h3>
                  <p>
                    Paid spins require both CXP and available Spins in your Spin
                    Bank. Spins regenerate automatically on a timer up to your
                    current bank capacity. Once per UTC day, you can also claim
                    a free batch of spins directly from the machine.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Multi-Spin</h3>
                  <p>
                    The <strong>Multi</strong> control scales a single pull to
                    1×, 2×, 3×, 5×, or 10×. Both the CXP wager and the number of
                    Spins spent multiply by the selected value, and all line
                    wins and bonus payouts from that pull scale by the same
                    factor.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Auto-Spin &amp; Turbo Mode</h3>
                  <p>
                    Holding down the <strong>SPIN</strong> button toggles
                    Auto-Spin, which spins continuously until you turn it off,
                    run out of Spins or CXP, or trigger a manual bonus round.{' '}
                    <strong>Turbo</strong> shortens the reel spin animation so
                    outcomes resolve faster.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Volatility Cabinets</h3>
                  <p>
                    You can switch between three payout profiles before
                    spinning: <strong>Steady</strong> (frequent, smaller
                    payouts), <strong>Arcade</strong> (moderate frequency and
                    payout sizes), and <strong>Pure Symmetry</strong> (longer
                    streaks without wins, paired with much larger top payouts).
                    All three profiles share the same long-term expected return
                    at equal upgrade levels.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Prism Wild &amp; Stacked Wild Reel</h3>
                  <p>
                    The <strong>Prism Wild</strong> symbol acts as a substitute
                    for standard symbols (Neon Cherries, Symm Bullion, Symmetry
                    Clover, Golden Chime, and Triple-7) to complete 3-of-a-kind
                    paylines. It does not substitute for Fever Capsules or Piggy
                    Vaults. Occasionally, an entire vertical reel will fill with
                    Prism Wilds at once (a Stacked Wild Reel).
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Fever Capsules &amp; Fever Overdrive</h3>
                  <p>
                    <strong>Fever Capsules</strong> are scatter symbols, meaning
                    they do not need to fall on a payline. Landing 3 or more
                    Fever Capsules anywhere on the 3×3 grid starts a{' '}
                    <strong>Fever Overdrive</strong> round of 8 to 12 free
                    spins. Fever spins do not cost CXP or Spins, and consecutive
                    winning spins step a win multiplier through 2×, 3×, 5×, and
                    10×.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Piggy Vault Raid</h3>
                  <p>
                    Landing 3 <strong>Piggy Vault</strong> symbols on a payline
                    triggers a Vault Raid mini-game with 4 sealed safes. You
                    choose 3 of the 4 safes to open and receive the CXP inside
                    each. Safes are divided into Standard, Gold, and Mega tiers.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Hot Hour</h3>
                  <p>
                    Whenever any player opens a Mega Safe during a Piggy Vault
                    Raid, a 15-minute <strong>Hot Hour</strong> begins for all
                    players. While Hot Hour is active, slot payouts receive a
                    2.5% boost and paid spins have a 6% chance to grant 1 bonus
                    Spin.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Pity Surge Bar</h3>
                  <p>
                    Spins that produce no win (or a very small win) add charge
                    to the <strong>Pity Surge Bar</strong> from 0% to 100%. When
                    the bar reaches 100%, your next spin is guaranteed to
                    trigger a bonus feature (a Piggy Vault Raid, Fever Overdrive
                    round, or Stacked Wild Reel) plus a bonus CXP chest payout,
                    and the bar resets to 0%.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Double or Dust? (Prism Flip)</h3>
                  <p>
                    After a qualifying win, you have 18 seconds to optionally
                    risk that win on a 50/50 flip between Gold and Cyan.
                    Guessing correctly doubles the payout, and you may collect
                    or flip again up to 3 times total (up to 8×). Guessing
                    incorrectly forfeits the risked win.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Community Progressive Pot</h3>
                  <p>
                    1.5% of every CXP wager made by all players is added to a
                    shared prize pool that starts at 5,000 CXP. Landing a
                    3-of-a-kind <strong>Triple-7 Jackpot</strong> payline has a
                    chance to award the entire accumulated pot, after which it
                    resets to 5,000 CXP.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Reel Drops</h3>
                  <p>
                    Paid spins have a small random chance to award non-CXP
                    items alongside normal results, including exclusive Cabinet
                    Skins that cannot be bought in Customize, rare Curio
                    variants, and Prismatic Symm Triad cards.
                  </p>
                </article>

                <article className="slots-howto-card">
                  <h3>Upgrade</h3>
                  <p>
                    The <strong>Upgrade</strong> menu lets you spend CXP on 6
                    permanent tracks that increase Spin regeneration rate, Spin
                    Bank capacity, base payout scaling, reel strip odds, Vault
                    Raid / Surge Chest rewards, and non-CXP Reel Drop odds
                    (Chase Radar, which also unlocks a Duplicate-Skin Guard at
                    Lv.5).
                  </p>
                </article>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= NATIVE <dialog>: DOUBLE OR DUST? PRISM COIN FLIP ================= */}
      <dialog
        ref={doubleDialogRef}
        className="triad-modal slots-double-dialog"
        aria-labelledby="slots-double-title"
        onClose={() => {
          if (!busyDoubleFlip) {
            setDoubleModalOpen(false)
            setLastFlipFeedback(null)
          }
        }}
      >
        {doubleModalOpen && (
          <div className="modal-inner slots-double-inner">
            <div className="inspect-header-row">
              <span className="pill-badge gold-pill icon-inline-row">
                <CyberIcon name="cxp-coin" size={13} />
                <span>50 / 50 CSPRNG PRISM FLIP &bull; MAX 3 FLIPS (8×)</span>
              </span>
              <button
                type="button"
                className="modal-close-btn"
                aria-label="Keep winnings and close"
                disabled={busyDoubleFlip}
                onClick={() => {
                  if (state.pending_double_up) {
                    void handleDoubleAction('collect')
                  } else {
                    setDoubleModalOpen(false)
                  }
                }}
              >
                <CyberIcon name="close" size={16} />
              </button>
            </div>

            <h1 id="slots-double-title" className="modal-heading">
              {lastFlipFeedback && !lastFlipFeedback.won
                ? 'Prism Dusted!'
                : state.pending_double_up
                  ? `Risk ${state.pending_double_up.amount.toLocaleString()} → Win ${state.pending_double_up.next_win_amount.toLocaleString()} CXP`
                  : `8× MAX! +${(lastFlipFeedback?.payoutCxp ?? 0).toLocaleString()} CXP!`}
            </h1>

            {/* 3 Flip Ladder Pips */}
            <div className="double-flips-track" aria-label="Double-up flip steps">
              {[1, 2, 3].map((stepNum) => {
                const done =
                  state.pending_double_up?.flips_done ??
                  lastFlipFeedback?.flipsDone ??
                  0
                const wonStep =
                  stepNum <= done &&
                  !(
                    lastFlipFeedback &&
                    !lastFlipFeedback.won &&
                    stepNum === done
                  )
                const bustedStep =
                  Boolean(lastFlipFeedback && !lastFlipFeedback.won) &&
                  stepNum === done
                return (
                  <span
                    key={stepNum}
                    className={`double-step-pill ${
                      wonStep
                        ? 'is-won'
                        : bustedStep
                          ? 'is-busted'
                          : stepNum === done + 1 && state.pending_double_up
                            ? 'is-current'
                            : ''
                    }`}
                  >
                    Flip #{stepNum} ({Math.pow(2, stepNum)}×)
                  </span>
                )
              })}
            </div>

            {/* 3D Prism Coin Visual */}
            <div className="double-prism-stage">
              <div
                className={`double-prism-disc ${
                  flipAnimatingSide ? 'is-flipping' : ''
                } ${
                  lastFlipFeedback
                    ? `landed-${lastFlipFeedback.outcomeSide}`
                    : ''
                }`}
              >
                <CyberIcon
                  name="cxp-coin"
                  size={44}
                  color={
                    lastFlipFeedback?.outcomeSide === 'cyan'
                      ? '#e0f2fe'
                      : '#fef9c3'
                  }
                  secondaryColor={
                    lastFlipFeedback?.outcomeSide === 'cyan'
                      ? '#38bdf8'
                      : '#f59e0b'
                  }
                />
              </div>
              {lastFlipFeedback && (
                <div
                  className={`double-feedback-tag ${
                    lastFlipFeedback.won ? 'is-win' : 'is-loss'
                  }`}
                >
                  {lastFlipFeedback.won
                    ? `HIT ${lastFlipFeedback.outcomeSide.toUpperCase()}! POT DOUBLED TO +${lastFlipFeedback.payoutCxp.toLocaleString()} CXP!`
                    : `LANDED ${lastFlipFeedback.outcomeSide.toUpperCase()} — WINNINGS TURNED TO DUST`}
                </div>
              )}
            </div>

            {state.pending_double_up && state.pending_double_up.flips_left > 0 ? (
              <div className="cta-stack">
                <div className="double-choice-grid">
                  <button
                    type="button"
                    className="double-side-btn side-gold"
                    disabled={busyDoubleFlip}
                    onClick={() => void handleDoubleAction('flip', 'gold')}
                  >
                    <span className="side-title">SOLAR GOLD</span>
                    <span className="side-sub">
                      2× → +
                      {state.pending_double_up.next_win_amount.toLocaleString()}{' '}
                      CXP
                    </span>
                  </button>
                  <button
                    type="button"
                    className="double-side-btn side-cyan"
                    disabled={busyDoubleFlip}
                    onClick={() => void handleDoubleAction('flip', 'cyan')}
                  >
                    <span className="side-title">NEON CYAN</span>
                    <span className="side-sub">
                      2× → +
                      {state.pending_double_up.next_win_amount.toLocaleString()}{' '}
                      CXP
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-wide btn-with-icon"
                  disabled={busyDoubleFlip}
                  onClick={() => void handleDoubleAction('collect')}
                >
                  <CyberIcon name="bank" size={15} />
                  <span>
                    Bank +{state.pending_double_up.amount.toLocaleString()} CXP
                    Now
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-primary btn-wide btn-with-icon"
                onClick={() => {
                  setDoubleModalOpen(false)
                  setLastFlipFeedback(null)
                }}
              >
                <CyberIcon name="slots" size={16} />
                <span>Back to Reels</span>
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* ================= NATIVE <dialog>: 3-HAMMER PIGGY VAULT RAID MINI-GAME ================= */}
      <dialog
        ref={raidDialogRef}
        className="triad-modal slots-raid-dialog"
        aria-labelledby="slots-raid-title"
        onCancel={(e) => {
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
                × MULTI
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
            {completedRaidSummary?.hotHourIgnited ? (
              <div className="raid-hothour-callout icon-inline-row">
                <CyberIcon name="flame" size={16} />
                <span>
                  MEGA SAFE CRACKED! You ignited a 15-Minute Community HOT HOUR
                  (+2.5% payouts across symm.city)!
                </span>
              </div>
            ) : (
              <p className="muted-copy">
                {completedRaidSummary
                  ? 'Every smashed safe paid straight into your CXP balance!'
                  : 'Tap any armored Piggy Safe below — cracking a MEGA SAFE ignites a 15m city-wide Hot Hour!'}
              </p>
            )}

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
                      <SlotSymbolIcon symbol="vault" theme={activeReelTheme} />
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
                  <span>
                    Smash All Remaining ({state.pending_raid.picks_left})
                  </span>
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
                  {(completedRaidSummary?.totalCxp ?? 0).toLocaleString()} CXP
                  &amp; Continue
                </span>
              </button>
            )}
          </div>
        )}
      </dialog>

      {/* ================= NATIVE <dialog>: PROFILE-AWARE SVG PAYTABLE & RULES ================= */}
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
                {effectivePullMulti}× Multi &bull;{' '}
                {currentStakeValue.toLocaleString()} CXP Stake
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
              Symm Slots Paytable ({paytableProfileDef.name})
            </h1>

            <div
              className="slots-volatility-bar paytable-vol-tabs"
              role="group"
              aria-label="Preview volatility cabinet paytable"
            >
              {PROFILE_ORDER.map((pk) => {
                const pdef = catalog.profiles[pk]
                if (!pdef) return null
                return (
                  <button
                    key={pk}
                    type="button"
                    aria-pressed={paytableProfile === pk}
                    className={`slots-vol-pill vol-${pk} ${
                      paytableProfile === pk ? 'is-selected' : ''
                    }`}
                    style={
                      {
                        '--vol-accent': pdef.accent,
                      } as React.CSSProperties
                    }
                    onClick={() => setPaytableProfile(pk)}
                  >
                    <span className="vol-pill-top">{pdef.name}</span>
                    <span className="vol-pill-sub">{pdef.hit_rate_label}</span>
                  </button>
                )
              })}
            </div>

            <p className="tiny-hint">
              {paytableProfileDef.tagline} Fixed{' '}
              <strong>{lockedBetPerSpin.toLocaleString()} CXP/spin</strong> (
              <strong>
                {(lockedBetPerSpin * effectivePullMulti).toLocaleString()} CXP
              </strong>{' '}
              at {effectivePullMulti}×). All 3 cabinets share the exact same{' '}
              <strong>~102% max-level EV</strong>!
            </p>

            <div className="paytable-symbol-list">
              {[...paytableProfileDef.symbols].reverse().map((sym) => {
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
                      <SlotSymbolIcon symbol={sym.key} theme={activeReelTheme} />
                    </div>
                    <div className="paytable-info-cell">
                      <strong>{sym.name}</strong>
                      <span className="tiny-hint">{sym.desc}</span>
                    </div>
                    <div className="paytable-mult-cell">
                      <div className="pt-three">
                        3×: <strong>+{threeCxp.toLocaleString()}</strong> (
                        {sym.three_mult}×)
                        {sym.special === 'scatter_fever' && (
                          <span className="pt-special-tag"> + 8–12 FEVER</span>
                        )}
                        {sym.special === 'vault_raid' && (
                          <span className="pt-special-tag"> + RAID</span>
                        )}
                        {sym.special === 'wild' && (
                          <span className="pt-special-tag"> WILD</span>
                        )}
                      </div>
                      {pairCxp > 0 ? (
                        <div className="pt-pair">
                          2×: +{pairCxp.toLocaleString()} CXP ({sym.pair_mult}×)
                        </div>
                      ) : (
                        <div className="pt-pair">3-of-a-kind / Bonus</div>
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

      {/* ================= MODAL: ULTRA-RARE NON-CXP REEL DROP SPOTLIGHT ================= */}
      <CyberDialog
        open={Boolean(rareDropSpotlight)}
        onClose={() => setRareDropSpotlight(null)}
        badge={<span className="pill-badge gold-pill">ULTRA-RARE REEL DROP!</span>}
        title={rareDropSpotlight ? rareDropSpotlight.title : 'Rare Reel Drop'}
      >
        {rareDropSpotlight && (
          <div className="cta-stack">
            <p className="muted-copy">{rareDropSpotlight.subtitle}</p>
            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              onClick={() => {
                const kind = rareDropSpotlight.kind
                setRareDropSpotlight(null)
                if (kind === 'skin') {
                  setCustomizeCategory('cabinets')
                  onNavigateSubTab('customize')
                }
              }}
            >
              <CyberIcon name="sparkle" size={16} />
              <span>
                {rareDropSpotlight.kind === 'skin'
                  ? 'View in Customize'
                  : 'Awesome — Keep Spinning!'}
              </span>
            </button>
          </div>
        )}
      </CyberDialog>
    </div>
  )
}
