import { useId } from 'react'
import type { SlotReelThemeKey, SlotSymbolKey } from '../types'
import { renderThemedSlotSymbol } from './SlotSymbolThemes'

interface SlotSymbolIconProps {
  symbol: SlotSymbolKey
  theme?: SlotReelThemeKey
  className?: string
  label?: string
}

/**
 * Custom illustrated vector icons for Symm Slots across 6 distinct art-style themes.
 * Uses per-instance `useId()` gradient/filter IDs so simultaneous symbols never collide.
 */
export function SlotSymbolIcon({
  symbol,
  theme = 'arcade_gloss',
  className = '',
  label,
}: SlotSymbolIconProps) {
  const uid = useId().replace(/:/g, '')
  const a11yProps = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const)

  if (theme !== 'arcade_gloss') {
    return renderThemedSlotSymbol({
      symbol,
      theme,
      uid,
      className,
      a11yProps,
    })
  }

  if (symbol === 'cherry') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-cherry ${className}`}
        {...a11yProps}
      >
        <defs>
          <radialGradient id={`chA-${uid}`} cx="34%" cy="28%" r="70%">
            <stop offset="0%" stopColor="#fda4af" />
            <stop offset="38%" stopColor="#f43f5e" />
            <stop offset="82%" stopColor="#9f1239" />
            <stop offset="100%" stopColor="#4c0519" />
          </radialGradient>
          <linearGradient id={`chStem-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#bef264" />
            <stop offset="100%" stopColor="#16a34a" />
          </linearGradient>
        </defs>
        {/* Twin arched stems + leaf */}
        <path
          d="M22 33 C23 20, 31 12, 38 8 C37 18, 41 26, 45 34"
          fill="none"
          stroke={`url(#chStem-${uid})`}
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M37 10 C45 7, 54 11, 53 18 C46 21, 39 17, 37 10 Z"
          fill={`url(#chStem-${uid})`}
          stroke="#ecfccb"
          strokeWidth="1.1"
        />
        {/* Left cherry */}
        <circle
          cx="21"
          cy="43"
          r="13.5"
          fill={`url(#chA-${uid})`}
          stroke="#fecdd3"
          strokeWidth="1.6"
        />
        <path
          d="M14 38 A8 8 0 0 1 22 33"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity="0.85"
        />
        {/* Right overlapping cherry */}
        <circle
          cx="43"
          cy="45"
          r="13.5"
          fill={`url(#chA-${uid})`}
          stroke="#fecdd3"
          strokeWidth="1.6"
        />
        <path
          d="M36 40 A8 8 0 0 1 44 35"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity="0.88"
        />
        <circle cx="49" cy="50" r="1.8" fill="#fda4af" opacity="0.65" />
      </svg>
    )
  }

  if (symbol === 'coin') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-coin ${className}`}
        {...a11yProps}
      >
        <defs>
          <radialGradient id={`cnRim-${uid}`} cx="32%" cy="25%" r="76%">
            <stop offset="0%" stopColor="#fef9c3" />
            <stop offset="35%" stopColor="#facc15" />
            <stop offset="78%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#78350f" />
          </radialGradient>
          <linearGradient id={`cnIn-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ca8a04" />
            <stop offset="50%" stopColor="#fde047" />
            <stop offset="100%" stopColor="#92400e" />
          </linearGradient>
        </defs>
        {/* 3D bottom bullion thickness */}
        <ellipse cx="32" cy="36" rx="23" ry="22" fill="#78350f" />
        {/* Main coin face */}
        <circle
          cx="32"
          cy="31"
          r="22.5"
          fill={`url(#cnRim-${uid})`}
          stroke="#fef08a"
          strokeWidth="2"
        />
        <circle
          cx="32"
          cy="31"
          r="16.5"
          fill={`url(#cnIn-${uid})`}
          stroke="#78350f"
          strokeWidth="1.5"
        />
        {/* Embossed symmetrical city diamond crest */}
        <polygon
          points="32,18 42,31 32,44 22,31"
          fill="#fef9c3"
          stroke="#92400e"
          strokeWidth="1.6"
        />
        <polygon points="32,23 37,31 32,39 27,31" fill="#f59e0b" />
        {/* Sparkle star */}
        <path
          d="M49 12 L51 17 L56 19 L51 21 L49 26 L47 21 L42 19 L47 17 Z"
          fill="#ffffff"
        />
      </svg>
    )
  }

  if (symbol === 'clover') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-clover ${className}`}
        {...a11yProps}
      >
        <defs>
          <radialGradient id={`clv-${uid}`} cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#bbf7d0" />
            <stop offset="42%" stopColor="#22c55e" />
            <stop offset="85%" stopColor="#15803d" />
            <stop offset="100%" stopColor="#052e16" />
          </radialGradient>
        </defs>
        {/* Stem */}
        <path
          d="M32 34 Q34 49 41 57"
          fill="none"
          stroke="#4ade80"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
        {/* 4 rotationally symmetrical heart leaves */}
        <path
          d="M32 29 C23 20, 17 9, 26 8 C30 8, 32 12, 32 15 C32 12, 34 8, 38 8 C47 9, 41 20, 32 29 Z"
          fill={`url(#clv-${uid})`}
          stroke="#86efac"
          strokeWidth="1.4"
        />
        <path
          d="M32 33 C23 42, 17 53, 26 54 C30 54, 32 50, 32 47 C32 50, 34 54, 38 54 C47 53, 41 42, 32 33 Z"
          fill={`url(#clv-${uid})`}
          stroke="#86efac"
          strokeWidth="1.4"
        />
        <path
          d="M30 31 C21 22, 10 16, 9 25 C9 29, 13 31, 16 31 C13 31, 9 33, 9 37 C10 46, 21 40, 30 31 Z"
          fill={`url(#clv-${uid})`}
          stroke="#86efac"
          strokeWidth="1.4"
        />
        <path
          d="M34 31 C43 22, 54 16, 55 25 C55 29, 51 31, 48 31 C51 31, 55 33, 55 37 C54 46, 43 40, 34 31 Z"
          fill={`url(#clv-${uid})`}
          stroke="#86efac"
          strokeWidth="1.4"
        />
        {/* Golden symmetry core */}
        <polygon
          points="32,25 38,31 32,37 26,31"
          fill="#fde047"
          stroke="#ca8a04"
          strokeWidth="1.3"
        />
      </svg>
    )
  }

  if (symbol === 'bell') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-bell ${className}`}
        {...a11yProps}
      >
        <defs>
          <linearGradient id={`blG-${uid}`} x1="15%" y1="10%" x2="85%" y2="90%">
            <stop offset="0%" stopColor="#fef9c3" />
            <stop offset="36%" stopColor="#fbbf24" />
            <stop offset="75%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#78350f" />
          </linearGradient>
        </defs>
        {/* Sonic chime arcs */}
        <path
          d="M11 24 A16 16 0 0 1 16 13"
          fill="none"
          stroke="#fde047"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.8"
        />
        <path
          d="M53 24 A16 16 0 0 0 48 13"
          fill="none"
          stroke="#fde047"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.8"
        />
        {/* Top crown loop */}
        <circle
          cx="32"
          cy="11"
          r="4.5"
          fill="#f59e0b"
          stroke="#fef08a"
          strokeWidth="1.8"
        />
        {/* Ruby clapper */}
        <circle
          cx="32"
          cy="51"
          r="6.2"
          fill="#f43f5e"
          stroke="#fecdd3"
          strokeWidth="1.5"
        />
        {/* Bell dome */}
        <path
          d="M32 14 C20 14, 15 24, 14 37 C13 42, 9 45, 9 47 L55 47 C55 45, 51 42, 50 37 C49 24, 44 14, 32 14 Z"
          fill={`url(#blG-${uid})`}
          stroke="#fef08a"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Specular shine stripe */}
        <path
          d="M23 20 C20 26, 19 33, 18 41"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.72"
        />
        <line
          x1="12"
          y1="43"
          x2="52"
          y2="43"
          stroke="#92400e"
          strokeWidth="1.6"
        />
      </svg>
    )
  }

  if (symbol === 'energy') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-energy ${className}`}
        {...a11yProps}
      >
        <defs>
          <linearGradient id={`enCore-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#a5f3fc" />
            <stop offset="45%" stopColor="#06b6d4" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </linearGradient>
          <linearGradient id={`enCap-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#cbd5e1" />
            <stop offset="50%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
        </defs>
        {/* Outer cyan aura */}
        <rect
          x="16"
          y="12"
          width="32"
          height="43"
          rx="9"
          fill={`url(#enCore-${uid})`}
          stroke="#67e8f9"
          strokeWidth="2.2"
        />
        {/* Top battery terminal */}
        <rect
          x="24"
          y="6"
          width="16"
          height="6"
          rx="2.5"
          fill={`url(#enCap-${uid})`}
          stroke="#e2e8f0"
          strokeWidth="1.2"
        />
        {/* Chrome top/bottom bands */}
        <rect x="17" y="13" width="30" height="5" rx="2" fill={`url(#enCap-${uid})`} />
        <rect x="17" y="49" width="30" height="5" rx="2" fill={`url(#enCap-${uid})`} />
        {/* Segment charge lines */}
        <line x1="20" y1="27" x2="44" y2="27" stroke="#bae6fd" strokeOpacity="0.45" strokeWidth="1.4" />
        <line x1="20" y1="40" x2="44" y2="40" stroke="#bae6fd" strokeOpacity="0.45" strokeWidth="1.4" />
        {/* Blazing golden lightning bolt */}
        <polygon
          points="35,18 23,34 31,34 28,48 42,31 33,31"
          fill="#fde047"
          stroke="#78350f"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {/* +Sparkle */}
        <path
          d="M52 13 V21 M48 17 H56"
          stroke="#67e8f9"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    )
  }

  if (symbol === 'vault') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-vault ${className}`}
        {...a11yProps}
      >
        <defs>
          <radialGradient id={`pgB-${uid}`} cx="36%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#fbcfe8" />
            <stop offset="45%" stopColor="#ec4899" />
            <stop offset="88%" stopColor="#9d174d" />
            <stop offset="100%" stopColor="#500724" />
          </radialGradient>
          <linearGradient id={`pgGold-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="55%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#92400e" />
          </linearGradient>
        </defs>
        {/* Perky Piggy Ears */}
        <polygon
          points="13,26 10,12 24,18"
          fill="#db2777"
          stroke="#fbcfe8"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <polygon
          points="51,26 54,12 40,18"
          fill="#db2777"
          stroke="#fbcfe8"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Golden King Crown on top */}
        <polygon
          points="23,16 25,7 32,12 39,7 41,16"
          fill={`url(#pgGold-${uid})`}
          stroke="#fef9c3"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {/* Armored Piggy Head/Safe Body */}
        <ellipse
          cx="32"
          cy="36"
          rx="22"
          ry="19.5"
          fill={`url(#pgB-${uid})`}
          stroke="#fbcfe8"
          strokeWidth="2"
        />
        {/* Cheeky eyes */}
        <circle cx="22" cy="30" r="2.7" fill="#1e1b4b" />
        <circle cx="21.2" cy="29.2" r="1" fill="#ffffff" />
        <circle cx="42" cy="30" r="2.7" fill="#1e1b4b" />
        <circle cx="41.2" cy="29.2" r="1" fill="#ffffff" />
        {/* Golden Safe Combination Dial Snout! */}
        <ellipse
          cx="32"
          cy="41"
          rx="10.5"
          ry="8.2"
          fill={`url(#pgGold-${uid})`}
          stroke="#fef08a"
          strokeWidth="1.7"
        />
        <circle cx="32" cy="41" r="4.2" fill="#78350f" stroke="#fde047" strokeWidth="1.3" />
        <line x1="32" y1="35" x2="32" y2="47" stroke="#fef08a" strokeWidth="1.3" />
        <line x1="25" y1="41" x2="39" y2="41" stroke="#fef08a" strokeWidth="1.3" />
      </svg>
    )
  }

  if (symbol === 'diamond') {
    return (
      <svg
        viewBox="0 0 64 64"
        className={`slot-svg-icon slot-sym-diamond ${className}`}
        {...a11yProps}
      >
        <defs>
          <linearGradient id={`dmTop-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" stopColor="#a5f3fc" />
            <stop offset="100%" stopColor="#c084fc" />
          </linearGradient>
          <linearGradient id={`dmBot-${uid}`} x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="52%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#6d28d9" />
          </linearGradient>
        </defs>
        {/* Outer diamond silhouette */}
        <polygon
          points="18,13 46,13 57,26 32,55 7,26"
          fill={`url(#dmBot-${uid})`}
          stroke="#e0f2fe"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* Crown table */}
        <polygon
          points="18,13 46,13 57,26 7,26"
          fill={`url(#dmTop-${uid})`}
          opacity="0.92"
        />
        {/* Facet lines */}
        <polygon
          points="24,26 40,26 32,55"
          fill="#c4b5fd"
          opacity="0.45"
        />
        <polyline
          points="18,13 24,26 32,13 40,26 46,13"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <line x1="7" y1="26" x2="57" y2="26" stroke="#ffffff" strokeWidth="1.6" />
        <line x1="24" y1="26" x2="32" y2="55" stroke="#e0f2fe" strokeWidth="1.3" />
        <line x1="40" y1="26" x2="32" y2="55" stroke="#e0f2fe" strokeWidth="1.3" />
        {/* Prism star glint */}
        <path
          d="M15 8 L16.5 12 L20.5 13.5 L16.5 15 L15 19 L13.5 15 L9.5 13.5 L13.5 12 Z"
          fill="#ffffff"
        />
        {/* Holographic WILD crest ribbon */}
        <rect
          x="12"
          y="44"
          width="40"
          height="14"
          rx="4.5"
          fill="#1e1b4b"
          stroke="#e879f9"
          strokeWidth="1.6"
        />
        <text
          x="32"
          y="54.2"
          textAnchor="middle"
          fill="#fef08a"
          fontSize="9.8"
          fontWeight="900"
          letterSpacing="0.8"
          fontFamily="system-ui, -apple-system, sans-serif"
        >
          WILD
        </text>
      </svg>
    )
  }

  // 'seven' — Triple-7 Vegas Neon Jackpot
  return (
    <svg
      viewBox="0 0 64 64"
      className={`slot-svg-icon slot-sym-seven ${className}`}
      {...a11yProps}
    >
      <defs>
        <linearGradient id={`svMain-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="28%" stopColor="#f97316" />
          <stop offset="68%" stopColor="#e11d48" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>
        <linearGradient id={`svGold-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="50%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
      </defs>
      {/* Backing gold glow shield */}
      <circle
        cx="32"
        cy="33"
        r="24"
        fill="#450a0a"
        stroke={`url(#svGold-${uid})`}
        strokeWidth="2.4"
      />
      {/* Left & Right flanking golden 7s */}
      <path
        d="M8 21 H23 L15 44 H10 L17 26 H8 Z"
        fill={`url(#svGold-${uid})`}
        opacity="0.92"
      />
      <path
        d="M41 21 H56 L48 44 H43 L50 26 H41 Z"
        fill={`url(#svGold-${uid})`}
        opacity="0.92"
      />
      {/* Hero foreground blazing 7 */}
      <path
        d="M17 14 H48 L33 53 H23 L36 22 H17 Z"
        fill={`url(#svMain-${uid})`}
        stroke="#fef9c3"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      {/* Sparkle glints */}
      <path
        d="M49 9 L50.8 13.5 L55.5 15.2 L50.8 17 L49 21.5 L47.2 17 L42.5 15.2 L47.2 13.5 Z"
        fill="#ffffff"
      />
    </svg>
  )
}
