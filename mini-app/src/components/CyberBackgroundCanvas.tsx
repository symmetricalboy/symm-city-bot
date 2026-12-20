import { useEffect, useRef } from 'react'

interface CyberBackgroundCanvasProps {
  bgKey: string
  paused?: boolean
  preview?: boolean
  className?: string
}

function readThemePalette(el: HTMLElement | null) {
  const cs = getComputedStyle(el || document.documentElement)
  const bg = cs.getPropertyValue('--app-bg').trim() || '#070b14'
  const accent = cs.getPropertyValue('--accent').trim() || '#38bdf8'
  const secondary = cs.getPropertyValue('--accent-secondary').trim() || '#a78bfa'
  const gold = cs.getPropertyValue('--gold-color').trim() || '#fbbf24'
  return { bg, accent, secondary, gold }
}

const MATRIX_CHARS = '0123456789ABCDEFΣΔΦΩΨΛΞ◈◇✦'

export function CyberBackgroundCanvas({
  bgKey,
  paused = false,
  preview = false,
  className = '',
}: CyberBackgroundCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return

    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    let width = 1
    let height = 1
    let dpr = 1
    let rafId = 0
    let startTime = performance.now()

    // Persistent state for stateful simulations (matrix rain, starfield, flow particles)
    let matrixDrops: number[] = []
    let matrixSpeeds: number[] = []
    let stars: Array<{ x: number; y: number; z: number; hue: number }> = []
    let flowParticles: Array<{
      x: number
      y: number
      age: number
      maxAge: number
      colorIdx: number
    }> = []

    const initSimState = () => {
      const colW = preview ? 12 : 20
      const cols = Math.max(8, Math.ceil(width / colW))
      matrixDrops = Array.from({ length: cols }, () => Math.random() * height)
      matrixSpeeds = Array.from({ length: cols }, () => 0.7 + Math.random() * 1.45)

      const starCount = preview ? 75 : 220
      stars = Array.from({ length: starCount }, () => ({
        x: (Math.random() - 0.5) * 2,
        y: (Math.random() - 0.5) * 2,
        z: Math.random(),
        hue: Math.random(),
      }))

      const pCount = preview ? 55 : 160
      flowParticles = Array.from({ length: pCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        age: Math.random() * 120,
        maxAge: 90 + Math.random() * 110,
        colorIdx: Math.floor(Math.random() * 3),
      }))
    }

    const resize = () => {
      const rect = preview
        ? canvas.parentElement?.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight }
      width = Math.max(64, Math.floor(rect?.width || window.innerWidth))
      height = Math.max(64, Math.floor(rect?.height || window.innerHeight))
      dpr = preview ? 1 : Math.min(1.5, window.devicePixelRatio || 1)
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      initSimState()
    }

    resize()
    let ro: ResizeObserver | null = null
    if (preview && canvas.parentElement && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resize)
      ro.observe(canvas.parentElement)
    } else if (!preview) {
      window.addEventListener('resize', resize)
    }

    const drawFrame = (now: number) => {
      const t = (now - startTime) * 0.001
      const pal = readThemePalette(document.documentElement)

      // -----------------------------------------------------------------
      // 1. cyber_skyline — 3D Perspective Wireframe Terrain & Horizon Grid
      // -----------------------------------------------------------------
      if (bgKey === 'cyber_skyline') {
        const g = ctx.createLinearGradient(0, 0, 0, height)
        g.addColorStop(0, pal.bg)
        g.addColorStop(0.52, '#071120')
        g.addColorStop(1, '#040812')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, width, height)

        const horizonY = height * 0.46
        const cx = width * 0.5

        // Subtle zenith stars
        ctx.fillStyle = pal.accent
        for (let i = 0; i < (preview ? 18 : 48); i++) {
          const sx = ((i * 197.3) % 1) * width
          const sy = ((i * 83.7) % 1) * horizonY * 0.9
          const tw = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + i))
          ctx.globalAlpha = tw
          ctx.fillRect(sx, sy, 1.5, 1.5)
        }
        ctx.globalAlpha = 1

        // Horizon atmospheric bloom
        const bloom = ctx.createRadialGradient(
          cx,
          horizonY,
          4,
          cx,
          horizonY,
          width * 0.55,
        )
        bloom.addColorStop(0, pal.accent + '44')
        bloom.addColorStop(0.45, pal.secondary + '18')
        bloom.addColorStop(1, 'transparent')
        ctx.fillStyle = bloom
        ctx.fillRect(0, 0, width, height)

        // Procedural wireframe mountain ridges along horizon
        const layers = 2
        for (let L = 0; L < layers; L++) {
          ctx.beginPath()
          const baseH = horizonY - (L === 0 ? height * 0.02 : height * 0.06)
          const amp = height * (L === 0 ? 0.08 : 0.05)
          const steps = preview ? 28 : 64
          for (let i = 0; i <= steps; i++) {
            const u = i / steps
            const x = u * width
            const distCenter = Math.abs(u - 0.5) * 2
            const env = Math.pow(distCenter, 1.15)
            const wave =
              Math.sin(u * 14 + L * 2.4 + t * 0.15) * 0.5 +
              Math.sin(u * 29 - L * 1.7) * 0.3 +
              Math.cos(u * 7 + t * 0.08) * 0.2
            const y = baseH - Math.abs(wave) * amp * (0.35 + env)
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.strokeStyle = L === 0 ? pal.accent : pal.secondary
          ctx.globalAlpha = L === 0 ? 0.5 : 0.3
          ctx.lineWidth = 1.4
          ctx.stroke()
        }
        ctx.globalAlpha = 1

        // 3D Perspective scrolling ground grid
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, horizonY, width, height - horizonY)
        ctx.clip()

        ctx.strokeStyle = pal.accent
        const vLines = preview ? 12 : 22
        for (let i = -vLines; i <= vLines; i++) {
          const xBottom = cx + i * (width / (vLines * 0.55))
          ctx.beginPath()
          ctx.moveTo(cx + i * 6, horizonY)
          ctx.lineTo(xBottom, height)
          ctx.globalAlpha = Math.max(0.06, 0.34 - Math.abs(i) / (vLines * 2.5))
          ctx.lineWidth = 1
          ctx.stroke()
        }

        const hCount = preview ? 10 : 18
        const speed = (t * 0.35) % 1
        for (let j = 0; j < hCount; j++) {
          const frac = (j + speed) / hCount
          const depth = frac * frac
          const y = horizonY + depth * (height - horizonY)
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(width, y)
          ctx.globalAlpha = 0.08 + depth * 0.38
          ctx.lineWidth = 1 + depth * 0.8
          ctx.stroke()
        }
        ctx.restore()
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 2. matrix_rain — #00FF00 Digital Rain
      // -----------------------------------------------------------------
      else if (bgKey === 'matrix_rain') {
        ctx.fillStyle = 'rgba(2, 10, 5, 0.16)'
        ctx.fillRect(0, 0, width, height)

        const colW = preview ? 12 : 20
        ctx.font = `700 ${preview ? 11 : 15}px ui-monospace, SFMono-Regular, Menlo, monospace`
        ctx.textAlign = 'center'

        for (let i = 0; i < matrixDrops.length; i++) {
          const x = i * colW + colW * 0.5
          const y = matrixDrops[i]
          const ch =
            MATRIX_CHARS[
              Math.floor((t * 14 + i * 7 + y * 0.05) % MATRIX_CHARS.length)
            ]

          // Glowing phosphor head
          ctx.fillStyle = '#c8ffd4'
          ctx.globalAlpha = 0.92
          ctx.fillText(ch, x, y)

          // Trailing bright emerald glyph directly behind
          const ch2 =
            MATRIX_CHARS[
              Math.floor((t * 11 + i * 13 + y * 0.03) % MATRIX_CHARS.length)
            ]
          ctx.fillStyle = '#00ff41'
          ctx.globalAlpha = 0.65
          ctx.fillText(ch2, x, y - colW)

          matrixDrops[i] += (preview ? 1.8 : 2.6) * matrixSpeeds[i]
          if (matrixDrops[i] > height + colW * 2 && Math.random() > 0.96) {
            matrixDrops[i] = -colW * Math.random() * 4
          }
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 3. starfield_warp — True 3D Perspective Hyperspace Starfield
      // -----------------------------------------------------------------
      else if (bgKey === 'starfield_warp') {
        ctx.fillStyle = 'rgba(4, 7, 16, 0.28)'
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const scale = Math.min(width, height) * 0.65
        const step = preview ? 0.012 : 0.0085

        for (let i = 0; i < stars.length; i++) {
          const s = stars[i]
          const prevZ = s.z
          s.z -= step
          if (s.z <= 0.02) {
            s.x = (Math.random() - 0.5) * 2
            s.y = (Math.random() - 0.5) * 2
            s.z = 1
            continue
          }
          const sx = cx + (s.x / s.z) * scale
          const sy = cy + (s.y / s.z) * scale
          const px = cx + (s.x / prevZ) * scale
          const py = cy + (s.y / prevZ) * scale

          if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) {
            s.z = 1
            continue
          }
          const bright = 1 - s.z
          ctx.beginPath()
          ctx.moveTo(px, py)
          ctx.lineTo(sx, sy)
          ctx.strokeStyle =
            s.hue > 0.66 ? pal.accent : s.hue > 0.33 ? pal.secondary : '#ffffff'
          ctx.globalAlpha = Math.min(1, bright * 1.15)
          ctx.lineWidth = 0.8 + bright * 2.1
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 4. synth_sunset — Outrun Sliced Vector Sun + Sine Mountains + Grid
      // -----------------------------------------------------------------
      else if (bgKey === 'synth_sunset') {
        const sky = ctx.createLinearGradient(0, 0, 0, height)
        sky.addColorStop(0, '#0d051c')
        sky.addColorStop(0.48, '#230a38')
        sky.addColorStop(0.55, '#3b0c42')
        sky.addColorStop(1, '#0b0416')
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const horizonY = height * 0.54
        const sunR = Math.min(width, height) * (preview ? 0.32 : 0.22)

        // Sliced retro sun
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, horizonY - sunR * 0.15, sunR, 0, Math.PI * 2)
        ctx.clip()

        const sunGrad = ctx.createLinearGradient(
          cx,
          horizonY - sunR * 1.15,
          cx,
          horizonY + sunR * 0.85,
        )
        sunGrad.addColorStop(0, '#fde047')
        sunGrad.addColorStop(0.45, '#ff6b35')
        sunGrad.addColorStop(1, '#f72585')
        ctx.fillStyle = sunGrad
        ctx.fillRect(cx - sunR, horizonY - sunR * 1.2, sunR * 2, sunR * 2.2)

        // Animated scanline cutouts across bottom half of sun
        ctx.fillStyle = '#230a38'
        const sliceShift = (t * 14) % 14
        for (let k = 0; k < 9; k++) {
          const sy = horizonY - sunR * 0.05 + k * 14 - sliceShift
          const sh = 1.5 + k * 0.65
          ctx.fillRect(cx - sunR, sy, sunR * 2, sh)
        }
        ctx.restore()

        // Scrolling neon magenta grid below horizon
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, horizonY, width, height - horizonY)
        ctx.clip()
        ctx.fillStyle = '#0c041a'
        ctx.fillRect(0, horizonY, width, height - horizonY)

        ctx.strokeStyle = '#ff2a85'
        const vCols = preview ? 10 : 20
        for (let i = -vCols; i <= vCols; i++) {
          ctx.beginPath()
          ctx.moveTo(cx + i * 7, horizonY)
          ctx.lineTo(cx + i * (width / (vCols * 0.5)), height)
          ctx.globalAlpha = 0.35
          ctx.lineWidth = 1.1
          ctx.stroke()
        }

        const rows = preview ? 9 : 16
        const spd = (t * 0.45) % 1
        for (let j = 0; j < rows; j++) {
          const f = (j + spd) / rows
          const y = horizonY + f * f * (height - horizonY)
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(width, y)
          ctx.strokeStyle = j % 2 === 0 ? '#00f0ff' : '#ff2a85'
          ctx.globalAlpha = 0.14 + f * f * 0.48
          ctx.lineWidth = 1.2
          ctx.stroke()
        }
        ctx.restore()
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 5. aurora_ribbons — Trigonometric Interference Light Curtains
      // -----------------------------------------------------------------
      else if (bgKey === 'aurora_ribbons') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        const ribbons = [
          { color: pal.accent, amp: 0.14, freq: 2.2, speed: 0.55, yBase: 0.36 },
          { color: pal.secondary, amp: 0.17, freq: 1.7, speed: -0.42, yBase: 0.52 },
          { color: '#14f195', amp: 0.12, freq: 2.9, speed: 0.38, yBase: 0.64 },
        ]
        const segs = preview ? 32 : 72
        for (const rb of ribbons) {
          ctx.beginPath()
          for (let i = 0; i <= segs; i++) {
            const u = i / segs
            const x = u * width
            const y =
              height * rb.yBase +
              Math.sin(u * Math.PI * rb.freq + t * rb.speed) * height * rb.amp +
              Math.cos(u * Math.PI * (rb.freq * 1.8) - t * rb.speed * 0.7) *
                height *
                (rb.amp * 0.42)
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.lineTo(width, height)
          ctx.lineTo(0, height)
          ctx.closePath()
          const lg = ctx.createLinearGradient(0, height * 0.15, 0, height)
          lg.addColorStop(0, rb.color + '48')
          lg.addColorStop(0.55, rb.color + '16')
          lg.addColorStop(1, 'transparent')
          ctx.fillStyle = lg
          ctx.fill()

          // Crisp glowing top edge wave
          ctx.beginPath()
          for (let i = 0; i <= segs; i++) {
            const u = i / segs
            const x = u * width
            const y =
              height * rb.yBase +
              Math.sin(u * Math.PI * rb.freq + t * rb.speed) * height * rb.amp +
              Math.cos(u * Math.PI * (rb.freq * 1.8) - t * rb.speed * 0.7) *
                height *
                (rb.amp * 0.42)
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.strokeStyle = rb.color
          ctx.globalAlpha = 0.55
          ctx.lineWidth = 1.6
          ctx.stroke()
          ctx.globalAlpha = 1
        }
        ctx.restore()
      }

      // -----------------------------------------------------------------
      // 6. hex_pulse — Mathematical Hexagonal Lattice + Radial Energy Waves
      // -----------------------------------------------------------------
      else if (bgKey === 'hex_pulse') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const r = preview ? 16 : 30
        const dx = r * 1.5
        const dy = r * Math.sqrt(3)
        const cx = width * 0.5
        const cy = height * 0.5
        const cols = Math.ceil(width / dx) + 2
        const rows = Math.ceil(height / dy) + 2

        for (let col = -1; col < cols; col++) {
          for (let row = -1; row < rows; row++) {
            const hx = col * dx
            const hy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5)
            const dist = Math.hypot(hx - cx, hy - cy)
            const wave =
              0.5 + 0.5 * Math.sin(dist * 0.022 - t * 2.4)
            const alpha = 0.07 + Math.pow(wave, 3) * 0.48

            ctx.beginPath()
            for (let k = 0; k < 6; k++) {
              const ang = (Math.PI / 3) * k
              const vx = hx + (r - 2) * Math.cos(ang)
              const vy = hy + (r - 2) * Math.sin(ang)
              if (k === 0) ctx.moveTo(vx, vy)
              else ctx.lineTo(vx, vy)
            }
            ctx.closePath()
            ctx.strokeStyle = wave > 0.65 ? pal.accent : pal.secondary
            ctx.globalAlpha = alpha
            ctx.lineWidth = wave > 0.72 ? 1.6 : 0.9
            ctx.stroke()

            if (wave > 0.88) {
              ctx.fillStyle = pal.accent
              ctx.globalAlpha = (wave - 0.88) * 1.4
              ctx.fill()
            }
          }
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 7. plasma_nebula — Trigonometric Flow-Field Neon Filaments
      // -----------------------------------------------------------------
      else if (bgKey === 'plasma_nebula') {
        ctx.fillStyle = 'rgba(6, 8, 18, 0.09)'
        ctx.fillRect(0, 0, width, height)

        const colors = [pal.accent, pal.secondary, pal.gold]
        const stepLen = preview ? 2.2 : 2.6

        for (let i = 0; i < flowParticles.length; i++) {
          const p = flowParticles[i]
          const angle =
            Math.sin(p.x * 0.0055 + t * 0.35) * Math.PI +
            Math.cos(p.y * 0.0055 - t * 0.28) * Math.PI
          const nx = p.x + Math.cos(angle) * stepLen
          const ny = p.y + Math.sin(angle) * stepLen

          ctx.beginPath()
          ctx.moveTo(p.x, p.y)
          ctx.lineTo(nx, ny)
          ctx.strokeStyle = colors[p.colorIdx]
          ctx.globalAlpha = 0.55
          ctx.lineWidth = preview ? 1.4 : 1.8
          ctx.stroke()

          p.x = nx
          p.y = ny
          p.age += 1
          if (
            p.age > p.maxAge ||
            p.x < 0 ||
            p.x > width ||
            p.y < 0 ||
            p.y > height
          ) {
            p.x = Math.random() * width
            p.y = Math.random() * height
            p.age = 0
          }
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 8. prismatic_vortex — Symmetry Singularity (E8 Sacred Geometry)
      // -----------------------------------------------------------------
      else {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const maxR = Math.min(width, height) * (preview ? 0.44 : 0.42)

        // Subtle core radial glow
        const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 1.15)
        cg.addColorStop(0, pal.accent + '36')
        cg.addColorStop(0.5, pal.secondary + '18')
        cg.addColorStop(1, 'transparent')
        ctx.fillStyle = cg
        ctx.fillRect(0, 0, width, height)

        // Concentric counter-rotating E8 / sacred geometry chord webs
        const ringSpecs = [
          { n: 12, radius: maxR * 0.95, rot: t * 0.14, color: pal.accent, step: 5 },
          { n: 10, radius: maxR * 0.72, rot: -t * 0.22, color: pal.secondary, step: 3 },
          { n: 8, radius: maxR * 0.48, rot: t * 0.34, color: pal.gold, step: 3 },
        ]

        for (const ring of ringSpecs) {
          const pts: Array<[number, number]> = []
          for (let i = 0; i < ring.n; i++) {
            const a = ring.rot + (Math.PI * 2 * i) / ring.n
            const pulse = 1 + 0.04 * Math.sin(t * 2 + i)
            pts.push([
              cx + Math.cos(a) * ring.radius * pulse,
              cy + Math.sin(a) * ring.radius * pulse,
            ])
          }

          // Outer polygon + inner star chords
          ctx.beginPath()
          for (let i = 0; i < ring.n; i++) {
            const [x1, y1] = pts[i]
            const [x2, y2] = pts[(i + 1) % ring.n]
            const [x3, y3] = pts[(i + ring.step) % ring.n]
            ctx.moveTo(x1, y1)
            ctx.lineTo(x2, y2)
            ctx.moveTo(x1, y1)
            ctx.lineTo(x3, y3)
          }
          ctx.strokeStyle = ring.color
          ctx.globalAlpha = 0.48
          ctx.lineWidth = preview ? 1 : 1.35
          ctx.stroke()

          // Glowing vertex nodes
          ctx.fillStyle = '#ffffff'
          ctx.globalAlpha = 0.85
          for (const [vx, vy] of pts) {
            ctx.beginPath()
            ctx.arc(vx, vy, preview ? 1.6 : 2.4, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        // Orbiting golden-ratio harmonic particles
        const orbCount = preview ? 14 : 28
        for (let k = 0; k < orbCount; k++) {
          const phi = k * 2.39996 + t * 0.35
          const rr = (Math.sqrt((k + 1) / orbCount) * maxR * 1.15)
          const ox = cx + Math.cos(phi) * rr
          const oy = cy + Math.sin(phi) * rr
          ctx.fillStyle = k % 2 === 0 ? pal.gold : pal.accent
          ctx.globalAlpha = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3 + k))
          ctx.beginPath()
          ctx.arc(ox, oy, preview ? 1.4 : 2.1, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
    }

    // Seed background solidly once before first trail frame
    const initPal = readThemePalette(document.documentElement)
    ctx.fillStyle = initPal.bg
    ctx.fillRect(0, 0, width, height)

    if (paused || reduceMotion) {
      // Draw a few frames so stateful sims (matrix/flow) look rich even when paused
      for (let f = 0; f < 18; f++) {
        drawFrame(startTime + f * 60)
      }
    } else {
      const loop = (now: number) => {
        if (!document.hidden) {
          drawFrame(now)
        }
        rafId = window.requestAnimationFrame(loop)
      }
      rafId = window.requestAnimationFrame(loop)
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      if (ro) ro.disconnect()
      if (!preview) window.removeEventListener('resize', resize)
    }
  }, [bgKey, paused, preview])

  return (
    <canvas
      ref={canvasRef}
      className={`cyber-bg-canvas ${className}`}
      aria-hidden="true"
    />
  )
}
