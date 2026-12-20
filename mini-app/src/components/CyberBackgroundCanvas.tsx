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

      // Clean 45/90-degree PCB circuit paths (no 180° backtracking, snapped to grid)
      const traceCount = preview ? 18 : 38
      const step = preview ? 16 : 36
      const colsGrid = Math.max(4, Math.floor(width / step))
      const rowsGrid = Math.max(4, Math.floor(height / step))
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
      circuitTraces = Array.from({ length: traceCount }, (_, idx) => {
        const pts: Array<[number, number]> = []
        let gx = 1 + Math.floor(Math.random() * Math.max(1, colsGrid - 2))
        let gy = 1 + Math.floor(Math.random() * Math.max(1, rowsGrid - 2))
        pts.push([gx * step, gy * step])
        let prevDx = 0
        let prevDy = 0
        const segs = preview ? 5 : 7
        for (let s = 0; s < segs; s++) {
          const valid = dirs.filter(([dx, dy]) => {
            if (dx === -prevDx && dy === -prevDy) return false
            const nx = gx + dx
            const ny = gy + dy
            return nx >= 0 && nx <= colsGrid && ny >= 0 && ny <= rowsGrid
          })
          if (valid.length === 0) break
          const [dx, dy] = valid[Math.floor(Math.random() * valid.length)]
          const maxSteps = preview ? 2 : 3
          let stepsTaken = 0
          const want = 1 + Math.floor(Math.random() * maxSteps)
          while (stepsTaken < want) {
            const nx = gx + dx
            const ny = gy + dy
            if (nx < 0 || nx > colsGrid || ny < 0 || ny > rowsGrid) break
            gx = nx
            gy = ny
            stepsTaken++
          }
          if (stepsTaken > 0) {
            pts.push([gx * step, gy * step])
            prevDx = dx
            prevDy = dy
          }
        }
        return {
          pts,
          speed: 0.24 + Math.random() * 0.34,
          phase: (idx * 0.37) % 1,
          cIdx: idx % 3,
        }
      })
    }

    const resize = () => {
      const rect = preview
        ? canvas.parentElement?.getBoundingClientRect()
        : { width: window.innerWidth, height: window.innerHeight }
      const fallbackW = preview ? 240 : window.innerWidth
      const fallbackH = preview ? 120 : window.innerHeight
      width = Math.max(64, Math.floor(rect && rect.width > 0 ? rect.width : fallbackW))
      height = Math.max(64, Math.floor(rect && rect.height > 0 ? rect.height : fallbackH))
      dpr = Math.min(1.5, window.devicePixelRatio || 1)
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
      const t = Math.max(0, (now - startTime) * 0.001)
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
          const hx = Math.sin(i * 127.1 + 311.7) * 43758.5453
          const hy = Math.sin(i * 269.5 + 183.3) * 43758.5453
          const sx = (hx - Math.floor(hx)) * width
          const sy = (hy - Math.floor(hy)) * horizonY * 0.88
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
          const amp = height * (preview ? (L === 0 ? 0.16 : 0.11) : (L === 0 ? 0.09 : 0.06))
          const steps = preview ? 32 : 64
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
          ctx.globalAlpha = preview ? (L === 0 ? 0.78 : 0.52) : (L === 0 ? 0.55 : 0.34)
          ctx.lineWidth = preview ? 1.6 : 1.4
          ctx.stroke()
        }
        ctx.globalAlpha = 1

        ctx.save()
        ctx.beginPath()
        ctx.rect(0, horizonY, width, height - horizonY)
        ctx.clip()

        ctx.strokeStyle = pal.accent
        const vLines = preview ? 10 : 22
        for (let i = -vLines; i <= vLines; i++) {
          const xBottom = cx + i * (width / (vLines * 0.52))
          ctx.beginPath()
          ctx.moveTo(cx + i * (preview ? 3.5 : 6), horizonY)
          ctx.lineTo(xBottom, height)
          ctx.globalAlpha = preview
            ? Math.max(0.16, 0.55 - Math.abs(i) / (vLines * 2.2))
            : Math.max(0.08, 0.36 - Math.abs(i) / (vLines * 2.5))
          ctx.lineWidth = preview ? 1.1 : 1
          ctx.stroke()
        }

        const hCount = preview ? 8 : 18
        const speed = (t * 0.35) % 1
        for (let j = 0; j < hCount; j++) {
          const frac = (j + speed) / hCount
          const depth = frac * frac
          const y = horizonY + depth * (height - horizonY)
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(width, y)
          ctx.globalAlpha = preview ? 0.18 + depth * 0.55 : 0.09 + depth * 0.4
          ctx.lineWidth = 1 + depth * 0.85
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
          ctx.globalAlpha = preview ? 0.45 : 0.28
          ctx.lineWidth = preview ? 1.4 : 1.6
          ctx.stroke()

          // Glowing solder vias at endpoints
          const [sx, sy] = tr.pts[0]
          const [ex, ey] = tr.pts[tr.pts.length - 1]
          ctx.fillStyle = col
          ctx.globalAlpha = preview ? 0.7 : 0.55
          ctx.beginPath()
          ctx.arc(sx, sy, preview ? 2.4 : 3.2, 0, Math.PI * 2)
          ctx.arc(ex, ey, preview ? 2.4 : 3.2, 0, Math.PI * 2)
          ctx.fill()

          // Smoothly zipping data pulse along the segmented path
          const segCount = tr.pts.length - 1
          if (segCount > 0) {
            const norm = (((t * tr.speed + tr.phase) % 1) + 1) % 1
            const prog = norm * segCount
            const segIdx = Math.max(0, Math.min(segCount - 1, Math.floor(prog)))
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
      // 5. quantum_tunnel — Infinite Twisting 3D Wireframe Wormhole
      // -----------------------------------------------------------------
      else if (bgKey === 'quantum_tunnel') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const maxR = Math.hypot(cx, cy) * 1.15
        const sides = 8
        const ringCount = preview ? 12 : 20
        const spd = (t * 0.42) % 1

        // Subtle vanishing-point glow
        const coreGlow = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.42)
        coreGlow.addColorStop(0, hexToRgba(pal.accent, 0.34))
        coreGlow.addColorStop(0.5, hexToRgba(pal.secondary, 0.12))
        coreGlow.addColorStop(1, 'transparent')
        ctx.fillStyle = coreGlow
        ctx.fillRect(0, 0, width, height)

        const rings: Array<Array<[number, number]>> = []

        for (let k = 0; k < ringCount; k++) {
          const frac = (k + spd) / ringCount // smoothly 0 (far) -> 1 (near)
          const depth = Math.pow(frac, 2.2)
          const rad = 6 + depth * maxR
          const twist = Math.sin(t * 0.55 - frac * 3.4) * 0.48 + t * 0.12
          const wobbleX = Math.sin(t * 0.7 - frac * 2.5) * (width * 0.04) * (1 - frac)
          const wobbleY = Math.cos(t * 0.6 - frac * 2.5) * (height * 0.04) * (1 - frac)

          const pts: Array<[number, number]> = []
          ctx.beginPath()
          for (let s = 0; s < sides; s++) {
            const ang = twist + (Math.PI * 2 * s) / sides
            const px = cx + wobbleX + Math.cos(ang) * rad
            const py = cy + wobbleY + Math.sin(ang) * rad
            pts.push([px, py])
            if (s === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.closePath()
          rings.push(pts)

          ctx.strokeStyle = k % 3 === 0 ? pal.gold : k % 2 === 0 ? pal.accent : pal.secondary
          ctx.globalAlpha = Math.min(0.85, 0.08 + depth * 0.78)
          ctx.lineWidth = 0.8 + depth * 1.8
          ctx.stroke()
        }

        // Longitudinal tunnel ribs connecting consecutive rings
        ctx.strokeStyle = pal.accent
        for (let k = 0; k < rings.length - 1; k++) {
          const a = rings[k]
          const b = rings[k + 1]
          const frac = (k + spd) / ringCount
          ctx.globalAlpha = 0.06 + frac * frac * 0.34
          ctx.lineWidth = 0.7 + frac * 1.0
          ctx.beginPath()
          for (let s = 0; s < sides; s++) {
            ctx.moveTo(a[s][0], a[s][1])
            ctx.lineTo(b[s][0], b[s][1])
          }
          ctx.stroke()
        }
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
      // 7. wave_lattice — Edge-to-Edge 3D Undulating Holographic Sine Ocean
      // -----------------------------------------------------------------
      else if (bgKey === 'wave_lattice') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const rows = preview ? 14 : 26
        const cols = preview ? 32 : 72

        for (let r = 0; r < rows; r++) {
          const depth = (r + 1) / rows // 0 (far) -> 1 (near)
          const persp = 0.36 + depth * 0.94
          const baseY = height * 0.12 + Math.pow(depth, 1.24) * (height * 0.94)

          ctx.beginPath()
          for (let c = 0; c <= cols; c++) {
            const frac = c / cols
            const x = -12 + frac * (width + 24)
            const worldX = (frac - 0.5) / persp
            const elev =
              (Math.sin(worldX * 8.5 + t * 1.25 + r * 0.42) * 0.58 +
                Math.cos(worldX * 14.5 - t * 0.85 + r * 0.68) * 0.42) *
              (height * 0.068) *
              (0.32 + depth * 0.82)
            const y = baseY - elev
            if (c === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.strokeStyle =
            r % 5 === 0 ? pal.gold : r % 2 === 0 ? pal.accent : pal.secondary
          ctx.globalAlpha = 0.14 + depth * 0.54
          ctx.lineWidth = 0.9 + depth * 1.15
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
      // 11. cyber_topo — Live Marching-Squares Holographic Lidar Contours
      // -----------------------------------------------------------------
      else if (bgKey === 'cyber_topo') {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cell = preview ? 12 : 24
        const cols = Math.ceil(width / cell) + 1
        const rows = Math.ceil(height / cell) + 1
        const field = new Float32Array(cols * rows)
        const scale = preview ? 0.022 : 0.0085
        const t1 = t * 0.38
        const t2 = t * 0.27

        for (let j = 0; j < rows; j++) {
          const y = j * cell * scale
          const rowOff = j * cols
          for (let i = 0; i < cols; i++) {
            const x = i * cell * scale
            field[rowOff + i] =
              Math.sin(x * 1.35 + t1) * Math.cos(y * 1.25 - t2) +
              0.55 * Math.sin((x + y) * 1.1 - t1 * 0.8) +
              0.4 * Math.cos(Math.hypot(x - 3.2, y - 2.1) * 1.6 - t2 * 1.4)
          }
        }

        const levels = [-1.15, -0.75, -0.35, 0.05, 0.45, 0.85, 1.25]
        const lerp = (a: number, b: number, th: number) =>
          Math.abs(b - a) < 1e-5 ? 0.5 : (th - a) / (b - a)

        for (let li = 0; li < levels.length; li++) {
          const th = levels[li]
          ctx.beginPath()
          for (let j = 0; j < rows - 1; j++) {
            const r0 = j * cols
            const r1 = (j + 1) * cols
            const y0 = j * cell
            const y1 = y0 + cell
            for (let i = 0; i < cols - 1; i++) {
              const v0 = field[r0 + i]
              const v1 = field[r0 + i + 1]
              const v2 = field[r1 + i + 1]
              const v3 = field[r1 + i]

              const idx =
                (v0 > th ? 8 : 0) |
                (v1 > th ? 4 : 0) |
                (v2 > th ? 2 : 0) |
                (v3 > th ? 1 : 0)
              if (idx === 0 || idx === 15) continue

              const x0 = i * cell
              const x1 = x0 + cell
              const top: [number, number] = [x0 + lerp(v0, v1, th) * cell, y0]
              const right: [number, number] = [x1, y0 + lerp(v1, v2, th) * cell]
              const bottom: [number, number] = [x0 + lerp(v3, v2, th) * cell, y1]
              const left: [number, number] = [x0, y0 + lerp(v0, v3, th) * cell]

              const seg = (a: [number, number], b: [number, number]) => {
                ctx.moveTo(a[0], a[1])
                ctx.lineTo(b[0], b[1])
              }

              switch (idx) {
                case 1:
                case 14:
                  seg(left, bottom)
                  break
                case 2:
                case 13:
                  seg(bottom, right)
                  break
                case 3:
                case 12:
                  seg(left, right)
                  break
                case 4:
                case 11:
                  seg(top, right)
                  break
                case 5:
                  seg(left, top)
                  seg(bottom, right)
                  break
                case 6:
                case 9:
                  seg(top, bottom)
                  break
                case 7:
                case 8:
                  seg(left, top)
                  break
                case 10:
                  seg(top, right)
                  seg(left, bottom)
                  break
              }
            }
          }
          const isPeak = li === levels.length - 1 || li === 0
          ctx.strokeStyle = isPeak
            ? pal.gold
            : li % 2 === 0
              ? pal.accent
              : pal.secondary
          ctx.globalAlpha = isPeak ? 0.62 : 0.24 + (li / levels.length) * 0.34
          ctx.lineWidth = isPeak ? 1.7 : 1.15
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }

      // -----------------------------------------------------------------
      // 12. prismatic_vortex — Symmetry Singularity (3D Orbiting Camera)
      // -----------------------------------------------------------------
      else {
        ctx.fillStyle = pal.bg
        ctx.fillRect(0, 0, width, height)

        const cx = width * 0.5
        const cy = height * 0.5
        const baseScale = Math.min(width, height) * (preview ? 0.54 : 0.58)

        // Dynamic 3D orbiting camera: orbits around all axes + pulls in close & drifts back
        const camYaw = t * 0.28 + Math.sin(t * 0.17) * 0.6
        const camPitch = Math.sin(t * 0.23) * 0.68 + Math.cos(t * 0.11) * 0.22
        const camRoll = Math.sin(t * 0.14) * 0.35
        // Pulls in dramatically close (1.52) then drifts out wide (3.15)
        const zoomWave = 0.5 + 0.5 * Math.sin(t * 0.34 - 0.6)
        const camDist = preview ? 2.45 : 1.55 + Math.pow(zoomWave, 1.25) * 1.65
        // Gentle orbital drift so the singularity glides organically across the viewport
        const driftX = preview ? 0 : Math.sin(t * 0.19) * width * 0.08
        const driftY = preview ? 0 : Math.cos(t * 0.15) * height * 0.06
        const fov = baseScale * 1.75

        const cyaw = Math.cos(camYaw)
        const syaw = Math.sin(camYaw)
        const cpitch = Math.cos(camPitch)
        const spitch = Math.sin(camPitch)
        const croll = Math.cos(camRoll)
        const sroll = Math.sin(camRoll)

        const project3D = (
          x: number,
          y: number,
          z: number,
        ): { sx: number; sy: number; sc: number; zDepth: number } | null => {
          // Yaw around Y
          const x1 = x * cyaw - z * syaw
          const z1 = x * syaw + z * cyaw
          // Pitch around X
          const y2 = y * cpitch - z1 * spitch
          const z2 = y * spitch + z1 * cpitch
          // Roll around Z
          const x3 = x1 * croll - y2 * sroll
          const y3 = x1 * sroll + y2 * croll

          const zDepth = camDist - z2
          if (zDepth <= 0.18) return null
          const sc = fov / zDepth
          return {
            sx: cx + driftX + x3 * sc,
            sy: cy + driftY + y3 * sc,
            sc: sc / baseScale,
            zDepth,
          }
        }

        // Volumetric core glow anchored to the projected 3D center
        const originP = project3D(0, 0, 0)
        if (originP) {
          const glowR = Math.max(40, baseScale * originP.sc * 0.95)
          const cg = ctx.createRadialGradient(
            originP.sx,
            originP.sy,
            2,
            originP.sx,
            originP.sy,
            glowR,
          )
          cg.addColorStop(0, hexToRgba(pal.gold, 0.24))
          cg.addColorStop(0.32, hexToRgba(pal.accent, 0.22))
          cg.addColorStop(0.68, hexToRgba(pal.secondary, 0.09))
          cg.addColorStop(1, 'transparent')
          ctx.fillStyle = cg
          ctx.fillRect(0, 0, width, height)
        }

        // 4 nested 3D sacred-geometry gyroscopic E8 rings on tilted 3D planes
        const ringSpecs = [
          {
            n: 12,
            radius: 1.05,
            spin: t * 0.22,
            tiltX: 0.25,
            tiltZ: 0.1,
            step: 5,
            color: pal.accent,
          },
          {
            n: 10,
            radius: 0.86,
            spin: -t * 0.31,
            tiltX: Math.PI * 0.38,
            tiltZ: 0.55,
            step: 3,
            color: pal.secondary,
          },
          {
            n: 10,
            radius: 0.72,
            spin: t * 0.27,
            tiltX: -Math.PI * 0.34,
            tiltZ: -0.6,
            step: 3,
            color: pal.accent,
          },
          {
            n: 8,
            radius: 0.5,
            spin: -t * 0.44,
            tiltX: Math.PI * 0.5,
            tiltZ: t * 0.12,
            step: 3,
            color: pal.gold,
          },
        ]

        for (const ring of ringSpecs) {
          const cTX = Math.cos(ring.tiltX)
          const sTX = Math.sin(ring.tiltX)
          const cTZ = Math.cos(ring.tiltZ)
          const sTZ = Math.sin(ring.tiltZ)

          const projPts: Array<ReturnType<typeof project3D>> = []
          for (let i = 0; i < ring.n; i++) {
            const a = ring.spin + (Math.PI * 2 * i) / ring.n
            const pulse = 1 + 0.045 * Math.sin(t * 2.1 + i)
            const lx = Math.cos(a) * ring.radius * pulse
            const ly = Math.sin(a) * ring.radius * pulse
            // Tilt local ring plane into 3D space
            const ty = ly * cTX
            const tz = ly * sTX
            const rx = lx * cTZ - ty * sTZ
            const ry = lx * sTZ + ty * cTZ
            projPts.push(project3D(rx, ry, tz))
          }

          // Draw perimeter & sacred-geometry chords with depth-modulated alpha
          for (let i = 0; i < ring.n; i++) {
            const p1 = projPts[i]
            if (!p1) continue
            const pNext = projPts[(i + 1) % ring.n]
            const pChord = projPts[(i + ring.step) % ring.n]

            if (pNext) {
              const avgSc = (p1.sc + pNext.sc) * 0.5
              ctx.beginPath()
              ctx.moveTo(p1.sx, p1.sy)
              ctx.lineTo(pNext.sx, pNext.sy)
              ctx.strokeStyle = ring.color
              ctx.globalAlpha = Math.min(0.85, Math.max(0.12, avgSc * 0.58))
              ctx.lineWidth = Math.min(3, Math.max(0.7, avgSc * (preview ? 1.1 : 1.65)))
              ctx.stroke()
            }
            if (pChord) {
              const avgSc = (p1.sc + pChord.sc) * 0.5
              ctx.beginPath()
              ctx.moveTo(p1.sx, p1.sy)
              ctx.lineTo(pChord.sx, pChord.sy)
              ctx.strokeStyle = ring.color
              ctx.globalAlpha = Math.min(0.6, Math.max(0.08, avgSc * 0.36))
              ctx.lineWidth = Math.min(2.2, Math.max(0.6, avgSc * (preview ? 0.85 : 1.15)))
              ctx.stroke()
            }
          }

          // Glowing 3D vertices
          for (const p of projPts) {
            if (!p) continue
            ctx.fillStyle = '#ffffff'
            ctx.globalAlpha = Math.min(0.95, Math.max(0.25, p.sc * 0.82))
            ctx.beginPath()
            ctx.arc(
              p.sx,
              p.sy,
              Math.min(5, Math.max(1.1, p.sc * (preview ? 1.8 : 2.6))),
              0,
              Math.PI * 2,
            )
            ctx.fill()
          }
        }

        // 3D spherical starlight orbital halo surrounding the singularity
        const orbCount = preview ? 22 : 52
        for (let k = 0; k < orbCount; k++) {
          const theta = k * 2.39996 + t * 0.25
          const phi = Math.acos(1 - (2 * (k + 0.5)) / orbCount)
          const r3 = 1.25 + 0.45 * Math.sin(k * 1.7 + t * 0.6)
          const ox = r3 * Math.sin(phi) * Math.cos(theta)
          const oy = r3 * Math.sin(phi) * Math.sin(theta)
          const oz = r3 * Math.cos(phi)
          const op = project3D(ox, oy, oz)
          if (!op) continue
          ctx.fillStyle =
            k % 3 === 0 ? pal.gold : k % 2 === 0 ? pal.accent : pal.secondary
          const twinkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.8 + k))
          ctx.globalAlpha = Math.min(0.92, op.sc * 0.65 * twinkle)
          ctx.beginPath()
          ctx.arc(
            op.sx,
            op.sy,
            Math.min(4.5, Math.max(0.9, op.sc * (preview ? 1.5 : 2.2))),
            0,
            Math.PI * 2,
          )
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
