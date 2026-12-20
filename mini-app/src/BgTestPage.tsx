import { useEffect, useState } from 'react'
import {
  applyAppBackgroundToDocument,
  applyAppThemeToDocument,
  DEFAULT_APP_BACKGROUNDS,
  DEFAULT_APP_THEMES,
} from './themes'

export function BgTestPage() {
  const [bgKey, setBgKey] = useState<string>(DEFAULT_APP_BACKGROUNDS[0].key)
  const [themeKey, setThemeKey] = useState<string>(DEFAULT_APP_THEMES[0].key)
  const [hideUi, setHideUi] = useState(false)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    applyAppBackgroundToDocument(bgKey)
  }, [bgKey])

  useEffect(() => {
    applyAppThemeToDocument(themeKey)
    document.documentElement.style.colorScheme = 'dark'
  }, [themeKey])

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-motion-paused',
      paused ? 'true' : 'false',
    )
    return () => {
      document.documentElement.setAttribute('data-motion-paused', 'false')
    }
  }, [paused])

  const activeBg =
    DEFAULT_APP_BACKGROUNDS.find((b) => b.key === bgKey) ??
    DEFAULT_APP_BACKGROUNDS[0]

  return (
    <div className="bgtest-root">
      {/* Full-Screen Live Background Stage */}
      <div className="cyber-bg-stage" aria-hidden="true">
        <div className="cyber-bg-skyline" />
        <div className="cyber-bg-grid" />
        <div className="cyber-bg-glow-a" />
        <div className="cyber-bg-glow-b" />
        <div className="cyber-bg-scanlines" />
      </div>

      {hideUi ? (
        <button
          type="button"
          className="btn-secondary btn-xs bgtest-unhide-btn"
          onClick={() => setHideUi(false)}
        >
          Show Controls ({activeBg.name})
        </button>
      ) : (
        <aside className="bgtest-dock panel-card">
          <div className="row-between">
            <div>
              <strong style={{ color: activeBg.accent }}>
                {activeBg.name}
              </strong>
              <span className="tiny-hint" style={{ marginLeft: '0.55rem' }}>
                {activeBg.tagline}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => setHideUi(true)}
              >
                Hide UI
              </button>
              <a
                href="/"
                className="btn-ghost btn-xs"
                style={{ textDecoration: 'none' }}
              >
                Back to App
              </a>
            </div>
          </div>

          <div className="bgtest-btn-row">
            {DEFAULT_APP_BACKGROUNDS.map((b, i) => (
              <button
                key={b.key}
                type="button"
                className={`mini-filter-btn ${bgKey === b.key ? 'active' : ''}`}
                style={{
                  borderColor: bgKey === b.key ? b.accent : undefined,
                }}
                onClick={() => setBgKey(b.key)}
              >
                {i + 1}. {b.name}
              </button>
            ))}
          </div>

          <div className="bgtest-btn-row">
            <span className="tiny-hint" style={{ alignSelf: 'center' }}>
              Colorway:
            </span>
            {DEFAULT_APP_THEMES.slice(0, 8).map((t) => (
              <button
                key={t.key}
                type="button"
                className={`mini-filter-btn ${themeKey === t.key ? 'active' : ''}`}
                onClick={() => setThemeKey(t.key)}
              >
                {t.name}
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  )
}
