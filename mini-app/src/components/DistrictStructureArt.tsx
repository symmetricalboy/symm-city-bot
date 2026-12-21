import { useId } from 'react'

interface DistrictStructureArtProps {
  type: string
  accent: string
  level?: number
  boost?: number
  hp?: number
  size?: number
}

/**
 * 16 Complex Animated Geometric SVG Structures for Districts.
 * Each structure has unique multi-layered sacred/architectural geometry,
 * counter-rotating/pulsing/floating layers, level-scaled outer halos,
 * Overclock (`boost > 0`) harmonic rings, and Raid Damage (`hp < 100`) warning arcs.
 */
export function DistrictStructureArt({
  type,
  accent,
  level = 1,
  boost = 0,
  hp = 100,
  size,
}: DistrictStructureArtProps) {
  const uid = useId().replace(/:/g, '')
  const gradId = `dsg-${uid}`
  const isDamaged = hp < 100
  const highTier = level >= 5
  const apexTier = level >= 9

  const style: React.CSSProperties = {
    filter: `drop-shadow(0 0 ${Math.min(11, 3 + level * 0.7 + boost * 2)}px ${accent})`,
    ...(size ? { width: size, height: size } : {}),
  }

  return (
    <svg
      viewBox="0 0 64 64"
      className={`build-tile-svg dist-struct-svg ${isDamaged ? 'is-damaged-svg' : ''}`}
      style={style}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="45%" stopColor={accent} stopOpacity="0.55" />
          <stop offset="100%" stopColor={accent} stopOpacity="0.05" />
        </radialGradient>
      </defs>

      {/* Level 5+ & Level 9+ Evolved Architectural Framing */}
      {highTier && (
        <polygon
          points="32,3 57,17.5 57,46.5 32,61 7,46.5 7,17.5"
          fill="none"
          stroke={accent}
          strokeWidth="0.9"
          strokeOpacity="0.34"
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
          stroke="#ffffff"
          strokeWidth="0.8"
          strokeOpacity="0.4"
        />
      )}

      {/* Govern Overclock Harmonic Aura (Boost 1..3) */}
      {boost > 0 && (
        <circle
          cx="32"
          cy="32"
          r="27"
          fill="none"
          stroke="#fde047"
          strokeWidth={0.9 + boost * 0.35}
          strokeDasharray="5 3"
          strokeOpacity="0.8"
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
            strokeWidth="2"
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
    /* 1. SOLAR PRISM ARRAY — Nested counter-rotating heliostat diamonds & 8 sun-vectors */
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

    /* 2. TOKAMAK FUSION CORE — 3-axis gyroscope rings + magnetic containment hex */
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

    /* 3. ZERO-POINT CONDENSER — Crystalline spire + 3 levitating phase halos + apex hexagram */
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

    /* 4. ALLOY SMELTER — Octagonal crucible + dual counter-rotating forge gears + molten core */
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

    /* 5. PLASMA REFINERY — Triple hexagonal distillation cells + spinning rotor + rising core */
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

    /* 6. NANO-FABRICATOR — Isometric Metatron hexagon cube + sweeping laser fabrication beam */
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

    /* 7. ORBITAL SKYHOOK — Dual tether spire + diamond base + ascending orbital climber + top ring */
    case 'orbital_lift':
      return (
        <>
          <polygon
            points="32,36 52,47 32,58 12,47"
            fill={accent}
            fillOpacity="0.24"
            stroke={accent}
            strokeWidth="1.8"
          />
          <ellipse cx="32" cy="10" rx="13" ry="4" fill="none" stroke={accent} strokeWidth="1.7" className="dist-anim-pulse" />
          <line x1="29" y1="10" x2="29" y2="50" stroke={accent} strokeWidth="1.7" />
          <line x1="35" y1="10" x2="35" y2="50" stroke={accent} strokeWidth="1.7" />
          <g className="dist-anim-float">
            <polygon
              points="23,24 32,19 41,24 32,29"
              fill="#ffffff"
              stroke={accent}
              strokeWidth="1.4"
            />
          </g>
          <circle cx="32" cy="10" r="2.6" fill="#ffffff" />
        </>
      )

    /* 8. NEON HAB-TOWER — Stepped geometric arcology pyramid-spire + glowing window matrix */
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
          {/* Geometric window matrix */}
          <rect x="27" y="14" width="10" height="3.5" rx="1" fill="#ffffff" className="dist-anim-pulse" />
          <rect x="21" y="25" width="8" height="4" rx="1" fill={accent} />
          <rect x="35" y="25" width="8" height="4" rx="1" fill="#ffffff" fillOpacity="0.85" />
          <rect x="21" y="34" width="8" height="4" rx="1" fill="#ffffff" fillOpacity="0.85" className="dist-anim-pulse" />
          <rect x="35" y="34" width="8" height="4" rx="1" fill={accent} />
          <rect x="21" y="43" width="22" height="4.5" rx="1" fill={`url(#${gradId})`} stroke={accent} strokeWidth="1.1" />
        </>
      )

    /* 9. CYBER BAZAAR — Hexagonal tiered market pavilion + floating rotating holographic gem */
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

    /* 10. SYMMETRY OBELISK — 4-quadrant sacred octagram star + dual mirror axes */
    case 'symmetry_monument':
      return (
        <>
          <line x1="32" y1="4" x2="32" y2="60" stroke={accent} strokeOpacity="0.6" strokeWidth="1.2" />
          <line x1="4" y1="32" x2="60" y2="32" stroke={accent} strokeOpacity="0.6" strokeWidth="1.2" />
          <g className="dist-anim-spin-slow">
            <rect x="15" y="15" width="34" height="34" fill={accent} fillOpacity="0.13" stroke={accent} strokeWidth="1.7" />
          </g>
          <g className="dist-anim-spin-ccw">
            <polygon
              points="32,8 56,32 32,56 8,32"
              fill={accent}
              fillOpacity="0.16"
              stroke="#ffffff"
              strokeOpacity="0.8"
              strokeWidth="1.5"
            />
          </g>
          <polygon
            points="32,19 45,32 32,45 19,32"
            fill={`url(#${gradId})`}
            stroke={accent}
            strokeWidth="1.8"
          />
          <circle cx="32" cy="32" r="4" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* 11. RESEARCH LAB — Geodesic dome + 3 intersecting atomic orbital ellipses */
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

    /* 12. AI DATA MONOLITH — Tapered hexagonal monolith + 4 pulsing neural data strata + top halo */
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

    /* 13. HARMONIC CITADEL — 8D E8 sacred mandala + dual counter-rotating star polygons + tesseract */
    case 'quantum_archive':
      return (
        <>
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,6 45,9.5 54.5,19 58,32 54.5,45 45,54.5 32,58 19,54.5 9.5,45 6,32 9.5,19 19,9.5"
              fill={accent}
              fillOpacity="0.14"
              stroke={accent}
              strokeWidth="1.7"
            />
          </g>
          <g className="dist-anim-spin-ccw">
            <polygon points="32,11 50,42 14,42" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.4" />
            <polygon points="32,53 50,22 14,22" fill="none" stroke={accent} strokeWidth="1.5" />
          </g>
          <rect
            x="23"
            y="23"
            width="18"
            height="18"
            transform="rotate(45 32 32)"
            fill={`url(#${gradId})`}
            stroke="#ffffff"
            strokeWidth="1.6"
          />
          <circle cx="32" cy="32" r="4.5" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* 14. AEGIS PLASMA TURRET — Armored hex bastion + rotating twin-cannon turret & radar sweep */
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
            <line x1="29" y1="13" x2="29" y2="27" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="35" y1="13" x2="35" y2="27" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="32" cy="32" r="6.5" fill={`url(#${gradId})`} stroke="#ffffff" strokeWidth="1.5" />
          </g>
          <circle cx="32" cy="32" r="2.8" fill="#ffffff" className="dist-anim-pulse" />
        </>
      )

    /* 15. DRONE HANGAR — Octagonal launch bay + chevron blast doors + hovering delta formation */
    case 'drone_hangar':
      return (
        <>
          <polygon
            points="20,9 44,9 55,20 55,44 44,55 20,55 9,44 9,20"
            fill={accent}
            fillOpacity="0.16"
            stroke={accent}
            strokeWidth="1.9"
          />
          <path d="M15 24H49M15 40H49" stroke={accent} strokeOpacity="0.5" strokeWidth="1.3" />
          <g className="dist-anim-float">
            <polygon
              points="32,16 44,38 32,32 20,38"
              fill={`url(#${gradId})`}
              stroke="#ffffff"
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            <polygon points="19,43 24,50 19,48 14,50" fill={accent} />
            <polygon points="45,43 50,50 45,48 40,50" fill={accent} />
          </g>
        </>
      )

    /* 16. SHIELD & REPAIR DOME — Honeycomb geodesic barrier + rotating nano-cross emitter */
    case 'repair_bay':
    default:
      return (
        <>
          <circle
            cx="32"
            cy="32"
            r="23"
            fill={accent}
            fillOpacity="0.15"
            stroke={accent}
            strokeWidth="2"
          />
          <g className="dist-anim-spin-slow">
            <polygon
              points="32,11 50,21.5 50,42.5 32,53 14,42.5 14,21.5"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.65"
              strokeWidth="1.3"
              strokeDasharray="5 3"
            />
          </g>
          <circle cx="32" cy="32" r="12" fill={`url(#${gradId})`} className="dist-anim-pulse" />
          <path
            d="M32 24v16M24 32h16"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      )
  }
}
