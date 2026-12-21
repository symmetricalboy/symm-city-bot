import type { SlotReelThemeKey, SlotSymbolKey } from '../types'

interface ThemedSymbolProps {
  symbol: SlotSymbolKey
  theme: Exclude<SlotReelThemeKey, 'arcade_gloss'>
  uid: string
  className: string
  a11yProps: { role: 'img'; 'aria-label': string } | { 'aria-hidden': true }
}

/**
 * 5 additional distinct art-style renderers for the 8 Symm Slots objects:
 * - cyber_neon: Hollow glowing laser-line vector wireframes over dark cyber-glass
 * - retro_pixel: Crisp 16x16 integer-grid 8-bit pixel art (shapeRendering="crispEdges")
 * - stained_glass: Cathedral Art Deco geometric leaded-glass facets in 24K gold
 * - kawaii_pastel: Soft pastel chibi sticker art with rosy cheeks & sparkles
 * - royal_gilded: Luxury matte-obsidian medallions engraved in high-relief 24K gold
 */
export function renderThemedSlotSymbol({
  symbol,
  theme,
  uid,
  className,
  a11yProps,
}: ThemedSymbolProps) {
  if (theme === 'cyber_neon') {
    return renderCyberNeon(symbol, uid, className, a11yProps)
  }
  if (theme === 'retro_pixel') {
    return renderRetroPixel(symbol, className, a11yProps)
  }
  if (theme === 'stained_glass') {
    return renderStainedGlass(symbol, uid, className, a11yProps)
  }
  if (theme === 'kawaii_pastel') {
    return renderKawaiiPastel(symbol, uid, className, a11yProps)
  }
  return renderRoyalGilded(symbol, uid, className, a11yProps)
}

/* =========================================================================
 * 1. CYBER NEON WIREFRAME
 * ========================================================================= */
