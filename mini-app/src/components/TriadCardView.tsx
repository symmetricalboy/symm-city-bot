import { useId, type CSSProperties } from 'react'
import type {
  CatalogCard,
  EffectiveEdges,
  HydratedHandCard,
  TriadDeckColorDef,
} from '../types'
import { formatRank } from '../triadPreview'
import { CyberIcon } from './CyberIcon'

export type CardLike = (CatalogCard | HydratedHandCard) & {
  is_foil?: boolean
}

interface TriadCardViewProps {
  card: CardLike
  ownerSide?: 'A' | 'B' | null
  mySide?: 'A' | 'B' | null
  effective?: EffectiveEdges | null
  locked?: boolean
  selected?: boolean
  compact?: boolean
  countBadge?: number
  inDeck?: boolean
  flipAnim?: 'basic' | 'symmetry' | 'combo' | null
  deckColor?: TriadDeckColorDef | null
  onClick?: () => void
  disabled?: boolean
}

const RARITY_NAMES: Record<number, string> = {
  0: 'Recruit',
  1: 'Common',
  2: 'Uncommon',
  3: 'Rare',
  4: 'Epic',
  5: 'Legendary',
}

function fmt(n: number): string {
  return n.toFixed(2)
}

/**
 * Even-sided regular polygon strictly locked to the vertical & horizontal symmetry axes
 * (`phaseHalfStep = false` puts a vertex at 12 & 6 o'clock; `true` puts flat edges at 12 & 6 o'clock).
 */
function symmetricPolygon(
  evenSides: number,
  radius: number,
  phaseHalfStep = false,
): string {
  const pts: string[] = []
  const offset = -Math.PI / 2 + (phaseHalfStep ? Math.PI / evenSides : 0)
  for (let i = 0; i < evenSides; i++) {
    const a = offset + (Math.PI * 2 * i) / evenSides
    pts.push(`${fmt(50 + radius * Math.cos(a))},${fmt(50 + radius * Math.sin(a))}`)
  }
  return pts.join(' ')
}

/**
 * Even-pointed star polygon strictly locked to both vertical (x=50) and horizontal (y=50) mirror axes.
 */
function symmetricStar(
  evenPoints: number,
  rOuter: number,
  rInner: number,
  phaseHalfStep = false,
): string {
  const pts: string[] = []
  const offset = -Math.PI / 2 + (phaseHalfStep ? Math.PI / evenPoints : 0)
  for (let i = 0; i < evenPoints; i++) {
    const a1 = offset + (Math.PI * 2 * i) / evenPoints
    const a2 = a1 + Math.PI / evenPoints
    pts.push(`${fmt(50 + rOuter * Math.cos(a1))},${fmt(50 + rOuter * Math.sin(a1))}`)
    pts.push(`${fmt(50 + rInner * Math.cos(a2))},${fmt(50 + rInner * Math.sin(a2))}`)
  }
  return pts.join(' ')
}

/**
 * Deterministic PRNG hash bit helper so every card_number (0..128) produces unique symmetric motifs.
 */
function hashInt(seed: number, salt: number): number {
  let x = ((seed + 17) * 2654435761) ^ ((salt + 31) * 2246822519)
  x = Math.imul(x ^ (x >>> 15), 2246822507)
  x = Math.imul(x ^ (x >>> 13), 3266489909)
  return (x ^ (x >>> 16)) >>> 0
}

/**
 * 100% Pure-Vector Symmetrical Center Core Jewel at (50, 50).
 * Every variant satisfies exact bilateral mirror symmetry across x = 50 (no skewed OS emojis).
 */
