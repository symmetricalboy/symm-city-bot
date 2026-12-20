import { detectPlatformMode } from './telegram'

export const WEB_SESSION_STORAGE_KEY = 'symm_web_session_v1'
const OIDC_PKCE_STATE_KEY = 'symm_oidc_pkce_v1'
const TELEGRAM_OIDC_SCRIPT_SRC = 'https://oauth.telegram.org/js/telegram-login.js?6'
const TELEGRAM_OIDC_AUTH_ENDPOINT = 'https://oauth.telegram.org/auth'

export const DEFAULT_TELEGRAM_OIDC_CLIENT_ID: string = (
  (import.meta.env.VITE_TELEGRAM_OIDC_CLIENT_ID as string | undefined) ||
  '8004624154'
).trim()

interface StoredOidcPkceAttempt {
  state: string
  nonce: string
  codeVerifier: string
  redirectUri: string
  savedSearch: string
  createdAt: number
}

export function getStoredWebSession(): string {
  try {
    return localStorage.getItem(WEB_SESSION_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

export function setStoredWebSession(sessionToken: string): void {
  try {
    if (sessionToken) {
      localStorage.setItem(WEB_SESSION_STORAGE_KEY, sessionToken)
    } else {
      localStorage.removeItem(WEB_SESSION_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors in restricted private-browsing contexts
  }
}

export function clearStoredWebSession(): void {
  try {
    localStorage.removeItem(WEB_SESSION_STORAGE_KEY)
  } catch {
    // Ignore
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function generateRandomUrlSafeToken(byteLength = 32): string {
  const buf = new Uint8Array(byteLength)
  crypto.getRandomValues(buf)
  return base64UrlEncode(buf)
}

async function computePkceS256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return base64UrlEncode(new Uint8Array(digest))
}

/**
 * Canonical OIDC redirect_uri matching Telegram's `telegram-login.js` (`location.origin + location.pathname`),
 * normalized to `<origin>/` at the root of `https://symm.city`.
 */
export function getCanonicalOidcRedirectUri(): string {
  const path = window.location.pathname || '/'
  return `${window.location.origin}${path}`
}

let scriptLoadPromise: Promise<boolean> | null = null

/**
 * Dynamically loads `https://oauth.telegram.org/js/telegram-login.js?6` ONLY in standalone
 * web browser mode (`detectPlatformMode() === 'web'`) so it never collides with `telegram-web-app.js`
 * inside Telegram's native Mini App WebView.
 */
export function preloadTelegramOidcScript(): Promise<boolean> {
  if (detectPlatformMode() !== 'web') {
    return Promise.resolve(false)
  }
  if (window.Telegram?.Login?.auth) {
    return Promise.resolve(true)
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise
  }

  scriptLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-telegram-oidc="true"]',
    )
    if (existing) {
      if (window.Telegram?.Login?.auth) {
        resolve(true)
        return
      }
      existing.addEventListener('load', () =>
        resolve(Boolean(window.Telegram?.Login?.auth)),
      )
      existing.addEventListener('error', () => {
        scriptLoadPromise = null
        resolve(false)
      })
      return
    }

    const script = document.createElement('script')
    script.src = TELEGRAM_OIDC_SCRIPT_SRC
    script.async = true
    script.setAttribute('data-telegram-oidc', 'true')
    script.onload = () => {
      resolve(Boolean(window.Telegram?.Login?.auth))
    }
    script.onerror = () => {
      scriptLoadPromise = null
      resolve(false)
    }
    document.head.appendChild(script)
  })

  return scriptLoadPromise
}

/**
 * Initiates standard OpenID Connect Authorization Code + PKCE (`S256`) redirect login
 * to `https://oauth.telegram.org/auth`. Works universally across desktop & mobile browsers,
 * even when popup blockers block `window.open`.
 */
export async function startTelegramOidcRedirectLogin(
  clientId: string = DEFAULT_TELEGRAM_OIDC_CLIENT_ID,
): Promise<void> {
  const cid = (clientId || DEFAULT_TELEGRAM_OIDC_CLIENT_ID).trim()
  if (!cid) {
    throw new Error('Telegram OIDC Client ID is not configured.')
  }

  const state = generateRandomUrlSafeToken(24)
  const nonce = generateRandomUrlSafeToken(24)
  const codeVerifier = generateRandomUrlSafeToken(48)
  const codeChallenge = await computePkceS256Challenge(codeVerifier)
  const redirectUri = getCanonicalOidcRedirectUri()

  // Preserve non-OIDC query parameters (such as ?match=42 or ?startapp=...) across redirect
  const cleanParams = new URLSearchParams(window.location.search)
  for (const k of ['code', 'state', 'error', 'error_description', 'iss', 'scope']) {
    cleanParams.delete(k)
  }
  const savedSearch = cleanParams.toString() ? `?${cleanParams.toString()}` : ''

  const attempt: StoredOidcPkceAttempt = {
    state,
    nonce,
    codeVerifier,
    redirectUri,
    savedSearch,
    createdAt: Date.now(),
  }
  sessionStorage.setItem(OIDC_PKCE_STATE_KEY, JSON.stringify(attempt))

  const authUrl = new URL(TELEGRAM_OIDC_AUTH_ENDPOINT)
  authUrl.searchParams.set('client_id', cid)
  authUrl.searchParams.set('redirect_uri', redirectUri)
  authUrl.searchParams.set('response_type', 'code')
  authUrl.searchParams.set('scope', 'openid profile')
  authUrl.searchParams.set('state', state)
  authUrl.searchParams.set('nonce', nonce)
  authUrl.searchParams.set('code_challenge', codeChallenge)
  authUrl.searchParams.set('code_challenge_method', 'S256')

  window.location.assign(authUrl.toString())
}

/**
 * Opens Telegram's official OIDC popup (`Telegram.Login.auth`) and resolves with `{ idToken, nonce }`
 * so the caller can verify it against `POST /api/auth/oidc/id-token`.
 */
export async function requestTelegramOidcPopupIdToken(
  clientId: string = DEFAULT_TELEGRAM_OIDC_CLIENT_ID,
): Promise<{ idToken: string; nonce: string }> {
  const cid = (clientId || DEFAULT_TELEGRAM_OIDC_CLIENT_ID).trim()
  if (!cid) {
    throw new Error('Telegram OIDC Client ID is not configured.')
  }

  const ready = await preloadTelegramOidcScript()
  const loginApi = window.Telegram?.Login
  if (!ready || !loginApi || typeof loginApi.auth !== 'function') {
    throw new Error(
      'Telegram Login script could not be loaded — try "Continue via Telegram Redirect" below.',
    )
  }

  const nonce = generateRandomUrlSafeToken(24)
  const numericCid = /^\d+$/.test(cid) ? Number(cid) : cid

  return new Promise<{ idToken: string; nonce: string }>((resolve, reject) => {
    try {
      loginApi.auth(
        {
          client_id: numericCid,
          nonce,
        },
        (data) => {
          if (!data) {
            reject(new Error('Telegram login was cancelled.'))
            return
          }
          if (data.error) {
            reject(new Error(`Telegram login error: ${data.error}`))
            return
          }
          if (!data.id_token || typeof data.id_token !== 'string') {
            reject(
              new Error(
                'Telegram did not return an OIDC ID token. Make sure symm.city is added to Allowed URLs in @BotFather Login Widget.',
              ),
            )
            return
          }
          resolve({ idToken: data.id_token, nonce })
        },
      )
    } catch (err) {
      reject(
        err instanceof Error
          ? err
          : new Error('Could not open Telegram login popup.'),
      )
    }
  })
}

export interface PendingOidcRedirectCallback {
  kind: 'code'
  code: string
  redirectUri: string
  codeVerifier?: string
  expectedNonce?: string
}

export interface FailedOidcRedirectCallback {
  kind: 'error'
  message: string
}

/**
 * Inspects `window.location.search` on startup for an OIDC `?code=...&state=...` or `?error=...`
 * callback, validates CSRF `state`, cleans the URL bar, and returns the exchange payload.
 */
export function extractOidcRedirectCallback():
  | PendingOidcRedirectCallback
  | FailedOidcRedirectCallback
  | null {
  if (detectPlatformMode() !== 'web') return null

  const params = new URLSearchParams(window.location.search)
  const code = params.get('code')
  const errCode = params.get('error')
  if (!code && !errCode) {
    return null
  }

  const returnedState = params.get('state') || ''
  let stored: StoredOidcPkceAttempt | null = null
  try {
    const raw = sessionStorage.getItem(OIDC_PKCE_STATE_KEY)
    sessionStorage.removeItem(OIDC_PKCE_STATE_KEY)
    if (raw) {
      stored = JSON.parse(raw) as StoredOidcPkceAttempt
    }
  } catch {
    stored = null
  }

  // Clean OIDC callback parameters from the browser address bar immediately
  const restoredSearch = stored?.savedSearch ?? ''
  const cleanUrl = `${window.location.pathname}${restoredSearch}${window.location.hash || ''}`
  try {
    window.history.replaceState(window.history.state, '', cleanUrl)
  } catch {
    // Ignore
  }

  if (errCode) {
    const desc = params.get('error_description') || errCode
    return {
      kind: 'error',
      message:
        errCode === 'access_denied'
          ? 'Telegram sign-in was cancelled.'
          : `Telegram sign-in error: ${desc}`,
    }
  }

  if (!stored || !stored.state || stored.state !== returnedState) {
    return {
      kind: 'error',
      message: 'Telegram sign-in session expired or state mismatched. Please try signing in again.',
    }
  }

  if (Date.now() - stored.createdAt > 15 * 60 * 1000) {
    return {
      kind: 'error',
      message: 'Telegram sign-in attempt timed out. Please try again.',
    }
  }

  return {
    kind: 'code',
    code: code!,
    redirectUri: stored.redirectUri || getCanonicalOidcRedirectUri(),
    codeVerifier: stored.codeVerifier,
    expectedNonce: stored.nonce,
  }
}
