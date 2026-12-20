export interface TelegramWebAppUser {
  id: number
  first_name: string
  last_name?: string
  username?: string
  language_code?: string
  is_premium?: boolean
}

export interface TelegramHapticFeedback {
  impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void
  notificationOccurred: (type: 'error' | 'success' | 'warning') => void
  selectionChanged: () => void
}

export interface TelegramBackButton {
  isVisible: boolean
  show: () => void
  hide: () => void
  onClick: (callback: () => void) => void
  offClick: (callback: () => void) => void
}

export interface TelegramSafeAreaInset {
  top: number
  bottom: number
  left: number
  right: number
}

export type TelegramWebAppEvent =
  | 'themeChanged'
  | 'fullscreenChanged'
  | 'safeAreaChanged'
  | 'contentSafeAreaChanged'
  | 'viewportChanged'

export interface TelegramWebApp {
  initData: string
  initDataUnsafe: {
    user?: TelegramWebAppUser
    start_param?: string
  }
  version: string
  platform: string
  colorScheme: 'light' | 'dark'
  themeParams: Record<string, string | undefined>
  isExpanded: boolean
  isFullscreen?: boolean
  safeAreaInset?: TelegramSafeAreaInset
  contentSafeAreaInset?: TelegramSafeAreaInset
  HapticFeedback?: TelegramHapticFeedback
  BackButton?: TelegramBackButton
  isVersionAtLeast?: (version: string) => boolean
  ready: () => void
  expand: () => void
  close: () => void
  requestFullscreen?: () => void
  exitFullscreen?: () => void
  setHeaderColor?: (color: string) => void
  setBackgroundColor?: (color: string) => void
  openTelegramLink?: (url: string) => void
  openLink?: (url: string) => void
  onEvent: (eventType: TelegramWebAppEvent, callback: () => void) => void
  offEvent: (eventType: TelegramWebAppEvent, callback: () => void) => void
}

export interface TelegramOidcLoginResult {
  id_token?: string
  error?: string
  user?: {
    id?: number
    name?: string
    preferred_username?: string
    picture?: string
  }
}

export interface TelegramOidcLoginApi {
  auth: (
    options: {
      client_id: number | string
      request_access?: Array<'phone' | 'write'>
      nonce?: string
      lang?: string
    },
    callback: (data: TelegramOidcLoginResult | false) => void,
  ) => void
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp
      Login?: TelegramOidcLoginApi
    }
  }
}

/**
 * 3-Way Platform Display Mode:
 * - `'tg-mobile'`: Inside Telegram iOS / Android client -> requestFullscreen() + generous top safe-area gap
 * - `'tg-desktop'`: Inside Telegram Desktop / macOS / Web client -> compact minimizable window (never fullscreen), mobile layout
 * - `'web'`: Standalone browser at https://symm.city -> Telegram OIDC Login + responsive Desktop (>=960px) & Mobile (<960px) layouts
 */
export type AppPlatformMode = 'tg-mobile' | 'tg-desktop' | 'web'

const TG_MOBILE_PLATFORMS = new Set(['ios', 'android', 'android_x'])

export function hasTelegramClientWrapper(): boolean {
  const tg = window.Telegram?.WebApp
  return Boolean(tg && typeof tg.initData === 'string' && tg.initData.length > 0)
}

export function detectPlatformMode(): AppPlatformMode {
  try {
    const override = new URLSearchParams(window.location.search).get(
      'platform_mode',
    )
    if (
      override === 'tg-mobile' ||
      override === 'tg-desktop' ||
      override === 'web'
    ) {
      return override
    }
  } catch {
    // Ignore URL parsing errors
  }

  const tg = window.Telegram?.WebApp
  if (!hasTelegramClientWrapper() || !tg) {
    return 'web'
  }
  const platform = (tg.platform || '').toLowerCase()
  if (TG_MOBILE_PLATFORMS.has(platform)) {
    return 'tg-mobile'
  }
  return 'tg-desktop'
}

export function triggerHaptic(
  kind: 'select' | 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error',
): void {
  try {
    if (!hasTelegramClientWrapper()) return
    const hf = window.Telegram?.WebApp?.HapticFeedback
    if (!hf) return
    if (kind === 'select') hf.selectionChanged()
    else if (kind === 'success' || kind === 'warning' || kind === 'error') {
      hf.notificationOccurred(kind)
    } else {
      hf.impactOccurred(kind)
    }
  } catch {
    // Ignore on desktop browsers
  }
}

