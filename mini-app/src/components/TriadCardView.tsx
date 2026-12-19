import type { CSSProperties } from 'react'
import type { CatalogCard, EffectiveEdges, HydratedHandCard } from '../types'
import { formatRank } from '../triadPreview'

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

function ProceduralEmblem({ card }: { card: CardLike }) {
  const seed = card.card_number || 1
  const rot = (seed * 37) % 360
  const sides = 3 + (seed % 6) // 3..8 polygon vertices
  const rOuter = 38
  const rInner = 19 + (seed % 9)

  const polyPoints: string[] = []
  const starPoints: string[] = []
  for (let i = 0; i < sides; i++) {
    const a1 = ((Math.PI * 2 * i) / sides) - Math.PI / 2
    const a2 = a1 + Math.PI / sides
    polyPoints.push(`${50 + rOuter * Math.cos(a1)},${50 + rOuter * Math.sin(a1)}`)
    starPoints.push(`${50 + rOuter * Math.cos(a1)},${50 + rOuter * Math.sin(a1)}`)
    starPoints.push(`${50 + rInner * Math.cos(a2)},${50 + rInner * Math.sin(a2)}`)
  }

  return (
    <svg
      className="card-emblem-svg"
      viewBox="0 0 100 100"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`g-${card.card_key}`} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor={`hsl(${card.hue_a} 90% 62% / 0.42)`} />
          <stop offset="100%" stopColor={`hsl(${card.hue_b} 85% 45% / 0.04)`} />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="44" fill={`url(#g-${card.card_key})`} />
      <g
        transform={`rotate(${rot} 50 50)`}
        fill="none"
        stroke={`hsl(${card.hue_a} 85% 68% / 0.45)`}
        strokeWidth="1.6"
      >
        {card.theme === 'GEOMETRY' && (
          <>
            <polygon points={polyPoints.join(' ')} />
            <polygon
              points={starPoints.join(' ')}
              stroke={`hsl(${card.hue_b} 90% 72% / 0.35)`}
            />
          </>
        )}
        {card.theme === 'SYNTH' && (
          <>
            <circle cx="50" cy="50" r="34" strokeDasharray="6 4" />
            <path
              d="M 14 50 Q 26 22, 38 50 T 62 50 T 86 50"
              stroke={`hsl(${card.hue_b} 95% 72% / 0.6)`}
              strokeWidth="2.2"
            />
          </>
        )}
        {card.theme === 'ARCADE' && (
          <>
            <rect x="20" y="20" width="60" height="60" rx="6" />
            <rect
              x="31"
              y="31"
              width="38"
              height="38"
              rx="4"
              transform="rotate(45 50 50)"
              stroke={`hsl(${card.hue_b} 90% 70% / 0.5)`}
            />
          </>
        )}
        {card.theme === 'CYBER' && (
          <>
            <circle cx="50" cy="50" r="35" />
            <circle cx="50" cy="50" r="22" strokeDasharray="3 5" />
            <line x1="50" y1="8" x2="50" y2="26" />
            <line x1="50" y1="74" x2="50" y2="92" />
            <line x1="8" y1="50" x2="26" y2="50" />
            <line x1="74" y1="50" x2="92" y2="50" />
          </>
        )}
        {card.theme === 'LORE' && (
          <>
            <polygon points={starPoints.join(' ')} />
            <circle
              cx="50"
              cy="50"
              r="26"
              stroke={`hsl(${card.hue_b} 90% 72% / 0.5)`}
            />
          </>
        )}
      </g>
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

  const symBadge =
    card.symmetry_type === 'PURE'
      ? '✦'
      : card.symmetry_type === 'DUAL'
        ? '✥'
        : card.symmetry_type === 'HORIZONTAL'
          ? '↔'
          : card.symmetry_type === 'VERTICAL'
            ? '↕'
            : null

  const styleVars = {
    '--card-hue-a': String(card.hue_a),
    '--card-hue-b': String(card.hue_b),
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
      <ProceduralEmblem card={card} />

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
        {symBadge && (
          <span className="sym-pill" title={`Symmetry: ${card.symmetry_type}`}>
            {symBadge}
          </span>
        )}
        {locked && (
          <span className="lock-pill" title="Crystalline Locked">
            🔒
          </span>
        )}
      </div>

      {countBadge && countBadge > 1 && (
        <span className="stack-count-badge">×{countBadge}</span>
      )}
      {inDeck && <span className="deck-equipped-dot" title="Equipped in 5-Card Deck" />}

      {/* Center Emblem Glyph */}
      <div className="card-center-glyph" aria-hidden="true">
        {card.glyph}
      </div>

      {/* Bottom Name & Stars */}
      <div className="card-footer">
        <div className="card-stars" aria-hidden="true">
          {card.rarity > 0 ? '★'.repeat(card.rarity) : '◇'}
        </div>
        <div className="card-title">{card.name}</div>
      </div>
    </Tag>
  )
}
