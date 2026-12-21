import { useId } from 'react'

export type CyberIconName =
  // Nano Banana 3 raster emblems (/assets/*.webp)
  | 'city-crest'
  | 'games'
  | 'build'
  | 'triad'
  | 'slots'
  | 'clicker'
  | 'quiz'
  | 'steal'
  | 'shop'
  | 'achievements'
  | 'profile'
  | 'leaderboards'
  | 'graphs'
  | 'themes'
  | 'cxp-coin'
  | 'aegis-shield'
  | 'dampener-field'
  | 'reversal-trap'
  | 'target-reticle'
  | 'pack-street'
  | 'pack-bluesky'
  | 'pack-harmonic'
  | 'pack-vault'
  | 'memories'
  | 'telegram-portal'
  // Minimalist Hub & Sidebar Navigation Line Icons
  | 'nav-games'
  | 'nav-store'
  | 'nav-profiles'
  | 'nav-memories'
  | 'nav-stats'
  | 'nav-chat'
  | 'nav-slots'
  | 'nav-build'
  | 'nav-triad'
  | 'nav-clicker'
  | 'nav-heist'
  | 'nav-quiz'
  // Bespoke Neon Cyberpunk Vector Icons
  | 'dossiers'
  | 'external-link'
  | 'shuffle'
  | 'home'
  | 'back'
  | 'close'
  | 'refresh'
  | 'check'
  | 'warning'
  | 'error'
  | 'info'
  | 'lock'
  | 'unlock'
  | 'search'
  | 'play'
  | 'pause'
  | 'send'
  | 'broadcast'
  | 'history'
  | 'queue'
  | 'rank-1'
  | 'rank-2'
  | 'rank-3'
  | 'crown'
  | 'trophy'
  | 'medal'
  | 'star'
  | 'sparkle'
  | 'diamond'
  | 'sword'
  | 'crossed-swords'
  | 'book'
  | 'binder'
  | 'cards'
  | 'packs'
  | 'palette'
  | 'slot-cabinet'
  | 'slot-reels'
  | 'reel-juice'
  | 'chase-radar'
  | 'district-build'
  | 'district-govern'
  | 'district-raid'
  | 'res-alloy'
  | 'res-data'
  | 'res-plasma'
  | 'res-energy'
  | 'res-food'
  | 'res-fuel'
  | 'res-pop'
  | 'stat-symmetry'
  | 'stat-prosperity'
  | 'stat-integrity'
  | 'stat-research'
  | 'stat-transit'
  | 'stat-clean-air'
  | 'stat-culture'
  | 'map-grid'
  | 'drone-scout'
  | 'drone-emp'
  | 'drone-siege'
  | 'recycle'
  | 'fusion'
  | 'dice'
  | 'vortex'
  | 'mirror'
  | 'crystal'
  | 'fortress'
  | 'fog'
  | 'crosshair'
  | 'bolt'
  | 'flame'
  | 'clock'
  | 'hourglass'
  | 'bank'
  | 'coin'
  | 'chart-up'
  | 'chart-down'
  | 'table'
  | 'speaker'
  | 'speaker-mute'
  | 'hammer'
  | 'piggy-vault'
  | 'disco-orb'
  | 'shield'
  | 'dampener'
  | 'trap'
  | 'stealth'
  | 'mic'
  | 'question-prism'
  | 'lightbulb'
  | 'ticket'
  | 'gift'
  | 'heart'
  | 'chat'
  | 'bot'
  | 'globe'
  | 'location'
  | 'music'
  | 'key'
  | 'menu'
  | 'logout'
  | 'user'

const RASTER_ASSET_MAP: Partial<Record<CyberIconName, string>> = {
  'city-crest': '/assets/icon-city-crest.webp',
  games: '/assets/icon-games.webp',
  build: '/assets/icon-build.webp',
  triad: '/assets/icon-triad.webp',
  slots: '/assets/icon-slots.webp',
  clicker: '/assets/icon-clicker.webp',
  quiz: '/assets/icon-quiz.webp',
  steal: '/assets/icon-steal.webp',
  shop: '/assets/icon-shop.webp',
  achievements: '/assets/icon-achievements.webp',
  profile: '/assets/icon-profile.webp',
  leaderboards: '/assets/icon-leaderboards.webp',
  graphs: '/assets/icon-graphs.webp',
  themes: '/assets/icon-themes.webp',
  'aegis-shield': '/assets/icon-shield.webp',
  'dampener-field': '/assets/icon-dampener.webp',
  'reversal-trap': '/assets/icon-trap.webp',
  'target-reticle': '/assets/icon-target.webp',
  'pack-street': '/assets/pack-street.webp',
  'pack-bluesky': '/assets/pack-bluesky.webp',
  'pack-harmonic': '/assets/pack-harmonic.webp',
  'pack-vault': '/assets/pack-vault.webp',
  memories: '/assets/icon-memories.webp',
  'telegram-portal': '/assets/icon-telegram-portal.webp',
}

interface CyberIconProps {
  name: CyberIconName
  size?: number
  className?: string
  color?: string
  secondaryColor?: string
  alt?: string
}

export function CyberIcon({
  name,
  size = 18,
  className = '',
  color,
  secondaryColor,
  alt = '',
}: CyberIconProps) {
  const uid = useId().replace(/:/g, '')
  const rasterSrc = RASTER_ASSET_MAP[name]

  if (rasterSrc) {
    return (
      <img
        src={rasterSrc}
        alt={alt}
        width={size}
        height={size}
        decoding="async"
        className={`cyber-raster-icon ${className}`.trim()}
        style={{ width: size, height: size }}
        aria-hidden={alt ? undefined : true}
      />
    )
  }

  const c1 = color || 'currentColor'
  const c2 = secondaryColor || 'var(--accent-secondary, var(--accent, currentColor))'
  const gradId = `cy-g-${uid}`

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={`cyber-vec-icon cyber-vec-${name} ${className}`.trim()}
      aria-hidden={alt ? undefined : true}
      role={alt ? 'img' : undefined}
    >
      {alt ? <title>{alt}</title> : null}
      <defs>
        <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
      </defs>

      {renderVectorGlyph(name, `url(#${gradId})`, c1, c2)}
    </svg>
  )
}