export function openTelegramGroupOrExternal(url: string): void {
  try {
    const tg = window.Telegram?.WebApp
    if (hasTelegramClientWrapper() && tg) {
      if (/^https?:\/\/t\.me\//i.test(url) && tg.openTelegramLink) {
        tg.openTelegramLink(url)
        return
      }
      if (tg.openLink) {
        tg.openLink(url)
        return
      }
    }
  } catch {
    // Fallback to standard browser open
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function initTelegramFullscreenAndSafeAreas(): () => void {
  const root = document.documentElement
  const mode = detectPlatformMode()
  const tg = window.Telegram?.WebApp

  root.setAttribute('data-platform-mode', mode)

  if (mode === 'web' || !tg) {
    root.setAttribute('data-in-telegram', 'false')
    root.setAttribute('data-tg-mobile', 'false')
    root.setAttribute('data-tg-desktop', 'false')
    root.setAttribute('data-tg-fullscreen', 'false')
    return () => {}
  }

  const isTgMobile = mode === 'tg-mobile'
  const isTgDesktop = mode === 'tg-desktop'

  root.setAttribute('data-in-telegram', 'true')
  root.setAttribute('data-tg-mobile', isTgMobile ? 'true' : 'false')
  root.setAttribute('data-tg-desktop', isTgDesktop ? 'true' : 'false')

  try {
    tg.ready()
    tg.expand()
  } catch {
    // Ignore
  }

  const syncSafeAreas = () => {
    const safe = tg.safeAreaInset
    const contentSafe = tg.contentSafeAreaInset
    const safeTop = Math.max(0, Number(safe?.top ?? 0))
    const safeBottom = Math.max(0, Number(safe?.bottom ?? 0))
    const safeLeft = Math.max(0, Number(safe?.left ?? 0))
    const safeRight = Math.max(0, Number(safe?.right ?? 0))
    const contentTop = Math.max(0, Number(contentSafe?.top ?? 0))
    const contentBottom = Math.max(0, Number(contentSafe?.bottom ?? 0))

    root.style.setProperty('--tg-safe-top', `${safeTop}px`)
    root.style.setProperty('--tg-safe-bottom', `${safeBottom}px`)
    root.style.setProperty('--tg-safe-left', `${safeLeft}px`)
    root.style.setProperty('--tg-safe-right', `${safeRight}px`)
    root.style.setProperty('--tg-content-safe-top', `${contentTop}px`)
    root.style.setProperty('--tg-content-safe-bottom', `${contentBottom}px`)
    root.setAttribute('data-tg-fullscreen', tg.isFullscreen ? 'true' : 'false')
  }

  if (isTgMobile) {
    // Enter fullscreen ONLY on Telegram Mobile (iOS / Android)
    try {
      const canFullscreen =
        typeof tg.requestFullscreen === 'function' &&
        (typeof tg.isVersionAtLeast !== 'function' || tg.isVersionAtLeast('8.0'))
      if (canFullscreen && !tg.isFullscreen) {
        tg.requestFullscreen!()
      }
    } catch {
      // Ignore on Telegram clients older than Bot API 8.0
    }
  } else if (isTgDesktop) {
    // Never enter OS-borderless fullscreen on Telegram Desktop; exit if unexpectedly active
    try {
      if (tg.isFullscreen && typeof tg.exitFullscreen === 'function') {
        tg.exitFullscreen()
      }
    } catch {
      // Ignore
    }
  }

  syncSafeAreas()
  const events: TelegramWebAppEvent[] = [
    'fullscreenChanged',
    'safeAreaChanged',
    'contentSafeAreaChanged',
    'viewportChanged',
  ]
  for (const ev of events) {
    try {
      tg.onEvent(ev, syncSafeAreas)
    } catch {
      // Ignore unsupported event names on older clients
    }
  }

  return () => {
    for (const ev of events) {
      try {
        tg.offEvent(ev, syncSafeAreas)
      } catch {
        // Ignore
      }
    }
  }
}
