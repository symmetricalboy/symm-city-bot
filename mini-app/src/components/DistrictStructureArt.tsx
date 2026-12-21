import { useId } from 'react'

interface DistrictStructureArtProps {
  type: string
  accent: string
  level?: number
  hp?: number
  powered?: boolean
  size?: number
}

/**
 * 32 Complex Animated Geometric SVG Structures for Districts v2 (Metropolis Edition).
 * Covers all 8 SimCity urban zones + two 2x2 Centerpiece Wonders (`harmonic_cathedral` & `orbital_skyhook`).
 */
export function DistrictStructureArt({
  type,
  accent,
  level = 1,
  hp = 100,
  powered = true,
  size,
}: DistrictStructureArtProps) {
  const uid = useId().replace(/:/g, '')
  const gradId = `dsg-${uid}`
  const isDamaged = hp < 100
  const highTier = level >= 3
  const apexTier = level >= 5

  const style: React.CSSProperties = {
    filter: powered
      ? `drop-shadow(0 0 ${Math.min(11, 3 + level * 1.1)}px ${accent})`
      : 'grayscale(0.55) opacity(0.58)',
    ...(size ? { width: size, height: size } : {}),
  }

  return (
    <svg
      viewBox="0 0 64 64"
      className={`build-tile-svg dist-struct-svg ${isDamaged ? 'is-damaged-svg' : ''} ${!powered ? 'is-unpowered-svg' : ''}`}
      style={style}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="48%" stopColor={accent} stopOpacity="0.58" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.06" />
        </radialGradient>
      </defs>

      {/* Level 3+ & Level 5 Max Evolved Architectural Framing */}
      {highTier && (
        <polygon
          points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5"
          fill="none"
          stroke={accent}
          strokeWidth="0.95"
          strokeOpacity="0.38"
          strokeDasharray="3 3"
          className="dist-anim-spin-slow"
        />
      )}
      {apexTier && (
        <circle
          cx="32"
          cy="32"
          r="29"
          fill="none"
          stroke="#fde047"
          strokeWidth="0.95"
          strokeOpacity="0.55"
          strokeDasharray="6 3"
          className="dist-anim-spin-ccw"
        />
      )}

      {renderGeometricStructure(type, accent, gradId)}

      {/* Raid Structural Damage Warning Arc */}
      {isDamaged && (
        <g className="dist-anim-pulse-fast">
          <path
            d="M10 16 L17 22 L13 27 M54 44 L47 40 L50 35"
            fill="none"
            stroke="#fb7185"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
    </svg>
  )
}

function renderGeometricStructure(type: string, accent: string, gradId: string) {
  switch (type) {
    /* ==================== 1. HOUSING / RESIDENTIAL (4) ==================== */
    case 'capsule_pods':
      return (
        <>
          <polygon
            points="32,9 43,15.5 43,28.5 32,35 21,28.5 21,15.5"
            fill={accent}
            fillOpacity="0.22"
            stroke={accent}
            strokeWidth="1.8"
          />
          <polygon
            points="21,29 32,35.5 32,48.5 21,55 10,48.5 10,35.5"
            fill={accent}
            fillOpacity="0.18"
            stroke={accent}
            strokeWidth="1.8"
          />
          <polygon
            points="43,29 54,35.5 54,48.5 43,55 32,48.5 32,35.5"
            fill={accent}
            fillOpacity="0.18"
            stroke={accent}
            strokeWidth="1.8"
          />
          <circle cx="32" cy="22" r="4.2" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.2" className="dist-anim-pulse" />
          <circle cx="21" cy="42" r="3.6" fill="#ffffff" fillOpacity="0.88" />
          <circle cx="43" cy="42" r="3.6" fill="#ffffff" fillOpacity="0.88" className="dist-anim-pulse" />
        </>
      )

    case 'hab_tower':
      return (
        <>
          <polygon
            points="24,10 40,10 44,22 49,22 49,54 15,54 15,22 20,22"
            fill={accent}
            fillOpacity="0.18"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <line x1="32" y1="4" x2="32" y2="10" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="32" cy="4" r="2" fill="#ffffff" className="dist-anim-pulse" />
          <rect x="27" y="14" width="10" height="3.5" rx="1" fill="#ffffff" className="dist-anim-pulse" />
          <rect x="21" y="25" width="8" height="4" rx="1" fill={accent} />
          <rect x="35" y="25" width="8" height="4" rx="1" fill="#ffffff" fillOpacity="0.85" />
          <rect x="21" y="34" width="8" height="4" rx="1" fill="#ffffff" fillOpacity="0.85" className="dist-anim-pulse" />
          <rect x="35" y="34" width="8" height="4" rx="1" fill={accent} />
          <rect x="21" y="43" width="22" height="4.5" rx="1" fill={`url(#${gradId})`} stroke={accent} strokeWidth="1.1" />
        </>
      )

    case 'sky_villa':
      return (
        <>
          <g className="dist-anim-spin-slow">
            <circle cx="32" cy="32" r="23" fill="none" stroke={accent} strokeOpacity="0.4" strokeWidth="1.2" strokeDasharray="4 4" />
          </g>
          <line x1="32" y1="12" x2="32" y2="55" stroke={accent} strokeWidth="2.2" />
          <g className="dist-anim-float">
            <polygon points="32,9 48,17 32,25 16,17" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.5" />
            <polygon points="32,23 52,32 32,41 12,32" fill={accent} fillOpacity="0.24" stroke={accent} strokeWidth="1.8" />
            <polygon points="32,38 46,45 32,52 18,45" fill={accent} fillOpacity="0.3" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="1.4" />
          </g>
          <circle cx="32" cy="17" r="2.8" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'arcology_spire':
      return (
        <>
          <polygon
            points="32,5 43,24 52,55 12,55 21,24"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <polygon
            points="32,12 40,55 24,55"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeOpacity="0.75"
            strokeWidth="1.3"
          />
          <g className="dist-anim-spin-cw">
            <ellipse cx="32" cy="29" rx="18" ry="5.5" fill="none" stroke="#ffffff" strokeWidth="1.5" />
          </g>
          <line x1="20" y1="41" x2="44" y2="41" stroke="#ffffff" strokeWidth="1.8" className="dist-anim-pulse" />
          <line x1="17" y1="48" x2="47" y2="48" stroke={accent} strokeWidth="1.8" />
          <circle cx="32" cy="9" r="2.5" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* ==================== 2. FOOD & PARKS (4) ==================== */
    case 'hydro_farm':
      return (
        <>
          <polygon
            points="32,7 54,28 48,54 16,54 10,28"
            fill={accent}
            fillOpacity="0.16"
            stroke={accent}
            strokeWidth="1.85"
            strokeLinejoin="round"
          />
          <line x1="32" y1="14" x2="32" y2="50" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
          <g className="dist-anim-float">
            <path d="M32 25C24 25 19 20 19 15c6 0 13 4 13 10Z" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.2" />
            <path d="M32 25c8 0 13-5 13-10-6 0-13 4-13 10Z" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.2" />
            <path d="M32 39c-9 0-15-5-15-11 7 0 15 4 15 11Z" fill={accent} fillOpacity="0.45" stroke={accent} strokeWidth="1.4" />
            <path d="M32 39c9 0 15-5 15-11-7 0-15 4-15 11Z" fill={accent} fillOpacity="0.45" stroke={accent} strokeWidth="1.4" />
          </g>
          <line x1="20" y1="48" x2="44" y2="48" stroke={accent} strokeWidth="2" strokeLinecap="round" />
        </>
      )

    case 'holo_park':
      return (
        <>
          <g className="dist-anim-spin-slow">
            <circle cx="32" cy="32" r="23" fill="none" stroke={accent} strokeWidth="1.4" strokeDasharray="5 3" />
            <polygon
              points="32,10 47,17 54,32 47,47 32,54 17,47 10,32 17,17"
              fill={accent}
              fillOpacity="0.14"
              stroke={accent}
              strokeWidth="1.6"
            />
          </g>
          <g className="dist-anim-spin-ccw">
            <polygon points="32,15 45,32 32,49 19,32" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" />
            <polygon points="15,32 32,19 49,32 32,45" fill="none" stroke={accent} strokeWidth="1.4" />
          </g>
          <circle cx="32" cy="32" r="6.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.4" className="dist-anim-pulse" />
        </>
      )

    case 'algae_vat':
      return (
        <>
          <rect x="11" y="15" width="11" height="36" rx="5.5" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="1.8" />
          <rect x="26.5" y="10" width="11" height="44" rx="5.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.7" />
          <rect x="42" y="15" width="11" height="36" rx="5.5" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="1.8" />
          <line x1="16.5" y1="24" x2="47.5" y2="24" stroke={accent} strokeWidth="1.5" />
          <line x1="16.5" y1="42" x2="47.5" y2="42" stroke={accent} strokeWidth="1.5" />
          <g className="dist-anim-float">
            <circle cx="16.5" cy="33" r="2.4" fill="#ffffff" />
            <circle cx="32" cy="27" r="3" fill="#ffffff" className="dist-anim-pulse" />
            <circle cx="47.5" cy="35" r="2.4" fill="#ffffff" />
          </g>
        </>
      )

    case 'eden_dome':
      return (
        <>
          <path
            d="M9 46 A23 23 0 0 1 55 46 Z"
            fill={`url(#${gradId})`}
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M32 23 V46 M18 30 L32 46 L46 30 M13 39 H51"
            stroke="#ffffff"
            strokeOpacity="0.65"
            strokeWidth="1.25"
          />
          <rect x="7" y="46" width="50" height="7" rx="3" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="1.7" />
          <g className="dist-anim-spin-slow">
            <circle cx="32" cy="34" r="25" fill="none" stroke={accent} strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="4 4" />
          </g>
          <circle cx="32" cy="22" r="3" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* ==================== 3. POWER & UTILITIES (4) ==================== */
    case 'solar_array':
      return (
        <>
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,8 56,32 32,56 8,32"
              fill={accent}
              fillOpacity="0.14"
              stroke={accent}
              strokeWidth="1.8"
            />
            <line x1="32" y1="8" x2="32" y2="56" stroke={accent} strokeWidth="1" strokeOpacity="0.45" />
            <line x1="8" y1="32" x2="56" y2="32" stroke={accent} strokeWidth="1" strokeOpacity="0.45" />
          </g>
          <g className="dist-anim-spin-ccw">
            <rect
              x="18"
              y="18"
              width="28"
              height="28"
              fill={accent}
              fillOpacity="0.16"
              stroke="#ffffff"
              strokeOpacity="0.7"
              strokeWidth="1.3"
            />
          </g>
          <polygon
            points="32,19 45,32 32,45 19,32"
            fill={`url(#${gradId})`}
            stroke={accent}
            strokeWidth="1.6"
          />
          <circle cx="32" cy="32" r="4.5" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'wind_spire':
      return (
        <>
          <line x1="32" y1="24" x2="32" y2="55" stroke={accent} strokeWidth="2.6" strokeLinecap="round" />
          <polygon points="22,55 42,55 37,49 27,49" fill={accent} fillOpacity="0.35" stroke={accent} strokeWidth="1.6" />
          <g style={{ transformOrigin: '32px 25px' }} className="dist-anim-spin-cw">
            <polygon points="32,25 29,7 35,9" fill="#ffffff" stroke={accent} strokeWidth="1.2" />
            <polygon points="32,25 49,33 44,38" fill="#ffffff" stroke={accent} strokeWidth="1.2" />
            <polygon points="32,25 15,33 20,38" fill="#ffffff" stroke={accent} strokeWidth="1.2" />
            <circle cx="32" cy="25" r="9.5" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" strokeDasharray="4 3" />
          </g>
          <circle cx="32" cy="25" r="3.6" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.4" />
        </>
      )

    case 'fusion_core':
      return (
        <>
          <polygon
            points="32,7 53.6,19.5 53.6,44.5 32,57 10.4,44.5 10.4,19.5"
            fill={accent}
            fillOpacity="0.12"
            stroke={accent}
            strokeWidth="1.8"
          />
          <g className="dist-anim-spin-cw">
            <ellipse cx="32" cy="32" rx="21" ry="8.5" fill="none" stroke={accent} strokeWidth="1.8" />
            <circle cx="53" cy="32" r="2.2" fill="#ffffff" />
            <circle cx="11" cy="32" r="2.2" fill="#ffffff" />
          </g>
          <g className="dist-anim-spin-ccw">
            <ellipse
              cx="32"
              cy="32"
              rx="8.5"
              ry="21"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.75"
              strokeWidth="1.5"
            />
          </g>
          <circle cx="32" cy="32" r="8" fill={`url(#${gradId})`} className="dist-anim-pulse" />
          <circle cx="32" cy="32" r="3.6" fill="#ffffff" />
        </>
      )

    case 'zero_point_spire':
      return (
        <>
          <polygon
            points="32,6 45,48 32,57 19,48"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="1.9"
          />
          <line x1="32" y1="6" x2="32" y2="57" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.3" />
          <g className="dist-anim-float">
            <ellipse cx="32" cy="22" rx="14" ry="4.2" fill="none" stroke="#ffffff" strokeWidth="1.5" />
            <ellipse cx="32" cy="33" rx="18" ry="5.2" fill="none" stroke={accent} strokeWidth="1.7" />
            <ellipse cx="32" cy="44" rx="21" ry="5.8" fill="none" stroke={accent} strokeOpacity="0.65" strokeWidth="1.3" />
          </g>
          <g className="dist-anim-spin-cw">
            <polygon points="32,9 37,17 27,17" fill="#ffffff" fillOpacity="0.9" />
          </g>
        </>
      )

    /* ==================== 4. TRANSIT & CIVIC SERVICES (4) ==================== */
    case 'transit_hub':
      return (
        <>
          <rect x="6" y="28" width="52" height="8" rx="3" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="1.6" />
          <rect x="28" y="6" width="8" height="52" rx="3" fill={accent} fillOpacity="0.2" stroke={accent} strokeWidth="1.6" />
          <polygon
            points="32,16 48,32 32,48 16,32"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.8"
          />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="32" r="9" fill="none" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="4 3" />
          </g>
          <circle cx="13" cy="32" r="2.3" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="51" cy="32" r="2.3" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="32" cy="32" r="3.4" fill="#ffffff" />
        </>
      )

    case 'med_clinic':
      return (
        <>
          <polygon
            points="21,9 43,9 55,21 55,43 43,55 21,55 9,43 9,21"
            fill={accent}
            fillOpacity="0.16"
            stroke={accent}
            strokeWidth="1.9"
          />
          <g className="dist-anim-spin-slow">
            <circle cx="32" cy="32" r="18" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.3" strokeDasharray="5 3" />
          </g>
          <path
            d="M28 19 H36 V28 H45 V36 H36 V45 H28 V36 H19 V28 H28 Z"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.7"
            strokeLinejoin="round"
            className="dist-anim-pulse"
          />
        </>
      )

    case 'holo_theater':
      return (
        <>
          <path
            d="M10 47 C15 35, 49 35, 54 47 L49 54 H15 Z"
            fill={accent}
            fillOpacity="0.25"
            stroke={accent}
            strokeWidth="1.85"
            strokeLinejoin="round"
          />
          <path d="M16 41 C22 33, 42 33, 48 41" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.4" />
          <g className="dist-anim-float">
            <polygon
              points="32,8 36.5,18.5 47,23 36.5,27.5 32,38 27.5,27.5 17,23 27.5,18.5"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </g>
          <circle cx="32" cy="23" r="3" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'civic_precinct':
      return (
        <>
          <path
            d="M32 7 L51 15 V32 C51 44 43 52 32 57 C21 52 13 44 13 32 V15 Z"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="31" r="12" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" strokeDasharray="6 4" />
          </g>
          <polygon
            points="32,19 35.5,27.5 44,28.5 37.5,34 39.5,42.5 32,38 24.5,42.5 26.5,34 20,28.5 28.5,27.5"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.3"
          />
        </>
      )

    /* ==================== 5. COMMERCIAL ZONE (4) ==================== */
    case 'cyber_bazaar':
      return (
        <>
          <polygon
            points="10,28 32,17 54,28 48,33 16,33"
            fill={accent}
            fillOpacity="0.26"
            stroke={accent}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <rect x="15" y="33" width="34" height="19" rx="2" fill={accent} fillOpacity="0.14" stroke={accent} strokeWidth="1.8" />
          <line x1="26" y1="33" x2="26" y2="52" stroke={accent} strokeWidth="1.5" />
          <line x1="38" y1="33" x2="38" y2="52" stroke={accent} strokeWidth="1.5" />
          <g className="dist-anim-float">
            <polygon
              points="32,6 39,13 32,20 25,13"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </g>
          <circle cx="32" cy="42.5" r="3.5" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'neon_mall':
      return (
        <>
          <polygon
            points="16,18 48,18 54,53 10,53"
            fill={accent}
            fillOpacity="0.18"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <polygon
            points="32,18 46,35 32,53 18,35"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.5"
          />
          <line x1="13" y1="35" x2="51" y2="35" stroke={accent} strokeWidth="1.5" />
          <g className="dist-anim-spin-slow">
            <rect x="27" y="7" width="10" height="10" transform="rotate(45 32 12)" fill="#ffffff" fillOpacity="0.88" stroke={accent} strokeWidth="1.3" />
          </g>
        </>
      )

    case 'trade_port':
      return (
        <>
          <polygon
            points="10,40 54,40 48,53 16,53"
            fill={accent}
            fillOpacity="0.26"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path d="M18 40 V14 H44 L38 22 H18" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinejoin="round" />
          <line x1="36" y1="22" x2="36" y2="31" stroke={accent} strokeWidth="1.6" />
          <g className="dist-anim-float">
            <rect x="28" y="29" width="16" height="8" rx="1.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.5" />
          </g>
          <circle cx="24" cy="46.5" r="2.2" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="40" cy="46.5" r="2.2" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'central_bank':
      return (
        <>
          <polygon
            points="32,8 53,20 53,48 32,56 11,48 11,20"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <line x1="17" y1="24" x2="17" y2="46" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="2" />
          <line x1="47" y1="24" x2="47" y2="46" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="2" />
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,18 44,25 44,39 32,46 20,39 20,25"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.7"
            />
          </g>
          <polygon points="32,25 38,32 32,39 26,32" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* ==================== 6. INDUSTRY & FUEL (4) ==================== */
    case 'alloy_foundry':
      return (
        <>
          <polygon
            points="21,9 43,9 55,21 55,43 43,55 21,55 9,43 9,21"
            fill={accent}
            fillOpacity="0.16"
            stroke={accent}
            strokeWidth="1.9"
          />
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,14 37,19 44,19 44,26 49,32 44,38 44,45 37,45 32,50 27,45 20,45 20,38 15,32 20,26 20,19 27,19"
              fill="none"
              stroke={accent}
              strokeWidth="1.5"
            />
          </g>
          <polygon
            points="23,24 41,24 45,40 19,40"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeOpacity="0.8"
            strokeWidth="1.4"
          />
          <rect x="26" y="29" width="12" height="6" rx="2" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'fuel_refinery':
    case 'plasma_refinery':
      return (
        <>
          <polygon points="32,8 42,14 42,26 32,32 22,26 22,14" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.7" />
          <polygon points="21,29 31,35 31,47 21,53 11,47 11,35" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.7" />
          <polygon points="43,29 53,35 53,47 43,53 33,47 33,35" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.7" />
          <path d="M32 20L21 41L43 41Z" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="34" r="7" fill="none" stroke="#ffffff" strokeWidth="1.4" strokeDasharray="4 3" />
          </g>
          <circle cx="32" cy="20" r="3" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="21" cy="41" r="2.6" fill={accent} className="dist-anim-pulse" />
          <circle cx="43" cy="41" r="2.6" fill={accent} className="dist-anim-pulse" />
        </>
      )

    case 'nano_fab':
      return (
        <>
          <polygon
            points="32,8 53,20 53,44 32,56 11,44 11,20"
            fill={accent}
            fillOpacity="0.14"
            stroke={accent}
            strokeWidth="1.9"
          />
          <path
            d="M32 8V32M53 20L32 32M11 20L32 32M32 32V56M53 44L11 20M11 44L53 20"
            stroke={accent}
            strokeOpacity="0.48"
            strokeWidth="1.15"
          />
          <g className="dist-anim-spin-ccw">
            <polygon
              points="32,17 45,24.5 45,39.5 32,47 19,39.5 19,24.5"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.4"
            />
          </g>
          <line
            x1="14"
            y1="32"
            x2="50"
            y2="32"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinecap="round"
            className="dist-anim-float"
          />
        </>
      )

    case 'orbital_foundry':
      return (
        <>
          <rect x="14" y="10" width="10" height="22" rx="2" fill={accent} fillOpacity="0.25" stroke={accent} strokeWidth="1.7" />
          <rect x="40" y="10" width="10" height="22" rx="2" fill={accent} fillOpacity="0.25" stroke={accent} strokeWidth="1.7" />
          <polygon
            points="9,28 55,28 50,54 14,54"
            fill={accent}
            fillOpacity="0.22"
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="40" r="10" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.6" strokeDasharray="5 3" />
          </g>
          <circle cx="19" cy="10" r="2.6" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="45" cy="10" r="2.6" fill="#ffffff" className="dist-anim-pulse" />
          <circle cx="32" cy="40" r="4" fill="#ffffff" />
        </>
      )

    /* ==================== 7. SCIENCE & R&D (2) ==================== */
    case 'research_nexus':
      return (
        <>
          <polygon
            points="32,9 51,20 51,44 32,55 13,44 13,20"
            fill={accent}
            fillOpacity="0.13"
            stroke={accent}
            strokeWidth="1.6"
          />
          <g className="dist-anim-spin-cw">
            <ellipse cx="32" cy="32" rx="20" ry="7.5" transform="rotate(30 32 32)" fill="none" stroke={accent} strokeWidth="1.6" />
            <ellipse cx="32" cy="32" rx="20" ry="7.5" transform="rotate(-30 32 32)" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" />
          </g>
          <ellipse cx="32" cy="32" rx="7.5" ry="20" fill="none" stroke={accent} strokeOpacity="0.6" strokeWidth="1.3" />
          <polygon points="32,24 39,32 32,40 25,32" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'data_spire':
      return (
        <>
          <polygon
            points="32,7 46,17 42,54 22,54 18,17"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="17" r="9" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.3" strokeDasharray="4 3" />
          </g>
          <line x1="22" y1="26" x2="42" y2="26" stroke="#ffffff" strokeWidth="2" className="dist-anim-pulse" />
          <line x1="23" y1="34" x2="41" y2="34" stroke={accent} strokeWidth="2" />
          <line x1="24" y1="42" x2="40" y2="42" stroke="#ffffff" strokeWidth="2" className="dist-anim-pulse" />
          <line x1="25" y1="49" x2="39" y2="49" stroke={accent} strokeWidth="2" />
          <circle cx="32" cy="17" r="3.2" fill="#ffffff" />
        </>
      )

    /* ==================== 8. DEFENSE & 2x2 WONDERS (6) ==================== */
    case 'blast_wall':
      return (
        <>
          <rect
            x="9"
            y="14"
            width="46"
            height="36"
            rx="5"
            fill={accent}
            fillOpacity="0.24"
            stroke={accent}
            strokeWidth="2.2"
          />
          <path
            d="M15 32 L23 22 L32 32 L41 22 L49 32 M15 41 L23 31 L32 41 L41 31 L49 41"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.82"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="15" cy="19" r="1.8" fill="#ffffff" />
          <circle cx="49" cy="19" r="1.8" fill="#ffffff" />
          <circle cx="15" cy="45" r="1.8" fill="#ffffff" />
          <circle cx="49" cy="45" r="1.8" fill="#ffffff" />
        </>
      )

    case 'aegis_turret':
      return (
        <>
          <polygon
            points="32,8 52,18 52,42 32,56 12,42 12,18"
            fill={accent}
            fillOpacity="0.2"
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="12" fill="none" stroke={accent} strokeWidth="1.5" />
          <g className="dist-anim-spin-slow">
            <line x1="29" y1="12" x2="29" y2="27" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
            <line x1="35" y1="12" x2="35" y2="27" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="32" cy="32" r="6.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.5" />
          </g>
          <circle cx="32" cy="32" r="2.8" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'emp_flak':
      return (
        <>
          <g className="dist-anim-spin-ccw">
            <circle cx="32" cy="24" r="19" fill="none" stroke={accent} strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="3 4" />
          </g>
          <polygon points="22,54 42,54 36,24 28,24" fill={accent} fillOpacity="0.24" stroke={accent} strokeWidth="1.8" />
          <ellipse cx="32" cy="39" rx="12" ry="3.5" fill="none" stroke="#ffffff" strokeWidth="1.5" />
          <ellipse cx="32" cy="30" rx="15" ry="4.2" fill="none" stroke={accent} strokeWidth="1.6" />
          <circle cx="32" cy="18" r="6.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.7" className="dist-anim-pulse" />
          <path d="M18 14 L24 18 L20 22 M46 14 L40 18 L44 22" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )

    case 'harmonic_cathedral':
      return (
        <>
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,4 46,7.8 56.2,18 60,32 56.2,46 46,56.2 32,60 18,56.2 7.8,46 4,32 7.8,18 18,7.8"
              fill={accent}
              fillOpacity="0.16"
              stroke={accent}
              strokeWidth="1.8"
            />
          </g>
          <circle cx="14" cy="14" r="3" fill="#ffffff" fillOpacity="0.85" />
          <circle cx="50" cy="14" r="3" fill="#ffffff" fillOpacity="0.85" />
          <circle cx="14" cy="50" r="3" fill="#ffffff" fillOpacity="0.85" />
          <circle cx="50" cy="50" r="3" fill="#ffffff" fillOpacity="0.85" />
          <g className="dist-anim-spin-ccw">
            <polygon points="32,9 52,43 12,43" fill="none" stroke="#ffffff" strokeOpacity="0.85" strokeWidth="1.6" />
            <polygon points="32,55 52,21 12,21" fill="none" stroke={accent} strokeWidth="1.7" />
          </g>
          <rect
            x="22"
            y="22"
            width="20"
            height="20"
            transform="rotate(45 32 32)"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.8"
          />
          <circle cx="32" cy="32" r="5.2" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    case 'orbital_skyhook':
    case 'orbital_lift':
      return (
        <>
          <polygon
            points="32,34 56,46 32,59 8,46"
            fill={accent}
            fillOpacity="0.24"
            stroke={accent}
            strokeWidth="2"
          />
          <g className="dist-anim-spin-cw">
            <circle cx="32" cy="12" r="9.5" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" strokeDasharray="5 3" />
          </g>
          <ellipse cx="32" cy="12" rx="16" ry="4.8" fill="none" stroke={accent} strokeWidth="1.8" className="dist-anim-pulse" />
          <line x1="28.5" y1="12" x2="28.5" y2="50" stroke="#ffffff" strokeWidth="1.8" />
          <line x1="35.5" y1="12" x2="35.5" y2="50" stroke="#ffffff" strokeWidth="1.8" />
          <g className="dist-anim-float">
            <polygon
              points="20,26 32,20 44,26 32,32"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.6"
            />
          </g>
          <circle cx="32" cy="12" r="3.4" fill="#ffffff" />
        </>
      )

    case 'repair_bay':
    default:
      return (
        <>
          <circle
            cx="32"
            cy="32"
            r="23"
            fill={accent}
            fillOpacity="0.16"
            stroke={accent}
            strokeWidth="2"
          />
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,10 51,21 51,43 32,54 13,43 13,21"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.72"
              strokeWidth="1.4"
              strokeDasharray="5 3"
            />
          </g>
          <path
            d="M32 18 L43 23 V32 C43 39 38.5 44 32 47 C25.5 44 21 39 21 32 V23 Z"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.7"
            className="dist-anim-pulse"
          />
        </>
      )
  }
}
