import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { Brand } from '../../components/layout/Brand'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'
import { PageShell, Loading } from '../../pages/BatchesPage'
import { useAuth } from '../auth/useAuth'

import { resourceAllowed, useMembership, money, labels, destinationFeature, type Membership } from './access'

// session_id stays stable through Supabase token rotation. It is only a display preference.
function useWelcomeKey() {
  const { session } = useAuth()
  if (!session) return ''
  let id = session.user.last_sign_in_at
  try {
    const encoded = session.access_token.split('.')[1]
    id = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))).session_id || id
  } catch {
    /* Older sessions use the sign-in timestamp. */
  }
  return 'yp.welcome.' + session.user.id + '.' + (id ?? 'session')
}
const seen = new Set<string>()
// Only a document reload at Home overrides an earlier session dismissal.
const homeReload = window.location.pathname === '/' &&
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload'

function shown(key: string) {
  if (homeReload) return seen.has(key)
  try {
    return seen.has(key) || localStorage.getItem(key) === '1'
  } catch {
    return seen.has(key)
  }
}
function mark(key: string) {
  seen.add(key)
  try {
    localStorage.setItem(key, '1')
  } catch {
    /* Memory fallback when storage is disabled. */
  }
}

type InvitationProps = { data: Membership; feature?: string; dismiss: () => void }

function Invitation(props: InvitationProps) {
  const [admin, setAdmin] = useState<boolean>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    void supabase!.rpc('has_content_role', { required_role: 'admin' }).abortSignal(abort.signal)
      .then(({ data, error }) => {
        if (abort.signal.aborted) return
        if (error || typeof data !== 'boolean') setError(true)
        else setAdmin(data)
      })
    return () => abort.abort()
  }, [])
  if (admin === false) return <StudentInvitation {...props} />
  if (!props.feature) return null
  if (!error && admin === undefined) return <Loading />
  return <main className="p-8">
    <p>{error ? 'Could not verify account access.' : 'This activity requires a student plan.'}</p>
    <Link className="text-brand" to={admin ? '/admin/dashboard' : '/'}>Return to {admin ? 'admin' : 'home'}</Link>
  </main>
}

function StudentInvitation({ data, feature, dismiss }: InvitationProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const navigate = useNavigate()
  const { pathname, search, hash } = useLocation()
  const next = feature ? '?next=' + encodeURIComponent(pathname + search + hash) : ''
  const key = useWelcomeKey()
  useEffect(() => {
    const el = dialog.current!
    const before = document.activeElement
    el.showModal()
    mark(key)
    el.querySelector<HTMLElement>('[data-primary]')?.focus({ preventScroll: true })
    return () => {
      el.close()
      if (before instanceof HTMLElement) before.focus({ preventScroll: true })
    }
  }, [key])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="welcome-title"
      aria-describedby="welcome-info"
      className="m-auto max-h-[92dvh] w-[min(94vw,36rem)] rounded-3xl bg-white text-ink shadow-2xl backdrop:bg-indigo-950/55 backdrop:backdrop-blur-sm motion-reduce:transition-none"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
    >
      <div className="bg-linear-to-br from-indigo-950 to-indigo-700 p-6 text-white">
        <div className="flex items-center justify-between">
          <Brand onDark />
          <button aria-label="Close" className="rounded-full bg-white/15 p-2" onClick={dismiss}>
            <X size={18} />
          </button>
        </div>
        <h2 className="mt-5 text-2xl font-bold" id="welcome-title">
          {feature ? 'Unlock ' + feature : data.expired ? 'Ready to continue?' : 'Choose your learning plan'}
        </h2>
        <p className="mt-2 text-sm text-indigo-100" id="welcome-info">
          {data.expired ? 'Your plan expired. Your progress is saved. ' : ''}
          {data.mode === 'free_launch' ? 'Free Launch · ' : ''}Enroll to start learning. Free Starter is yours
          to keep.
        </p>
      </div>
      <div className="p-5">
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.plans.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-xl border bg-slate-50 p-3 text-sm font-semibold"
            >
              {p.title}
              <strong className="text-brand">{money(p.price)}</strong>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={dismiss}>
            Maybe Later
          </Button>
          <Button data-primary onClick={() => navigate('/plans' + next, { replace: Boolean(feature) })}>
            Explore Plans
          </Button>
        </div>
      </div>
    </dialog>
  )
}

