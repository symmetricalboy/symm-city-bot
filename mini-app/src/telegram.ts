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

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp
    }
  }
}

export function triggerHaptic(
  kind: 'select' | 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error',
): void {
  try {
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
    if (tg && /^https?:\/\/t\.me\//i.test(url) && tg.openTelegramLink) {
      tg.openTelegramLink(url)
      return
    }
    if (tg && tg.openLink) {
      tg.openLink(url)
      return
    }
  } catch {
    // Fallback to standard browser open
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function initTelegramFullscreenAndSafeAreas(): () => void {
  const root = document.documentElement
  const tg = window.Telegram?.WebApp
  if (!tg) {
    root.setAttribute('data-in-telegram', 'false')
    return () => {}
  }

  root.setAttribute('data-in-telegram', 'true')
  const platform = (tg.platform || '').toLowerCase()
  const isMobileTg =
    platform === 'ios' ||
    platform === 'android' ||
    platform === 'android_x' ||
    window.matchMedia('(max-width: 959px)').matches
  root.setAttribute('data-tg-mobile', isMobileTg ? 'true' : 'false')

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
