import { useEffect, useState } from 'react'
import { BookOpen, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { TextField } from '../components/ui/TextField'
import { Button } from '../components/ui/Button'
import { StudentNav } from '../components/layout/StudentNav'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import type { Batch } from '../types/learning'

export function BatchesPage() {
  const { session } = useAuth(); const [batches, setBatches] = useState<Batch[]>([]); const [enrolled, setEnrolled] = useState<Set<string>>(new Set()); const [loading, setLoading] = useState(true); const [error, setError] = useState<string | null>(null); const [enrolling, setEnrolling] = useState<string | null>(null)
  useEffect(() => { if (!supabase || !session) return; const client = supabase; let active = true; Promise.all([client.from('batches').select('id, slug, title, description, category, is_published').eq('is_published', true).order('title'), client.from('enrollments').select('batch_id').eq('student_id', session.user.id)]).then(([batchResult, enrollmentResult]) => { if (!active) return; setError(batchResult.error?.message ?? enrollmentResult.error?.message ?? null); setBatches((batchResult.data ?? []) as Batch[]); setEnrolled(new Set((enrollmentResult.data ?? []).map((item) => item.batch_id))); setLoading(false) }); return () => { active = false } }, [session])
  const [term, setTerm] = useState('')
  const [category, setCategory] = useState('')
  const categories = [...new Set(batches.map((batch) => batch.category))].sort()
  const shown = batches.filter((batch) => (!category || batch.category === category) && batch.title.toLowerCase().includes(term.trim().toLowerCase()))
  const enroll = async (batchId: string) => { if (!supabase || !session || enrolling) return; setEnrolling(batchId); setError(null); const { error: enrollError } = await supabase.from('enrollments').insert({ student_id: session.user.id, batch_id: batchId }); setEnrolling(null); if (enrollError && enrollError.code !== '23505') { setError(enrollError.message); return }; setEnrolled((current) => new Set(current).add(batchId)) }
  return <PageShell eyebrow="BATCHES" title="Build your placement foundation" description="Choose a common preparation batch and work through its topics at your own pace.">{error && <ErrorMessage message={error} />}{!loading && batches.length > 0 && <div className="mb-5 flex flex-wrap items-end gap-3">
    <TextField label="Search batches" value={term} onChange={(event) => setTerm(event.target.value)} />
    <label className="text-sm font-semibold">Category<select className="mt-2 block rounded-lg border bg-white px-3 py-2.5" value={category} onChange={(event) => setCategory(event.target.value)}>
      <option value="">All categories</option>{categories.map((option) => <option key={option}>{option}</option>)}
    </select></label>
  </div>}{loading ? <Loading /> : shown.length === 0 ? <EmptyState>{batches.length ? 'No batches match your filters.' : 'No published batches are available yet.'}</EmptyState> : <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{shown.map((batch) => <article className="flex flex-col rounded-xl border bg-white p-6 shadow-sm" key={batch.id}><span className="grid size-10 place-items-center rounded-lg bg-blue-50 text-brand"><BookOpen size={20} /></span><h2 className="mt-5 font-semibold text-ink">{batch.title}</h2><p className="mt-2 text-sm leading-6 text-muted">{batch.description || 'Learning content is being prepared.'}</p><div className="mt-6 flex items-center gap-2"><Link to={`/batches/${batch.id}`} className="text-sm font-semibold text-brand">View batch <ChevronRight className="inline" size={15} /></Link>{enrolled.has(batch.id) ? <span className="text-xs font-semibold text-emerald-700">Enrolled</span> : <Button className="ml-auto" onClick={() => void enroll(batch.id)} disabled={Boolean(enrolling)}>{enrolling === batch.id ? 'Enrolling…' : 'Enroll'}</Button>}</div></article>)}</div>}</PageShell>
}

export function PageShell({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: React.ReactNode }) { return <main className="min-h-screen bg-slate-50"><StudentNav /><section className="mx-auto max-w-7xl px-5 py-10 lg:px-8"><p className="text-sm font-semibold text-brand">{eyebrow}</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">{title}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted">{description}</p><div className="mt-8">{children}</div></section></main> }
export function Loading() { return <p role="status" className="text-sm text-muted">Loading learning content…</p> }
export function ErrorMessage({ message }: { message: string }) { return <p role="alert" className="mb-6 rounded-lg bg-red-50 p-4 text-sm text-red-700">Unable to load learning content: {message}</p> }