export function Welcome() {
  const { pathname } = useLocation()
  const { session, recovery } = useAuth()
  const key = useWelcomeKey()
  const enabled = Boolean(
    session &&
      !recovery &&
      ['/', '/dashboard', '/profile', '/coding-solved', '/batches', '/my-batches'].includes(pathname),
  )
  return enabled ? <Once key={key + pathname} welcomeKey={key} /> : null
}
function Once({ welcomeKey }: { welcomeKey: string }) {
  const [closed, close] = useState(() => shown(welcomeKey))
  const { data } = useMembership(!closed)
  return data && !closed && !data.history.some((h) => h.active) ? (
    <Invitation data={data} dismiss={() => close(true)} />
  ) : null
}

export function LearningGate({ children }: { children: ReactNode }) {
  const { pathname, search, hash } = useLocation()
  const { batchId, assessmentId } = useParams()
  const path = pathname + search + hash
  const problem = pathname === '/arena' && new URLSearchParams(search).get('problem')
  const resource = problem ? pathname + '?problem=' + encodeURIComponent(problem) : pathname
  const navigate = useNavigate()
  const { data, error, retry } = useMembership()
  const key = useWelcomeKey()
  const [opened, open] = useState('')
  const [checked, check] = useState<{ path: string; allowed: boolean; resume: boolean }>()
  const [failure, fail] = useState('')
  const feature = data && destinationFeature(data, pathname)
  const active = data?.history.some((h) => h.active)
  const mod = feature && data?.modules[feature]
  const blocked = Boolean(mod && (mod.level === 'disabled' || mod.paused))
  useEffect(() => {
    if (!data) return
    let live = true
    async function verify() {
      const resume = Boolean(
        assessmentId && (await supabase!.rpc('has_mock_attempt', { assessment: assessmentId })).data === true,
      )
      const allowed = Boolean(active && !blocked && (!feature || (await resourceAllowed(resource, feature))))
      if (live) check({ path: resource, allowed, resume })
    }
    void verify()
    return () => {
      live = false
    }
  }, [active, assessmentId, blocked, data, feature, resource])
  useEffect(() => {
    if (!active || blocked || !batchId) return
    const abort = new AbortController()
    void supabase!
      .rpc('open_batch', { batch: batchId })
      .abortSignal(abort.signal)
      .then((r) => {
        if (!abort.signal.aborted) {
          if (r.error) fail(r.error.message)
          else open(batchId)
        }
      })
    return () => abort.abort()
  }, [active, batchId, blocked])
  if (error || failure)
    return (
      <main className="p-8" role="alert">
        {error || failure} <Button onClick={() => (failure ? navigate(0) : retry())}>Retry</Button>
      </main>
    )
  if (!data || checked?.path !== resource) return <Loading />
  if (checked.resume) return children
  if (!active)
    return (
      <Invitation
        key={key}
        data={data}
        feature={labels[feature ?? ''] ?? 'batch practice'}
        dismiss={() => navigate('/', { replace: true })}
      />
    )
  if (!checked.allowed)
    return (
      <PageShell
        eyebrow="BATCHES"
        title={mod && mod.paused ? 'Service Unavailable' : 'Upgrade Required'}
        description={labels[feature!]}
      >
        <Link className="font-semibold text-brand" to={'/plans?next=' + encodeURIComponent(path)}>
          Explore Plans
        </Link>
      </PageShell>
    )
  if (batchId && opened !== batchId) return <Loading />
  return children
}
