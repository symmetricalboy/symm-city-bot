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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '')
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${alpha})`
  }
  return `rgba(7, 11, 20, ${alpha})`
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
    const startTime = performance.now()

    // Stateful simulations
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
    let graphNodes: Array<{
      x: number
      y: number
      vx: number
      vy: number
      r: number
      cIdx: number
    }> = []
    let circuitTraces: Array<{
      pts: Array<[number, number]>
      speed: number
      phase: number
      cIdx: number
    }> = []

    const initSimState = () => {
      const colW = preview ? 12 : 20
      const cols = Math.max(8, Math.ceil(width / colW))
      matrixDrops = Array.from({ length: cols }, () => Math.random() * height)
      matrixSpeeds = Array.from({ length: cols }, () => 0.7 + Math.random() * 1.4)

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

      const nodeCount = preview ? 24 : 58
      graphNodes = Array.from({ length: nodeCount }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * (preview ? 0.45 : 0.65),
        vy: (Math.random() - 0.5) * (preview ? 0.45 : 0.65),
        r: (preview ? 1.5 : 2.2) + Math.random() * 1.4,
        cIdx: Math.floor(Math.random() * 3),
      }))

      // Deterministic 45/90-degree PCB circuit paths
      const traceCount = preview ? 14 : 34
      const step = preview ? 20 : 38
      circuitTraces = Array.from({ length: traceCount }, (_, idx) => {
        const pts: Array<[number, number]> = []
        let cx = Math.floor((Math.random() * width) / step) * step
        let cy = Math.floor((Math.random() * height) / step) * step
        pts.push([cx, cy])
        const dirs: Array<[number, number]> = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ]
        const segs = preview ? 4 : 6
        for (let s = 0; s < segs; s++) {
          const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)]
          const len = (1 + Math.floor(Math.random() * 3)) * step
          cx = Math.max(0, Math.min(width, cx + dx * len))
          cy = Math.max(0, Math.min(height, cy + dy * len))
          pts.push([cx, cy])
        }
        return {
          pts,
          speed: 0.22 + Math.random() * 0.35,
          phase: (idx * 0.37) % 1,
          cIdx: idx % 3,
        }
      })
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
      const colors = [pal.accent, pal.secondary, pal.gold]

      // -----------------------------------------------------------------
      // 1. cyber_skyline — 3D Perspective Wireframe Terrain & Horizon Grid
      // -----------------------------------------------------------------
      if (bgKey === 'cyber_skyline') {
        const g = ctx.createLinearGradient(0, 0, 0, height)
        g.addColorStop(0, pal.bg)
        g.addColorStop(0.5, hexToRgba(pal.accent, 0.08))
        g.addColorStop(1, pal.bg)
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)
        ctx.fillStyle = g
        ctx.fillRect(0, 0, width, height)

        const horizonY = height * 0.46
        const cx = width * 0.5

        ctx.fillStyle = pal.accent
        for (let i = 0; i < (preview ? 18 : 48); i++) {
          const sx = ((i * 197.3) % 1) * width
          const sy = ((i * 83.7) % 1) * horizonY * 0.9
          ctx.globalAlpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + i))
          ctx.fillRect(sx, sy, 1.5, 1.5)
        }
        ctx.globalAlpha = 1

        const bloom = ctx.createRadialGradient(
          cx,
          horizonY,
          4,
          cx,
          horizonY,
          width * 0.55,
        )
        bloom.addColorStop(0, hexToRgba(pal.accent, 0.28))
        bloom.addColorStop(0.45, hexToRgba(pal.secondary, 0.12))
        bloom.addColorStop(1, 'transparent')
        ctx.fillStyle = bloom
        ctx.fillRect(0, 0, width, height)

        for (let L = 0; L < 2; L++) {
          ctx.beginPath()
          const baseH = horizonY - (L === 0 ? height * 0.02 : height * 0.06)
          const amp = height * (L === 0 ? 0.08 : 0.05)
          const steps = preview ? 28 : 64
          for (let i = 0; i <= steps; i++) {
            const u = i / steps
            const x = u * width
            const env = Math.pow(Math.abs(u - 0.5) * 2, 1.15)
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
      // 2. matrix_rain — Colorway-Adaptive Digital Rain
      // -----------------------------------------------------------------
      else if (bgKey === 'matrix_rain') {
        ctx.fillStyle = hexToRgba(pal.bg, 0.16)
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

          ctx.fillStyle = '#ffffff'
          ctx.globalAlpha = 0.9
          ctx.fillText(ch, x, y)

          const ch2 =
            MATRIX_CHARS[
              Math.floor((t * 11 + i * 13 + y * 0.03) % MATRIX_CHARS.length)
            ]
          ctx.fillStyle = i % 5 === 0 ? pal.secondary : pal.accent
          ctx.globalAlpha = 0.72
          ctx.fillText(ch2, x, y - colW)

          matrixDrops[i] += (preview ? 1.8 : 2.5) * matrixSpeeds[i]
          if (matrixDrops[i] > height + colW * 2 && Math.random() > 0.96) {
            matrixDrops[i] = -colW * Math.random() * 4
          }
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 3. starfield_warp — 3D Hyperspace Starfield (Colorway-Adaptive)
      // -----------------------------------------------------------------
      else if (bgKey === 'starfield_warp') {
        ctx.fillStyle = hexToRgba(pal.bg, 0.28)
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
      // 4. cyber_circuit — Neural Circuitry (45°/90° PCB + Zipping Pulses)
      // -----------------------------------------------------------------
      else if (bgKey === 'cyber_circuit') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        for (const tr of circuitTraces) {
          const col = colors[tr.cIdx]
          ctx.beginPath()
          tr.pts.forEach(([px, py], idx) => {
            if (idx === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          })
          ctx.strokeStyle = col
          ctx.globalAlpha = 0.2
          ctx.lineWidth = preview ? 1.1 : 1.5
          ctx.stroke()

          // Glowing solder vias at endpoints
          const [sx, sy] = tr.pts[0]
          const [ex, ey] = tr.pts[tr.pts.length - 1]
          ctx.fillStyle = col
          ctx.globalAlpha = 0.45
          ctx.beginPath()
          ctx.arc(sx, sy, preview ? 2 : 3, 0, Math.PI * 2)
          ctx.arc(ex, ey, preview ? 2 : 3, 0, Math.PI * 2)
          ctx.fill()

          // Smoothly zipping data pulse along the segmented path
          const segCount = tr.pts.length - 1
          if (segCount > 0) {
            const prog = ((t * tr.speed + tr.phase) % 1) * segCount
            const segIdx = Math.min(segCount - 1, Math.floor(prog))
            const localT = prog - segIdx
            const [x1, y1] = tr.pts[segIdx]
            const [x2, y2] = tr.pts[segIdx + 1]
            const px = x1 + (x2 - x1) * localT
            const py = y1 + (y2 - y1) * localT

            ctx.fillStyle = '#ffffff'
            ctx.globalAlpha = 0.95
            ctx.beginPath()
            ctx.arc(px, py, preview ? 2.2 : 3.2, 0, Math.PI * 2)
            ctx.fill()

            ctx.strokeStyle = col
            ctx.globalAlpha = 0.75
            ctx.lineWidth = preview ? 2 : 2.8
            ctx.beginPath()
            const tailT = Math.max(0, localT - 0.35)
            ctx.moveTo(x1 + (x2 - x1) * tailT, y1 + (y2 - y1) * tailT)
            ctx.lineTo(px, py)
            ctx.stroke()
          }
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 5. synth_sunset — Silky-Smooth Colorway-Adaptive Outrun Horizon
      // -----------------------------------------------------------------
      else if (bgKey === 'synth_sunset') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const horizonY = height * 0.56
        const sunR = Math.min(width, height) * (preview ? 0.31 : 0.21)
        const sunCy = horizonY - sunR * 0.22

        // Sky horizon glow
        const skyGlow = ctx.createRadialGradient(
          cx,
          horizonY,
          sunR * 0.2,
          cx,
          horizonY,
          width * 0.65,
        )
        skyGlow.addColorStop(0, hexToRgba(pal.accent, 0.32))
        skyGlow.addColorStop(0.5, hexToRgba(pal.secondary, 0.14))
        skyGlow.addColorStop(1, 'transparent')
        ctx.fillStyle = skyGlow
        ctx.fillRect(0, 0, width, horizonY)

        // Smooth sliced vector sun (continuous phase² interpolation — zero stutter!)
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, sunCy, sunR, 0, Math.PI * 2)
        ctx.clip()

        const sunGrad = ctx.createLinearGradient(
          cx,
          sunCy - sunR,
          cx,
          sunCy + sunR,
        )
        sunGrad.addColorStop(0, pal.gold)
        sunGrad.addColorStop(0.55, pal.accent)
        sunGrad.addColorStop(1, pal.secondary)
        ctx.fillStyle = sunGrad
        ctx.fillRect(cx - sunR, sunCy - sunR, sunR * 2, sunR * 2)

        // Smooth continuous scan-slices gliding downward cleanly
        ctx.fillStyle = pal.bg
        const sliceCount = 7
        const sliceOffset = (t * 0.42) % 1
        for (let k = 0; k < sliceCount; k++) {
          const p = (k + sliceOffset) / sliceCount // smoothly 0 -> 1
          const y = sunCy - sunR * 0.05 + p * p * (sunR * 1.12)
          const h = Math.max(0.5, p * p * (sunR * 0.13))
          ctx.fillRect(cx - sunR, y, sunR * 2, h)
        }
        ctx.restore()

        // Twin flanking wireframe mountain silhouettes
        ctx.beginPath()
        const mSteps = preview ? 24 : 56
        for (let i = 0; i <= mSteps; i++) {
          const u = i / mSteps
          const x = u * width
          const flank = Math.pow(Math.abs(u - 0.5) * 2, 1.6)
          const h =
            (Math.abs(Math.sin(u * 13 + 0.6)) * 0.6 +
              Math.abs(Math.sin(u * 27 - 1.1)) * 0.4) *
            height *
            0.14 *
            flank
          const y = horizonY - h
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.lineTo(width, horizonY)
        ctx.lineTo(0, horizonY)
        ctx.closePath()
        ctx.fillStyle = pal.bg
        ctx.fill()
        ctx.strokeStyle = pal.secondary
        ctx.globalAlpha = 0.65
        ctx.lineWidth = 1.4
        ctx.stroke()
        ctx.globalAlpha = 1

        // Crisp scrolling 3D laser grid below horizon
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, horizonY, width, height - horizonY)
        ctx.clip()
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, horizonY, width, height - horizonY)

        // Glowing horizon line
        ctx.strokeStyle = pal.accent
        ctx.globalAlpha = 0.85
        ctx.lineWidth = 1.8
        ctx.beginPath()
        ctx.moveTo(0, horizonY)
        ctx.lineTo(width, horizonY)
        ctx.stroke()

        const vCols = preview ? 10 : 20
        ctx.strokeStyle = pal.accent
        for (let i = -vCols; i <= vCols; i++) {
          ctx.beginPath()
          ctx.moveTo(cx + i * 7, horizonY)
          ctx.lineTo(cx + i * (width / (vCols * 0.5)), height)
          ctx.globalAlpha = 0.34
          ctx.lineWidth = 1.1
          ctx.stroke()
        }

        const rows = preview ? 9 : 16
        const spd = (t * 0.42) % 1
        for (let j = 0; j < rows; j++) {
          const f = (j + spd) / rows
          const y = horizonY + f * f * (height - horizonY)
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(width, y)
          ctx.strokeStyle = j % 2 === 0 ? pal.accent : pal.secondary
          ctx.globalAlpha = 0.14 + f * f * 0.5
          ctx.lineWidth = 1.15
          ctx.stroke()
        }
        ctx.restore()
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 6. aurora_ribbons — Colorway-Adaptive Trigonometric Light Curtains
      // -----------------------------------------------------------------
      else if (bgKey === 'aurora_ribbons') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        const ribbons = [
          { color: pal.accent, amp: 0.14, freq: 2.2, speed: 0.55, yBase: 0.36 },
          { color: pal.secondary, amp: 0.17, freq: 1.7, speed: -0.42, yBase: 0.52 },
          { color: pal.gold, amp: 0.12, freq: 2.9, speed: 0.38, yBase: 0.66 },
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
          lg.addColorStop(0, hexToRgba(rb.color, 0.28))
          lg.addColorStop(0.55, hexToRgba(rb.color, 0.08))
          lg.addColorStop(1, 'transparent')
          ctx.fillStyle = lg
          ctx.fill()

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
      // 7. wave_lattice — 3D Undulating Holographic Sine-Surface Terrain
      // -----------------------------------------------------------------
      else if (bgKey === 'wave_lattice') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const rows = preview ? 12 : 22
        const cols = preview ? 18 : 34
        const cx = width * 0.5

        for (let r = 0; r < rows; r++) {
          const depth = (r + 1) / rows // 0 (far) -> 1 (near)
          const persp = 0.35 + depth * 0.95
          const baseY = height * 0.24 + Math.pow(depth, 1.35) * (height * 0.72)

          ctx.beginPath()
          for (let c = 0; c <= cols; c++) {
            const u = c / cols - 0.5
            const x = cx + u * width * 1.15 * persp
            const elev =
              (Math.sin(u * 10 + t * 1.3 + r * 0.45) * 0.6 +
                Math.cos(u * 18 - t * 0.9 + r * 0.7) * 0.4) *
              (height * 0.055) *
              depth
            const y = baseY - elev
            if (c === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.strokeStyle = r % 3 === 0 ? pal.secondary : pal.accent
          ctx.globalAlpha = 0.1 + depth * 0.48
          ctx.lineWidth = 0.9 + depth * 1.1
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 8. hex_pulse — Hexagonal Neural Mesh + Concentric Energy Waves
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
            const wave = 0.5 + 0.5 * Math.sin(dist * 0.022 - t * 2.4)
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
      // 9. orbital_constellation — Drifting Cyber-Nodes & Laser Edges
      // -----------------------------------------------------------------
      else if (bgKey === 'orbital_constellation') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const maxDist = preview ? 68 : 155

        for (const n of graphNodes) {
          n.x += n.vx
          n.y += n.vy
          if (n.x < 0 || n.x > width) n.vx *= -1
          if (n.y < 0 || n.y > height) n.vy *= -1
        }

        // Dynamic edges
        for (let i = 0; i < graphNodes.length; i++) {
          const a = graphNodes[i]
          for (let j = i + 1; j < graphNodes.length; j++) {
            const b = graphNodes[j]
            const d = Math.hypot(a.x - b.x, a.y - b.y)
            if (d < maxDist) {
              const frac = 1 - d / maxDist
              ctx.beginPath()
              ctx.moveTo(a.x, a.y)
              ctx.lineTo(b.x, b.y)
              ctx.strokeStyle =
                (i + j) % 2 === 0 ? pal.accent : pal.secondary
              ctx.globalAlpha = frac * 0.45
              ctx.lineWidth = 0.8 + frac * 1.1
              ctx.stroke()
            }
          }
        }

        // Glowing nodes
        for (const n of graphNodes) {
          ctx.fillStyle = colors[n.cIdx]
          ctx.globalAlpha = 0.88
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 10. plasma_nebula — Trigonometric Flow-Field Neon Filaments
      // -----------------------------------------------------------------
      else if (bgKey === 'plasma_nebula') {
        ctx.fillStyle = hexToRgba(pal.bg, 0.09)
        ctx.fillRect(0, 0, width, height)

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
          ctx.globalAlpha = 0.58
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
      // 11. lissajous_loom — Harmonic Oscillator Neon Ribbons
      // -----------------------------------------------------------------
      else if (bgKey === 'lissajous_loom') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const rx = width * (preview ? 0.4 : 0.36)
        const ry = height * (preview ? 0.38 : 0.36)
        const curves = [
          { a: 3, b: 2, phase: t * 0.45, color: pal.accent },
          { a: 5, b: 4, phase: -t * 0.32 + 1.2, color: pal.secondary },
          { a: 4, b: 3, phase: t * 0.25 + 2.4, color: pal.gold },
        ]
        const steps = preview ? 140 : 260
        for (const cv of curves) {
          ctx.beginPath()
          for (let i = 0; i <= steps; i++) {
            const u = (i / steps) * Math.PI * 2
            const x = cx + Math.sin(cv.a * u + cv.phase) * rx
            const y = cy + Math.sin(cv.b * u) * ry
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.strokeStyle = cv.color
          ctx.globalAlpha = 0.42
          ctx.lineWidth = preview ? 1.2 : 1.6
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 12. prismatic_vortex — Symmetry Singularity (E8 Sacred Geometry)
      // -----------------------------------------------------------------
      else {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const maxR = Math.min(width, height) * (preview ? 0.44 : 0.42)

        const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 1.15)
        cg.addColorStop(0, hexToRgba(pal.accent, 0.22))
        cg.addColorStop(0.5, hexToRgba(pal.secondary, 0.1))
        cg.addColorStop(1, 'transparent')
        ctx.fillStyle = cg
        ctx.fillRect(0, 0, width, height)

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

          ctx.fillStyle = '#ffffff'
          ctx.globalAlpha = 0.85
          for (const [vx, vy] of pts) {
            ctx.beginPath()
            ctx.arc(vx, vy, preview ? 1.6 : 2.4, 0, Math.PI * 2)
            ctx.fill()
          }
        }

        const orbCount = preview ? 14 : 28
        for (let k = 0; k < orbCount; k++) {
          const phi = k * 2.39996 + t * 0.35
          const rr = Math.sqrt((k + 1) / orbCount) * maxR * 1.15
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

    const initPal = readThemePalette(document.documentElement)
    ctx.fillStyle = initPal.bg
    ctx.fillRect(0, 0, width, height)

    if (paused || reduceMotion) {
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
