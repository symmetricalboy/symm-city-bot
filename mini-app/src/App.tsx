import { useEffect, useState } from 'react'
import type { TelegramWebAppUser } from './telegram'

interface SessionSnapshot {
  inTelegram: boolean
  platform: string
  colorScheme: 'light' | 'dark' | 'system'
  user?: TelegramWebAppUser
}

function readTelegramSnapshot(): SessionSnapshot {
  const tg = window.Telegram?.WebApp
  const hasTelegramContext = Boolean(tg && (tg.initData || tg.platform !== 'unknown'))
  if (!tg || !hasTelegramContext) {
    return {
      inTelegram: false,
      platform: 'browser',
      colorScheme: 'system',
    }
  }
  return {
    inTelegram: true,
    platform: tg.platform,
    colorScheme: tg.colorScheme,
    user: tg.initDataUnsafe?.user,
  }
}

export function App() {
  const [session, setSession] = useState<SessionSnapshot>(() => readTelegramSnapshot())

  useEffect(() => {
    const tg = window.Telegram?.WebApp
    if (!tg) return

    tg.ready()
    tg.expand()

    const syncTheme = () => {
      if (tg.colorScheme === 'light' || tg.colorScheme === 'dark') {
        document.documentElement.style.colorScheme = tg.colorScheme
      }
      setSession(readTelegramSnapshot())
    }

    syncTheme()
    tg.onEvent('themeChanged', syncTheme)
    return () => {
      tg.offEvent('themeChanged', syncTheme)
    }
  }, [])

  const displayName = session.user
    ? [session.user.first_name, session.user.last_name].filter(Boolean).join(' ')
    : null

  return (
    <main className="app-shell">
      <section className="placeholder-card" aria-labelledby="mini-app-title">
        <div className="logo-glyph" aria-hidden="true">
          🏙️
        </div>
        <span className="status-badge">Placeholder Live • Coming Soon</span>
        <h1 id="mini-app-title" className="title">
          symm.city Mini App
        </h1>
        <p className="subtitle">
          {displayName
            ? `Welcome, ${displayName}! Interactive CXP games, charts, and community tools are under construction.`
            : 'Interactive CXP games, charts, and community tools for @symmcitybot are under construction.'}
        </p>

        <div className="meta-grid" aria-label="Environment details">
          <div className="meta-row">
            <span className="meta-label">Environment</span>
            <span className="meta-value">
              {session.inTelegram ? `Telegram (${session.platform})` : 'Web Preview'}
            </span>
          </div>
          <div className="meta-row">
            <span className="meta-label">Member</span>
            <span className="meta-value">
              {session.user?.username
                ? `@${session.user.username}`
                : displayName ?? 'Guest'}
            </span>
          </div>
          <div className="meta-row">
            <span className="meta-label">Theme</span>
            <span className="meta-value">{session.colorScheme}</span>
          </div>
        </div>
      </section>
    </main>
  )
}

export default App