function renderVectorGlyph(
  name: CyberIconName,
  grad: string,
  c1: string,
  c2: string,
) {
  switch (name) {
    case 'home':
      return (
        <>
          <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-5.5h-5V21H4a1 1 0 0 1-1-1v-9.5Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="12" cy="10.5" r="1.6" fill={c1} />
        </>
      )
    case 'back':
      return (
        <path d="M11 5.5L4 12l7 6.5M4.5 12H21" stroke={c1} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      )
    case 'close':
      return (
        <path d="M6 6l12 12M18 6L6 18" stroke={c1} strokeWidth="2.1" strokeLinecap="round" />
      )
    case 'refresh':
      return (
        <path d="M20 11a8 8 0 1 0 2 5.3M20 4v7h-7" stroke={grad} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      )
    case 'check':
      return (
        <>
          <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" stroke={grad} strokeWidth="1.7" fill="rgba(16,185,129,0.14)" />
          <path d="M8 12.3l2.7 2.7L16.5 9" stroke={c1} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'warning':
      return (
        <>
          <path d="M12 3L2.5 19.5a1 1 0 0 0 .87 1.5h17.26a1 1 0 0 0 .87-1.5L12 3Z" stroke="#f59e0b" strokeWidth="1.9" fill="rgba(245,158,11,0.14)" />
          <path d="M12 9v5" stroke="#fbbf24" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="17.2" r="1.1" fill="#fbbf24" />
        </>
      )
    case 'error':
      return (
        <>
          <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" stroke="#f43f5e" strokeWidth="1.9" fill="rgba(244,63,94,0.14)" />
          <path d="M9 9l6 6M15 9l-6 6" stroke="#fb7185" strokeWidth="2.1" strokeLinecap="round" />
        </>
      )
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" stroke={grad} strokeWidth="1.9" />
          <path d="M12 11v5" stroke={c1} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="7.8" r="1.15" fill={c1} />
        </>
      )
    case 'lock':
      return (
        <>
          <rect x="5" y="10.5" width="14" height="10.5" rx="2.5" stroke={grad} strokeWidth="1.9" />
          <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="15.7" r="1.5" fill={c1} />
        </>
      )
    case 'unlock':
      return (
        <>
          <rect x="5" y="10.5" width="14" height="10.5" rx="2.5" stroke={grad} strokeWidth="1.9" />
          <path d="M8 10.5V7.2a4 4 0 0 1 7.6-1.7" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="15.7" r="1.5" fill={c1} />
        </>
      )
    case 'search':
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" stroke={grad} strokeWidth="2" />
          <path d="M15.5 15.5L20.5 20.5" stroke={c1} strokeWidth="2.2" strokeLinecap="round" />
        </>
      )
    case 'play':
      return (
        <polygon points="7,4.5 19.5,12 7,19.5" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
      )
    case 'pause':
      return (
        <>
          <rect x="6.5" y="5" width="3.8" height="14" rx="1" stroke={c1} strokeWidth="1.8" fill="currentColor" fillOpacity="0.2" />
          <rect x="13.7" y="5" width="3.8" height="14" rx="1" stroke={c1} strokeWidth="1.8" fill="currentColor" fillOpacity="0.2" />
        </>
      )
    case 'send':
      return (
        <path d="M21 3L3 10.5l7.2 2.8L13 20.5 21 3ZM10.2 13.3L21 3" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
      )
    case 'broadcast':
      return (
        <>
          <circle cx="12" cy="12" r="2.3" fill={c1} />
          <path d="M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2" stroke={grad} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'history':
      return (
        <>
          <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5M4 4v4.5h4.5" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12 7.8v4.5l3 1.8" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'queue':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="4" rx="1.3" stroke={grad} strokeWidth="1.8" />
          <rect x="3.5" y="10.5" width="13.5" height="4" rx="1.3" stroke={c1} strokeWidth="1.7" strokeOpacity="0.85" />
          <rect x="3.5" y="16.5" width="10" height="3.5" rx="1.2" stroke={c2} strokeWidth="1.6" strokeOpacity="0.7" />
        </>
      )
    case 'rank-1':
      return (
        <>
          <polygon points="12,2 20.5,6.8 20.5,17.2 12,22 3.5,17.2 3.5,6.8" fill="rgba(251,191,36,0.2)" stroke="#fbbf24" strokeWidth="1.9" />
          <path d="M7.2 15.5l1.1-5.5 3.7 2.6 3.7-2.6 1.1 5.5H7.2Z" fill="#fde047" stroke="#f59e0b" strokeWidth="1.2" strokeLinejoin="round" />
        </>
      )
    case 'rank-2':
      return (
        <>
          <polygon points="12,2.2 20,7 20,17 12,21.8 4,17 4,7" fill="rgba(226,232,240,0.16)" stroke="#cbd5e1" strokeWidth="1.9" />
          <polygon points="12,6.2 13.9,10.1 18.2,10.7 15.1,13.7 15.8,18 12,15.9 8.2,18 8.9,13.7 5.8,10.7 10.1,10.1" fill="#e2e8f0" />
        </>
      )
    case 'rank-3':
      return (
        <>
          <polygon points="12,2.4 19.8,7 19.8,17 12,21.6 4.2,17 4.2,7" fill="rgba(217,119,6,0.18)" stroke="#f59e0b" strokeWidth="1.8" />
          <polygon points="12,6.8 16.8,12 12,17.2 7.2,12" fill="#fb923c" />
        </>
      )
    case 'crown':
      return (
        <>
          <path d="M3.5 18.5h17l1.5-10-5 3.8L12 5.5 7 12.3 2 8.5l1.5 10Z" stroke="#fbbf24" strokeWidth="1.9" fill="rgba(251,191,36,0.22)" strokeLinejoin="round" />
          <circle cx="12" cy="4.2" r="1.2" fill="#fde047" />
        </>
      )
    case 'trophy':
      return (
        <>
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4Z" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <path d="M7 6H4.5a2 2 0 0 0 0 4H7M17 6h2.5a2 2 0 0 1 0 4H17M12 14v4.5M8.5 20h7" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'medal':
      return (
        <>
          <path d="M8.5 3h7l-2 6h-3l-2-6Z" stroke={c2} strokeWidth="1.7" />
          <circle cx="12" cy="14.5" r="5.5" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.16" />
          <polygon points="12,11.3 13,13.5 15.3,13.8 13.6,15.4 14,17.7 12,16.6 10,17.7 10.4,15.4 8.7,13.8 11,13.5" fill={c1} />
        </>
      )
    case 'star':
      return (
        <polygon
          points="12,2.5 14.9,8.5 21.5,9.4 16.7,14 17.9,20.6 12,17.4 6.1,20.6 7.3,14 2.5,9.4 9.1,8.5"
          stroke={grad}
          strokeWidth="1.7"
          fill="currentColor"
          fillOpacity="0.82"
          strokeLinejoin="round"
        />
      )
    case 'sparkle':
      return (
        <>
          <path d="M12 2.5L14.2 9.8 21.5 12 14.2 14.2 12 21.5 9.8 14.2 2.5 12 9.8 9.8 12 2.5Z" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.24" strokeLinejoin="round" />
          <circle cx="18.5" cy="5.5" r="1.2" fill={c1} />
        </>
      )
    case 'diamond':
      return (
        <>
          <polygon points="12,2 21,12 12,22 3,12" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.2" />
          <polygon points="12,6.5 16.8,12 12,17.5 7.2,12" fill={c1} fillOpacity="0.6" />
        </>
      )
    case 'sword':
    case 'crossed-swords':
      return (
        <>
          <path d="M4.5 19.5l5-5M6.5 14.5l3 3M19.5 4.5l-9.5 9.5M15 4.5h4.5V9" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M19.5 19.5l-5-5M17.5 14.5l-3 3M4.5 4.5l5 5" stroke={c2} strokeWidth="1.7" strokeLinecap="round" opacity="0.85" />
        </>
      )
    case 'book':
      return (
        <>
          <path d="M3.5 5.5A2.5 2.5 0 0 1 6 3h5.5v16.5H6a2.5 2.5 0 0 0-2.5 2V5.5ZM20.5 5.5A2.5 2.5 0 0 0 18 3h-5.5v16.5H18a2.5 2.5 0 0 1 2.5 2V5.5Z" stroke={grad} strokeWidth="1.8" strokeLinejoin="round" />
        </>
      )
    case 'binder':
    case 'cards':
      return (
        <>
          <rect x="4" y="5" width="11" height="15" rx="2" stroke={c2} strokeWidth="1.7" />
          <rect x="9" y="3.5" width="11" height="15" rx="2" stroke={grad} strokeWidth="1.9" fill="var(--card-bg, #0f172a)" />
          <polygon points="14.5,7.5 17.5,11 14.5,14.5 11.5,11" fill={c1} />
        </>
      )
    case 'packs':
      return (
        <>
          <rect x="5" y="3.5" width="14" height="17" rx="2.2" stroke={grad} strokeWidth="1.9" />
          <path d="M5 7.5h14M5 16.5h14" stroke={c2} strokeWidth="1.4" />
          <polygon points="12,9.3 14.8,12 12,14.7 9.2,12" fill={c1} />
        </>
      )
    case 'palette':
      return (
        <>
          <path d="M12 3a9 9 0 1 0 0 18 2 2 0 0 0 2-2v-.8a1.7 1.7 0 0 1 1.7-1.7H17a4 4 0 0 0 4-4C21 6.8 16.9 3 12 3Z" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <circle cx="8" cy="10" r="1.2" fill={c1} />
          <circle cx="12" cy="7.5" r="1.2" fill={c1} />
          <circle cx="16" cy="10" r="1.2" fill={c1} />
          <circle cx="8.8" cy="14.3" r="1.2" fill={c1} />
        </>
      )
    case 'slot-cabinet':
      return (
        <>
          <path d="M5 9.5a5.5 5.5 0 0 1 11 0V20a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 5 20V9.5Z" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <rect x="7.2" y="9.8" width="6.6" height="4.8" rx="1" stroke={c1} strokeWidth="1.6" />
          <path d="M7.5 18h6" stroke={c1} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M16 14.5h2.4a1.4 1.4 0 0 0 1.4-1.4V9.3" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="19.8" cy="7.5" r="1.7" stroke={grad} strokeWidth="1.7" fill="currentColor" fillOpacity="0.22" />
        </>
      )
    case 'slot-reels':
      return (
        <>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <path d="M8.8 5.5v13M15.2 5.5v13" stroke={c1} strokeWidth="1.5" />
          <path d="M4.5 9.8h2.6l-1.4 4.4M10.7 9.8h2.6l-1.4 4.4M16.9 9.8h2.6l-1.4 4.4" stroke={c1} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'reel-juice':
      return (
        <>
          <rect x="6.5" y="5.5" width="11" height="15" rx="3" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <path d="M9.5 5.5V3.4h5v2.1" stroke={c1} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M9.4 12.2L12 9.4l2.6 2.8M12 9.8v7.2" stroke={c1} strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'chase-radar':
      return (
        <>
          <circle cx="12" cy="12" r="9.2" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <circle cx="12" cy="12" r="5.2" stroke={c1} strokeWidth="1.35" strokeOpacity="0.65" />
          <path d="M12 12l6.2-6.2" stroke={c1} strokeWidth="1.85" strokeLinecap="round" />
          <circle cx="12" cy="12" r="1.4" fill={c1} />
          <circle cx="15.8" cy="14.5" r="1.35" fill={c1} />
        </>
      )
    case 'district-build':
      return (
        <>
          <rect x="3" y="10" width="5" height="10.5" rx="1" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.14" />
          <rect x="16" y="10" width="5" height="10.5" rx="1" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.14" />
          <polygon points="12,3 15.2,7 15.2,20.5 8.8,20.5 8.8,7" stroke={c1} strokeWidth="1.85" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
          <path d="M2 20.5h20" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'district-govern':
      return (
        <>
          <polygon points="12,2.5 20.5,7.5 20.5,16.5 12,21.5 3.5,16.5 3.5,7.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.14" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="3.2" stroke={c1} strokeWidth="1.75" />
          <path d="M12 4.5v4.3M12 15.2v4.3M5.5 8.3l3.7 2.1M14.8 13.6l3.7 2.1M18.5 8.3l-3.7 2.1M9.2 13.6l-3.7 2.1" stroke={c1} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )
    case 'district-raid':
      return (
        <>
          <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" stroke={grad} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="12,5.5 18.5,17.5 12,14.5 5.5,17.5" stroke={c1} strokeWidth="1.85" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
        </>
      )
    case 'res-alloy':
      return (
        <>
          <polygon points="6.5,7.5 17.5,7.5 21,16.5 3,16.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.18" strokeLinejoin="round" />
          <path d="M6.5 7.5L9 12h6l2.5-4.5M9 12l-2 4.5M15 12l2 4.5" stroke={c1} strokeWidth="1.45" strokeLinejoin="round" />
        </>
      )
    case 'res-data':
      return (
        <>
          <polygon points="12,2.5 20,7.2 20,16.8 12,21.5 4,16.8 4,7.2" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.15" strokeLinejoin="round" />
          <path d="M12 2.5V12m0 0l8-4.8M12 12L4 7.2M12 12v9.5" stroke={c1} strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2" fill={c1} />
        </>
      )
    case 'res-plasma':
      return (
        <>
          <rect x="6" y="3" width="12" height="18" rx="6" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.14" />
          <circle cx="12" cy="12" r="3.4" stroke={c1} strokeWidth="1.7" fill="currentColor" fillOpacity="0.3" />
          <path d="M8.5 7h7M8.5 17h7" stroke={c1} strokeWidth="1.4" strokeLinecap="round" />
        </>
      )
    case 'res-energy':
      return (
        <>
          <circle cx="12" cy="12" r="9.2" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.12" />
          <polygon points="13,5 7.5,12.5 11.8,12.5 10.8,19 16.5,11.5 12.2,11.5" stroke={c1} strokeWidth="1.65" fill="currentColor" fillOpacity="0.28" strokeLinejoin="round" />
        </>
      )
    case 'res-food':
      return (
        <>
          <path d="M12 20.5V6.5" stroke={c1} strokeWidth="1.85" strokeLinecap="round" />
          <path d="M12 15.5C8 15.5 5.5 13 5.5 9.5 9 9.5 12 12 12 15.5Z" stroke={grad} strokeWidth="1.75" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
          <path d="M12 13.5c4 0 6.5-2.5 6.5-6-3.5 0-6.5 2.5-6.5 6Z" stroke={grad} strokeWidth="1.75" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
          <polygon points="12,3 14.4,6.2 12,8.4 9.6,6.2" stroke={c1} strokeWidth="1.5" fill="currentColor" fillOpacity="0.28" strokeLinejoin="round" />
        </>
      )
    case 'res-fuel':
      return (
        <>
          <polygon points="8,3.5 16,3.5 20,8.5 20,17.5 16,20.5 8,20.5 4,17.5 4,8.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.15" strokeLinejoin="round" />
          <path d="M9 3.5V2h6v1.5" stroke={c1} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M12.3 7.5c.4 2.2-1.6 3.3-1.6 5.2a2.1 2.1 0 0 0 4 0.7c.9 1 1.1 2.7.1 4.1a4.2 4.2 0 0 1-6.9-3.1c0-2.4 1.8-4.2 4.4-6.9Z" stroke={c1} strokeWidth="1.55" fill="currentColor" fillOpacity="0.3" strokeLinejoin="round" />
        </>
      )
    case 'res-pop':
      return (
        <>
          <circle cx="9" cy="8.2" r="2.6" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.16" />
          <path d="M4.2 18.5a4.8 4.8 0 0 1 9.6 0" stroke={grad} strokeWidth="1.85" strokeLinecap="round" />
          <circle cx="16.2" cy="9.2" r="2.1" stroke={c1} strokeWidth="1.6" />
          <path d="M14.5 18.5a3.8 3.8 0 0 1 5.5-2.8" stroke={c1} strokeWidth="1.65" strokeLinecap="round" />
        </>
      )
    case 'stat-symmetry':
      return (
        <>
          <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.15" strokeLinejoin="round" />
          <path d="M12 2.5v19M2.5 12h19" stroke={c1} strokeWidth="1.5" strokeLinecap="round" />
          <polygon points="12,7.5 16.5,12 12,16.5 7.5,12" stroke={c1} strokeWidth="1.5" />
        </>
      )
    case 'stat-prosperity':
      return (
        <>
          <polygon points="12,2.2 14.6,8.6 21.5,9.4 16.2,14 17.8,20.8 12,17.2 6.2,20.8 7.8,14 2.5,9.4 9.4,8.6" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.2" strokeLinejoin="round" />
          <circle cx="12" cy="12.4" r="2.2" fill={c1} />
        </>
      )
    case 'stat-integrity':
      return (
        <>
          <path d="M12 2.8L19.5 6v5.8c0 4.8-3.2 8.2-7.5 9.7-4.3-1.5-7.5-4.9-7.5-9.7V6L12 2.8Z" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.14" strokeLinejoin="round" />
          <path d="M12 8.5v6M9 11.5h6" stroke={c1} strokeWidth="2" strokeLinecap="round" />
        </>
      )
    case 'stat-research':
      return (
        <>
          <ellipse cx="12" cy="12" rx="9.2" ry="4.2" transform="rotate(30 12 12)" stroke={grad} strokeWidth="1.7" />
          <ellipse cx="12" cy="12" rx="9.2" ry="4.2" transform="rotate(-30 12 12)" stroke={c1} strokeWidth="1.7" />
          <circle cx="12" cy="12" r="2.3" fill={c1} />
        </>
      )
    case 'stat-transit':
      return (
        <>
          <path d="M12 2.5v19M2.5 12h19" stroke={grad} strokeWidth="1.9" strokeLinecap="round" />
          <polygon points="12,7 17,12 12,17 7,12" stroke={c1} strokeWidth="1.8" fill="currentColor" fillOpacity="0.24" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="1.8" fill={c1} />
        </>
      )
    case 'stat-clean-air':
      return (
        <>
          <path d="M3.5 9.5h11a2.5 2.5 0 1 0-2.4-3.2M3.5 13.5h14a2.5 2.5 0 1 1-2.4 3.2M5.5 17.5h7" stroke={grad} strokeWidth="1.85" strokeLinecap="round" />
        </>
      )
    case 'stat-culture':
      return (
        <>
          <path d="M4 18.5c2.2-2.2 5-3.3 8-3.3s5.8 1.1 8 3.3" stroke={grad} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M6.5 20.5h11" stroke={c1} strokeWidth="1.7" strokeLinecap="round" />
          <path d="M12 3.2l1.8 4.2 4.2 1.8-4.2 1.8L12 15.2l-1.8-4.2-4.2-1.8 4.2-1.8L12 3.2Z" stroke={c1} strokeWidth="1.75" fill="currentColor" fillOpacity="0.24" strokeLinejoin="round" />
        </>
      )
    case 'map-grid':
      return (
        <>
          <rect x="3" y="3" width="18" height="18" rx="3" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.1" />
          <path d="M9 3v18M15 3v18M3 9h18M3 15h18" stroke={c1} strokeWidth="1.35" strokeOpacity="0.7" />
          <rect x="9.5" y="9.5" width="5" height="5" rx="0.8" fill={c1} fillOpacity="0.45" stroke={c1} strokeWidth="1.2" />
        </>
      )
    case 'drone-scout':
      return (
        <>
          <polygon points="12,3 20.5,18.5 12,15 3.5,18.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.2" strokeLinejoin="round" />
          <path d="M12 3v12" stroke={c1} strokeWidth="1.5" />
        </>
      )
    case 'drone-emp':
      return (
        <>
          <circle cx="12" cy="12" r="4.2" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.22" />
          <path d="M4.8 7.5a8.8 8.8 0 0 1 14.4 0M4.8 16.5a8.8 8.8 0 0 0 14.4 0" stroke={c1} strokeWidth="1.75" strokeLinecap="round" />
          <circle cx="12" cy="12" r="1.5" fill={c1} />
        </>
      )
    case 'drone-siege':
      return (
        <>
          <polygon points="8,3.5 16,3.5 20.5,9 18.5,19.5 5.5,19.5 3.5,9" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.2" strokeLinejoin="round" />
          <rect x="8.5" y="9" width="7" height="4.5" rx="1" stroke={c1} strokeWidth="1.6" />
          <path d="M8 19.5v2M16 19.5v2" stroke={c1} strokeWidth="2" strokeLinecap="round" />
        </>
      )
    case 'recycle':
      return (
        <path d="M7 19H4.5L3 16l2.5-4.2M17 19h2.5L21 16l-2.5-4.2M9.2 5.5L12 3l2.8 2.5M12 3v6M5.5 11.8l3.5 1M18.5 11.8l-3.5 1" stroke={grad} strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
      )
    case 'fusion':
    case 'vortex':
      return (
        <>
          <circle cx="12" cy="12" r="3" fill={c1} />
          <path d="M12 3a9 9 0 0 1 9 9M21 12a9 9 0 0 1-9 9M12 21a9 9 0 0 1-9-9M3 12a9 9 0 0 1 9-9" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeDasharray="5 3" />
        </>
      )
    case 'dice':
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="3.2" stroke={grad} strokeWidth="1.9" />
          <circle cx="8.5" cy="8.5" r="1.3" fill={c1} />
          <circle cx="15.5" cy="8.5" r="1.3" fill={c1} />
          <circle cx="12" cy="12" r="1.3" fill={c2} />
          <circle cx="8.5" cy="15.5" r="1.3" fill={c1} />
          <circle cx="15.5" cy="15.5" r="1.3" fill={c1} />
        </>
      )
    case 'mirror':
      return (
        <>
          <line x1="12" y1="2.5" x2="12" y2="21.5" stroke={c1} strokeWidth="1.8" strokeDasharray="3 2" />
          <polygon points="4,12 9.5,6.5 9.5,17.5" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.2" />
          <polygon points="20,12 14.5,6.5 14.5,17.5" stroke={c2} strokeWidth="1.8" fill="currentColor" fillOpacity="0.2" />
        </>
      )
    case 'crystal':
      return (
        <>
          <polygon points="12,2 19,8 16.5,21 7.5,21 5,8" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 2v19M5 8h14" stroke={c1} strokeWidth="1.3" strokeOpacity="0.65" />
        </>
      )
    case 'fortress':
      return (
        <path d="M4 20V6h3v2.5h2.5V6h5v2.5H17V6h3v14H4Zm5.5 0v-5h5v5" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
      )
    case 'fog':
      return (
        <path d="M4 9h13M7 13h13M5 17h11" stroke={grad} strokeWidth="2.1" strokeLinecap="round" />
      )
    case 'crosshair':
      return (
        <>
          <circle cx="12" cy="12" r="7.5" stroke={grad} strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2.2" fill={c1} />
          <path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'bolt':
      return (
        <polygon points="13.2,2.5 5.5,13 11.5,13 10.5,21.5 18.5,10.8 12.5,10.8" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.28" strokeLinejoin="round" />
      )
    case 'flame':
      return (
        <path d="M12.5 2.8c.6 3.5-2.3 5.2-2.3 8.1a3.2 3.2 0 0 0 6.2 1c1.4 1.6 1.8 4.4.3 6.7a6.8 6.8 0 0 1-11.2-5.1c0-3.8 2.8-6.6 7-10.7Z" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
      )
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="8.8" stroke={grad} strokeWidth="1.9" />
          <path d="M12 7.2V12l3.4 2.1" stroke={c1} strokeWidth="2" strokeLinecap="round" />
        </>
      )
    case 'hourglass':
      return (
        <>
          <path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 4.5 4.5 6 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 6-4.5 8.5s4.5 4 4.5 8.5" stroke={grad} strokeWidth="1.85" strokeLinecap="round" />
        </>
      )
    case 'bank':
      return (
        <>
          <polygon points="12,3 21,8 3,8" stroke={grad} strokeWidth="1.8" fill="currentColor" fillOpacity="0.18" />
          <path d="M5.5 8v9M9.8 8v9M14.2 8v9M18.5 8v9M3.5 17.5h17M2.5 20.5h19" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'cxp-coin':
      return (
        <>
          <polygon points="12,2 20.66,7 20.66,17 12,22 3.34,17 3.34,7" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.16" strokeLinejoin="round" />
          <polygon points="12,5.4 17.7,8.7 17.7,15.3 12,18.6 6.3,15.3 6.3,8.7" stroke={c1} strokeWidth="1.15" strokeOpacity="0.55" strokeLinejoin="round" />
          <polygon points="12,8.4 15.2,12 12,15.6 8.8,12" stroke={c1} strokeWidth="1.65" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
        </>
      )
    case 'coin':
      return (
        <>
          <polygon points="12,2.5 20.2,7.2 20.2,16.8 12,21.5 3.8,16.8 3.8,7.2" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.18" />
          <polygon points="12,6.8 16.5,12 12,17.2 7.5,12" stroke={c1} strokeWidth="1.6" />
        </>
      )
    case 'chart-up':
      return (
        <>
          <path d="M3.5 17.5l5.5-5.5 3.8 3.6 7.7-8.1" stroke={grad} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 7.5h5v5" stroke={c1} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'chart-down':
      return (
        <>
          <path d="M3.5 6.5l5.5 5.5 3.8-3.6 7.7 8.1" stroke="#fb7185" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 16.5h5v-5" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'table':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2" stroke={grad} strokeWidth="1.85" />
          <path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10" stroke={c1} strokeWidth="1.5" />
        </>
      )
    case 'speaker':
      return (
        <>
          <polygon points="4,9.5 8.5,9.5 13.5,5 13.5,19 8.5,14.5 4,14.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.18" strokeLinejoin="round" />
          <path d="M16.8 8.8a4.8 4.8 0 0 1 0 6.4M19.3 6.3a8.2 8.2 0 0 1 0 11.4" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'speaker-mute':
      return (
        <>
          <polygon points="4,9.5 8.5,9.5 13.5,5 13.5,19 8.5,14.5 4,14.5" stroke={c1} strokeWidth="1.85" strokeLinejoin="round" />
          <path d="M16.5 9.5l4.5 5M21 9.5l-4.5 5" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" />
        </>
      )
    case 'hammer':
      return (
        <>
          <path d="M14 4l6 6-3 3-6-6 3-3ZM11 10l-7 7 2.8 2.8 7-7" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
        </>
      )
    case 'piggy-vault':
      return (
        <>
          <rect x="4" y="5" width="16" height="14" rx="3.5" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.15" />
          <circle cx="12" cy="12" r="3.5" stroke={c1} strokeWidth="1.8" />
          <path d="M12 10v4M10 12h4" stroke={c2} strokeWidth="1.6" strokeLinecap="round" />
        </>
      )
    case 'disco-orb':
      return (
        <>
          <circle cx="12" cy="13" r="7.5" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.18" />
          <path d="M12 2v3.5M5 13h14M12 5.5v15M7 8.5h10M7 17.5h10" stroke={c1} strokeWidth="1.3" />
        </>
      )
    case 'shield':
      return (
        <path d="M12 2.5L4.5 6v5.8c0 5 3.2 8.7 7.5 10.2 4.3-1.5 7.5-5.2 7.5-10.2V6L12 2.5Z" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.18" strokeLinejoin="round" />
      )
    case 'dampener':
      return (
        <>
          <path d="M4 16.5a8 8 0 0 1 16 0" stroke={grad} strokeWidth="2" strokeLinecap="round" />
          <path d="M7 16.5a5 5 0 0 1 10 0" stroke={c2} strokeWidth="1.7" strokeDasharray="3 2" />
          <rect x="5" y="16.5" width="14" height="3.5" rx="1.5" stroke={c1} strokeWidth="1.7" />
        </>
      )
    case 'trap':
      return (
        <>
          <path d="M4 15l3-4 2.5 3 2.5-3.5 2.5 3.5 2.5-3 3 4" stroke="#fb923c" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5 18.5h14M7.5 7.5L12 4l4.5 3.5" stroke={grad} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'stealth':
      return (
        <>
          <polygon points="12,3 20.5,8.5 18,19.5 6,19.5 3.5,8.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.16" />
          <path d="M6.5 11.5h11" stroke={c1} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="9.3" cy="11.5" r="1.1" fill="#00ff66" />
          <circle cx="14.7" cy="11.5" r="1.1" fill="#00ff66" />
        </>
      )
    case 'mic':
      return (
        <>
          <rect x="9" y="3" width="6" height="10.5" rx="3" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.18" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'question-prism':
      return (
        <>
          <polygon points="12,2 21.5,12 12,22 2.5,12" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.15" />
          <path d="M9.8 9.4a2.3 2.3 0 1 1 3.3 2.1c-.8.4-1.1.9-1.1 1.8" stroke={c1} strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="16.4" r="1.1" fill={c1} />
        </>
      )
    case 'lightbulb':
      return (
        <>
          <path d="M9 17h6M10 20h4M8.5 14.2A6 6 0 1 1 15.5 14.2c-.6.6-1 1.3-1 2.1H9.5c0-.8-.4-1.5-1-2.1Z" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'ticket':
      return (
        <path d="M3.5 8A1.5 1.5 0 0 1 5 6.5h14A1.5 1.5 0 0 1 20.5 8v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2a2 2 0 0 0 0-4V8Zm9.5-1.5v11" stroke={grad} strokeWidth="1.85" strokeDasharray="100" />
      )
    case 'gift':
      return (
        <>
          <rect x="3.5" y="8.5" width="17" height="3.8" rx="1" stroke={grad} strokeWidth="1.85" />
          <path d="M5 12.3V20h14v-7.7M12 8.5V20" stroke={c1} strokeWidth="1.85" />
          <path d="M12 8.5C9 8.5 7.5 6.8 7.5 5.4S9.3 3.5 12 6.5c2.7-3 4.5-2.5 4.5-1.1S15 8.5 12 8.5Z" stroke={c2} strokeWidth="1.75" />
        </>
      )
    case 'heart':
      return (
        <path d="M12 20.2s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 7.1a4.3 4.3 0 0 1 7.5 2.9c0 5.5-7.5 10.2-7.5 10.2Z" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.22" />
      )
    case 'chat':
      return (
        <>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5v-8Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M8 8.5h8M8 11.8h5" stroke={c1} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'bot':
      return (
        <>
          <rect x="4.5" y="7" width="15" height="12.5" rx="3" stroke={grad} strokeWidth="1.9" fill="currentColor" fillOpacity="0.14" />
          <path d="M12 3v4M2.5 12.5h2M19.5 12.5h2M9.2 16h5.6" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="9.2" cy="12" r="1.4" fill={c1} />
          <circle cx="14.8" cy="12" r="1.4" fill={c2} />
        </>
      )
    case 'globe':
      return (
        <>
          <circle cx="12" cy="12" r="8.8" stroke={grad} strokeWidth="1.85" />
          <ellipse cx="12" cy="12" rx="4" ry="8.8" stroke={c1} strokeWidth="1.5" />
          <path d="M3.5 12h17" stroke={c2} strokeWidth="1.5" />
        </>
      )
    case 'location':
      return (
        <>
          <path d="M12 21s6.5-6.2 6.5-11.2a6.5 6.5 0 1 0-13 0C5.5 14.8 12 21 12 21Z" stroke={grad} strokeWidth="1.9" />
          <circle cx="12" cy="9.8" r="2.3" fill={c1} />
        </>
      )
    case 'music':
      return (
        <>
          <path d="M9 17.5V6l10-2.2v11.5" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="6.8" cy="17.5" r="2.3" stroke={c1} strokeWidth="1.8" />
          <circle cx="16.8" cy="15.3" r="2.3" stroke={c2} strokeWidth="1.8" />
        </>
      )
    case 'key':
      return (
        <>
          <circle cx="8" cy="15" r="4.2" stroke={grad} strokeWidth="1.9" />
          <path d="M11.2 11.8L20 3M17 6l2.5 2.5M14.5 8.5L17 11" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'dossiers':
      return (
        <>
          <rect x="4" y="3.5" width="16" height="17" rx="2.5" stroke={grad} strokeWidth="1.85" fill="currentColor" fillOpacity="0.14" />
          <circle cx="12" cy="9.5" r="2.6" stroke={c1} strokeWidth="1.75" />
          <path d="M7.5 16.5c1.1-2.1 2.7-3.1 4.5-3.1s3.4 1 4.5 3.1" stroke={c2} strokeWidth="1.75" strokeLinecap="round" />
        </>
      )
    case 'external-link':
      return (
        <>
          <path d="M14 4h6v6M20 4l-8.5 8.5" stroke={grad} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11 6H6.5A2.5 2.5 0 0 0 4 8.5v9A2.5 2.5 0 0 0 6.5 20h9a2.5 2.5 0 0 0 2.5-2.5V13" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'shuffle':
      return (
        <>
          <path d="M16 4h4v4M4 20L20 4M20 16v4h-4M14.5 14.5L20 20M4 4l5.5 5.5" stroke={grad} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'menu':
      return (
        <>
          <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke={grad} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )
    case 'logout':
      return (
        <>
          <path d="M9 20H5.8A1.8 1.8 0 0 1 4 18.2V5.8A1.8 1.8 0 0 1 5.8 4H9" stroke={c1} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M15.5 16.5L20 12l-4.5-4.5M20 12H9.5" stroke={grad} strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )
    case 'nav-games':
      return (
        <>
          <path d="M6.5 7.5h11a4 4 0 0 1 3.9 4.8l-.8 3.6a2.6 2.6 0 0 1-4.3 1.4l-1.9-1.7H9.6l-1.9 1.7a2.6 2.6 0 0 1-4.3-1.4l-.8-3.6A4 4 0 0 1 6.5 7.5Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M7.5 10.5v3M6 12h3" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="15.8" cy="11" r="1" fill={c1} />
          <circle cx="17.8" cy="12.8" r="1" fill={c1} />
        </>
      )
    case 'nav-store':
      return (
        <>
          <path d="M5.5 9h13l-1 10.5a1.6 1.6 0 0 1-1.6 1.5H8.1a1.6 1.6 0 0 1-1.6-1.5L5.5 9Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M8.8 9V6.8a3.2 3.2 0 0 1 6.4 0V9" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'nav-profiles':
      return (
        <>
          <circle cx="12" cy="8.2" r="3.8" stroke={grad} strokeWidth="1.9" />
          <path d="M4.8 20c1.4-3.6 4.1-5.3 7.2-5.3s5.8 1.7 7.2 5.3" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'nav-memories':
      return (
        <>
          <circle cx="12" cy="12" r="2.6" stroke={grad} strokeWidth="1.9" />
          <circle cx="5.5" cy="7.5" r="1.7" stroke={c1} strokeWidth="1.7" />
          <circle cx="18.5" cy="7.5" r="1.7" stroke={c1} strokeWidth="1.7" />
          <circle cx="6.5" cy="17.5" r="1.7" stroke={c1} strokeWidth="1.7" />
          <circle cx="17.5" cy="17.5" r="1.7" stroke={c1} strokeWidth="1.7" />
          <path d="M9.8 10.5L7 8.6M14.2 10.5L17 8.6M10.1 13.8L7.7 16.2M13.9 13.8l2.4 2.4" stroke={c1} strokeWidth="1.65" strokeLinecap="round" />
        </>
      )
    case 'nav-stats':
      return (
        <>
          <path d="M4 19.5h16" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
          <rect x="5.5" y="12.5" width="3" height="7" rx="0.8" stroke={grad} strokeWidth="1.8" />
          <rect x="10.5" y="8.5" width="3" height="11" rx="0.8" stroke={grad} strokeWidth="1.8" />
          <rect x="15.5" y="4.5" width="3" height="15" rx="0.8" stroke={grad} strokeWidth="1.8" />
        </>
      )
    case 'nav-chat':
      return (
        <>
          <path d="M21 4.2L3.2 11.1l5.9 2.3 2.4 6.2 2.8-3.4 4.1 2.7L21 4.2Z" stroke={grad} strokeWidth="1.85" strokeLinejoin="round" />
          <path d="M9.1 13.4L20.6 4.6" stroke={c1} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )
    case 'nav-slots':
      return (
        <>
          <circle cx="7.8" cy="16.6" r="3.3" stroke={grad} strokeWidth="1.9" />
          <circle cx="16.2" cy="15.4" r="3.3" stroke={grad} strokeWidth="1.9" />
          <path d="M8.5 13.4c.8-4 2.5-7 5-8.9M15.8 12.1c-.4-3-1.2-5.4-2.3-7.6" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M13.5 4.5c2.4-.5 4.5.3 5.5 2-2 .7-4 .2-5.5-2Z" stroke={c1} strokeWidth="1.7" strokeLinejoin="round" />
        </>
      )
    case 'nav-build':
      return (
        <>
          <path d="M3 20h18" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M5 20V10.5h4.5V20M9.5 20V5h5v15M14.5 20v-7.5H19V20" stroke={grad} strokeWidth="1.85" strokeLinejoin="round" />
          <path d="M12 5V3" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'nav-triad':
      return (
        <>
          <rect x="5" y="3" width="14" height="18" rx="2.2" stroke={grad} strokeWidth="1.9" />
          <path d="M12 8.2l3.1 3.8-3.1 3.8-3.1-3.8L12 8.2Z" stroke={c1} strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="8" cy="6.2" r="0.85" fill={c1} />
          <circle cx="16" cy="17.8" r="0.85" fill={c1} />
        </>
      )
    case 'nav-clicker':
      return (
        <>
          <path d="M6.5 4.5l4.2 14.5 2.4-4.8 4.8-2.4L6.5 4.5Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M14.2 14.2l4.3 4.3" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
    case 'nav-heist':
      return (
        <>
          <path d="M12 3.5l7.5 3.2v5.4c0 4.5-3.1 7.7-7.5 9.1-4.4-1.4-7.5-4.6-7.5-9.1V6.7L12 3.5Z" stroke={grad} strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="12" cy="11.2" r="2.1" stroke={c1} strokeWidth="1.7" />
          <path d="M12 13.3v2.5" stroke={c1} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )
    case 'nav-quiz':
      return (
        <>
          <circle cx="12" cy="12" r="8.5" stroke={grad} strokeWidth="1.9" />
          <path d="M9.6 9.5a2.5 2.5 0 0 1 4.9.7c0 1.6-2.5 2-2.5 3.6" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="16.8" r="1.05" fill={c1} />
        </>
      )
    case 'user':
    default:
      return (
        <>
          <circle cx="12" cy="8.2" r="3.8" stroke={grad} strokeWidth="1.9" />
          <path d="M4.8 19.8c1.5-3.4 4.1-5.1 7.2-5.1s5.7 1.7 7.2 5.1" stroke={c1} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )
  }
}

const SEMANTIC_KEY_MAP: Record<string, CyberIconName> = {
  cxp: 'cxp-coin',
  chat: 'chat',
  message: 'chat',
  reaction: 'heart',
  triad: 'triad',
  slots: 'slots',
  gamble: 'slots',
  clicker: 'clicker',
  steal: 'steal',
  trivia: 'quiz',
  quiz: 'quiz',
  social: 'shop',
  curio: 'shop',
  shop: 'shop',
  achievement: 'achievements',
  achievements: 'achievements',
  ai: 'bot',
  commands: 'bolt',
  give: 'gift',
  admin_give: 'crown',
  legacy: 'history',
  other: 'sparkle',
  themes: 'themes',
  // Triad anomalies
  pure_board: 'diamond',
  nexus_overcharge: 'bolt',
  mirror_inversion: 'mirror',
  crystalline_lock: 'crystal',
  reverse_order: 'refresh',
  fallen_ace: 'crown',
  plus_harmony: 'sparkle',
  corner_fortress: 'fortress',
  ascension_flux: 'chart-up',
  fog_of_war: 'fog',
  cross_lock: 'lock',
  chaos_roulette: 'dice',
  // Packs
  street_pack: 'pack-street',
  bluesky_pack: 'pack-bluesky',
  harmonic_pack: 'pack-harmonic',
  obsidian_vault: 'pack-vault',
  // Steal tracks & defenses
  max_steal: 'coin',
  min_steal: 'chart-up',
  cooldown: 'clock',
  single_shield: 'aegis-shield',
  half_shield_24h: 'dampener-field',
  trap: 'reversal-trap',
}

// Numeric Unicode codepoint -> CyberIconName mapping so zero emoji characters exist in source
const CODEPOINT_MAP: Record<number, CyberIconName> = {
  0x1fa99: 'coin',
  0x1f4b0: 'cxp-coin',
  0x1f4b5: 'coin',
  0x1f3e6: 'bank',
  0x1f48e: 'diamond',
  0x1f3db: 'bank',
  0x1f451: 'crown',
  0x1f30c: 'vortex',
  0x2696: 'mirror',
  0x1f537: 'diamond',
  0x2728: 'sparkle',
  0x1f44b: 'chat',
  0x1f4ac: 'chat',
  0x1f5e3: 'broadcast',
  0x1f3d9: 'city-crest',
  0x1f399: 'mic',
  0x1f4dc: 'book',
  0x1f31f: 'star',
  0x1f44d: 'check',
  0x2764: 'heart',
  0x1f929: 'star',
  0x1f64c: 'sparkle',
  0x1f0cf: 'cards',
  0x2694: 'crossed-swords',
  0x1f6e1: 'shield',
  0x1f3c6: 'trophy',
  0x1faf3: 'stealth',
  0x1f985: 'trophy',
  0x1f4d6: 'book',
  0x1f4d0: 'diamond',
  0x1f98b: 'sparkle',
  0x1f4d2: 'binder',
  0x1f4da: 'binder',
  0x1f5c2: 'binder',
  0x06de: 'vortex',
  0x1f4e6: 'packs',
  0x1f3a8: 'palette',
  0x1f3b0: 'slots',
  0x1f352: 'star',
  0x1f514: 'broadcast',
  0x1f340: 'sparkle',
  0x1f4b8: 'coin',
  0x1f40b: 'crown',
  0x26a1: 'bolt',
  0x1f6a8: 'broadcast',
  0x1f437: 'piggy-vault',
  0x1f446: 'clicker',
  0x1f518: 'clicker',
  0x1f525: 'flame',
  0x1fa69: 'disco-orb',
  0x1f57a: 'disco-orb',
  0x1f50b: 'bolt',
  0x1f308: 'palette',
  0x1f977: 'stealth',
  0x1f43e: 'stealth',
  0x1f3ad: 'stealth',
  0x1f4bc: 'bank',
  0x1f3af: 'crosshair',
  0x1f3f9: 'crosshair',
  0x1f530: 'dampener',
  0x1faa4: 'trap',
  0x1f5dd: 'key',
  0x2753: 'question-prism',
  0x1f9e9: 'question-prism',
  0x1f4a1: 'lightbulb',
  0x1f9e0: 'lightbulb',
  0x1f39f: 'ticket',
  0x1f381: 'gift',
  0x1f916: 'bot',
  0x1f3b2: 'dice',
  0x1f300: 'vortex',
  0x2744: 'crystal',
  0x1f504: 'refresh',
  0x1f3f0: 'fortress',
  0x1f32b: 'fog',
  0x1f512: 'lock',
  0x1f50a: 'speaker',
  0x1f507: 'speaker-mute',
  0x1f528: 'hammer',
  0x1f310: 'globe',
  0x1f4cd: 'location',
  0x23f0: 'clock',
  0x23f1: 'clock',
  0x23f3: 'hourglass',
  0x1f3b5: 'music',
  0x1f3b6: 'music',
  0x1f4c8: 'chart-up',
  0x1f4ca: 'graphs',
}

export function resolveTokenToIconName(
  token?: string | null,
  fallback: CyberIconName = 'sparkle',
): CyberIconName {
  if (!token) return fallback
  const trimmed = token.trim()
  const lower = trimmed.toLowerCase()
  if (SEMANTIC_KEY_MAP[lower]) {
    return SEMANTIC_KEY_MAP[lower]
  }
  const cp = trimmed.codePointAt(0)
  if (cp !== undefined && CODEPOINT_MAP[cp]) {
    return CODEPOINT_MAP[cp]
  }
  return fallback
}

interface CyberTokenIconProps {
  token?: string | null
  semanticKey?: string | null
  fallback?: CyberIconName
  size?: number
  className?: string
  color?: string
  secondaryColor?: string
}

export function CyberTokenIcon({
  token,
  semanticKey,
  fallback = 'sparkle',
  size = 18,
  className = '',
  color,
  secondaryColor,
}: CyberTokenIconProps) {
  const name = semanticKey
    ? resolveTokenToIconName(semanticKey, resolveTokenToIconName(token, fallback))
    : resolveTokenToIconName(token, fallback)
  return (
    <CyberIcon
      name={name}
      size={size}
      className={className}
      color={color}
      secondaryColor={secondaryColor}
    />
  )
}
