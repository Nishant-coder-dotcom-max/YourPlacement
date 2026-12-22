import Builder from '../simulations/Builder'
import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { supabase } from '../../lib/supabase'
import { AuthForm } from '../auth/AuthForm'
import { useAuth } from '../auth/useAuth'
import { AssessmentResults } from './AssessmentResults'
import { AssessmentBuilder } from './AssessmentBuilder'
import { ReviewQueue } from './ReviewQueue'
import { explain } from './errors'
import { Pagination, Records, type Row } from './Records'
import { batches, companies, questionResource, type Resource } from './resources'

import { InterviewAdmin } from '../interviews/Admin'

import { PlanMatrix } from './PlanMatrix'
import Payments from '../membership/Payments'
import {commerce,studioResources} from './management'
import {StudioImport} from './StudioImport'
import ArenaAdmin from '../arena/Admin'
const sections = ['dashboard', 'questions', 'companies', 'assessments', 'simulations', 'interviews', 'arena', 'users', 'batches', 'studio', 'membership', 'payments', 'settings']

function AdminGuard() {
  const { session, isLoading, recovery, signOut, error } = useAuth()
  const user = session?.user.id
  const [access, setAccess] = useState<{ user: string; allowed: boolean; error?: string }>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!supabase || !user || recovery) return
    const abort = new AbortController()
    void supabase.rpc('has_content_role', { required_role: 'admin' }).abortSignal(abort.signal).then(({ data, error }) => {
      if (!abort.signal.aborted) setAccess({ user, allowed: data === true, error: error?.message })
    })
    return () => abort.abort()
  }, [user, retry, recovery])

  if (isLoading) return <p role="status" className="p-6">Checking your session…</p>
  if (recovery) return <Navigate to="/auth/reset" replace />
  if (!user) return <Navigate to="/admin/login" replace />
  if (!access || access.user !== user) return <p role="status" className="p-6">Checking administrator access…</p>
  if (!access.allowed) return <main className="mx-auto max-w-xl space-y-4 p-6">
    <h1 className="text-2xl font-bold">{access.error ? 'Could not check administrator access' : 'Administrator access required'}</h1>
    {access.error && <Button onClick={() => { setAccess(undefined); setRetry(retry + 1) }}>Retry</Button>}
    <div className="flex flex-wrap items-center gap-3">
      <Link className="text-brand underline" to="/dashboard">Student dashboard</Link>
      <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
    </div>
    {error && <p role="alert">{error}</p>}
  </main>

  return <main className="min-h-screen bg-slate-50">
    <header className="border-b bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-5 py-4">
        <Link to="/admin/dashboard" className="mr-auto font-bold">yourrPlacement Admin</Link>
        <Link to="/dashboard" className="text-sm text-brand underline">Student dashboard</Link>
        <Button variant="secondary" onClick={() => void signOut()}>Sign out</Button>
      </div>
      <nav aria-label="Administration" className="mx-auto flex max-w-7xl flex-wrap gap-2 px-5 pb-4">
        {sections.map((section) => <NavLink key={section} to={`/admin/${section}`} className={({ isActive }) => `rounded-md px-3 py-2 text-sm capitalize ${isActive ? 'bg-brand text-white' : 'text-ink hover:bg-slate-100'}`}>{section}</NavLink>)}
      </nav>
      {error && <p className="px-5 pb-3 text-red-700" role="alert">{error}</p>}
    </header>
    <div className="mx-auto max-w-7xl px-5 py-8"><Outlet /></div>
  </main>
}

function AdminDashboard({ settings = false }: { settings?: boolean }) {
  const [data, setData] = useState<{ metrics: Row; events: Row[]; error?: string }>()
  const { session } = useAuth()
  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    const query = supabase.from('admin_audit_log').select('id,actor_id,operation,resource,record_key,occurred_at')
      .order('id', { ascending: false }).limit(settings ? 50 : 10).abortSignal(abort.signal)
    void Promise.all([settings ? Promise.resolve({ data: {}, error: null }) : supabase.rpc('admin_overview').abortSignal(abort.signal), query]).then(([stats, log]) => {
      if (!abort.signal.aborted) setData({ metrics: stats.data ?? {}, events: log.data ?? [], error: stats.error?.message ?? log.error?.message })
    })
    return () => abort.abort()
  }, [settings])
  return <>
    <h1 className="mb-5 text-3xl font-bold">{settings ? 'Settings and audit logs' : 'Admin dashboard'}</h1>
    {settings && <section className="mb-5 rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Your account</h2>
      <p>{session?.user.email}</p>
      <Link to="/forgot-password" className="text-brand underline">Request a password reset</Link>
    </section>}
    {!data ? <p role="status">Loading…</p> : <>
      {data.error && <p role="alert" className="text-red-700">{data.error}</p>}
      {!settings && <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries(data.metrics).map(([name, value]) => <div key={name} className="rounded-xl border bg-white p-4">
          <dt className="text-sm text-muted">{name}</dt><dd className="mt-1 text-2xl font-semibold">{String(value ?? '—')}</dd>
        </div>)}
      </dl>}
      <section className="mt-6 rounded-xl border bg-white p-4">
        <h2 className="mb-3 font-semibold">Recent administrative activity</h2>
        {data.events.length === 0 ? <p>No activity recorded.</p> : <ul className="divide-y">
          {data.events.map((event) => <li key={String(event.id)} className="break-words py-3 text-sm">
            <strong className="capitalize">{String(event.operation)} {String(event.resource).replaceAll('_', ' ')}</strong>
            <p>{new Date(String(event.occurred_at)).toLocaleString()} · {String(event.actor_id)}</p>
            <code className="break-all text-xs">{JSON.stringify(event.record_key)}</code>
          </li>)}
        </ul>}
      </section>
    </>}
  </>
}

