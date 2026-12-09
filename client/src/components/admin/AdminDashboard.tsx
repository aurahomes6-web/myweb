import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import {
  ADMIN_UNAUTHORIZED_EVENT,
  AdminApiError,
  fetchAdminMe,
  isAdminUnauthorized,
} from '@/services/admin'
import { AdminLogin } from '@/components/admin/AdminLogin'
import { AdminShell } from '@/components/admin/AdminShell'

type AuthState = 'checking' | 'authed' | 'guest' | 'error'

function networkErrorMessage(error: unknown): string {
  if (error instanceof AdminApiError) return error.message
  return 'We could not reach the AURA HOMES server. Check your connection and try again.'
}

export default function AdminDashboard() {
  const [auth, setAuth] = useState<AuthState>('checking')
  const [authError, setAuthError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true

    fetchAdminMe()
      .then(() => {
        if (active) setAuth('authed')
      })
      .catch((error: unknown) => {
        if (!active) return
        // 401 means the session is genuinely absent/expired → show login.
        // Anything else (offline, proxy 5xx, backend outage) is retryable and
        // must never be mistaken for a logout.
        if (isAdminUnauthorized(error)) {
          setAuth('guest')
          return
        }
        setAuth('error')
        setAuthError(networkErrorMessage(error))
      })

    return () => {
      active = false
    }
  }, [attempt])

  // Any authenticated admin request that later returns 401 (expired session)
  // drops the shell back to the login screen once, without a redirect loop.
  useEffect(() => {
    const handleUnauthorized = () => setAuth('guest')
    window.addEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized)
    return () => window.removeEventListener(ADMIN_UNAUTHORIZED_EVENT, handleUnauthorized)
  }, [])

  const handleLoggedIn = useCallback(() => setAuth('authed'), [])
  const handleLoggedOut = useCallback(() => setAuth('guest'), [])
  const retry = useCallback(() => {
    setAuth('checking')
    setAuthError(null)
    setAttempt((value) => value + 1)
  }, [])

  if (auth === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface">
        <Loader2 size={28} className="animate-spin text-purple-bright" />
      </div>
    )
  }

  if (auth === 'guest') {
    return <AdminLogin onLoggedIn={handleLoggedIn} />
  }

  if (auth === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface px-5">
        <div className="w-full max-w-md">
          <div className="card-surface flex flex-col rounded-panel p-8 text-center sm:p-10">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-magenta/15 text-magenta-bright">
              <AlertCircle size={26} />
            </div>
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-text-primary">
              Admin is temporarily unavailable
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-text-muted">
              {authError ?? 'We could not reach the server. Your session has not been cleared.'}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-text-muted">
              This is not a sign-out. Retry once the connection or server recovers.
            </p>
            <button
              type="button"
              onClick={retry}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-purple via-magenta to-cyan px-6 py-3 text-sm font-semibold uppercase tracking-[0.14em] text-ink shadow-glow-purple"
            >
              <RefreshCw size={15} /> Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  return <AdminShell onLoggedOut={handleLoggedOut} />
}