function renderCyberNeon(
  symbol: SlotSymbolKey,
  uid: string,
  className: string,
  a11yProps: ThemedSymbolProps['a11yProps'],
) {
  const colors: Record<SlotSymbolKey, { main: string; sub: string }> = {
    cherry: { main: '#ff2e93', sub: '#39ff14' },
    coin: { main: '#facc15', sub: '#38bdf8' },
    clover: { main: '#00ff9d', sub: '#22d3ee' },
    bell: { main: '#fbbf24', sub: '#fb7185' },
    energy: { main: '#38bdf8', sub: '#e879f9' },
    vault: { main: '#f472b6', sub: '#fbbf24' },
    diamond: { main: '#22d3ee', sub: '#a855f7' },
    seven: { main: '#ff3b3b', sub: '#fde047' },
  }
  const { main, sub } = colors[symbol]

  return (
    <svg
      viewBox="0 0 64 64"
      className={`slot-svg-icon slot-theme-cyber-neon slot-sym-${symbol} ${className}`}
      {...a11yProps}
    >
      <defs>
        <filter id={`ng-${uid}`} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="2.1" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {/* Subtle HUD corner brackets */}
      <path
        d="M6 15 V6 H15 M49 6 H58 V15 M58 49 V58 H49 M15 58 H6 V49"
        fill="none"
        stroke={main}
        strokeWidth="1.2"
        strokeOpacity="0.45"
      />
      <g filter={`url(#ng-${uid})`} strokeLinecap="round" strokeLinejoin="round">
        {symbol === 'cherry' && (
          <>
            <path d="M22 36 C24 20 34 15 39 10 C40 20 44 26 44 38" fill="none" stroke={sub} strokeWidth="2.4" />
            <path d="M39 11 L51 11 L45 19 Z" fill={sub} fillOpacity="0.18" stroke={sub} strokeWidth="2" />
            <circle cx="22" cy="43" r="11" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.8" />
            <circle cx="43" cy="45" r="10.5" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.8" />
            <circle cx="22" cy="43" r="6" fill="none" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.7" strokeDasharray="3 3" />
            <circle cx="43" cy="45" r="5.5" fill="none" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.7" strokeDasharray="3 3" />
          </>
        )}
        {symbol === 'coin' && (
          <>
            <polygon
              points="32,7 51,18 51,46 32,57 13,46 13,18"
              fill={main}
              fillOpacity="0.13"
              stroke={main}
              strokeWidth="2.8"
            />
            <polygon
              points="32,14 45,21.5 45,42.5 32,50 19,42.5 19,21.5"
              fill="none"
              stroke={sub}
              strokeWidth="1.6"
              strokeDasharray="4 2"
            />
            <path d="M32 19 V45 M25 25 H38 C40 25 40 31 35 32 H28 C24 33 24 39 28 39 H39" fill="none" stroke="#ffffff" strokeWidth="2.4" />
          </>
        )}
        {symbol === 'clover' && (
          <>
            <circle cx="32" cy="18" r="9.5" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.6" />
            <circle cx="46" cy="31" r="9.5" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.6" />
            <circle cx="32" cy="44" r="9.5" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.6" />
            <circle cx="18" cy="31" r="9.5" fill={main} fillOpacity="0.14" stroke={main} strokeWidth="2.6" />
            <path d="M32 45 C32 52 29 56 23 58" fill="none" stroke={sub} strokeWidth="2.6" />
            <circle cx="32" cy="31" r="4" fill="#ffffff" fillOpacity="0.9" />
          </>
        )}
        {symbol === 'bell' && (
          <>
            <circle cx="32" cy="11" r="4" fill="none" stroke={sub} strokeWidth="2.4" />
            <path
              d="M32 15 C20 15 15 24 14 37 L9 46 H55 L50 37 C49 24 44 15 32 15 Z"
              fill={main}
              fillOpacity="0.14"
              stroke={main}
              strokeWidth="2.8"
            />
            <line x1="16" y1="40" x2="48" y2="40" stroke="#ffffff" strokeWidth="1.4" strokeOpacity="0.8" />
            <circle cx="32" cy="51" r="4.5" fill={sub} fillOpacity="0.3" stroke={sub} strokeWidth="2.4" />
          </>
        )}
        {symbol === 'energy' && (
          <>
            <polygon
              points="37,6 15,35 30,35 24,58 49,27 34,27"
              fill={main}
              fillOpacity="0.18"
              stroke={main}
              strokeWidth="2.8"
            />
            <polygon
              points="35,13 21,32 32,32 28,50 43,30 32,30"
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.3"
            />
            <circle cx="14" cy="16" r="2.2" fill={sub} />
            <circle cx="51" cy="48" r="2.2" fill={sub} />
          </>
        )}
        {symbol === 'vault' && (
          <>
            <rect x="11" y="12" width="42" height="40" rx="7" fill={main} fillOpacity="0.13" stroke={main} strokeWidth="2.8" />
            <circle cx="32" cy="32" r="12" fill="none" stroke={sub} strokeWidth="2.4" />
            <circle cx="32" cy="32" r="4" fill="#ffffff" fillOpacity="0.9" />
            <path d="M32 20 V26 M32 38 V44 M20 32 H26 M38 32 H44" stroke="#ffffff" strokeWidth="2" />
          </>
        )}
        {symbol === 'diamond' && (
          <>
            <polygon
              points="18,12 46,12 57,26 32,56 7,26"
              fill={main}
              fillOpacity="0.16"
              stroke={main}
              strokeWidth="2.8"
            />
            <polyline points="7,26 57,26" fill="none" stroke={sub} strokeWidth="2" />
            <polyline points="18,12 24,26 32,56 40,26 46,12" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeOpacity="0.9" />
          </>
        )}
        {symbol === 'seven' && (
          <>
            <path d="M9 19 H22 L15 44" fill="none" stroke={sub} strokeWidth="2.4" strokeOpacity="0.85" />
            <path d="M42 19 H55 L48 44" fill="none" stroke={sub} strokeWidth="2.4" strokeOpacity="0.85" />
            <path
              d="M17 13 H47 L31 53 H22 L35 21 H17 Z"
              fill={main}
              fillOpacity="0.2"
              stroke={main}
              strokeWidth="3"
            />
            <path d="M20 17 H42 L29 48" fill="none" stroke="#ffffff" strokeWidth="1.4" />
          </>
        )}
      </g>
    </svg>
  )
}

