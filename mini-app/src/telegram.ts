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
  HapticFeedback?: TelegramHapticFeedback
  BackButton?: TelegramBackButton
  ready: () => void
  expand: () => void
  close: () => void
  openTelegramLink?: (url: string) => void
  onEvent: (eventType: 'themeChanged', callback: () => void) => void
  offEvent: (eventType: 'themeChanged', callback: () => void) => void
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
