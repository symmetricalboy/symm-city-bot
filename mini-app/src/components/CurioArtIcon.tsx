import { useId } from 'react'

interface CurioArtIconProps {
  shapeId: number
  icon?: string
  colorHex: string
  colorSecondary: string
  colorGlow?: string
  size?: 'sm' | 'md' | 'lg'
}

function polyPoints(sides: number, radius: number, rotDeg = -90): string {
  const pts: string[] = []
  const rad0 = (rotDeg * Math.PI) / 180
  for (let i = 0; i < sides; i++) {
    const a = rad0 + (Math.PI * 2 * i) / sides
    pts.push(
      `${(50 + radius * Math.cos(a)).toFixed(2)},${(50 + radius * Math.sin(a)).toFixed(2)}`,
    )
  }
  return pts.join(' ')
}

function starPoints(
  points: number,
  outerR: number,
  innerR: number,
  rotDeg = -90,
): string {
  const pts: string[] = []
  const rad0 = (rotDeg * Math.PI) / 180
  for (let i = 0; i < points; i++) {
    const a1 = rad0 + (Math.PI * 2 * i) / points
    const a2 = a1 + Math.PI / points
    pts.push(
      `${(50 + outerR * Math.cos(a1)).toFixed(2)},${(50 + outerR * Math.sin(a1)).toFixed(2)}`,
    )
    pts.push(
      `${(50 + innerR * Math.cos(a2)).toFixed(2)},${(50 + innerR * Math.sin(a2)).toFixed(2)}`,
    )
  }
  return pts.join(' ')
}

