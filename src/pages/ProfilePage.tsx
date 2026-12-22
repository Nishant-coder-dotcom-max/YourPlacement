import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { StudentNav } from '../components/layout/StudentNav'
import { Button } from '../components/ui/Button'
import { ProfileForm } from '../features/profile/ProfileForm'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import type { Profile } from '../types/profile'

export function ProfilePage() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const user = session?.user
  const userId = user?.id
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ retry: number; profile: Profile | null; error?: string }>()

  useEffect(() => {
    if (!userId || !supabase) return
    const abort = new AbortController()
    void supabase.from('profiles').select('*').eq('id', userId).abortSignal(abort.signal).maybeSingle()
      .then(({ data, error }) => {
        if (!abort.signal.aborted) setResult({ retry, profile: data as Profile | null, error: error?.message })
      })
    return () => abort.abort()
  }, [retry, userId])

  if (!user) return null
  const loaded = result?.retry === retry

  return <main className="min-h-screen bg-slate-50">
    <StudentNav />
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-brand"><ArrowLeft size={16} /> Back to dashboard</Link>
      <Link to="/membership" className="ml-4 text-sm font-semibold text-brand">My membership</Link>
      <section className="mt-6 rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-3xl font-bold tracking-tight text-ink">{result?.profile?.full_name ? 'Edit your profile' : 'Complete your profile'}</h1>
        {!loaded ? <p role="status" className="mt-8 text-sm">Loading profile…</p> : result.error ? <>
          <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">Unable to load your profile: {result.error}</p>
          <Button className="mt-4" variant="secondary" onClick={() => setRetry(retry + 1)}>Retry</Button>
        </> : <div className="mt-8">
          <ProfileForm userId={user.id} email={user.email ?? null} profile={result.profile} onSaved={() => navigate('/dashboard')} />
        </div>}
      </section>
    </div>
  </main>
}