/* =========================================================================
 * 2. RETRO 8-BIT PIXEL ART (16x16 integer grid)
 * ========================================================================= */
function renderRetroPixel(
  symbol: SlotSymbolKey,
  className: string,
  a11yProps: ThemedSymbolProps['a11yProps'],
) {
  return (
    <svg
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className={`slot-svg-icon slot-theme-retro-pixel slot-sym-${symbol} ${className}`}
      {...a11yProps}
    >
      {symbol === 'cherry' && (
        <>
          {/* Stems + leaf */}
          <rect x="8" y="2" width="2" height="1" fill="#4ade80" />
          <rect x="10" y="2" width="3" height="2" fill="#22c55e" />
          <rect x="7" y="3" width="1" height="2" fill="#84cc16" />
          <rect x="6" y="5" width="1" height="3" fill="#65a30d" />
          <rect x="9" y="4" width="1" height="2" fill="#84cc16" />
          <rect x="10" y="6" width="1" height="3" fill="#65a30d" />
          {/* Left cherry */}
          <rect x="3" y="8" width="4" height="5" fill="#e11d48" />
          <rect x="2" y="9" width="6" height="3" fill="#f43f5e" />
          <rect x="3" y="9" width="1" height="1" fill="#ffffff" />
          <rect x="4" y="12" width="3" height="1" fill="#881337" />
          {/* Right cherry */}
          <rect x="9" y="9" width="4" height="5" fill="#e11d48" />
          <rect x="8" y="10" width="6" height="3" fill="#f43f5e" />
          <rect x="9" y="10" width="1" height="1" fill="#ffffff" />
          <rect x="10" y="13" width="3" height="1" fill="#881337" />
        </>
      )}
      {symbol === 'coin' && (
        <>
          <rect x="5" y="1" width="6" height="14" fill="#b45309" />
          <rect x="3" y="3" width="10" height="10" fill="#b45309" />
          <rect x="2" y="5" width="12" height="6" fill="#b45309" />
          <rect x="5" y="2" width="6" height="12" fill="#facc15" />
          <rect x="3" y="4" width="10" height="8" fill="#fbbf24" />
          <rect x="5" y="3" width="3" height="1" fill="#fef9c3" />
          <rect x="4" y="4" width="1" height="2" fill="#fef9c3" />
          {/* Inner $ */}
          <rect x="7" y="4" width="2" height="8" fill="#92400e" />
          <rect x="6" y="5" width="4" height="1" fill="#92400e" />
          <rect x="6" y="7" width="4" height="2" fill="#92400e" />
          <rect x="6" y="10" width="4" height="1" fill="#92400e" />
          <rect x="7" y="5" width="1" height="6" fill="#fef08a" />
        </>
      )}
      {symbol === 'clover' && (
        <>
          {/* Top leaf */}
          <rect x="6" y="2" width="4" height="4" fill="#22c55e" />
          <rect x="7" y="1" width="2" height="1" fill="#4ade80" />
          <rect x="7" y="3" width="1" height="1" fill="#bbf7d0" />
          {/* Left leaf */}
          <rect x="2" y="6" width="4" height="4" fill="#16a34a" />
          <rect x="1" y="7" width="1" height="2" fill="#22c55e" />
          <rect x="3" y="7" width="1" height="1" fill="#86efac" />
          {/* Right leaf */}
          <rect x="10" y="6" width="4" height="4" fill="#16a34a" />
          <rect x="14" y="7" width="1" height="2" fill="#22c55e" />
          <rect x="11" y="7" width="1" height="1" fill="#86efac" />
          {/* Bottom leaf */}
          <rect x="6" y="9" width="4" height="3" fill="#15803d" />
          {/* Center + stem */}
          <rect x="6" y="6" width="4" height="3" fill="#4ade80" />
          <rect x="7" y="7" width="2" height="1" fill="#fef08a" />
          <rect x="7" y="12" width="2" height="2" fill="#15803d" />
          <rect x="5" y="14" width="3" height="1" fill="#166534" />
        </>
      )}
      {symbol === 'bell' && (
        <>
          <rect x="7" y="1" width="2" height="2" fill="#f59e0b" />
          <rect x="6" y="3" width="4" height="2" fill="#fbbf24" />
          <rect x="4" y="5" width="8" height="4" fill="#facc15" />
          <rect x="3" y="9" width="10" height="2" fill="#f59e0b" />
          <rect x="2" y="11" width="12" height="2" fill="#d97706" />
          <rect x="5" y="5" width="2" height="4" fill="#fef9c3" />
          <rect x="4" y="9" width="2" height="2" fill="#fef08a" />
          <rect x="6" y="13" width="4" height="2" fill="#92400e" />
          <rect x="7" y="13" width="2" height="1" fill="#fde047" />
        </>
      )}
      {symbol === 'energy' && (
        <>
          <rect x="8" y="1" width="4" height="2" fill="#38bdf8" />
          <rect x="6" y="3" width="5" height="2" fill="#7dd3fc" />
          <rect x="4" y="5" width="5" height="2" fill="#e0f2fe" />
          <rect x="3" y="7" width="9" height="2" fill="#38bdf8" />
          <rect x="6" y="9" width="5" height="2" fill="#0ea5e9" />
          <rect x="5" y="11" width="4" height="2" fill="#0284c7" />
          <rect x="4" y="13" width="3" height="2" fill="#38bdf8" />
          <rect x="7" y="4" width="2" height="4" fill="#ffffff" />
        </>
      )}
      {symbol === 'vault' && (
        <>
          <rect x="2" y="2" width="12" height="12" fill="#334155" />
          <rect x="3" y="3" width="10" height="10" fill="#64748b" />
          <rect x="4" y="4" width="8" height="8" fill="#1e293b" />
          {/* Gold dial */}
          <rect x="6" y="5" width="4" height="6" fill="#facc15" />
          <rect x="5" y="6" width="6" height="4" fill="#facc15" />
          <rect x="7" y="7" width="2" height="2" fill="#0f172a" />
          {/* Corner rivets */}
          <rect x="3" y="3" width="1" height="1" fill="#f472b6" />
          <rect x="12" y="3" width="1" height="1" fill="#f472b6" />
          <rect x="3" y="12" width="1" height="1" fill="#f472b6" />
          <rect x="12" y="12" width="1" height="1" fill="#f472b6" />
        </>
      )}
      {symbol === 'diamond' && (
        <>
          <rect x="4" y="2" width="8" height="2" fill="#67e8f9" />
          <rect x="2" y="4" width="12" height="2" fill="#22d3ee" />
          <rect x="3" y="6" width="10" height="2" fill="#06b6d4" />
          <rect x="4" y="8" width="8" height="2" fill="#0891b2" />
          <rect x="5" y="10" width="6" height="2" fill="#0e7490" />
          <rect x="6" y="12" width="4" height="1" fill="#155e75" />
          <rect x="7" y="13" width="2" height="1" fill="#164e63" />
          {/* Specular pixels */}
          <rect x="4" y="3" width="3" height="2" fill="#ffffff" />
          <rect x="6" y="6" width="2" height="2" fill="#cffafe" />
        </>
      )}
      {symbol === 'seven' && (
        <>
          {/* Shadow */}
          <rect x="4" y="3" width="10" height="3" fill="#7f1d1d" />
          <rect x="9" y="6" width="4" height="3" fill="#7f1d1d" />
          <rect x="7" y="9" width="4" height="3" fill="#7f1d1d" />
          <rect x="5" y="12" width="4" height="3" fill="#7f1d1d" />
          {/* Bright red 7 */}
          <rect x="3" y="2" width="10" height="3" fill="#ef4444" />
          <rect x="8" y="5" width="4" height="3" fill="#ef4444" />
          <rect x="6" y="8" width="4" height="3" fill="#dc2626" />
          <rect x="4" y="11" width="4" height="3" fill="#b91c1c" />
          {/* Gold trim */}
          <rect x="3" y="2" width="10" height="1" fill="#fef08a" />
          <rect x="4" y="3" width="2" height="1" fill="#ffffff" />
          <rect x="9" y="5" width="2" height="1" fill="#fca5a5" />
        </>
      )}
    </svg>
  )
}