function Catalogue({ choices }: { choices: Resource[] }) {
  const [selected, setSelected] = useState(choices[0].table)
  const resource = choices.find((choice) => choice.table === selected) ?? choices[0]
  return <>
    <h1 className="mb-5 text-3xl font-bold">{resource.title}</h1>
    {choices.length > 1 && <div className="mb-5 flex flex-wrap gap-2">
      {choices.map((choice) => <Button key={choice.table} aria-pressed={choice.table === selected}
        variant={choice.table === selected ? 'primary' : 'secondary'} onClick={() => setSelected(choice.table)}>{choice.title}</Button>)}
    </div>}
    {resource.table==='packages'&&<PlanMatrix/>}
    <Records key={resource.table} resource={resource} />
  </>
}

function BatchAssignment() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form className="mt-6 grid max-w-lg gap-4 rounded-xl border bg-white p-5" onSubmit={async (event) => {
    event.preventDefault()
    if (!supabase || busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { error } = await supabase.from('enrollments').insert({
        student_id: String(form.get('student')).trim(), batch_id: String(form.get('batch')).trim(),
      })
      if (error && error.code !== '23505') throw error
      setMessage(error ? 'The student is already enrolled.' : 'Student assigned.')
    } catch (error) {
      setError(explain(error))
    } finally {
      setBusy(false)
    }
  }}>
    <h2 className="font-semibold">Assign a student to a batch</h2>
    <TextField label="Student ID" name="student" required />
    <TextField label="Batch ID" name="batch" required />
    <Button type="submit" disabled={busy}>Assign student</Button>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {message && <p role="status">{message}</p>}
  </form>
}

