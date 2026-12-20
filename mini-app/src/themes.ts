import type { AppBackgroundDef, AppThemeDef } from './types'

export const THEME_STORAGE_KEY = 'symm_app_theme_v1'
export const BG_STORAGE_KEY = 'symm_app_bg_v1'
export const MOTION_STORAGE_KEY = 'symm_cyber_motion_v1'

export const DEFAULT_APP_THEMES: AppThemeDef[] = [
  {
    key: 'cyber_nexus',
    name: 'Cyber Nexus',
    tagline: 'Signature symm.city midnight indigo & holographic cyan.',
    cost_cxp: 0,
    tier: 'standard',
    preview: {
      bg: '#080b14',
      card: '#101729',
      primary: '#38bdf8',
      secondary: '#818cf8',
      gold: '#fbbf24',
    },
  },
  {
    key: 'phosphor_00ff00',
    name: '#00FF00 Terminal',
    tagline: 'Pure symmetrical CRT phosphor lime & matrix emerald.',
    cost_cxp: 600,
    tier: 'common',
    preview: {
      bg: '#040c06',
      card: '#0a1a0e',
      primary: '#00ff41',
      secondary: '#34d399',
      gold: '#a3e635',
    },
  },
  {
    key: 'neon_shibuya',
    name: 'Neon Shibuya',
    tagline: 'Rain-slicked hot magenta & electric laser cyan.',
    cost_cxp: 1100,
    tier: 'common',
    preview: {
      bg: '#0d0617',
      card: '#180d2b',
      primary: '#ff2a85',
      secondary: '#00f0ff',
      gold: '#fde047',
    },
  },
  {
    key: 'synthwave_84',
    name: "Outrun '84",
    tagline: 'Sunset horizon solar orange, laser pink & violet grid.',
    cost_cxp: 1750,
    tier: 'rare',
    preview: {
      bg: '#11061e',
      card: '#1e0c33',
      primary: '#ff6b35',
      secondary: '#f72585',
      gold: '#ffb703',
    },
  },
  {
    key: 'arasaka_crimson',
    name: 'Zaibatsu Crimson',
    tagline: 'Tactical red-alert HUD laser & carbon-weave obsidian.',
    cost_cxp: 2500,
    tier: 'rare',
    preview: {
      bg: '#0d0608',
      card: '#1c0d12',
      primary: '#ff2e4c',
      secondary: '#fb923c',
      gold: '#facc15',
    },
  },
  {
    key: 'atproto_azure',
    name: 'ATProto Skygrid',
    tagline: 'Bluesky firehose electric azure & atmosphere cyan.',
    cost_cxp: 3400,
    tier: 'rare',
    preview: {
      bg: '#050e1d',
      card: '#0b1c36',
      primary: '#00a8ff',
      secondary: '#38f9d7',
      gold: '#fcd34d',
    },
  },
  {
    key: 'golden_bullion',
    name: 'Sovereign Gold',
    tagline: 'High-roller liquid cyber-gold over velvet onyx.',
    cost_cxp: 4600,
    tier: 'epic',
    preview: {
      bg: '#0e0b05',
      card: '#1c160a',
      primary: '#fbbf24',
      secondary: '#f59e0b',
      gold: '#fef08a',
    },
  },
  {
    key: 'acid_overdrive',
    name: 'Acid Overdrive',
    tagline: 'TB-303 rave chartreuse volt & ultraviolet sub-bass.',
    cost_cxp: 6200,
    tier: 'epic',
    preview: {
      bg: '#090d05',
      card: '#131c0b',
      primary: '#ccff00',
      secondary: '#a855f7',
      gold: '#fde047',
    },
  },
  {
    key: 'cryo_chrome',
    name: 'Cryo Chrome',
    tagline: 'Sub-zero glacial cyan & brushed liquid titanium.',
    cost_cxp: 8200,
    tier: 'epic',
    preview: {
      bg: '#061017',
      card: '#0e202c',
      primary: '#67e8f9',
      secondary: '#e2e8f0',
      gold: '#bae6fd',
    },
  },
  {
    key: 'ultraviolet_void',
    name: 'Ultraviolet Void',
    tagline: 'Deep blacklight amethyst & plasma orchid nebula.',
    cost_cxp: 11000,
    tier: 'legendary',
    preview: {
      bg: '#080414',
      card: '#150b2e',
      primary: '#c084fc',
      secondary: '#f472b6',
      gold: '#f5d0fe',
    },
  },
  {
    key: 'bio_luminescence',
    name: 'Bioluminescent Reef',
    tagline: 'Abyssal trench seafoam neon & glowing aqua spores.',
    cost_cxp: 15000,
    tier: 'legendary',
    preview: {
      bg: '#031013',
      card: '#082227',
      primary: '#14f195',
      secondary: '#00d4ff',
      gold: '#6ee7b7',
    },
  },
  {
    key: 'prismatic_singularity',
    name: 'Prismatic Singularity',
    tagline: 'Mythic holofoil rose-gold, starlight cyan & E8 iridescence.',
    cost_cxp: 22000,
    tier: 'mythic',
    preview: {
      bg: '#080612',
      card: '#16112b',
      primary: '#f472b6',
      secondary: '#38bdf8',
      gold: '#fde047',
    },
  },
  {
    key: 'vapor_sakura',
    name: 'Vapor Sakura',
    tagline: 'Soft Tokyo blossom pink & twilight periwinkle mist.',
    cost_cxp: 850,
    tier: 'common',
    preview: {
      bg: '#120916',
      card: '#211229',
      primary: '#f9a8d4',
      secondary: '#a5b4fc',
      gold: '#fde68a',
    },
  },
  {
    key: 'amber_terminal',
    name: 'Amber CRT',
    tagline: 'Vintage 1983 monochrome amber phosphor & warm copper.',
    cost_cxp: 1350,
    tier: 'common',
    preview: {
      bg: '#0f0903',
      card: '#1f1407',
      primary: '#ffb000',
      secondary: '#f97316',
      gold: '#fde047',
    },
  },
  {
    key: 'cobalt_midnight',
    name: 'Cobalt Midnight',
    tagline: 'Deep marine sapphire & electric ice-blue telemetry.',
    cost_cxp: 1550,
    tier: 'common',
    preview: {
      bg: '#040a1a',
      card: '#0b1736',
      primary: '#60a5fa',
      secondary: '#22d3ee',
      gold: '#fcd34d',
    },
  },
  {
    key: 'solar_flare',
    name: 'Solar Flare',
    tagline: 'Coronal tangerine plasma & molten gold solar wind.',
    cost_cxp: 2100,
    tier: 'rare',
    preview: {
      bg: '#140804',
      card: '#261209',
      primary: '#fb923c',
      secondary: '#f43f5e',
      gold: '#fde047',
    },
  },
  {
    key: 'emerald_vault',
    name: 'Emerald Vault',
    tagline: 'Jade bullion shimmer over dark velvet malachite.',
    cost_cxp: 2900,
    tier: 'rare',
    preview: {
      bg: '#04100b',
      card: '#0a2117',
      primary: '#34d399',
      secondary: '#fbbf24',
      gold: '#fef08a',
    },
  },
  {
    key: 'electric_lavender',
    name: 'Electric Lavender',
    tagline: 'Dreamy lilac glow, soft orchid & starlight silver.',
    cost_cxp: 3800,
    tier: 'rare',
    preview: {
      bg: '#0d0919',
      card: '#1a1330',
      primary: '#d8b4fe',
      secondary: '#818cf8',
      gold: '#f5d0fe',
    },
  },
  {
    key: 'obsidian_stealth',
    name: 'Obsidian Stealth',
    tagline: 'Matte carbon-fiber tactical slate & razor-white HUD.',
    cost_cxp: 5200,
    tier: 'epic',
    preview: {
      bg: '#07080a',
      card: '#14161b',
      primary: '#e2e8f0',
      secondary: '#94a3b8',
      gold: '#fbbf24',
    },
  },
  {
    key: 'blood_moon',
    name: 'Blood Moon',
    tagline: 'Eclipse garnet crimson & volcanic ember rose.',
    cost_cxp: 7000,
    tier: 'epic',
    preview: {
      bg: '#110407',
      card: '#240a11',
      primary: '#fb7185',
      secondary: '#e11d48',
      gold: '#fda4af',
    },
  },
  {
    key: 'matcha_cyber',
    name: 'Matcha Cyber',
    tagline: 'Kyoto ceremonial sage neon & warm cream gold.',
    cost_cxp: 9200,
    tier: 'epic',
    preview: {
      bg: '#07100a',
      card: '#112217',
      primary: '#86efac',
      secondary: '#bef264',
      gold: '#fef3c7',
    },
  },
  {
    key: 'hyper_cobalt',
    name: 'Hyper Cobalt',
    tagline: 'Overclocked laser ultramarine & neon turquoise arcs.',
    cost_cxp: 12800,
    tier: 'legendary',
    preview: {
      bg: '#04081c',
      card: '#0b143b',
      primary: '#3b82f6',
      secondary: '#2dd4bf',
      gold: '#93c5fd',
    },
  },
  {
    key: 'astral_aurora',
    name: 'Astral Aurora',
    tagline: 'Borealis emerald, glacial cyan & cosmic magenta ribbons.',
    cost_cxp: 17500,
    tier: 'legendary',
    preview: {
      bg: '#050d16',
      card: '#0c1e2e',
      primary: '#2dd4bf',
      secondary: '#e879f9',
      gold: '#67e8f9',
    },
  },
  {
    key: 'celestial_eclipse',
    name: 'Celestial Eclipse',
    tagline: 'Total-eclipse obsidian halo ringed in champagne gold & cyan.',
    cost_cxp: 28000,
    tier: 'mythic',
    preview: {
      bg: '#06060c',
      card: '#121222',
      primary: '#fde68a',
      secondary: '#38bdf8',
      gold: '#fbbf24',
    },
  },
]