/* =========================================================================
 * 3. ART DECO STAINED GLASS
 * ========================================================================= */
function renderStainedGlass(
  symbol: SlotSymbolKey,
  uid: string,
  className: string,
  a11yProps: ThemedSymbolProps['a11yProps'],
) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`slot-svg-icon slot-theme-stained-glass slot-sym-${symbol} ${className}`}
      {...a11yProps}
    >
      <defs>
        <linearGradient id={`sgGold-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
      </defs>
      {/* Cathedral diamond mosaic backdrop */}
      <polygon
        points="32,4 60,32 32,60 4,32"
        fill="#1e1b2e"
        stroke={`url(#sgGold-${uid})`}
        strokeWidth="2.4"
      />
      <polygon points="32,4 46,18 32,32 18,18" fill="#ffffff" fillOpacity="0.06" />
      <polygon points="32,32 46,46 32,60 18,46" fill="#000000" fillOpacity="0.18" />

      {symbol === 'cherry' && (
        <g stroke="#fbbf24" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M23 36 L34 14 L42 38" fill="none" stroke="#4ade80" strokeWidth="2.2" />
          <polygon points="34,14 48,15 41,24" fill="#10b981" />
          <polygon points="23,31 32,40 23,51 14,40" fill="#e11d48" />
          <polygon points="23,31 28,40 23,40" fill="#fb7185" />
          <polygon points="41,33 50,42 41,53 32,42" fill="#be123c" />
          <polygon points="41,33 46,42 41,42" fill="#f43f5e" />
        </g>
      )}
      {symbol === 'coin' && (
        <g stroke="#fef08a" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="32,10 49,20 49,44 32,54 15,44 15,20" fill="#d97706" />
          <polygon points="32,10 49,20 32,32" fill="#fbbf24" />
          <polygon points="32,10 15,20 32,32" fill="#f59e0b" />
          <polygon points="32,54 49,44 32,32" fill="#b45309" />
          <polygon points="32,18 42,32 32,46 22,32" fill="#fde047" />
        </g>
      )}
      {symbol === 'clover' && (
        <g stroke="#fbbf24" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="32,10 40,22 32,32 24,22" fill="#34d399" />
          <polygon points="54,32 42,40 32,32 42,24" fill="#10b981" />
          <polygon points="32,54 24,42 32,32 40,42" fill="#059669" />
          <polygon points="10,32 22,24 32,32 22,40" fill="#10b981" />
          <circle cx="32" cy="32" r="4" fill="#fef08a" />
        </g>
      )}
      {symbol === 'bell' && (
        <g stroke="#fef08a" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="32,11 45,25 51,45 13,45 19,25" fill="#d97706" />
          <polygon points="32,11 32,45 13,45 19,25" fill="#fbbf24" />
          <polygon points="32,11 45,25 32,32" fill="#fde047" />
          <polygon points="27,45 37,45 32,54" fill="#f43f5e" />
        </g>
      )}
      {symbol === 'energy' && (
        <g stroke="#fef08a" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="37,9 17,34 31,34 26,55 47,28 33,28" fill="#0284c7" />
          <polygon points="37,9 17,34 31,34" fill="#38bdf8" />
          <polygon points="33,28 47,28 26,55" fill="#7dd3fc" />
        </g>
      )}
      {symbol === 'vault' && (
        <g stroke="#fbbf24" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="16,16 48,16 48,48 16,48" fill="#4c1d95" />
          <polygon points="16,16 48,16 32,32" fill="#7c3aed" />
          <polygon points="48,16 48,48 32,32" fill="#6d28d9" />
          <polygon points="32,20 44,32 32,44 20,32" fill="#ec4899" />
          <circle cx="32" cy="32" r="4.5" fill="#fef08a" />
        </g>
      )}
      {symbol === 'diamond' && (
        <g stroke="#fef08a" strokeWidth="1.8" strokeLinejoin="round">
          <polygon points="20,16 44,16 54,28 32,52 10,28" fill="#0891b2" />
          <polygon points="20,16 32,28 10,28" fill="#67e8f9" />
          <polygon points="20,16 44,16 32,28" fill="#cffafe" />
          <polygon points="44,16 54,28 32,28" fill="#22d3ee" />
          <polygon points="10,28 32,28 32,52" fill="#06b6d4" />
        </g>
      )}
      {symbol === 'seven' && (
        <g stroke="#fef08a" strokeWidth="2" strokeLinejoin="round">
          <polygon points="16,15 49,15 43,25 16,25" fill="#fb7185" />
          <polygon points="36,25 49,15 31,52 21,52" fill="#e11d48" />
          <polygon points="36,25 43,25 26,52 21,52" fill="#be123c" />
        </g>
      )}
    </svg>
  )
}

