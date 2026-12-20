import { useEffect, useRef, useState } from 'react'
import { socialApi } from '../api'
import { applyAppThemeToDocument, DEFAULT_APP_THEMES, THEME_STORAGE_KEY } from '../themes'
import type { AppThemeDef } from '../types'
import { CyberIcon } from './CyberIcon'

interface ThemeStudioModalProps {
  open: boolean
  onClose: () => void
  cxp: number
  themes: AppThemeDef[]
  equippedTheme: string
  unlockedThemes: string[]
  motionPaused: boolean
  onToggleMotionPaused: () => void
  onThemeUpdated: (opts: {
    equippedTheme: string
    unlockedThemes: string[]
    newCxp: number
  }) => void
}

export function ThemeStudioModal({
  open,
  onClose,
  cxp,
  themes,
  equippedTheme,
  unlockedThemes,
  motionPaused,
  onToggleMotionPaused,
  onThemeUpdated,
}: ThemeStudioModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const [previewKey, setPreviewKey] = useState<string>(equippedTheme)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  )

  const catalog = themes.length > 0 ? themes : DEFAULT_APP_THEMES

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open) {
      setPreviewKey(equippedTheme)
      setNotice(null)
      if (!dlg.open) {
        dlg.showModal()
      }
    } else if (dlg.open) {
      dlg.close()
    }
  }, [open, equippedTheme])

  const handleClose = () => {
    // Restore persisted equipped theme if user was just previewing an unowned colorway
    applyAppThemeToDocument(equippedTheme)
    onClose()
  }

  const handlePreview = (themeKey: string) => {
    setPreviewKey(themeKey)
    applyAppThemeToDocument(themeKey)
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged()
  }

  const handleSelectOrBuy = async (theme: AppThemeDef) => {
    if (busyKey) return
    setBusyKey(theme.key)
    setNotice(null)
    try {
      const res = await socialApi.selectTheme(theme.key)
      applyAppThemeToDocument(res.equipped_app_theme)
      try {
        localStorage.setItem(THEME_STORAGE_KEY, res.equipped_app_theme)
      } catch {
        // Ignore storage errors
      }
      setPreviewKey(res.equipped_app_theme)
      onThemeUpdated({
        equippedTheme: res.equipped_app_theme,
        unlockedThemes: res.unlocked_app_themes,
        newCxp: res.new_cxp,
      })
      setNotice({
        kind: 'ok',
        text: res.purchased
          ? `Unlocked & equipped ${theme.name} (-${res.cost_cxp.toLocaleString()} CXP)!`
          : `Equipped ${theme.name}!`,
      })
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success')
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not select theme.',
      })
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="theme-studio-dialog"
      onCancel={(e) => {
        e.preventDefault()
        handleClose()
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          handleClose()
        }
      }}
    >
      <div className="theme-studio-sheet">
        <div className="theme-studio-header">
          <div className="theme-studio-title-wrap">
            <CyberIcon name="themes" size={38} className="cyber-hero-emblem" />
            <div>
              <div className="cyber-kicker">12 CYBERPUNK COLORWAYS</div>
              <h3 className="theme-studio-title">App Theme Studio</h3>
            </div>
          </div>
          <button
            type="button"
            className="ghost-btn icon-only-btn"
            onClick={handleClose}
            aria-label="Close Theme Studio"
          >
            <CyberIcon name="close" size={18} />
          </button>
        </div>

        <div className="theme-studio-toolbar">
          <div className="theme-balance-chip">
            <CyberIcon name="cxp-coin" size={16} />
            <span>{cxp.toLocaleString()} CXP</span>
            <span className="muted tiny">
              &bull; {unlockedThemes.length}/{catalog.length} Owned
            </span>
          </div>

          <button
            type="button"
            className="ghost-btn btn-with-icon tiny-btn"
            onClick={onToggleMotionPaused}
          >
            <CyberIcon name={motionPaused ? 'play' : 'pause'} size={13} />
            <span>{motionPaused ? 'Play Cyber FX' : 'Pause Cyber FX'}</span>
          </button>
        </div>

        {notice && (
          <div className={`quiz-toast-banner quiz-toast-${notice.kind}`}>
            <CyberIcon name={notice.kind === 'ok' ? 'check' : 'error'} size={16} />
            <span>{notice.text}</span>
          </div>
        )}

        <p className="muted tiny" style={{ margin: '0 0 10px' }}>
          Tap any theme card to live-preview it across the Mini App, then Equip or Unlock!
        </p>

        <div className="theme-studio-grid">
          {catalog.map((theme) => {
            const isOwned =
              theme.cost_cxp === 0 || unlockedThemes.includes(theme.key)
            const isEquipped = equippedTheme === theme.key
            const isPreviewing = previewKey === theme.key
            const canAfford = cxp >= theme.cost_cxp

            return (
              <div
                key={theme.key}
                className={`theme-card ${isEquipped ? 'equipped' : ''} ${
                  isPreviewing ? 'previewing' : ''
                }`}
                style={{
                  background: `linear-gradient(155deg, ${theme.preview.card}, ${theme.preview.bg})`,
                  borderColor: isPreviewing
                    ? theme.preview.primary
                    : 'rgba(148, 163, 184, 0.22)',
                }}
                onClick={() => handlePreview(theme.key)}
              >
                <div className="theme-card-top">
                  <span className={`theme-tier-pill tier-${theme.tier}`}>
                    {theme.tier.toUpperCase()}
                  </span>
                  {isEquipped ? (
                    <span className="theme-owned-tag equipped">
                      <CyberIcon name="check" size={12} />
                      <span>ACTIVE</span>
                    </span>
                  ) : isOwned ? (
                    <span className="theme-owned-tag">OWNED</span>
                  ) : (
                    <span className="theme-price-tag">
                      <CyberIcon name="lock" size={11} />
                      <span>{theme.cost_cxp.toLocaleString()}</span>
                    </span>
                  )}
                </div>

                <div className="theme-swatch-bar">
                  <span style={{ background: theme.preview.primary }} />
                  <span style={{ background: theme.preview.secondary }} />
                  <span style={{ background: theme.preview.gold }} />
                  <span style={{ background: theme.preview.card }} />
                </div>

                <div className="theme-card-name" style={{ color: '#f8fafc' }}>
                  {theme.name}
                </div>
                <div className="theme-card-tagline">{theme.tagline}</div>

                <button
                  type="button"
                  className={`theme-action-btn ${
                    isEquipped ? 'is-equipped' : isOwned ? 'is-owned' : ''
                  }`}
                  style={
                    !isEquipped && (isOwned || canAfford)
                      ? {
                          borderColor: theme.preview.primary,
                          color: '#f8fafc',
                        }
                      : undefined
                  }
                  disabled={
                    busyKey !== null || isEquipped || (!isOwned && !canAfford)
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleSelectOrBuy(theme)
                  }}
                >
                  {busyKey === theme.key ? (
                    <span>Applying...</span>
                  ) : isEquipped ? (
                    <span>Equipped</span>
                  ) : isOwned ? (
                    <span>Equip Theme</span>
                  ) : (
                    <span>Unlock &bull; {theme.cost_cxp.toLocaleString()} CXP</span>
                  )}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </dialog>
  )
}