function Students() {
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [data, setData] = useState<{ key: string; rows: Row[]; count: number; error?: string }>()
  const [detail, setDetail] = useState<{ id: string; enrollments: Row[]; attempts: Row[]; error?: string }>()
  const [selected, setSelected] = useState('')
  const requestKey = JSON.stringify([search, status, page, revision])
  const busy = data?.key !== requestKey

  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    let query = supabase.from('admin_students').select('*', { count: 'exact' })
    if (search) query = query.ilike('full_name', '%' + search.replace(/[\\%_]/g, '\\$&') + '%')
    if (status) query = query.eq('suspended', status === 'suspended')
    void query.order('created_at', { ascending: false }).order('id').range(page * 20, page * 20 + 19).abortSignal(abort.signal).then(({ data, error, count }) => {
      if (!abort.signal.aborted) setData({ key: requestKey, rows: data ?? [], count: count ?? 0, error: error?.message })
    })
    return () => abort.abort()
  }, [page, requestKey, search, status])

  useEffect(() => {
    if (!supabase || !selected) return
    const abort = new AbortController()
    void Promise.all([
      supabase.from('enrollments').select('id,progress_percent,batches(title)').eq('student_id', selected).order('enrolled_at', { ascending: false }).limit(10).abortSignal(abort.signal),
      supabase.from('assessment_attempts').select('id,assessment_title,score,max_score').eq('student_id', selected).order('completed_at', { ascending: false }).limit(10).abortSignal(abort.signal),
    ]).then(([enrollments, attempts]) => {
      if (!abort.signal.aborted) setDetail({ id: selected, enrollments: enrollments.data ?? [], attempts: attempts.data ?? [], error: enrollments.error?.message ?? attempts.error?.message })
    })
    return () => abort.abort()
  }, [selected])

  async function setSuspended(id: string, suspend: boolean) {
    if (!supabase || saving || !window.confirm(suspend ? 'Suspend this student’s access?' : 'Restore this student’s access?')) return
    setSaving(true)
    setFeedback('')
    try {
      const { error } = await supabase.rpc('admin_set_student_status', { target_student: id, suspend })
      if (error) throw error
      setRevision(revision + 1)
      setFeedback(suspend ? 'Student suspended.' : 'Student access restored.')
    } catch (error) {
      setFeedback(explain(error))
    } finally {
      setSaving(false)
    }
  }

  return <>
    <h1 className="mb-5 text-3xl font-bold">Students</h1>
    <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); setSearch(term.trim()); setPage(0) }}>
      <TextField label="Search student name" value={term} maxLength={200} onChange={(event) => setTerm(event.target.value)} />
      <Button type="submit" variant="secondary">Search</Button>
      <label className="text-sm font-semibold">Account status
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(0) }} className="mt-2 block rounded-lg border bg-white px-3 py-2">
          <option value="">All</option><option value="active">Active</option><option value="suspended">Suspended</option>
        </select>
      </label>
    </form>
    {feedback && <p role="status" className="mt-4">{feedback}</p>}
    {busy ? <p className="mt-4" role="status">Loading students…</p> : data?.error ? <p role="alert" className="mt-4 text-red-700">{data.error}</p>
      : !data?.rows.length ? <p className="mt-4">No students found.</p> : <ul className="mt-4 divide-y rounded-xl border bg-white">
        {data.rows.map((row) => {
          const id = String(row.id)
          const suspended = row.suspended === true
          return <li className="flex flex-wrap items-center justify-between gap-2 p-4" key={id}>
            <div className="min-w-0">
              <h2 className="font-semibold">{String(row.full_name || 'Profile incomplete')}</h2>
              <p className="text-sm">{String(row.college || '')} · {suspended ? 'Suspended' : 'Active'}</p>
              <code className="break-all text-xs">{id}</code>
              <p className="text-sm">{String(row.enrollments)} batches · {String(row.completed)} completed assessments · {String(row.average_percent ?? '—')}% average</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" aria-expanded={selected === id} onClick={() => setSelected(selected === id ? '' : id)}>Progress</Button>
              <Button variant="secondary" disabled={saving} onClick={() => void setSuspended(id, !suspended)}>{suspended ? 'Restore' : 'Suspend'}</Button>
            </div>
            {selected === id && <div className="w-full rounded border p-3 text-sm">
              {detail?.id !== id ? <p role="status">Loading student progress…</p> : <>
                {detail.error && <p role="alert">{detail.error}</p>}
                <h3 className="font-semibold">Recent batch progress</h3>
                {detail.enrollments.length ? <ul>{detail.enrollments.map((entry) => <li key={String(entry.id)}>
                  {(entry.batches as { title: string } | null)?.title ?? 'Batch'} · {String(entry.progress_percent)}%
                </li>)}</ul> : <p>No enrollments recorded.</p>}
                <h3 className="mt-2 font-semibold">Recent assessment results</h3>
                {detail.attempts.length ? <ul>{detail.attempts.map((entry) => <li key={String(entry.id)}>
                  {String(entry.assessment_title)} · {String(entry.score ?? '—')}/{String(entry.max_score)}
                </li>)}</ul> : <p>No results recorded.</p>}
              </>}
            </div>}
          </li>
        })}
      </ul>}
    <Pagination page={page} count={data?.count ?? 0} busy={busy} onPage={(next) => { setSelected(''); setPage(next) }} />
  </>
}

export function AdminApp() {
  return <Routes>
    <Route path="login" element={<AuthForm mode="admin" />} />
    <Route element={<AdminGuard />}>
      <Route index element={<Navigate to="dashboard" replace />} />
      <Route path="dashboard" element={<AdminDashboard />} />
      <Route path="questions" element={<><Catalogue key="questions" choices={[questionResource]} /><ReviewQueue /></>} />
      <Route path="companies" element={<Catalogue key="companies" choices={companies} />} />
      <Route path="simulations" element={<Builder/>} />
      <Route path="assessments" element={<><AssessmentBuilder /><AssessmentResults /></>} />
      <Route path="users" element={<Students />} />
      <Route path="batches" element={<><Catalogue key="batches" choices={batches} /><BatchAssignment /></>} />
      <Route path="studio" element={<><Catalogue key="studio" choices={studioResources}/><StudioImport/></>} />
      <Route path="payments" element={<Payments staff/>} />
      <Route path="membership" element={<Catalogue key="membership" choices={commerce}/>} />
      <Route path="arena" element={<ArenaAdmin />} />
      <Route path="interviews" element={<InterviewAdmin />} />
      <Route path="settings" element={<AdminDashboard key="settings" settings />} />
      <Route path="*" element={<p>Admin page not found. <Link to="/admin/dashboard" className="text-brand underline">Go to the dashboard</Link>.</p>} />
    </Route>
  </Routes>
}
