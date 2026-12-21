import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clickerApi } from '../api'
import { triggerHaptic } from '../telegram'
import { CitizenAvatar } from './CitizenAvatar'
import { CyberDialog } from './CyberDialog'
import type {
  ClickerBootstrapPayload,
  ClickerColorwayDef,
  ClickerPlayerState,
  ClickerUpgradeTrackKey,
} from '../types'
import { CyberIcon, CyberTokenIcon } from './CyberIcon'

export type ClickerSubTab = 'play' | 'upgrades' | 'style' | 'ranks'

interface ClickerGameViewProps {
  activePage: ClickerSubTab
  myUserId?: number
  onLiveCxpChange: (newCxp: number) => void
  onOpenProfile?: (userId: number) => void
  onShowToast: (msg: string) => void
}

interface FloatingPopup {
  id: number
  x: number
  y: number
  text: string
  isCrit: boolean
  isOrb?: boolean
}

interface ShockwaveRing {
  id: number
  x: number
  y: number
  color: string
  isBig: boolean
}

interface CanvasParticle {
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
  shape: 'star' | 'rect' | 'circle' | 'diamond' | 'heart' | 'hex_gem' | 'bolt'
}

const GLITTER_PALETTES: Record<string, string[]> = {
  classic_glitter: ['#fde047', '#38bdf8', '#f472b6', '#ffffff', '#34d399'],
  confetti_cannon: ['#fb7185', '#fbbf24', '#34d399', '#38bdf8', '#c084fc', '#fb923c'],
  emoji_rain: ['#fde047', '#38bdf8', '#f472b6', '#34d399'],
  laser_sparks: ['#22d3ee', '#c084fc', '#4ade80', '#f43f5e'],
  hearts_stars: ['#f9a8d4', '#fde68a', '#c4b5fd', '#a5f3fc', '#ffffff'],
  royal_fireworks: ['#fef08a', '#f59e0b', '#fb7185', '#38bdf8', '#c084fc', '#ffffff'],
}

// -------------------------------------------------------------------
// PROCEDURAL WEBAUDIO SYNTHESIZER (Zero External Audio Dependencies!)
// -------------------------------------------------------------------
let sharedAudioCtx: AudioContext | null = null

function getAudioCtx(): AudioContext | null {
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!Ctor) return null
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume()
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

function playClickerSynth(
  sfxKey: string,
  comboCount: number,
  kind: 'tap' | 'crit' | 'bank' | 'fever' = 'tap',
) {
  const ctx = getAudioCtx()
  if (!ctx) return
  const now = ctx.currentTime

  if (kind === 'bank') {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      const t0 = now + idx * 0.055
      osc.frequency.setValueAtTime(freq, t0)
      gain.gain.setValueAtTime(0.13, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.25)
    })
    return
  }

  if (kind === 'fever') {
    const notes = [440, 554.37, 659.25, 880]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      const t0 = now + idx * 0.06
      osc.frequency.setValueAtTime(freq, t0)
      gain.gain.setValueAtTime(0.09, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.32)
    })
    return
  }

  const pitchStep = Math.min(24, comboCount) * 14

  if (sfxKey === 'mech_thock') {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(175 + pitchStep * 0.4, now)
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.065)
    gain.gain.setValueAtTime(0.22, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.08)
  } else if (sfxKey === 'coin_ching') {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.setValueAtTime(987.77, now)
    osc.frequency.setValueAtTime(1318.51, now + 0.055)
    gain.gain.setValueAtTime(0.08, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.23)
  } else if (sfxKey === 'synth_chord') {
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]
    const f = scale[comboCount % scale.length]
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(f, now)
    osc.frequency.exponentialRampToValueAtTime(f * 1.01, now + 0.16)
    gain.gain.setValueAtTime(0.14, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.19)
  } else if (sfxKey === 'rubber_duck') {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(460, now)
    osc.frequency.linearRampToValueAtTime(780 + pitchStep, now + 0.045)
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.13)
    gain.gain.setValueAtTime(0.09, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.15)
  } else if (sfxKey === 'airhorn_hype') {
    ;[370, 466.16, 554.37].forEach((f) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(f + pitchStep * 0.5, now)
      gain.gain.setValueAtTime(0.055, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.19)
    })
  } else {
    // Default 'arcade_pop'
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(290 + pitchStep, now)
    osc.frequency.exponentialRampToValueAtTime(620 + pitchStep * 1.4, now + 0.08)
    gain.gain.setValueAtTime(0.16, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.1)
  }

  // Extra sparkle chord on 3x Critical Glitter Jackpot!
  if (kind === 'crit') {
    ;[880, 1108.73, 1318.51].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      const t0 = now + i * 0.035
      osc.frequency.setValueAtTime(freq, t0)
      gain.gain.setValueAtTime(0.11, t0)
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + 0.23)
    })
  }
}