export const DEFAULT_APP_BACKGROUNDS: AppBackgroundDef[] = [
  {
    key: 'cyber_skyline',
    name: 'Neon Skyline',
    tagline: 'Signature symm.city cyberpunk skyline with scrolling neon grid.',
    cost_cxp: 0,
    tier: 'standard',
    accent: '#38bdf8',
  },
  {
    key: 'matrix_rain',
    name: '#00FF00 Digital Rain',
    tagline: 'Cascading phosphor data streams falling through CRT scanlines.',
    cost_cxp: 900,
    tier: 'common',
    accent: '#00ff41',
  },
  {
    key: 'starfield_warp',
    name: 'Hyperspace Starfield',
    tagline: 'Multi-layer deep-space stars drifting smoothly across the void.',
    cost_cxp: 1600,
    tier: 'common',
    accent: '#60a5fa',
  },
  {
    key: 'synth_sunset',
    name: 'Outrun Horizon',
    tagline: 'Glowing retro sunset stripes hovering over a pulsing laser grid.',
    cost_cxp: 2800,
    tier: 'rare',
    accent: '#f472b6',
  },
  {
    key: 'aurora_ribbons',
    name: 'Astral Aurora',
    tagline: 'Slow-undulating northern lights in emerald, cyan, and orchid.',
    cost_cxp: 4200,
    tier: 'rare',
    accent: '#2dd4bf',
  },
  {
    key: 'hex_pulse',
    name: 'Hexagonal Neural Mesh',
    tagline: 'Geometric honeycomb lattice pulsing with travelling neon waves.',
    cost_cxp: 6500,
    tier: 'epic',
    accent: '#a78bfa',
  },
  {
    key: 'plasma_nebula',
    name: 'Plasma Nebula',
    tagline: 'Swirling luminous cosmic clouds drifting in slow orbital parallax.',
    cost_cxp: 9500,
    tier: 'epic',
    accent: '#fb7185',
  },
  {
    key: 'prismatic_vortex',
    name: 'Symmetry Singularity',
    tagline: 'Rotating sacred-geometry E8 rings and iridescent starlight beams.',
    cost_cxp: 16000,
    tier: 'mythic',
    accent: '#fde047',
  },
]

export function applyAppBackgroundToDocument(bgKey: string): void {
  const cleanKey = bgKey || 'cyber_skyline'
  document.documentElement.setAttribute('data-app-bg', cleanKey)
}

export function applyAppThemeToDocument(themeKey: string): void {
  const cleanKey = themeKey || 'cyber_nexus'
  document.documentElement.setAttribute('data-app-theme', cleanKey)
  const found =
    DEFAULT_APP_THEMES.find((t) => t.key === cleanKey) || DEFAULT_APP_THEMES[0]
  try {
    window.Telegram?.WebApp?.setHeaderColor?.(found.preview.bg)
    window.Telegram?.WebApp?.setBackgroundColor?.(found.preview.bg)
  } catch {
    // Ignore unsupported Telegram WebApp clients
  }
}
