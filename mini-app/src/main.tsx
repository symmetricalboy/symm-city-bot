import { Component, type ErrorInfo, type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App'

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
            <div className="logo-big">🏙️</div>
            <h1>symm.city</h1>
            <p className="muted-copy">{this.state.error.message}</p>
            <button
              type="button"
              className="btn-primary btn-wide"
              onClick={() => window.location.reload()}
            >
              ↻ Reload Mini App
            </button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>,
)