function renderCurioCenterArt(
  id: number,
  c1: string,
  c2: string,
  grad: string,
) {
  const motif = ((id % 16) + 16) % 16
  const tierVariant = Math.floor(id / 16) % 4

  return (
    <g className="curio-center-motif">
      {tierVariant >= 2 && (
        <circle
          cx="50"
          cy="50"
          r="19"
          fill="none"
          stroke={c2}
          strokeOpacity="0.4"
          strokeDasharray={tierVariant === 3 ? '2.5 2.5' : undefined}
          strokeWidth="1.1"
        />
      )}
      {motif === 0 && (
        <>
          <polygon points="50,33 65,48 50,55 35,48" fill={grad} fillOpacity="0.85" />
          <polygon points="50,55 59,66 50,62 41,66" fill={c1} />
          <line x1="34" y1="48" x2="66" y2="48" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.2" />
        </>
      )}
      {motif === 1 && (
        <>
          <polygon points={polyPoints(6, 15, -90)} fill={grad} fillOpacity="0.28" stroke={c1} strokeWidth="2" />
          <polygon points="50,40 57,50 50,60 43,50" fill={c1} />
        </>
      )}
      {motif === 2 && (
        <>
          <circle cx="45" cy="45" r="6" fill={grad} fillOpacity="0.8" />
          <circle cx="55" cy="45" r="6" fill={grad} fillOpacity="0.8" />
          <circle cx="45" cy="55" r="6" fill={grad} fillOpacity="0.8" />
          <circle cx="55" cy="55" r="6" fill={grad} fillOpacity="0.8" />
          <circle cx="50" cy="50" r="2.8" fill="#ffffff" />
        </>
      )}
      {motif === 3 && (
        <>
          <rect x="37" y="37" width="26" height="26" rx="5" fill={grad} fillOpacity="0.26" stroke={c1} strokeWidth="2" />
          <circle cx="43.5" cy="43.5" r="2" fill="#fff" />
          <circle cx="56.5" cy="43.5" r="2" fill="#fff" />
          <circle cx="50" cy="50" r="2.2" fill={c1} />
          <circle cx="43.5" cy="56.5" r="2" fill="#fff" />
          <circle cx="56.5" cy="56.5" r="2" fill="#fff" />
        </>
      )}
      {motif === 4 && (
        <>
          <rect x="36" y="36" width="28" height="28" rx="3" fill={grad} fillOpacity="0.25" stroke={c1} strokeWidth="2" />
          <rect x="41" y="36" width="18" height="9" fill={c1} fillOpacity="0.7" />
          <circle cx="50" cy="54" r="5" stroke="#fff" strokeWidth="1.6" fill="none" />
        </>
      )}
      {motif === 5 && (
        <>
          <path d="M36 42h28v17a3 3 0 0 1-3 3H39a3 3 0 0 1-3-3V42Z" fill={grad} fillOpacity="0.28" stroke={c1} strokeWidth="2" />
          <line x1="43" y1="42" x2="43" y2="54" stroke="#fff" strokeWidth="2" />
          <line x1="50" y1="42" x2="50" y2="54" stroke="#fff" strokeWidth="2" />
          <line x1="57" y1="42" x2="57" y2="54" stroke="#fff" strokeWidth="2" />
        </>
      )}
      {motif === 6 && (
        <>
          <polygon points="50,33 65,58 35,58" fill={grad} fillOpacity="0.34" stroke={c1} strokeWidth="2" />
          <line x1="33" y1="50" x2="50" y2="46" stroke="#fff" strokeWidth="1.6" />
          <line x1="50" y1="46" x2="67" y2="43" stroke={c1} strokeWidth="1.8" />
          <line x1="50" y1="46" x2="67" y2="50" stroke="#fff" strokeWidth="1.5" />
          <line x1="50" y1="46" x2="67" y2="57" stroke={c2} strokeWidth="1.8" />
        </>
      )}
      {motif === 7 && (
        <>
          <polygon points="50,34 65,50 50,66 35,50" fill={grad} fillOpacity="0.4" stroke="#fff" strokeWidth="1.6" />
          <polygon points="50,41 58,50 50,59 42,50" fill={c1} />
        </>
      )}
      {motif === 8 && (
        <>
          <path d="M50 47c-6-9-15-8-15 0 0 6 7 9 15 4 8 5 15 2 15-4 0-8-9-9-15 0Z" fill={grad} stroke="#fff" strokeWidth="1.4" />
          <line x1="50" y1="39" x2="50" y2="61" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {motif === 9 && (
        <>
          <rect x="35" y="40" width="30" height="20" rx="4" fill={grad} fillOpacity="0.28" stroke={c1} strokeWidth="2" />
          <circle cx="43.5" cy="50" r="4" stroke="#fff" strokeWidth="1.6" fill="none" />
          <circle cx="56.5" cy="50" r="4" stroke="#fff" strokeWidth="1.6" fill="none" />
          <line x1="43.5" y1="46" x2="56.5" y2="46" stroke={c1} strokeWidth="1.3" />
        </>
      )}
      {motif === 10 && (
        <>
          <path d="M40 36h20M40 64h20M42 36c0 8 8 10 8 14s-8 6-8 14M58 36c0 8-8 10-8 14s8 6 8 14" stroke={c1} strokeWidth="2" strokeLinecap="round" fill="none" />
          <circle cx="50" cy="50" r="2.5" fill="#fff" />
        </>
      )}
      {motif === 11 && (
        <>
          <circle cx="50" cy="50" r="14" fill={grad} fillOpacity="0.28" stroke={c1} strokeWidth="2" />
          <ellipse cx="50" cy="50" rx="16" ry="6" fill="none" stroke="#fff" strokeWidth="1.4" transform="rotate(-28 50 50)" />
          <circle cx="50" cy="50" r="4" fill="#fff" />
        </>
      )}
      {motif === 12 && (
        <>
          <path d="M36 58h28l2-15-8 6-8-12-8 12-8-6 2 15Z" fill={grad} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="50" cy="35" r="2" fill="#fff" />
        </>
      )}
      {motif === 13 && (
        <>
          <rect x="36" y="36" width="19" height="19" fill="none" stroke={c1} strokeWidth="1.8" />
          <rect x="45" y="45" width="19" height="19" fill={grad} fillOpacity="0.25" stroke="#fff" strokeWidth="1.6" />
          <line x1="36" y1="36" x2="45" y2="45" stroke={c2} strokeWidth="1.3" />
          <line x1="55" y1="36" x2="64" y2="45" stroke={c2} strokeWidth="1.3" />
          <line x1="36" y1="55" x2="45" y2="64" stroke={c2} strokeWidth="1.3" />
          <line x1="55" y1="55" x2="64" y2="64" stroke={c2} strokeWidth="1.3" />
        </>
      )}
      {motif === 14 && (
        <>
          <polygon points={starPoints(8, 16, 7)} fill={grad} stroke="#fff" strokeWidth="1.3" />
          <circle cx="50" cy="50" r="4.2" fill="#090d16" stroke={c1} strokeWidth="1.5" />
        </>
      )}
      {motif === 15 && (
        <>
          <polygon points={polyPoints(8, 16, -67.5)} fill="none" stroke={c1} strokeWidth="1.8" />
          <polygon points={starPoints(6, 15, 6)} fill={grad} stroke="#fff" strokeWidth="1.2" />
          <circle cx="50" cy="50" r="3" fill="#fff" />
        </>
      )}
    </g>
  )
}

export function CurioArtIcon({
  shapeId,
  colorHex,
  colorSecondary,
  colorGlow,
  size = 'md',
}: CurioArtIconProps) {
  const uid = useId().replace(/:/g, '')
  const frameKind = shapeId % 8
  const innerKind = Math.floor(shapeId / 8) % 8

  return (
    <div
      className={`curio-art-badge curio-art-${size}`}
      style={
        colorGlow
          ? { boxShadow: `0 0 18px ${colorGlow}`, borderColor: colorHex }
          : { borderColor: colorHex }
      }
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" className="curio-art-svg">
        <defs>
          <radialGradient id={`curio-rad-${uid}`} cx="50%" cy="50%" r="52%">
            <stop offset="0%" stopColor={colorHex} stopOpacity="0.44" />
            <stop offset="65%" stopColor={colorSecondary} stopOpacity="0.16" />
            <stop offset="100%" stopColor={colorSecondary} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`curio-lin-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={colorHex} />
            <stop offset="100%" stopColor={colorSecondary} />
          </linearGradient>
        </defs>

        <circle cx="50" cy="50" r="46" fill={`url(#curio-rad-${uid})`} />

        {frameKind === 0 && (
          <polygon
            points={polyPoints(6, 40, -90)}
            fill="none"
            stroke={`url(#curio-lin-${uid})`}
            strokeWidth="2.4"
          />
        )}
        {frameKind === 1 && (
          <polygon
            points={polyPoints(8, 40, -67.5)}
            fill="none"
            stroke={`url(#curio-lin-${uid})`}
            strokeWidth="2.4"
          />
        )}
        {frameKind === 2 && (
          <polygon
            points={starPoints(8, 42, 31)}
            fill="none"
            stroke={`url(#curio-lin-${uid})`}
            strokeWidth="2.1"
          />
        )}
        {frameKind === 3 && (
          <rect
            x="15"
            y="15"
            width="70"
            height="70"
            rx="14"
            fill="none"
            stroke={`url(#curio-lin-${uid})`}
            strokeWidth="2.4"
          />
        )}
        {frameKind === 4 && (
          <>
            <polygon
              points="50,8 92,50 50,92 8,50"
              fill="none"
              stroke={`url(#curio-lin-${uid})`}
              strokeWidth="2.3"
            />
            <circle
              cx="50"
              cy="50"
              r="34"
              fill="none"
              stroke={colorHex}
              strokeOpacity="0.45"
              strokeWidth="1.3"
            />
          </>
        )}
        {frameKind === 5 && (
          <polygon
            points={starPoints(12, 42, 35)}
            fill="none"
            stroke={`url(#curio-lin-${uid})`}
            strokeWidth="2"
          />
        )}
        {frameKind === 6 && (
          <>
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="none"
              stroke={`url(#curio-lin-${uid})`}
              strokeWidth="2.4"
            />
            <circle
              cx="50"
              cy="50"
              r="33"
              fill="none"
              stroke={colorSecondary}
              strokeDasharray="6 6"
              strokeWidth="1.4"
            />
          </>
        )}
        {frameKind === 7 && (
          <>
            <polygon
              points={polyPoints(4, 41, -45)}
              fill="none"
              stroke={colorHex}
              strokeWidth="2"
            />
            <polygon
              points={polyPoints(4, 41, -90)}
              fill="none"
              stroke={colorSecondary}
              strokeWidth="2"
            />
          </>
        )}

        {innerKind === 0 && (
          <circle
            cx="50"
            cy="50"
            r="25"
            fill="rgba(9, 13, 22, 0.72)"
            stroke={colorHex}
            strokeOpacity="0.6"
            strokeWidth="1.4"
          />
        )}
        {innerKind === 1 && (
          <polygon
            points={polyPoints(6, 27, -60)}
            fill="rgba(9, 13, 22, 0.72)"
            stroke={colorSecondary}
            strokeOpacity="0.65"
            strokeWidth="1.4"
          />
        )}
        {innerKind === 2 && (
          <polygon
            points={starPoints(4, 30, 19, -45)}
            fill="rgba(9, 13, 22, 0.72)"
            stroke={colorHex}
            strokeOpacity="0.65"
            strokeWidth="1.4"
          />
        )}
        {innerKind === 3 && (
          <>
            <line x1="50" y1="12" x2="50" y2="88" stroke={colorHex} strokeOpacity="0.35" strokeWidth="1.2" />
            <line x1="12" y1="50" x2="88" y2="50" stroke={colorHex} strokeOpacity="0.35" strokeWidth="1.2" />
            <circle cx="50" cy="50" r="24" fill="rgba(9, 13, 22, 0.76)" stroke={colorSecondary} strokeWidth="1.4" />
          </>
        )}
        {innerKind === 4 && (
          <rect
            x="26"
            y="26"
            width="48"
            height="48"
            rx="10"
            fill="rgba(9, 13, 22, 0.74)"
            stroke={colorHex}
            strokeOpacity="0.65"
            strokeWidth="1.4"
          />
        )}
        {innerKind === 5 && (
          <polygon
            points={polyPoints(8, 26, -90)}
            fill="rgba(9, 13, 22, 0.74)"
            stroke={colorSecondary}
            strokeOpacity="0.7"
            strokeWidth="1.4"
          />
        )}
        {innerKind === 6 && (
          <>
            <ellipse cx="50" cy="50" rx="31" ry="18" fill="none" stroke={colorHex} strokeOpacity="0.45" strokeWidth="1.2" />
            <ellipse cx="50" cy="50" rx="18" ry="31" fill="none" stroke={colorSecondary} strokeOpacity="0.45" strokeWidth="1.2" />
            <circle cx="50" cy="50" r="21" fill="rgba(9, 13, 22, 0.78)" />
          </>
        )}
        {innerKind === 7 && (
          <polygon
            points={starPoints(6, 29, 21)}
            fill="rgba(9, 13, 22, 0.76)"
            stroke={colorHex}
            strokeOpacity="0.7"
            strokeWidth="1.4"
          />
        )}

        {renderCurioCenterArt(shapeId, colorHex, colorSecondary, `url(#curio-lin-${uid})`)}
      </svg>
    </div>
  )
}