export function ClickerGameView({
  activePage,
  myUserId,
  onLiveCxpChange,
  onOpenProfile,
  onShowToast,
}: ClickerGameViewProps) {
  // -------------------------------------------------------------------
  // ALL HOOKS UNCONDITIONALLY AT TOP OF COMPONENT
  // -------------------------------------------------------------------
  const [boot, setBoot] = useState<ClickerBootstrapPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busyShop, setBusyShop] = useState(false)

  const [styleCategory, setStyleCategory] = useState<
    'colorway' | 'particle' | 'sfx' | 'title'
  >('colorway')

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('symm_clicker_muted') === '1'
    } catch {
      return false
    }
  })

  // Instantaneous optimistic client counters between 1.5s server flushes
  const [optimisticCxpDelta, setOptimisticCxpDelta] = useState(0)
  const [optimisticTapsDelta, setOptimisticTapsDelta] = useState(0)
  const [liveEnergy, setLiveEnergy] = useState(250)
  const [liveBankExact, setLiveBankExact] = useState(0)

  // Combo & Disco Fever Overdrive state
  const [combo, setCombo] = useState(0)
  const [feverCharge, setFeverCharge] = useState(0) // 0..100
  const [feverUntilMs, setFeverUntilMs] = useState(0)
  const [isPressedVisual, setIsPressedVisual] = useState(false)
  const [milestonesOpen, setMilestonesOpen] = useState(false)

  // Floating Golden Disco Orb state
  const [discoOrb, setDiscoOrb] = useState<{
    id: number
    xPct: number
    yPct: number
    expiresAt: number
  } | null>(null)

  // Visual popups & shockwave rings
  const [popups, setPopups] = useState<FloatingPopup[]>([])
  const [rings, setRings] = useState<ShockwaveRing[]>([])

  // Mutable refs for zero-lag batch flushing & 60fps canvas particle physics
  const pendingSyncRef = useRef({
    taps: 0,
    feverTaps: 0,
    orbPops: 0,
    optimisticCxp: 0,
  })
  const flushingRef = useRef(false)
  const lastTapMsRef = useRef(0)
  const lastOrbSpawnMsRef = useRef(0)
  const popupIdRef = useRef(1)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const particlesRef = useRef<CanvasParticle[]>([])

  const applyServerState = useCallback(
    (nextState: ClickerPlayerState) => {
      setBoot((prev) => (prev ? { ...prev, state: nextState } : prev))
      // Keep any taps clicked *during* the in-flight HTTP request intact!
      const stillPendingCxp = pendingSyncRef.current.optimisticCxp
      const stillPendingTaps = pendingSyncRef.current.taps
      setOptimisticCxpDelta(stillPendingCxp)
      setOptimisticTapsDelta(stillPendingTaps)
      setLiveEnergy(Math.max(0, nextState.energy - stillPendingTaps))
      setLiveBankExact(nextState.bank_stored_exact)
      onLiveCxpChange(nextState.cxp + stillPendingCxp)
    },
    [onLiveCxpChange],
  )

  const loadInitialState = useCallback(async () => {
    try {
      setLoading(true)
      const res = await clickerApi.state()
      setBoot(res)
      setErr(null)
      setLiveEnergy(res.state.energy)
      setLiveBankExact(res.state.bank_stored_exact)
      onLiveCxpChange(res.state.cxp)
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load CXP Clicker.')
    } finally {
      setLoading(false)
    }
  }, [onLiveCxpChange])

  useEffect(() => {
    void loadInitialState()
  }, [loadInitialState])

  // Flush batched taps to `/api/clicker/sync`
  const flushPendingTaps = useCallback(async () => {
    if (flushingRef.current) return
    const snap = pendingSyncRef.current
    if (snap.taps <= 0 && snap.orbPops <= 0) return

    flushingRef.current = true
    const batchTaps = snap.taps
    const batchFever = snap.feverTaps
    const batchOrbs = snap.orbPops
    const batchOptCxp = snap.optimisticCxp

    pendingSyncRef.current = {
      taps: 0,
      feverTaps: 0,
      orbPops: 0,
      optimisticCxp: 0,
    }

    try {
      const res = await clickerApi.sync({
        taps: batchTaps,
        feverTaps: batchFever,
        orbPops: batchOrbs,
      })
      applyServerState(res.state)
      if (res.new_milestones.length > 0) {
        const m = res.new_milestones[0]
        triggerHaptic('success')
        onShowToast(
          `Milestone Unlocked: ${m.name} (+${m.reward_cxp} CXP)!`,
        )
      }
    } catch {
      // Restore unsent taps on transient network hiccup
      pendingSyncRef.current.taps += batchTaps
      pendingSyncRef.current.feverTaps += batchFever
      pendingSyncRef.current.orbPops += batchOrbs
      pendingSyncRef.current.optimisticCxp += batchOptCxp
    } finally {
      flushingRef.current = false
    }
  }, [applyServerState, onShowToast])

  // Periodic 1.4s batch flush + unmount flush
  useEffect(() => {
    const id = window.setInterval(() => {
      if (
        pendingSyncRef.current.taps > 0 ||
        pendingSyncRef.current.orbPops > 0
      ) {
        void flushPendingTaps()
      }
    }, 1400)
    return () => {
      window.clearInterval(id)
      void flushPendingTaps()
    }
  }, [flushPendingTaps])

  // Flush whenever switching sub-tabs so Upgrades/Style shop always sees exact CXP balance
  useEffect(() => {
    if (activePage !== 'play') {
      void flushPendingTaps()
    }
  }, [activePage, flushPendingTaps])

  // Real-time 250ms ticker: regenerates Capacitor energy, ticks Auto-Click Piggy Bank, & decays idle combo
  useEffect(() => {
    if (!boot) return
    const { auto_per_min, bank_capacity, max_energy, regen_sec } = boot.state
    const id = window.setInterval(() => {
      const now = Date.now()
      setLiveEnergy((prev) => Math.min(max_energy, prev + 0.25 / regen_sec))
      if (auto_per_min > 0) {
        setLiveBankExact((prev) =>
          Math.min(bank_capacity, prev + (auto_per_min / 60) * 0.25),
        )
      }
      if (now - lastTapMsRef.current > 1800) {
        setCombo((c) => (c > 0 ? 0 : c))
        setFeverCharge((fc) => Math.max(0, fc - 1.5))
      }
      setDiscoOrb((orb) => (orb && now > orb.expiresAt ? null : orb))
    }, 250)
    return () => window.clearInterval(id)
  }, [boot])

  // 60fps Canvas Glitter & Firework Particle Renderer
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
          const targetW = Math.max(1, Math.round(rect.width * dpr))
          const targetH = Math.max(1, Math.round(rect.height * dpr))
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW
            canvas.height = targetH
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, rect.width, rect.height)

          const arr = particlesRef.current
          for (let i = arr.length - 1; i >= 0; i--) {
            const p = arr[i]
            p.x += p.vx
            p.y += p.vy
            p.vy += 0.22 // gravity
            p.vx *= 0.985
            p.rot += p.vRot
            p.alpha -= reduceMotion ? p.decay * 2.5 : p.decay

            if (p.alpha <= 0.02) {
              arr.splice(i, 1)
              continue
            }

            ctx.save()
            ctx.globalAlpha = Math.max(0, p.alpha)
            ctx.translate(p.x, p.y)
            ctx.rotate(p.rot)

            if (p.shape === 'hex_gem') {
              ctx.strokeStyle = p.color
              ctx.fillStyle = p.color
              ctx.lineWidth = 1.4
              ctx.beginPath()
              const r = p.size * 1.45
              for (let s = 0; s < 6; s++) {
                const a = (s * Math.PI) / 3
                if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
                else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
              }
              ctx.closePath()
              ctx.globalAlpha = Math.max(0, p.alpha * 0.45)
              ctx.fill()
              ctx.globalAlpha = Math.max(0, p.alpha)
              ctx.stroke()
            } else if (p.shape === 'bolt') {
              ctx.fillStyle = p.color
              const r = p.size * 1.5
              ctx.beginPath()
              ctx.moveTo(r * 0.25, -r)
              ctx.lineTo(-r * 0.55, r * 0.1)
              ctx.lineTo(0, r * 0.1)
              ctx.lineTo(-r * 0.25, r)
              ctx.lineTo(r * 0.55, -r * 0.1)
              ctx.lineTo(0, -r * 0.1)
              ctx.closePath()
              ctx.fill()
            } else if (p.shape === 'rect') {
              ctx.fillStyle = p.color
              ctx.fillRect(-p.size, -p.size * 0.52, p.size * 2, p.size * 1.04)
            } else if (p.shape === 'diamond') {
              ctx.fillStyle = p.color
              ctx.beginPath()
              ctx.moveTo(0, -p.size * 1.3)
              ctx.lineTo(p.size * 0.9, 0)
              ctx.lineTo(0, p.size * 1.3)
              ctx.lineTo(-p.size * 0.9, 0)
              ctx.closePath()
              ctx.fill()
            } else if (p.shape === 'star') {
              ctx.fillStyle = p.color
              ctx.beginPath()
              const outer = p.size * 1.35
              const inner = p.size * 0.48
              for (let s = 0; s < 8; s++) {
                const r = s % 2 === 0 ? outer : inner
                const a = (s * Math.PI) / 4
                if (s === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
                else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
              }
              ctx.closePath()
              ctx.fill()
            } else if (p.shape === 'heart') {
              ctx.fillStyle = p.color
              const r = p.size * 0.85
              ctx.beginPath()
              ctx.moveTo(0, r)
              ctx.bezierCurveTo(-r * 1.6, -r * 0.4, -r * 0.8, -r * 1.7, 0, -r * 0.6)
              ctx.bezierCurveTo(r * 0.8, -r * 1.7, r * 1.6, -r * 0.4, 0, r)
              ctx.fill()
            } else {
              ctx.fillStyle = p.color
              ctx.beginPath()
              ctx.arc(0, 0, p.size, 0, Math.PI * 2)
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

  const colorwayMap = useMemo(() => {
    const m = new Map<string, ClickerColorwayDef>()
    for (const c of boot?.catalog.colorways ?? []) m.set(c.key, c)
    return m
  }, [boot?.catalog.colorways])

  const spawnBurst = useCallback(
    (
      localX: number,
      localY: number,
      particlePackKey: string,
      intensity: 'normal' | 'crit' | 'mega',
      ringColor: string,
    ) => {
      const palette =
        GLITTER_PALETTES[particlePackKey] ?? GLITTER_PALETTES.classic_glitter
      const count =
        intensity === 'mega' ? 48 : intensity === 'crit' ? 32 : 16
      const speedMul =
        intensity === 'mega' ? 1.55 : intensity === 'crit' ? 1.3 : 1.0

      for (let i = 0; i < count; i++) {
        if (particlesRef.current.length > 260) {
          particlesRef.current.shift()
        }
        const angle =
          (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45
        const speed = (2.4 + Math.random() * 5.8) * speedMul
        let shape: CanvasParticle['shape'] = 'star'

        if (particlePackKey === 'confetti_cannon') {
          shape = i % 3 === 0 ? 'star' : 'rect'
        } else if (particlePackKey === 'emoji_rain') {
          shape = i % 3 === 0 ? 'bolt' : i % 2 === 0 ? 'hex_gem' : 'star'
        } else if (particlePackKey === 'laser_sparks') {
          shape = i % 2 === 0 ? 'diamond' : 'bolt'
        } else if (particlePackKey === 'hearts_stars') {
          shape = i % 2 === 0 ? 'heart' : 'star'
        } else if (particlePackKey === 'royal_fireworks') {
          shape = i % 3 === 0 ? 'circle' : 'star'
        } else {
          shape = i % 3 === 0 ? 'circle' : 'star'
        }

        particlesRef.current.push({
          x: localX,
          y: localY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.1,
          size: 3.4 + Math.random() * 4.2,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.24,
          alpha: 1,
          decay: 0.017 + Math.random() * 0.014,
          color: palette[Math.floor(Math.random() * palette.length)],
          shape,
        })
      }

      const ringId = popupIdRef.current++
      setRings((prev) => [
        ...prev.slice(-5),
        {
          id: ringId,
          x: localX,
          y: localY,
          color: ringColor,
          isBig: intensity !== 'normal',
        },
      ])
      window.setTimeout(() => {
        setRings((prev) => prev.filter((r) => r.id !== ringId))
      }, 650)
    },
    [],
  )

  const pushFloatingPopup = useCallback(
    (x: number, y: number, text: string, isCrit: boolean, isOrb = false) => {
      const pid = popupIdRef.current++
      setPopups((prev) => [
        ...prev.slice(-11),
        { id: pid, x, y, text, isCrit, isOrb },
      ])
      window.setTimeout(() => {
        setPopups((prev) => prev.filter((p) => p.id !== pid))
      }, 880)
    },
    [],
  )

  // -------------------------------------------------------------------
  // LOADING / ERROR GUARD (NO HOOKS BELOW THIS LINE!)
  // -------------------------------------------------------------------
  if (loading && !boot) {
    return (
      <div className="tab-panel-inner">
        <section className="panel-card">
          <p className="muted-copy">Polishing the Big Dumb Button...</p>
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
            <span>{err || 'Could not load CXP Clicker.'}</span>
          </div>
          <button
            type="button"
            className="btn-primary btn-wide btn-with-icon"
            onClick={() => void loadInitialState()}
          >
            <CyberIcon name="refresh" size={15} />
            <span>Retry</span>
          </button>
        </section>
      </div>
    )
  }

  const { state, catalog } = boot
  const nowMs = Date.now()
  const isFeverActive = nowMs < feverUntilMs
  const activeColorway =
    colorwayMap.get(state.equipped_colorway) ?? catalog.colorways[0]
  const activeTitleObj =
    catalog.titles.find((t) => t.key === state.equipped_title) ??
    catalog.titles[0]

  const displayedCxp = state.cxp + optimisticCxpDelta
  const displayedTaps = state.total_taps + optimisticTapsDelta
  const collectibleBank = Math.floor(liveBankExact)
  const bankFillPct = Math.min(
    100,
    (liveBankExact / Math.max(1, state.bank_capacity)) * 100,
  )
  const isBankFull = collectibleBank >= state.bank_capacity
  const energyPct = Math.min(
    100,
    (liveEnergy / Math.max(1, state.max_energy)) * 100,
  )
  const hasCharge = liveEnergy >= 1

  const handleToggleMute = () => {
    const next = !muted
    setMuted(next)
    try {
      window.localStorage.setItem('symm_clicker_muted', next ? '1' : '0')
    } catch {
      // Ignore
    }
  }

  const handleSmashButton = (clientX?: number, clientY?: number) => {
    const now = Date.now()
    // Client-side guard matching server ~7.5 taps/sec ceiling so display stays honest
    if (now - lastTapMsRef.current < 85) return
    lastTapMsRef.current = now

    const stageRect = stageRef.current?.getBoundingClientRect()
    const localX =
      stageRect && clientX !== undefined
        ? clientX - stageRect.left
        : (stageRect?.width ?? 280) / 2 + (Math.random() - 0.5) * 34
    const localY =
      stageRect && clientY !== undefined
        ? clientY - stageRect.top
        : (stageRect?.height ?? 270) / 2 + (Math.random() - 0.5) * 28

    const charged = liveEnergy >= 1
    const isCrit =
      charged && Math.random() < state.crit_pct / 100
    const feverNow = now < feverUntilMs
    const baseGain = charged ? state.tap_power : 1
    const tapGain =
      (isCrit ? baseGain * 3 : baseGain) + (charged && feverNow ? 1 : 0)

    const nextCombo = combo + 1
    setCombo(nextCombo)

    if (charged) {
      setLiveEnergy((e) => Math.max(0, e - 1))
    }

    // Charge up Disco Fever!
    if (!feverNow) {
      const nextFever = feverCharge + (isCrit ? 14 : 4.5)
      if (nextFever >= 100) {
        const durationMs = (8 + state.capacitor_level * 1.2) * 1000
        setFeverCharge(100)
        setFeverUntilMs(now + durationMs)
        triggerHaptic('heavy')
        if (!muted) playClickerSynth(state.equipped_sfx, nextCombo, 'fever')
      } else {
        setFeverCharge(nextFever)
      }
    }

    // Occasional floating Golden Disco Orb spawn (every ~22s while tapping!)
    if (
      !discoOrb &&
      now - lastOrbSpawnMsRef.current > 22_000 &&
      Math.random() < 0.14
    ) {
      lastOrbSpawnMsRef.current = now
      setDiscoOrb({
        id: popupIdRef.current++,
        xPct: 14 + Math.random() * 72,
        yPct: 14 + Math.random() * 64,
        expiresAt: now + 7500,
      })
    }

    // Queue for 1.4s batched server sync
    pendingSyncRef.current.taps += 1
    if (charged && feverNow) pendingSyncRef.current.feverTaps += 1
    pendingSyncRef.current.optimisticCxp += tapGain

    setOptimisticTapsDelta((t) => t + 1)
    setOptimisticCxpDelta((c) => {
      const next = c + tapGain
      onLiveCxpChange(state.cxp + next)
      return next
    })

    // Sensory feedback: Haptics + Synth SFX + Glitter Particles + Floating CXP
    triggerHaptic(isCrit ? 'medium' : 'light')
    if (!muted) {
      playClickerSynth(
        state.equipped_sfx,
        nextCombo,
        isCrit ? 'crit' : 'tap',
      )
    }

    spawnBurst(
      localX,
      localY,
      state.equipped_particle,
      isCrit ? 'crit' : feverNow ? 'crit' : 'normal',
      isCrit ? '#fde047' : activeColorway.glow_color,
    )

    pushFloatingPopup(
      localX + (Math.random() - 0.5) * 26,
      localY - 18,
      isCrit
        ? `JACKPOT +${tapGain} CXP!`
        : feverNow
          ? `FEVER +${tapGain} CXP!`
          : `+${tapGain} CXP`,
      isCrit,
    )
  }

  const handlePopDiscoOrb = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (!discoOrb) return
    const stageRect = stageRef.current?.getBoundingClientRect()
    const lx = stageRect ? e.clientX - stageRect.left : 150
    const ly = stageRect ? e.clientY - stageRect.top : 120
    const orbBonus = 15 + state.luck_level * 5

    setDiscoOrb(null)
    lastOrbSpawnMsRef.current = Date.now()
    pendingSyncRef.current.orbPops += 1
    pendingSyncRef.current.optimisticCxp += orbBonus

    setOptimisticCxpDelta((c) => {
      const next = c + orbBonus
      onLiveCxpChange(state.cxp + next)
      return next
    })

    triggerHaptic('success')
    if (!muted) playClickerSynth(state.equipped_sfx, combo + 4, 'crit')
    spawnBurst(lx, ly, 'royal_fireworks', 'mega', '#fde047')
    pushFloatingPopup(lx, ly - 10, `DISCO ORB +${orbBonus} CXP!`, true, true)
  }

  const handleCollectBank = async () => {
    if (collectibleBank <= 0 || busyShop) return
    try {
      setBusyShop(true)
      await flushPendingTaps()
      const res = await clickerApi.collect()
      triggerHaptic('success')
      if (!muted) playClickerSynth(state.equipped_sfx, combo, 'bank')
      const rect = stageRef.current?.getBoundingClientRect()
      if (rect) {
        spawnBurst(
          rect.width / 2,
          40,
          state.equipped_particle,
          'mega',
          '#34d399',
        )
        pushFloatingPopup(
          rect.width / 2,
          52,
          `BANK +${res.collected_cxp.toLocaleString()} CXP!`,
          true,
        )
      }
      applyServerState(res.state)
      onShowToast(
        `Collected +${res.collected_cxp.toLocaleString()} CXP from your Piggy Bank!`,
      )
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not collect bank.')
    } finally {
      setBusyShop(false)
    }
  }

  const handleBuyUpgrade = async (track: ClickerUpgradeTrackKey) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      await flushPendingTaps()
      const res = await clickerApi.upgrade(track)
      triggerHaptic('heavy')
      if (!muted) playClickerSynth(state.equipped_sfx, 8, 'bank')
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      applyServerState(res.state)
      onShowToast(`Upgraded to ${res.tier_name} (Lv.${res.new_level})!`)
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Upgrade failed.')
    } finally {
      setBusyShop(false)
    }
  }

  const handleCosmeticAction = async (
    kind: 'colorway' | 'particle' | 'sfx' | 'title',
    itemKey: string,
  ) => {
    if (busyShop) return
    try {
      setBusyShop(true)
      await flushPendingTaps()
      const res = await clickerApi.cosmetic(kind, itemKey)
      triggerHaptic(res.purchased ? 'heavy' : 'select')
      if (!muted) {
        playClickerSynth(
          kind === 'sfx' ? itemKey : res.state.equipped_sfx,
          4,
          res.purchased ? 'crit' : 'tap',
        )
      }
      setBoot((prev) =>
        prev
          ? {
              ...prev,
              state: res.state,
              leaderboard: res.leaderboard,
            }
          : prev,
      )
      applyServerState(res.state)
      if (res.purchased) {
        onShowToast('Unlocked & equipped new Clicker style!')
      }
    } catch (e) {
      triggerHaptic('error')
      onShowToast(e instanceof Error ? e.message : 'Could not unlock style.')
    } finally {
      setBusyShop(false)
    }
  }

  return (
    <div className="bento-stage bento-fill bento-compact-h">
      {/* ================= PAGE 1: THE BIG DUMB BUTTON STAGE (SYMMETRICAL 2-COLUMN BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="clicker-tab-play"
        className="bento-tabpanel"
        hidden={activePage !== 'play'}
      >
        {activePage === 'play' && (
          <div className="clicker-play-bento">
            {/* Main Interactive Glitter Stage & Big Dumb Button (Left Column on Desktop) */}
            <section
              ref={stageRef}
              className={`panel-card clicker-stage-card clicker-bento-stage ${
                isFeverActive ? 'is-disco-fever' : ''
              }`}
            >
              <div className="clicker-hud-strip">
                <span className="clicker-stat-pill icon-inline-row">
                  <CyberIcon name="clicker" size={15} />
                  <strong>+{hasCharge ? state.tap_power : 1}</strong>/tap
                  {state.crit_pct > 0 && hasCharge && (
                    <em> &bull; {state.crit_pct}% 3x</em>
                  )}
                </span>

                <span className="clicker-stat-pill icon-inline-row">
                  <CyberIcon name="crosshair" size={14} />
                  <strong>{displayedTaps.toLocaleString()}</strong> taps
                </span>

                <button
                  type="button"
                  className="sfx-mute-btn btn-with-icon"
                  onClick={handleToggleMute}
                  aria-label={
                    muted ? 'Unmute clicker sounds' : 'Mute clicker sounds'
                  }
                >
                  <CyberIcon
                    name={muted ? 'speaker-mute' : 'speaker'}
                    size={14}
                  />
                  <span>{muted ? 'Muted' : 'SFX'}</span>
                </button>
              </div>

              <div className="fever-meter-wrap">
                <div className="row-between tiny-meter-labels">
                  <span className="icon-inline-row">
                    <CyberIcon
                      name={isFeverActive ? 'disco-orb' : 'flame'}
                      size={13}
                    />
                    <span>
                      {isFeverActive
                        ? 'DISCO FEVER OVERDRIVE (+1 BONUS / TAP!)'
                        : combo > 1
                          ? `${combo}x Tap Combo!`
                          : 'Mash to fill Disco Fever!'}
                    </span>
                  </span>
                  <span className="icon-inline-row">
                    <CyberIcon name="bolt" size={13} />
                    <span>
                      {Math.floor(liveEnergy)}/{state.max_energy}
                    </span>
                  </span>
                </div>
                <div className="dual-meters-row">
                  <div className="fever-bar-track" title="Disco Fever Meter">
                    <div
                      className={`fever-bar-fill ${isFeverActive ? 'fever-live' : ''}`}
                      style={{
                        width: `${isFeverActive ? 100 : Math.min(100, feverCharge)}%`,
                      }}
                    />
                  </div>
                  <div
                    className="energy-bar-track"
                    title="Boosted Tap Capacitor"
                  >
                    <div
                      className="energy-bar-fill"
                      style={{ width: `${energyPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <canvas
                ref={canvasRef}
                className="clicker-particle-canvas"
                aria-hidden="true"
              />

              {rings.map((r) => (
                <span
                  key={r.id}
                  className={`clicker-shockwave ${r.isBig ? 'big' : ''}`}
                  style={{
                    left: `${r.x}px`,
                    top: `${r.y}px`,
                    borderColor: r.color,
                  }}
                  aria-hidden="true"
                />
              ))}

              {popups.map((p) => (
                <span
                  key={p.id}
                  className={`clicker-float-popup ${
                    p.isOrb ? 'orb' : p.isCrit ? 'crit' : ''
                  }`}
                  style={{ left: `${p.x}px`, top: `${p.y}px` }}
                  aria-hidden="true"
                >
                  {p.text}
                </span>
              ))}

              {discoOrb && (
                <button
                  type="button"
                  className="golden-disco-orb"
                  style={{
                    left: `${discoOrb.xPct}%`,
                    top: `${discoOrb.yPct}%`,
                  }}
                  onClick={handlePopDiscoOrb}
                  aria-label="Pop Golden Disco Orb for bonus CXP"
                >
                  <CyberIcon name="disco-orb" size={26} color="#fde047" />
                </button>
              )}

              <div className="big-dumb-housing">
                <button
                  type="button"
                  className={`big-dumb-button ${
                    isPressedVisual ? 'is-pressed' : ''
                  }`}
                  style={
                    {
                      '--btn-grad': activeColorway.top_grad,
                      '--btn-rim': activeColorway.rim_color,
                      '--btn-glow': activeColorway.glow_color,
                      '--btn-txt': activeColorway.text_color,
                    } as React.CSSProperties
                  }
                  onPointerDown={(e) => {
                    setIsPressedVisual(true)
                    handleSmashButton(e.clientX, e.clientY)
                  }}
                  onPointerUp={() => setIsPressedVisual(false)}
                  onPointerLeave={() => setIsPressedVisual(false)}
                  onPointerCancel={() => setIsPressedVisual(false)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault()
                      setIsPressedVisual(true)
                      handleSmashButton()
                    }
                  }}
                  onKeyUp={() => setIsPressedVisual(false)}
                >
                  <span className="big-dumb-gloss" aria-hidden="true" />
                  <span className="big-dumb-engraving">
                    {activeTitleObj.label}
                  </span>
                  <span className="big-dumb-reward">
                    +{hasCharge ? state.tap_power + (isFeverActive ? 1 : 0) : 1}{' '}
                    CXP
                  </span>
                </button>
              </div>

              <p className="tiny-hint clicker-footer-hint">
                {hasCharge
                  ? `Colorway: ${activeColorway.name}`
                  : 'Capacitor recharging — taps grant classic +1 CXP while charge refills!'}
              </p>
            </section>

            {/* Right Column on Desktop: Auto-Click Piggy Bank + Reactor Telemetry */}
            <div className="clicker-bento-side">
              <section
                className={`panel-card cyber-bracket-card piggy-bank-card ${
                  isBankFull ? 'piggy-bank-full' : ''
                }`}
              >
                <div className="row-between">
                  <div>
                    <div className="piggy-title-line icon-inline-row">
                      <CyberIcon name="bank" size={16} />
                      <span>Auto-Click Piggy Bank</span>
                      {state.auto_per_min > 0 ? (
                        <span className="piggy-rate-pill">
                          +{state.auto_per_min}/min
                        </span>
                      ) : (
                        <span className="muted-tag">Off</span>
                      )}
                    </div>
                    <div className="piggy-amount-readout">
                      <strong>{collectibleBank.toLocaleString()}</strong> /{' '}
                      {state.bank_capacity.toLocaleString()} CXP
                      {isBankFull && (
                        <span className="bank-full-tag"> &bull; FULL!</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`btn-compact btn-with-icon ${
                      collectibleBank > 0
                        ? 'btn-primary piggy-collect-pulse'
                        : 'btn-secondary'
                    }`}
                    disabled={collectibleBank <= 0 || busyShop}
                    onClick={() => void handleCollectBank()}
                  >
                    {collectibleBank > 0 ? (
                      <>
                        <CyberIcon name="cxp-coin" size={15} />
                        <span>Collect +{collectibleBank.toLocaleString()}</span>
                      </>
                    ) : (
                      <span>Empty</span>
                    )}
                  </button>
                </div>

                <div className="piggy-meter-track" aria-hidden="true">
                  <div
                    className="piggy-meter-fill"
                    style={{ width: `${bankFillPct}%` }}
                  />
                </div>
              </section>

              {/* Desktop Symmetrical Companion Card: Reactor Telemetry & Milestones */}
              <section className="panel-card cyber-bracket-card clicker-desktop-telemetry">
                <div className="row-between">
                  <h3 className="sub-heading icon-inline-row">
                    <CyberIcon name="bolt" size={17} />
                    <span>Button Telemetry</span>
                  </h3>
                  <button
                    type="button"
                    className="bento-modal-trigger"
                    onClick={() => setMilestonesOpen(true)}
                  >
                    <CyberIcon name="trophy" size={13} />
                    <span>
                      Milestones ({state.claimed_milestones.length}/
                      {catalog.milestones.length})
                    </span>
                  </button>
                </div>

                <div className="build-tile-stats-grid">
                  <div className="build-mini-stat">
                    <span>Tap Power</span>
                    <strong>+{state.tap_power} CXP</strong>
                  </div>
                  <div className="build-mini-stat">
                    <span>3× Crit Luck</span>
                    <strong>{state.crit_pct}%</strong>
                  </div>
                  <div className="build-mini-stat">
                    <span>Capacitor</span>
                    <strong>
                      {Math.floor(liveEnergy)} / {state.max_energy}
                    </strong>
                  </div>
                  <div className="build-mini-stat">
                    <span>Total Taps</span>
                    <strong>{displayedTaps.toLocaleString()}</strong>
                  </div>
                </div>

                <p className="tiny-hint" style={{ marginBlockStart: 'auto' }}>
                  Active Style: <strong>{activeColorway.name}</strong> &bull;
                  Label: <strong>“{activeTitleObj.label}”</strong>
                </p>
              </section>
            </div>
          </div>
        )}
      </div>

      {/* ================= PAGE 2: MECHANICAL UPGRADES (STATIONARY BENTO + MILESTONES MODAL) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="clicker-tab-upgrades"
        className="bento-tabpanel"
        hidden={activePage !== 'upgrades'}
      >
        {activePage === 'upgrades' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <div className="row-between">
                <h2 className="section-heading icon-inline-row">
                  <CyberIcon name="bolt" size={20} />
                  <span>Clicker Upgrades</span>
                </h2>
                <button
                  type="button"
                  className="bento-modal-trigger"
                  onClick={() => setMilestonesOpen(true)}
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
                  [
                    'click',
                    'auto',
                    'bank',
                    'luck',
                    'capacitor',
                  ] as ClickerUpgradeTrackKey[]
                ).map((tKey) => {
                  const track = catalog.upgrades[tKey]
                  const lvlMap: Record<ClickerUpgradeTrackKey, number> = {
                    click: state.click_level,
                    auto: state.auto_level,
                    bank: state.bank_level,
                    luck: state.luck_level,
                    capacitor: state.capacitor_level,
                  }
                  const curLvl = lvlMap[tKey]
                  const curTier = track.tiers[curLvl]
                  const nextTier = track.tiers[curLvl + 1] ?? null
                  const canAfford = nextTier
                    ? displayedCxp >= nextTier.cost
                    : false

                  return (
                    <div key={tKey} className="upgrade-track-card">
                      <div className="row-between">
                        <div className="upgrade-track-title">
                          <span className="upgrade-icon">
                            <CyberTokenIcon token={track.icon} size={22} />
                          </span>
                          <div>
                            <strong>{track.name}</strong>
                            <div className="tiny-hint">
                              Lv.{curLvl}/{track.tiers.length - 1} •{' '}
                              {curTier.name}
                            </div>
                          </div>
                        </div>

                        <span className="upgrade-stat-badge">
                          {curTier.value}
                          {tKey === 'luck' ? '%' : ''}{' '}
                          {tKey === 'luck' ? '3× Crit' : track.unit}
                        </span>
                      </div>

                      <p className="upgrade-desc">{track.description}</p>

                      <div className="upgrade-pips-row" aria-hidden="true">
                        {track.tiers.slice(1).map((t) => (
                          <span
                            key={t.level}
                            className={`upgrade-pip ${curLvl >= t.level ? 'filled' : ''}`}
                          />
                        ))}
                      </div>

                      {nextTier ? (
                        <button
                          type="button"
                          className={`btn-wide ${
                            canAfford ? 'btn-primary' : 'btn-secondary'
                          }`}
                          disabled={!canAfford || busyShop}
                          onClick={() => void handleBuyUpgrade(tKey)}
                        >
                          {canAfford
                            ? `Upgrade → ${nextTier.name} (${nextTier.value} ${track.unit}) • ${nextTier.cost.toLocaleString()} CXP`
                            : `Need ${nextTier.cost.toLocaleString()} CXP • ${nextTier.name}`}
                        </button>
                      ) : (
                        <div className="maxed-pill-banner icon-inline-row">
                          <CyberIcon name="sparkle" size={14} />
                          <span>MAX LEVEL UNLOCKED</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 3: DECORATIVE COLORWAYS, FX, SFX & ENGRAVINGS (STATIONARY BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="clicker-tab-style"
        className="bento-tabpanel"
        hidden={activePage !== 'style'}
      >
        {activePage === 'style' && (
          <section className="panel-card cyber-bracket-card bento-card bento-card-expand">
            <div className="bento-card-header">
              <h2 className="section-heading icon-inline-row">
                <CyberIcon name="palette" size={20} />
                <span>Button Style &amp; FX</span>
              </h2>

              <div className="filter-scroll-row">
                {(
                  [
                    [
                      'colorway',
                      `Colorways (${state.unlocked_colorways.length}/${catalog.colorways.length})`,
                      'palette',
                    ],
                    [
                      'particle',
                      `Glitter FX (${state.unlocked_particles.length}/${catalog.particles.length})`,
                      'sparkle',
                    ],
                    [
                      'sfx',
                      `Synth SFX (${state.unlocked_sfx.length}/${catalog.sfx.length})`,
                      'speaker',
                    ],
                    [
                      'title',
                      `Labels (${state.unlocked_titles.length}/${catalog.titles.length})`,
                      'ticket',
                    ],
                  ] as const
                ).map(([catKey, lbl, cIcon]) => (
                  <button
                    key={catKey}
                    type="button"
                    className={`mini-filter-btn btn-with-icon ${
                      styleCategory === catKey ? 'active' : ''
                    }`}
                    onClick={() => {
                      triggerHaptic('select')
                      setStyleCategory(catKey)
                    }}
                  >
                    <CyberIcon name={cIcon} size={14} />
                    <span>{lbl}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="bento-scroll-body">
              {styleCategory === 'colorway' && (
                <div className="cosmetic-grid">
                  {catalog.colorways.map((cw) => {
                    const owned = state.unlocked_colorways.includes(cw.key)
                    const equipped = state.equipped_colorway === cw.key
                    const canAfford = displayedCxp >= cw.cost
                    return (
                      <div
                        key={cw.key}
                        className={`cosmetic-item-card ${equipped ? 'is-equipped' : ''}`}
                      >
                        <div className="cosmetic-preview-row">
                          <span
                            className="mini-button-swatch"
                            style={{
                              background: cw.top_grad,
                              boxShadow: `0 4px 0 ${cw.rim_color}, 0 0 12px ${cw.glow_color}`,
                            }}
                            aria-hidden="true"
                          />
                          <div className="cosmetic-meta">
                            <strong>{cw.name}</strong>
                            <span className="tiny-hint">{cw.tagline}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          className={`btn-wide btn-compact ${
                            equipped
                              ? 'btn-secondary'
                              : owned || canAfford
                                ? 'btn-primary'
                                : 'btn-secondary'
                          }`}
                          disabled={
                            equipped || (!owned && !canAfford) || busyShop
                          }
                          onClick={() =>
                            void handleCosmeticAction('colorway', cw.key)
                          }
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip Colorway'
                              : `Unlock • ${cw.cost.toLocaleString()} CXP`}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {styleCategory === 'particle' && (
                <div className="cosmetic-grid">
                  {catalog.particles.map((pk) => {
                    const owned = state.unlocked_particles.includes(pk.key)
                    const equipped = state.equipped_particle === pk.key
                    const canAfford = displayedCxp >= pk.cost
                    return (
                      <div
                        key={pk.key}
                        className={`cosmetic-item-card ${equipped ? 'is-equipped' : ''}`}
                      >
                        <div className="cosmetic-preview-row">
                          <span className="cosmetic-big-icon">
                            <CyberTokenIcon
                              token={pk.icon}
                              fallback="sparkle"
                              size={24}
                            />
                          </span>
                          <div className="cosmetic-meta">
                            <strong>{pk.name}</strong>
                            <span className="tiny-hint">{pk.tagline}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn-wide btn-compact ${
                            equipped
                              ? 'btn-secondary'
                              : owned || canAfford
                                ? 'btn-primary'
                                : 'btn-secondary'
                          }`}
                          disabled={
                            equipped || (!owned && !canAfford) || busyShop
                          }
                          onClick={() =>
                            void handleCosmeticAction('particle', pk.key)
                          }
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip FX'
                              : `Unlock • ${pk.cost.toLocaleString()} CXP`}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {styleCategory === 'sfx' && (
                <div className="cosmetic-grid">
                  {catalog.sfx.map((sk) => {
                    const owned = state.unlocked_sfx.includes(sk.key)
                    const equipped = state.equipped_sfx === sk.key
                    const canAfford = displayedCxp >= sk.cost
                    return (
                      <div
                        key={sk.key}
                        className={`cosmetic-item-card ${equipped ? 'is-equipped' : ''}`}
                      >
                        <div className="cosmetic-preview-row">
                          <span className="cosmetic-big-icon">
                            <CyberTokenIcon
                              token={sk.icon}
                              fallback="speaker"
                              size={24}
                            />
                          </span>
                          <div className="cosmetic-meta">
                            <strong>{sk.name}</strong>
                            <span className="tiny-hint">{sk.tagline}</span>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary btn-xs btn-with-icon"
                            onClick={() => playClickerSynth(sk.key, 3, 'tap')}
                          >
                            <CyberIcon name="play" size={12} />
                            <span>Test</span>
                          </button>
                        </div>
                        <button
                          type="button"
                          className={`btn-wide btn-compact ${
                            equipped
                              ? 'btn-secondary'
                              : owned || canAfford
                                ? 'btn-primary'
                                : 'btn-secondary'
                          }`}
                          disabled={
                            equipped || (!owned && !canAfford) || busyShop
                          }
                          onClick={() =>
                            void handleCosmeticAction('sfx', sk.key)
                          }
                        >
                          {equipped
                            ? 'Equipped'
                            : owned
                              ? 'Equip Sound'
                              : `Unlock • ${sk.cost.toLocaleString()} CXP`}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {styleCategory === 'title' && (
                <div className="cosmetic-grid">
                  {catalog.titles.map((tk) => {
                    const owned = state.unlocked_titles.includes(tk.key)
                    const equipped = state.equipped_title === tk.key
                    const canAfford = displayedCxp >= tk.cost
                    return (
                      <div
                        key={tk.key}
                        className={`cosmetic-item-card ${equipped ? 'is-equipped' : ''}`}
                      >
                        <div className="row-between">
                          <strong className="engraving-preview-pill">
                            “{tk.label}”
                          </strong>
                          <button
                            type="button"
                            className={`btn-compact ${
                              equipped
                                ? 'btn-secondary'
                                : owned || canAfford
                                  ? 'btn-primary'
                                  : 'btn-secondary'
                            }`}
                            disabled={
                              equipped || (!owned && !canAfford) || busyShop
                            }
                            onClick={() =>
                              void handleCosmeticAction('title', tk.key)
                            }
                          >
                            {equipped
                              ? 'Active'
                              : owned
                                ? 'Equip'
                                : `${tk.cost.toLocaleString()} CXP`}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* ================= PAGE 4: CXP CLICKER LEADERBOARD (CENTERED BENTO) ================= */}
      <div
        role="tabpanel"
        aria-labelledby="clicker-tab-ranks"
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
                    <span>CXP Clicker Leaderboard</span>
                  </h2>
                  <span className="pill-badge">
                    {boot.leaderboard.length} Clickers
                  </span>
                </div>
              </div>
              {boot.leaderboard.length === 0 ? (
                <p className="empty-hint">
                  No taps recorded yet — smash the Big Dumb Button!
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
                          {row.total_taps.toLocaleString()} taps &bull;{' '}
                          {row.total_crits.toLocaleString()} crits
                        </div>
                      </div>
                      <div className="lb-record">
                        <strong>
                          +{row.total_earned_cxp.toLocaleString()} CXP
                        </strong>
                        <span>Lvl {row.level}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* ================= MODAL: CLICKER BONUS MILESTONES ================= */}
      <CyberDialog
        open={milestonesOpen}
        onClose={() => setMilestonesOpen(false)}
        wide
        badge={
          <span className="pill-badge">
            {state.claimed_milestones.length}/{catalog.milestones.length}{' '}
            Unlocked
          </span>
        }
        title="Clicker Bonus Milestones"
      >
        <div className="milestones-grid">
          {catalog.milestones.map((ms) => {
            const unlocked = state.claimed_milestones.includes(ms.key)
            return (
              <div
                key={ms.key}
                className={`milestone-tile ${unlocked ? 'unlocked' : ''}`}
              >
                <span className="ms-icon">
                  <CyberTokenIcon
                    token={ms.icon}
                    fallback="medal"
                    size={20}
                  />
                </span>
                <div className="ms-body">
                  <strong>{ms.name}</strong>
                  <span className="tiny-hint">{ms.desc}</span>
                </div>
                <span className="ms-reward">+{ms.reward_cxp}</span>
              </div>
            )
          })}
        </div>
      </CyberDialog>
    </div>
  )
}