function SymmetricCenterCore({
  card,
  strokeA,
  strokeB,
  fillCore,
}: {
  card: CardLike
  strokeA: string
  strokeB: string
  fillCore: string
}) {
  const seed = card.card_number || 0
  // Explicit thematic overrides for iconic starter/lore shapes, otherwise deterministic across 10 cores
  let coreKind = hashInt(seed, 7) % 10
  if (seed === 1) coreKind = 0 // Unit Square -> upright concentric square jewel
  else if (seed === 34) coreKind = 4 // Single Cherry Pair -> symmetric twin-orb pair
  else if (seed === 38) coreKind = 8 // Unregistered Domain -> meridian globe
  else if (seed === 41) coreKind = 5 // Bilateral Butterfly -> mirrored butterfly wings

  switch (coreKind) {
    case 0:
      // Upright Concentric Square & Diamond Core (4-fold symmetry)
      return (
        <g>
          <rect
            x="41.5"
            y="41.5"
            width="17"
            height="17"
            rx="1.5"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.7"
          />
          <polygon
            points="50,39 61,50 50,61 39,50"
            fill="none"
            stroke={strokeA}
            strokeWidth="1.3"
          />
          <rect x="47" y="47" width="6" height="6" fill={strokeB} />
        </g>
      )
    case 1:
      // 4-Point Compass Rose Star (4-fold symmetry)
      return (
        <g>
          <polygon
            points={symmetricStar(4, 13.5, 4.8, false)}
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.6"
          />
          <polygon
            points={symmetricStar(4, 8.5, 3.2, true)}
            fill="none"
            stroke={strokeA}
            strokeWidth="1.2"
          />
          <circle cx="50" cy="50" r="2.4" fill={strokeB} />
        </g>
      )
    case 2:
      // Vesica Harmonic Eye / Lens (4-fold symmetry)
      return (
        <g>
          <path
            d="M 37 50 Q 50 38 63 50 Q 50 62 37 50 Z"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.7"
          />
          <circle cx="50" cy="50" r="4.8" fill="none" stroke={strokeA} strokeWidth="1.4" />
          <circle cx="50" cy="50" r="2.1" fill={strokeB} />
        </g>
      )
    case 3:
      // Faceted Hexagonal Crystal (bilateral + horizontal symmetry)
      return (
        <g>
          <polygon
            points={symmetricPolygon(6, 11.5, false)}
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.7"
          />
          <polygon
            points={symmetricPolygon(6, 6.2, false)}
            fill="none"
            stroke={strokeA}
            strokeWidth="1.2"
          />
          <line x1="50" y1="38.5" x2="50" y2="61.5" stroke={strokeB} strokeWidth="1" opacity="0.65" />
        </g>
      )
    case 4:
      // Symmetrical Twin-Orb Pair (exact mirror across x=50)
      return (
        <g>
          <path
            d="M 43.5 53 Q 46 42 50 39 Q 54 42 56.5 53"
            fill="none"
            stroke={strokeA}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="50" cy="39" r="2" fill={strokeB} />
          <circle cx="43.5" cy="54" r="4.8" fill={fillCore} stroke={strokeB} strokeWidth="1.6" />
          <circle cx="56.5" cy="54" r="4.8" fill={fillCore} stroke={strokeB} strokeWidth="1.6" />
          <circle cx="43.5" cy="54" r="1.6" fill={strokeB} />
          <circle cx="56.5" cy="54" r="1.6" fill={strokeB} />
        </g>
      )
    case 5:
      // Mirrored Butterfly / Prism Wings (exact mirror across x=50 & y=50)
      return (
        <g>
          <path
            d="M 50 50 C 42 37, 36 40, 38 48 C 36 55, 42 61, 50 50 Z"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.5"
          />
          <path
            d="M 50 50 C 58 37, 64 40, 62 48 C 64 55, 58 61, 50 50 Z"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.5"
          />
          <line x1="50" y1="39" x2="50" y2="61" stroke={strokeB} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )
    case 6:
      // 8-Point Sacred Octagram Jewel (8-fold symmetry)
      return (
        <g>
          <polygon
            points={symmetricStar(8, 12, 6.2, false)}
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.5"
          />
          <circle cx="50" cy="50" r="3.4" fill={strokeB} />
        </g>
      )
    case 7:
      // Twin-Spire City Crown / Arch (exact bilateral mirror across x=50)
      return (
        <g>
          <path
            d="M 39 58 L 39 46 L 44.5 51 L 50 39 L 55.5 51 L 61 46 L 61 58 Z"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <line x1="38" y1="60.5" x2="62" y2="60.5" stroke={strokeA} strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )
    case 8:
      // Symmetrical Meridian Sphere / Globe (4-fold symmetry)
      return (
        <g>
          <circle cx="50" cy="50" r="10.5" fill={fillCore} stroke={strokeB} strokeWidth="1.6" />
          <ellipse cx="50" cy="50" rx="5.2" ry="10.5" fill="none" stroke={strokeA} strokeWidth="1.2" />
          <line x1="39.5" y1="50" x2="60.5" y2="50" stroke={strokeA} strokeWidth="1.2" />
          <line x1="50" y1="39.5" x2="50" y2="60.5" stroke={strokeB} strokeWidth="1.2" />
        </g>
      )
    default:
      // Hourglass / Dihedral Bowtie Prism (4-fold symmetry)
      return (
        <g>
          <polygon
            points="40,40 60,40 50,50 60,60 40,60 50,50"
            fill={fillCore}
            stroke={strokeB}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="50" cy="50" r="2.6" fill={strokeB} />
        </g>
      )
  }
}