/* =========================================================================
 * 4. KAWAII CANDY PASTEL
 * ========================================================================= */
function renderKawaiiPastel(
  symbol: SlotSymbolKey,
  uid: string,
  className: string,
  a11yProps: ThemedSymbolProps['a11yProps'],
) {
  const kawaiiFace = (cx: number, cy: number, scale = 1) => (
    <g transform={`translate(${cx} ${cy}) scale(${scale})`}>
      <circle cx="-5.2" cy="-0.8" r="2.1" fill="#3b1d36" />
      <circle cx="5.2" cy="-0.8" r="2.1" fill="#3b1d36" />
      <circle cx="-5.8" cy="-1.6" r="0.7" fill="#ffffff" />
      <circle cx="4.6" cy="-1.6" r="0.7" fill="#ffffff" />
      <ellipse cx="-8.5" cy="1.6" rx="2.3" ry="1.3" fill="#ff7eb6" fillOpacity="0.65" />
      <ellipse cx="8.5" cy="1.6" rx="2.3" ry="1.3" fill="#ff7eb6" fillOpacity="0.65" />
      <path d="M-2.2 1.8 Q0 4.2 2.2 1.8" fill="none" stroke="#3b1d36" strokeWidth="1.5" strokeLinecap="round" />
    </g>
  )

  return (
    <svg
      viewBox="0 0 64 64"
      className={`slot-svg-icon slot-theme-kawaii-pastel slot-sym-${symbol} ${className}`}
      {...a11yProps}
    >
      <defs>
        <linearGradient id={`kwBg-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff1f7" />
          <stop offset="100%" stopColor="#fce7f3" />
        </linearGradient>
      </defs>
      {/* Cute sugar star sparkles */}
      <path d="M10 11 L11.5 14 L14.5 15.5 L11.5 17 L10 20 L8.5 17 L5.5 15.5 L8.5 14 Z" fill="#fde047" />
      <path d="M54 46 L55.2 48.4 L57.6 49.6 L55.2 50.8 L54 53.2 L52.8 50.8 L50.4 49.6 L52.8 48.4 Z" fill="#a5f3fc" />

      {symbol === 'cherry' && (
        <>
          <path d="M22 36 Q26 16 38 11 Q42 22 44 37" fill="none" stroke="#86efac" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="45" cy="14" rx="7" ry="4" transform="rotate(-18 45 14)" fill="#86efac" stroke="#ffffff" strokeWidth="2" />
          <circle cx="22" cy="43" r="12.5" fill="#fda4af" stroke="#fff5f8" strokeWidth="2.8" />
          <circle cx="43" cy="44" r="12" fill="#f9a8d4" stroke="#fff5f8" strokeWidth="2.8" />
          {kawaiiFace(22, 43, 0.72)}
          {kawaiiFace(43, 44, 0.7)}
        </>
      )}
      {symbol === 'coin' && (
        <>
          <circle cx="32" cy="32" r="23" fill="#fde68a" stroke="#fffbeb" strokeWidth="3.2" />
          <circle cx="32" cy="32" r="17" fill="#fef08a" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="3 3" />
          {kawaiiFace(32, 33, 1.05)}
        </>
      )}
      {symbol === 'clover' && (
        <>
          <circle cx="32" cy="19" r="10.5" fill="#86efac" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="45" cy="32" r="10.5" fill="#a7f3d0" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="32" cy="45" r="10.5" fill="#86efac" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="19" cy="32" r="10.5" fill="#a7f3d0" stroke="#ffffff" strokeWidth="2.5" />
          <circle cx="32" cy="32" r="11" fill="#bbf7d0" />
          {kawaiiFace(32, 32, 0.85)}
        </>
      )}
      {symbol === 'bell' && (
        <>
          <circle cx="32" cy="11" r="4.5" fill="#fbcfe8" stroke="#ffffff" strokeWidth="2" />
          <path
            d="M32 14 C19 14 14 25 13 38 L9 47 H55 L51 38 C50 25 45 14 32 14 Z"
            fill="#fde68a"
            stroke="#ffffff"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="51" r="5" fill="#f9a8d4" stroke="#ffffff" strokeWidth="2" />
          {kawaiiFace(32, 34, 0.95)}
        </>
      )}
      {symbol === 'energy' && (
        <>
          <path
            d="M37 7 L14 35 H29 L24 57 L50 27 H35 Z"
            fill="#a5f3fc"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {kawaiiFace(32, 32, 0.72)}
        </>
      )}
      {symbol === 'vault' && (
        <>
          <rect x="11" y="13" width="42" height="39" rx="13" fill="#f9a8d4" stroke="#ffffff" strokeWidth="3" />
          <circle cx="19" cy="14" r="5.5" fill="#f472b6" stroke="#ffffff" strokeWidth="2.2" />
          <circle cx="45" cy="14" r="5.5" fill="#f472b6" stroke="#ffffff" strokeWidth="2.2" />
          <ellipse cx="32" cy="38" rx="9" ry="6" fill="#fbcfe8" stroke="#ffffff" strokeWidth="1.8" />
          <circle cx="29" cy="38" r="1.5" fill="#be185d" />
          <circle cx="35" cy="38" r="1.5" fill="#be185d" />
          {kawaiiFace(32, 26, 0.85)}
        </>
      )}
      {symbol === 'diamond' && (
        <>
          <polygon
            points="18,13 46,13 56,27 32,55 8,27"
            fill="#c4b5fd"
            stroke="#ffffff"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <polygon points="18,13 46,13 38,27 26,27" fill="#e9d5ff" />
          {kawaiiFace(32, 31, 0.88)}
        </>
      )}
      {symbol === 'seven' && (
        <>
          <circle cx="32" cy="32" r="24" fill={`url(#kwBg-${uid})`} stroke="#f472b6" strokeWidth="2.5" />
          <path
            d="M18 16 H46 L31 50 H22 L34 24 H18 Z"
            fill="#fb7185"
            stroke="#ffffff"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {kawaiiFace(32, 21, 0.52)}
        </>
      )}
    </svg>
  )
}

