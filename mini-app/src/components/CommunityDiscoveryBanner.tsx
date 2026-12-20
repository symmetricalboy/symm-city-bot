import {
  hasTelegramClientWrapper,
  openTelegramGroupOrExternal,
  triggerHaptic,
} from '../telegram'
import { CyberIcon } from './CyberIcon'

export function CommunityDiscoveryBanner() {
  return (
    <aside
      className="community-discovery-banner cyber-bracket-card"
      aria-label="Join the symm.city Telegram chat group"
    >
      <div className="community-banner-main">
        <span className="community-banner-emblem" aria-hidden="true">
          <CyberIcon name="telegram-portal" size={40} />
        </span>
        <div className="community-banner-copy">
          <div className="community-banner-kicker">
            <CyberIcon name="broadcast" size={12} />
            <span>NEW HERE? JOIN THE COMMUNITY CHAT</span>
          </div>
          <p className="community-banner-text">
            Not in the group chat yet? Hang out, earn CXP, and play live with
            everyone on Telegram at{' '}
            <a
              href="https://t.me/symmcity"
              target="_blank"
              rel="noopener noreferrer"
              className="community-inline-url"
              onClick={(e) => {
                if (hasTelegramClientWrapper()) {
                  e.preventDefault()
                  triggerHaptic('select')
                  openTelegramGroupOrExternal('https://t.me/symmcity')
                }
              }}
            >
              t.me/symmcity
            </a>{' '}
            — or jump right in via{' '}
            <a
              href="https://symm.city/chat"
              target="_blank"
              rel="noopener noreferrer"
              className="community-inline-url"
              onClick={(e) => {
                if (hasTelegramClientWrapper()) {
                  e.preventDefault()
                  triggerHaptic('select')
                  openTelegramGroupOrExternal('https://t.me/symmcity')
                }
              }}
            >
              symm.city/chat
            </a>
            !
          </p>
        </div>
      </div>

      <div className="community-banner-actions">
        <a
          href="https://t.me/symmcity"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary btn-compact btn-with-icon community-join-cta"
          onClick={(e) => {
            if (hasTelegramClientWrapper()) {
              e.preventDefault()
              triggerHaptic('medium')
              openTelegramGroupOrExternal('https://t.me/symmcity')
            }
          }}
        >
          <CyberIcon name="external-link" size={14} />
          <span>Join @symmcity</span>
        </a>
      </div>
    </aside>
  )
}