function ProceduralEmblem({ card }: { card: CardLike }) {
  const uid = useId().replace(/:/g, '')
  const seed = card.card_number || 0
  const h1 = hashInt(seed, 1)
  const h2 = hashInt(seed, 2)
  const h3 = hashInt(seed, 3)

  const strokePrimary = `hsl(${card.hue_a} 88% 68% / 0.72)`
  const strokeSecondary = `hsl(${card.hue_b} 92% 74% / 0.68)`
  const strokeSubtle = `hsl(${card.hue_a} 80% 70% / 0.24)`
  const fillSoft = `hsl(${card.hue_b} 85% 58% / 0.14)`
  const fillCore = `hsl(${card.hue_a} 78% 22% / 0.88)`

  // Even-only symmetry folds: 4, 6, 8, 10, or 12 — NEVER odd or skewed!
  const evenFoldsOptions = [4, 6, 8, 8, 10, 12]
  const folds = seed === 1 ? 4 : evenFoldsOptions[h1 % evenFoldsOptions.length]
  const rOuter = 36 + (h2 % 4)
  const rInner = 17 + (h3 % 8)
  const halfPhase = seed === 1 ? true : (h2 & 1) === 1

  // Cardinal spire lengths subtly reflect the card's printed Top/Right/Bottom/Left ranks while keeping symmetric axis alignment
  const topSpur = 36 + Math.min(10, card.top) * 0.75
  const bottomSpur = 36 + Math.min(10, card.bottom) * 0.75
  const lrAvg = (Math.min(10, card.left) + Math.min(10, card.right)) * 0.5
  const sideSpur = 36 + lrAvg * 0.75

  return (
    <svg className="card-emblem-svg" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`glow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={`hsl(${card.hue_a} 92% 62% / 0.42)`} />
          <stop offset="62%" stopColor={`hsl(${card.hue_b} 86% 48% / 0.16)`} />
          <stop offset="100%" stopColor={`hsl(${card.hue_b} 85% 40% / 0)`} />
        </radialGradient>
      </defs>

      {/* Centered Radial Halo */}
      <circle cx="50" cy="50" r="46" fill={`url(#glow-${uid})`} />

      {/* Subtle Sacred Symmetry Axis Crosshair */}
      <g stroke={strokeSubtle} strokeWidth="0.9">
        <line x1="50" y1={fmt(50 - topSpur)} x2="50" y2={fmt(50 + bottomSpur)} />
        <line x1={fmt(50 - sideSpur)} y1="50" x2={fmt(50 + sideSpur)} y2="50" />
        <circle cx="50" cy="50" r="40" fill="none" />
      </g>

      {/* Rarity >= 3 Corner Keystone Filigree (4-quadrant mirror symmetric) */}
      {card.rarity >= 3 && (
        <g fill="none" stroke={strokeSubtle} strokeWidth="1.25">
          <path d="M 10 20 L 10 10 L 20 10" />
          <path d="M 90 20 L 90 10 L 80 10" />
          <path d="M 10 80 L 10 90 L 20 90" />
          <path d="M 90 80 L 90 90 L 80 90" />
        </g>
      )}

      {/* Rarity >= 4 Outer Mandala Crown Ring */}
      {card.rarity >= 4 && (
        <polygon
          points={symmetricStar(card.rarity === 5 ? 12 : 8, 43.5, 39.5, true)}
          fill="none"
          stroke={card.rarity === 5 ? 'hsl(43 96% 64% / 0.55)' : strokeSecondary}
          strokeWidth="1.1"
        />
      )}

      {/* ================= THEME 1: GEOMETRY (Sacred Mandalas & Mirrored Prisms) ================= */}
      {card.theme === 'GEOMETRY' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polygon
            points={symmetricPolygon(folds, rOuter, halfPhase)}
            fill={fillSoft}
            stroke={strokePrimary}
            strokeWidth="1.65"
          />
          <polygon
            points={symmetricPolygon(folds, rOuter * 0.76, !halfPhase)}
            stroke={strokeSecondary}
            strokeWidth="1.35"
          />
          <polygon
            points={symmetricStar(folds, rOuter, rInner, false)}
            stroke={strokeSecondary}
            strokeWidth="1.25"
          />
          {/* Bilateral Wing Facets mirrored identically across x = 50 */}
          {(() => {
            const w = 24 + (h1 % 12)
            const yTop = 16 + (h2 % 10)
            const yBot = 100 - yTop
            return (
              <>
                <path
                  d={`M 50 ${yTop} L ${50 - w} 50 L 50 ${yBot} L ${50 + w} 50 Z`}
                  stroke={strokePrimary}
                  strokeWidth="1.25"
                />
              </>
            )
          })()}
        </g>
      )}

      {/* ================= THEME 2: SYNTH (Mirrored Stereo Spectrum & Standing Waves) ================= */}
      {card.theme === 'SYNTH' && (
        <g fill="none" strokeLinecap="round">
          {/* Phase-locked symmetric dashed oscillator ring (pathLength=240 divides evenly!) */}
          <circle
            cx="50"
            cy="50"
            r="36"
            pathLength={240}
            strokeDasharray="10 10"
            transform="rotate(-90 50 50)"
            stroke={strokePrimary}
            strokeWidth="1.5"
          />
          {/* Dual-reflected standing harmonic envelope (4-fold mirror symmetric) */}
          {(() => {
            const a1 = 14 + (h1 % 15)
            const a2 = 10 + (h2 % 14)
            return (
              <>
                <path
                  d={`M 14 50 C 25 ${50 - a1}, 37 ${50 + a2}, 50 ${50 - a1} C 63 ${50 + a2}, 75 ${50 - a1}, 86 50`}
                  stroke={strokeSecondary}
                  strokeWidth="1.65"
                />
                <path
                  d={`M 14 50 C 25 ${50 + a1}, 37 ${50 - a2}, 50 ${50 + a1} C 63 ${50 - a2}, 75 ${50 + a1}, 86 50`}
                  stroke={strokePrimary}
                  strokeWidth="1.45"
                />
              </>
            )
          })()}
          {/* Mirrored Stereo Equalizer Pillars at x = 50 ± k*6.5 */}
          {[-3, -2, -1, 1, 2, 3].map((k) => {
            const absK = Math.abs(k)
            const halfH = 8 + ((hashInt(seed, absK * 11) % 17) + (4 - absK) * 2.5)
            const x = 50 + k * 5.8
            return (
              <line
                key={k}
                x1={fmt(x)}
                y1={fmt(50 - halfH)}
                x2={fmt(x)}
                y2={fmt(50 + halfH)}
                stroke={absK % 2 === 0 ? strokePrimary : strokeSecondary}
                strokeWidth="2.1"
                opacity="0.75"
              />
            )
          })}
        </g>
      )}

      {/* ================= THEME 3: ARCADE (7x7 Bilateral Neon Pixel Totem & Bezel) ================= */}
      {card.theme === 'ARCADE' && (
        <g>
          {/* Upright + 45° Diamond Arcade Vector Shield (strictly axis-aligned!) */}
          <rect
            x="16"
            y="16"
            width="68"
            height="68"
            rx="9"
            fill={fillSoft}
            stroke={strokePrimary}
            strokeWidth="1.6"
          />
          <polygon
            points="50,11 89,50 50,89 11,50"
            fill="none"
            stroke={strokeSecondary}
            strokeWidth="1.2"
            opacity="0.65"
          />
          {/* 7x7 Mirrored Pixel Invader / Symmetris Totem centered at (50, 50) */}
          {(() => {
            const cells: Array<{ x: number; y: number; accent: boolean }> = []
            const step = 6.2
            const size = 5.0
            for (let r = 0; r < 7; r++) {
              for (let c = 0; c <= 3; c++) {
                // Leave center 3x3 slightly framed or accented so center core gleams cleanly
                const isCoreRing = r >= 2 && r <= 4 && c >= 2
                const bit = (hashInt(seed, r * 7 + c + 5) & 3) !== 0
                const forceFrame = (r === 1 || r === 5) && c === 1
                if (isCoreRing || (!bit && !forceFrame)) continue
                const accent = r === 2 && c === 1
                const y = 50 + (r - 3) * step - size / 2
                const dx = (3 - c) * step
                cells.push({ x: 50 - dx - size / 2, y, accent })
                if (c < 3) {
                  cells.push({ x: 50 + dx - size / 2, y, accent })
                }
              }
            }
            return cells.map((cell, idx) => (
              <rect
                key={idx}
                x={fmt(cell.x)}
                y={fmt(cell.y)}
                width={size}
                height={size}
                rx="1"
                fill={
                  cell.accent
                    ? `hsl(${card.hue_b} 95% 74% / 0.85)`
                    : `hsl(${card.hue_a} 88% 66% / 0.55)`
                }
              />
            ))
          })()}
        </g>
      )}

      {/* ================= THEME 4: CYBER (4-Quadrant Mirrored PCB Traces & Bezel) ================= */}
      {card.theme === 'CYBER' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="50" cy="50" r="36.5" fill={fillSoft} stroke={strokePrimary} strokeWidth="1.6" />
          <circle
            cx="50"
            cy="50"
            r="24.5"
            pathLength={240}
            strokeDasharray="8 12"
            transform="rotate(-90 50 50)"
            stroke={strokeSecondary}
            strokeWidth="1.4"
          />
          {/* 8 Symmetric Bezel Ticks at exact 45° intervals */}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="50"
              y1="10"
              x2="50"
              y2={deg % 90 === 0 ? '17.5' : '15'}
              stroke={deg % 90 === 0 ? strokeSecondary : strokePrimary}
              strokeWidth="1.6"
              transform={`rotate(${deg} 50 50)`}
            />
          ))}
          {/* 4-Quadrant Mirrored PCB Circuit Traces & Solder Nodes */}
          {(() => {
            const dx1 = 11 + (h1 % 6)
            const dy1 = 11 + (h2 % 6)
            const dx2 = 22 + (h3 % 9)
            const dy2 = 21 + (h1 % 9)
            const traceQuarter = (
              <>
                <path
                  d={`M ${50 - dx1} ${50 - dy1} L ${50 - dx2} ${50 - dy1} L ${50 - dx2} ${50 - dy2}`}
                  stroke={strokeSecondary}
                  strokeWidth="1.45"
                />
                <circle
                  cx={50 - dx2}
                  cy={50 - dy2}
                  r="2.1"
                  fill={`hsl(${card.hue_b} 95% 74%)`}
                />
              </>
            )
            return (
              <>
                <g>{traceQuarter}</g>
                <g transform="translate(100 0) scale(-1 1)">{traceQuarter}</g>
                <g transform="translate(0 100) scale(1 -1)">{traceQuarter}</g>
                <g transform="translate(100 100) scale(-1 -1)">{traceQuarter}</g>
              </>
            )
          })()}
        </g>
      )}

      {/* ================= THEME 5: LORE (Axis-Locked Sunburst & Twin-Spire Heraldry) ================= */}
      {card.theme === 'LORE' && (
        <g fill="none" strokeLinejoin="round">
          <polygon
            points={symmetricStar(8 + ((h1 & 1) * 4), rOuter + 1, rInner + 4, false)}
            fill={fillSoft}
            stroke={strokePrimary}
            strokeWidth="1.55"
          />
          <circle cx="50" cy="50" r="25.5" stroke={strokeSecondary} strokeWidth="1.4" />
          {/* Mirrored Heraldic Wings / Twin-City Arches across x = 50 */}
          {(() => {
            const wingSpan = 28 + (h2 % 9)
            const wingPeak = 18 + (h3 % 11)
            const leftWing = (
              <path
                d={`M 50 18 C ${50 - 14} ${wingPeak}, ${50 - wingSpan} 34, ${50 - wingSpan + 4} 50 C ${50 - wingSpan} 66, ${50 - 14} ${100 - wingPeak}, 50 82`}
                stroke={strokeSecondary}
                strokeWidth="1.5"
              />
            )
            return (
              <>
                {leftWing}
                <g transform="translate(100 0) scale(-1 1)">{leftWing}</g>
              </>
            )
          })()}
        </g>
      )}

      {/* Central Pure-Vector Symmetrical Core Jewel */}
      <SymmetricCenterCore
        card={card}
        strokeA={strokePrimary}
        strokeB={strokeSecondary}
        fillCore={fillCore}
      />
    </svg>
  )
}