/* =========================================================================
 * 5. LUXURY OBSIDIAN & 24K GOLD
 * ========================================================================= */
function renderRoyalGilded(
  symbol: SlotSymbolKey,
  uid: string,
  className: string,
  a11yProps: ThemedSymbolProps['a11yProps'],
) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`slot-svg-icon slot-theme-royal-gilded slot-sym-${symbol} ${className}`}
      {...a11yProps}
    >
      <defs>
        <linearGradient id={`rgGold-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fef9c3" />
          <stop offset="38%" stopColor="#facc15" />
          <stop offset="72%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#78350f" />
        </linearGradient>
        <radialGradient id={`rgObs-${uid}`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#27272a" />
          <stop offset="70%" stopColor="#09090b" />
          <stop offset="100%" stopColor="#030305" />
        </radialGradient>
      </defs>
      {/* Matte Obsidian Octagonal Medallion */}
      <polygon
        points="20,5 44,5 59,20 59,44 44,59 20,59 5,44 5,20"
        fill={`url(#rgObs-${uid})`}
        stroke={`url(#rgGold-${uid})`}
        strokeWidth="2.8"
      />
      <polygon
        points="22,9 42,9 55,22 55,42 42,55 22,55 9,42 9,22"
        fill="none"
        stroke="#fef08a"
        strokeWidth="0.9"
        strokeOpacity="0.45"
      />

      <g fill={`url(#rgGold-${uid})`} stroke="#fef9c3" strokeWidth="1" strokeLinejoin="round">
        {symbol === 'cherry' && (
          <>
            <path d="M23 36 C25 22 33 17 38 13 C39 22 42 28 42 37" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="2.6" strokeLinecap="round" />
            <ellipse cx="43" cy="17" rx="5.5" ry="2.8" transform="rotate(-24 43 17)" />
            <circle cx="23" cy="42" r="8.5" />
            <circle cx="41" cy="43" r="8.5" />
          </>
        )}
        {symbol === 'coin' && (
          <>
            <circle cx="32" cy="32" r="16" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="3.2" />
            <path d="M32 20 V44 M26 25 H37 C39 25 39 31 34 32 H29 C25 33 25 38 29 38 H38" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="3" strokeLinecap="round" />
          </>
        )}
        {symbol === 'clover' && (
          <>
            <circle cx="32" cy="21" r="7.5" />
            <circle cx="43" cy="31" r="7.5" />
            <circle cx="32" cy="41" r="7.5" />
            <circle cx="21" cy="31" r="7.5" />
            <path d="M32 42 C32 47 30 50 26 52" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="3" strokeLinecap="round" />
          </>
        )}
        {symbol === 'bell' && (
          <>
            <circle cx="32" cy="15" r="3.2" />
            <path d="M32 18 C22 18 18 26 17 37 L13 44 H51 L47 37 C46 26 42 18 32 18 Z" />
            <circle cx="32" cy="48" r="3.8" />
          </>
        )}
        {symbol === 'energy' && (
          <polygon points="36,12 18,34 30,34 26,52 46,29 34,29" />
        )}
        {symbol === 'vault' && (
          <>
            <rect x="17" y="18" width="30" height="28" rx="5" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="2.8" />
            <circle cx="32" cy="32" r="8.5" fill="none" stroke={`url(#rgGold-${uid})`} strokeWidth="2.6" />
            <circle cx="32" cy="32" r="3" />
            <path d="M32 23.5 V27.5 M32 36.5 V40.5 M23.5 32 H27.5 M36.5 32 H40.5" stroke={`url(#rgGold-${uid})`} strokeWidth="2.2" />
          </>
        )}
        {symbol === 'diamond' && (
          <>
            <polygon points="21,17 43,17 51,28 32,50 13,28" />
            <polyline points="13,28 51,28" fill="none" stroke="#18181b" strokeWidth="1.6" />
            <polyline points="21,17 26,28 32,50 38,28 43,17" fill="none" stroke="#18181b" strokeWidth="1.4" />
          </>
        )}
        {symbol === 'seven' && (
          <path d="M18 16 H47 L32 50 H23 L35 24 H18 Z" />
        )}
      </g>
    </svg>
  )
}
