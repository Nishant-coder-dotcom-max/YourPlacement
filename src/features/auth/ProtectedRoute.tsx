import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuth(); const location = useLocation()
  if (isLoading) return <main className="grid min-h-screen place-items-center bg-slate-50 text-sm font-medium text-muted">Checking your session…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <>{children}</>
}
