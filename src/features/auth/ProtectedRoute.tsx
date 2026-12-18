import { Fragment, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, isLoading, recovery } = useAuth(); const location = useLocation()
  if (isLoading) return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm font-medium text-muted">Checking your session…</main>
  if (recovery) return <Navigate to="/auth/reset" replace />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />
  return <Fragment key={session.user.id}>{children}</Fragment>
}
