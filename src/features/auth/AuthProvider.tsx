import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'
import { AuthContext, type AuthContextValue } from './AuthContext'
import { authErrorMessage, sessionStartupTimeout } from './requests'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthContextValue['session']>(null)
  const [isLoading, setIsLoading] = useState(Boolean(supabase))
  const [sessionError, setSessionError] = useState<string | null>(null)
  const [recovery, setRecovery] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signingOut = useRef(false)

  useEffect(() => {
    if (!supabase) return
    let active = true
    let receivedSessionChange = false
    const timeout = window.setTimeout(() => {
      setSessionError('Your saved session is taking too long to check. You can sign in again or retry the session check.')
      setIsLoading(false)
    }, sessionStartupTimeout)
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active || (event === 'INITIAL_SESSION' && receivedSessionChange)) return
      if (event !== 'INITIAL_SESSION') receivedSessionChange = true
      window.clearTimeout(timeout)
      setSession(nextSession)
      if (nextSession || event === 'SIGNED_OUT') setSessionError(null)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_OUT') setRecovery(false)
      setIsLoading(false)
    })
    return () => {
      active = false
      window.clearTimeout(timeout)
      data.subscription.unsubscribe()
    }
  }, [])

  async function signOut() {
    if (!supabase || signingOut.current) return
    signingOut.current = true
    setError(null)
    try {
      const result = await supabase.auth.signOut({ scope: 'local' })
      if (result.error) throw result.error
    } catch (failure) {
      setError(authErrorMessage(failure, 'Could not sign out. Try again.'))
    } finally {
      signingOut.current = false
    }
  }

  return <AuthContext.Provider value={{ session, isLoading, sessionError, recovery, error, signOut }}>
    {children}
  </AuthContext.Provider>
}
