import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AuthLayout } from '../../components/auth/AuthLayout'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { supabase } from '../../lib/supabase'
import { studentDestination } from './destination'
import { useAuth } from './useAuth'

type Mode = 'login' | 'register' | 'forgot' | 'reset' | 'admin'
const titles = {
  login: 'Welcome back',
  register: 'Start your preparation',
  forgot: 'Reset your password',
  reset: 'Choose a new password',
  admin: 'Administrator sign-in',
}

export function AuthForm({ mode }: { mode: Mode }) {
  const { session, isLoading, recovery } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const target = mode === 'admin' ? '/admin/dashboard' : studentDestination(location.state?.from)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || pending) return
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    const callback = new URL('/auth/callback', window.location.origin).href
    setPending(true)
    setError('')
    setMessage('')
    try {
      if (mode === 'register') {
        const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback } })
        if (error) throw error
        setMessage('Check your email for a confirmation link. If you already have an account, sign in or reset your password.')
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callback })
        if (error) throw error
        setMessage('If the address is registered, you’ll receive a password reset link.')
      } else if (mode === 'reset') {
        if (password !== form.get('confirmation')) throw new Error('The passwords must match.')
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        const { error: logoutError } = await supabase.auth.signOut({ scope: 'local' })
        if (logoutError) throw logoutError
        navigate('/login', { replace: true, state: { message: 'Password updated. Sign in with your new password.' } })
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Authentication failed. Try again.')
    } finally {
      setPending(false)
    }
  }

  async function google() {
    if (!supabase || pending) return
    setPending(true)
    setError('')
    try {
      const callback = new URL('/auth/callback', window.location.origin)
      // Keep the allowed redirect URL stable. The destination is scoped to this browser tab.
      sessionStorage.setItem('placementguide.auth.destination', target)
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: callback.href } })
      if (error) throw error
    } catch (failure) {
      setPending(false)
      setError(failure instanceof Error ? failure.message : 'Could not start Google sign-in.')
    }
  }

  if (!isLoading && recovery && mode !== 'reset') return <Navigate to="/auth/reset" replace />
  if (!isLoading && session && ['login', 'register', 'admin'].includes(mode)) return <Navigate to={target} replace />

  return <AuthLayout title={titles[mode]} description={mode === 'forgot' ? 'We’ll email you a recovery link.' : ''}>
    {isLoading ? <p role="status" className="mt-6">Checking your session…</p>
      : mode === 'reset' && (!session || !recovery)
        ? <p role="alert" className="mt-6">Open your recovery email in the browser that requested it. <Link className="text-brand underline" to="/forgot-password">Request a new link</Link>.</p>
        : <form className="mt-6 grid gap-4" onSubmit={submit}>
          {mode !== 'reset' && <TextField label="Email address" name="email" type="email" autoComplete="email" required />}
          {mode !== 'forgot' && <TextField label="Password" name="password" type="password"
            minLength={mode === 'register' || mode === 'reset' ? 8 : undefined}
            autoComplete={mode === 'register' || mode === 'reset' ? 'new-password' : 'current-password'} required />}
          {mode === 'reset' && <TextField label="Confirm password" type="password" name="confirmation" autoComplete="new-password" required />}
          <Button type="submit" disabled={!supabase || pending}>
            {pending ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send recovery email' : mode === 'reset' ? 'Update password' : 'Sign in'}
          </Button>
          {(mode === 'login' || mode === 'register') && <Button type="button" variant="secondary" disabled={!supabase || pending} onClick={() => void google()}>Continue with Google</Button>}
        </form>}
    {!supabase && <p role="alert" className="mt-4">Authentication needs Supabase configuration. See SETUP_GUIDE.md.</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    {(message || location.state?.message) && <p role="status" className="mt-4 text-sm">{message || location.state.message}</p>}
    <nav aria-label="Account" className="mt-6 flex flex-wrap gap-4 text-sm font-semibold text-brand">
      {mode !== 'login' && <Link to="/login">Student sign-in</Link>}
      {mode === 'login' && <Link to="/register">Create account</Link>}
      {(mode === 'login' || mode === 'admin') && <Link to="/forgot-password">Forgot password?</Link>}
    </nav>
  </AuthLayout>
}

let exchange: { code: string; result: ReturnType<NonNullable<typeof supabase>['auth']['exchangeCodeForSession']> } | undefined

export function AuthCallback() {
  const location = useLocation()
  const navigate = useNavigate()
  const { recovery, isLoading } = useAuth()
  const [completed, setCompleted] = useState(false)
  const [error, setError] = useState('')
  const [destination, setDestination] = useState('/dashboard')

  useEffect(() => {
    let active = true
    const params = new URLSearchParams(location.search)
    const fragment = new URLSearchParams(location.hash.slice(1))
    const code = params.get('code')
    async function finish() {
      try {
        const target = studentDestination(sessionStorage.getItem('placementguide.auth.destination'))
        if (!supabase || !code || params.has('error') || fragment.has('error')) throw new Error('Invalid callback')
        if (exchange?.code !== code) exchange = { code, result: supabase.auth.exchangeCodeForSession(code) }
        const result = await exchange.result
        if (result.error || !result.data.session) throw new Error('Invalid session')
        if (active) {
          sessionStorage.removeItem('placementguide.auth.destination')
          setDestination(target)
          setCompleted(true)
        }
      } catch {
        if (active) setError('This sign-in link could not be used. Return to sign-in and request a new link if needed.')
      }
    }
    void finish()
    return () => { active = false }
  }, [location.hash, location.search])

  useEffect(() => {
    if (completed && !isLoading) navigate(recovery ? '/auth/reset' : destination, { replace: true })
  }, [completed, destination, isLoading, navigate, recovery])

  return <AuthLayout title="Completing sign-in" description="">
    {error ? <p role="alert" className="mt-4">{error} <Link to="/login" replace className="text-brand underline">Sign in</Link></p>
      : <p role="status" className="mt-4">Checking your sign-in link…</p>}
  </AuthLayout>
}
