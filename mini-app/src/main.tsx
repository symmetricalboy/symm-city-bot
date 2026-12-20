import { Component, type ErrorInfo, type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App'
import { BgTestPage } from './BgTestPage'
import { CyberIcon } from './components/CyberIcon'

interface BoundaryState {
  error: Error | null
}

class AppErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Mini App render error:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <main className="loading-screen">
          <section className="panel-card auth-gate-card">
            <div className="logo-big">
              <CyberIcon name="city-crest" size={64} />
            </div>
            <h1>symm.city</h1>
            <p className="muted-copy">{this.state.error.message}</p>
            <button
              type="button"
              className="btn-primary btn-wide btn-with-icon"
              onClick={() => window.location.reload()}
            >
              <CyberIcon name="refresh" size={16} />
              <span>Reload Mini App</span>
            </button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

const CHAT_GROUP_URL = 'https://t.me/symmcity'

if (/^\/chat\/?$/i.test(window.location.pathname)) {
  window.location.replace(CHAT_GROUP_URL)
} else if (/^\/bgtest\/?$/i.test(window.location.pathname)) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <BgTestPage />
      </AppErrorBoundary>
    </StrictMode>,
  )
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  )
}