export function TriadCardView({
  card,
  ownerSide = null,
  mySide = null,
  effective = null,
  locked = false,
  selected = false,
  compact = false,
  countBadge,
  inDeck = false,
  flipAnim = null,
  deckColor = null,
  onClick,
  disabled = false,
}: TriadCardViewProps) {
  const topVal = effective ? effective.top : card.top
  const rightVal = effective ? effective.right : card.right
  const bottomVal = effective ? effective.bottom : card.bottom
  const leftVal = effective ? effective.left : card.left

  const topBoosted = topVal > card.top
  const rightBoosted = rightVal > card.right
  const bottomBoosted = bottomVal > card.bottom
  const leftBoosted = leftVal > card.left

  let sideClass = ''
  if (ownerSide && mySide) {
    sideClass = ownerSide === mySide ? 'owned-ally' : 'owned-enemy'
  } else if (ownerSide === 'A') {
    sideClass = 'owned-ally'
  } else if (ownerSide === 'B') {
    sideClass = 'owned-enemy'
  }

  const symLabel =
    card.symmetry_type === 'PURE'
      ? 'P4'
      : card.symmetry_type === 'DUAL'
        ? 'D2'
        : card.symmetry_type === 'HORIZONTAL'
          ? 'H'
          : card.symmetry_type === 'VERTICAL'
            ? 'V'
            : null

  const styleVars = {
    '--card-hue-a': String(card.hue_a),
    '--card-hue-b': String(card.hue_b),
    ...(deckColor && deckColor.key !== 'cyber_cyan'
      ? {
          borderColor: deckColor.border,
          boxShadow: selected
            ? `0 0 0 2px #ffffff, 0 0 20px ${deckColor.glow}`
            : `0 0 14px ${deckColor.glow}`,
        }
      : {}),
  } as CSSProperties

  const Tag = onClick ? 'button' : 'div'

  return (
    <Tag
      {...(onClick ? { type: 'button' as const, onClick, disabled } : {})}
      className={[
        'triad-card',
        `rarity-${card.rarity}`,
        card.is_foil ? 'is-foil' : '',
        sideClass,
        selected ? 'is-selected' : '',
        compact ? 'is-compact' : '',
        inDeck ? 'in-deck' : '',
        flipAnim ? `flip-${flipAnim}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={styleVars}
      aria-label={`${card.name} (${RARITY_NAMES[card.rarity] || 'Card'}, Top ${formatRank(topVal)}, Right ${formatRank(rightVal)}, Bottom ${formatRank(bottomVal)}, Left ${formatRank(leftVal)})`}
    >
      {/* Centered Symmetrical Artwork Stage */}
      <div className="card-art-stage" aria-hidden="true">
        <ProceduralEmblem card={card} />
      </div>

      {/* 4-Way Edge Rank Diamond */}
      <div className="rank-diamond" aria-hidden="true">
        <span className={`rk rk-top ${topBoosted ? 'is-boosted' : ''}`}>
          {formatRank(topVal)}
        </span>
        <span className={`rk rk-left ${leftBoosted ? 'is-boosted' : ''}`}>
          {formatRank(leftVal)}
        </span>
        <span className={`rk rk-right ${rightBoosted ? 'is-boosted' : ''}`}>
          {formatRank(rightVal)}
        </span>
        <span className={`rk rk-bottom ${bottomBoosted ? 'is-boosted' : ''}`}>
          {formatRank(bottomVal)}
        </span>
      </div>

      {/* Top-right Rarity / Foil / Symmetry Indicators */}
      <div className="card-badges-top" aria-hidden="true">
        {card.is_foil && <span className="foil-pill">FOIL</span>}
        {symLabel && (
          <span className="sym-pill" title={`Symmetry: ${card.symmetry_type}`}>
            {symLabel}
          </span>
        )}
        {locked && (
          <span className="lock-pill" title="Crystalline Locked">
            <CyberIcon name="lock" size={10} />
          </span>
        )}
      </div>

      {countBadge && countBadge > 1 && (
        <span className="stack-count-badge">&times;{countBadge}</span>
      )}
      {inDeck && <span className="deck-equipped-dot" title="Equipped in 5-Card Deck" />}

      {/* Subtle Bottom Vector Rarity Pips */}
      <div className="card-stars-chip" aria-hidden="true">
        {card.rarity > 0 ? (
          Array.from({ length: card.rarity }, (_, idx) => (
            <svg key={idx} viewBox="0 0 12 12" width="8" height="8" className="triad-rarity-star">
              <polygon
                points="6,0.8 7.5,4.1 11.1,4.5 8.4,6.9 9.1,10.5 6,8.7 2.9,10.5 3.6,6.9 0.9,4.5 4.5,4.1"
                fill="currentColor"
              />
            </svg>
          ))
        ) : (
          <svg viewBox="0 0 12 12" width="8" height="8" className="triad-rarity-star">
            <polygon points="6,1 11,6 6,11 1,6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          </svg>
        )}
      </div>
    </Tag>
  )
}
