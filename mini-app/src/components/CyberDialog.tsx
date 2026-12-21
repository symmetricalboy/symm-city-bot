import { type ReactNode, useEffect, useId, useRef } from 'react'

interface CyberDialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  badge?: ReactNode
  wide?: boolean
  children: ReactNode
  footer?: ReactNode
}

/**
 * Accessible native <dialog> modal with declarative `closedby="any"` light-dismiss
 * and coordinate-based outside-click fallback for Safari / mobile WebViews.
 */
export function CyberDialog({
  open,
  onClose,
  title,
  badge,
  wide = false,
  children,
  footer,
}: CyberDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const titleId = useId()

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open) {
      if (!dlg.open) {
        dlg.showModal()
      }
    } else if (dlg.open) {
      dlg.close()
    }
  }, [open])

  // Fallback light-dismiss for engines that don't yet implement HTMLDialogElement.prototype.closedBy
  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return

    let pressedOutside = false
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect()
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
    }
    const onDown = (e: PointerEvent) => {
      pressedOutside = e.target === dlg && isOutside(e)
    }
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && e.target === dlg && isOutside(e)) {
        dlg.close()
      }
      pressedOutside = false
    }
    dlg.addEventListener('pointerdown', onDown)
    dlg.addEventListener('pointerup', onUp)
    return () => {
      dlg.removeEventListener('pointerdown', onDown)
      dlg.removeEventListener('pointerup', onUp)
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={`triad-modal cyber-dialog ${wide ? 'cyber-dialog-wide' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      {open && (
        <div className="cyber-dialog-shell">
          <header className="cyber-dialog-header">
            <div className="cyber-dialog-title-group">
              {badge && <div className="cyber-dialog-badge-row">{badge}</div>}
              <h1 id={titleId} className="modal-heading cyber-dialog-heading">
                {title}
              </h1>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              aria-label="Close modal"
              onClick={() => dialogRef.current?.close()}
            >
              ✕
            </button>
          </header>

          <div className="cyber-dialog-body">{children}</div>

          {footer && <footer className="cyber-dialog-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}
