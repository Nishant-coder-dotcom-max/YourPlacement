import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { supabase } from '../lib/supabase'
import { useAuth } from '../features/auth/useAuth'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

type Assessment = { id: string; title: string; duration_minutes: number; starts_at: string | null; ends_at: string | null }
type Score = { score: number; max_score: number }
type Question = { id: string; section: string; statement: string; marks: number; options: { key: string; text: string }[] }
type Attempt = { id: string; title: string; deadline: string; questions: Question[]; answers: Record<string, string>; result: Score | null }
const pageSize = 20

export function AssessmentsPage() {
  const [search] = useSearchParams()
  const company = search.get('company')
  const batch = search.get('batch')
  return <AssessmentCatalogue key={company + ':' + batch} company={company} batch={batch} />
}

function AssessmentCatalogue({ company, batch }: { company: string | null; batch: string | null }) {
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<{ page: number; rows: Assessment[]; count: number; error?: string }>()
  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    void supabase.from('mock_assessments').select('id,title,duration_minutes,starts_at,ends_at', { count: 'exact' })
      .eq('is_published', true).order('title').order('id').range(page * pageSize, (page + 1) * pageSize - 1)
      .abortSignal(abort.signal).then(({ data, count, error }) => {
        if (!abort.signal.aborted) setResult({ page, rows: data ?? [], count: count ?? 0, error: error?.message })
      })
    return () => abort.abort()
  }, [batch, company, page])
  return <PageShell eyebrow="PRACTICE" title="Mock assessments" description="Choose a timed mock test.">
    {(company || batch) && <Link className="mb-4 inline-block text-brand underline" to="/assessments">Clear assessment filter</Link>}
    {result?.page !== page ? <Loading /> : result.error ? <ErrorMessage message={result.error} /> :
      result.rows.length === 0 ? <p>No mock assessments are available.</p> : <>
        <ul className="space-y-3">{result.rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
          <div>
            <h2 className="font-semibold">{row.title}</h2>
            <p className="text-sm text-muted">{row.duration_minutes} minutes</p>
            {row.starts_at && <p className="text-sm">Opens {new Date(row.starts_at).toLocaleString()}</p>}
            {row.ends_at && <p className="text-sm">Closes {new Date(row.ends_at).toLocaleString()}</p>}
          </div>
          <Link to={`/assessments/${row.id}`} className="rounded-md px-3 py-2 font-semibold text-brand underline">Open assessment</Link>
        </li>)}</ul>
        {result.count > pageSize && <nav aria-label="Assessment pages" className="mt-4 flex gap-2">
          <Button variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button variant="secondary" disabled={(page + 1) * pageSize >= result.count} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>}
      </>}
  </PageShell>
}

export function MockAssessmentPage() {
  const { assessmentId } = useParams()
  return <MockAttempt key={assessmentId} assessmentId={assessmentId ?? ''} />
}

function MockAttempt({ assessmentId }: { assessmentId: string }) {
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const saveQueue = useRef(Promise.resolve())
  const [saveError, setSaveError] = useState('')
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { session } = useAuth()
  const draftKey = `placementguide.mock.${session?.user.id}.${assessmentId}`
  const remaining = attempt ? Math.max(0, Math.ceil((Date.parse(attempt.deadline) - now) / 1000)) : 0
  const running = Boolean(attempt && !attempt.result && remaining > 0)

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])

  async function start() {
    if (!supabase || busy) return
    setBusy(true)
    setError('')
    try {
      const { data, error } = await supabase.rpc('start_mock_assessment', { target_assessment: assessmentId })
      if (error) throw error
      const next = data as Attempt
      setNow(Date.now())
      setAttempt(next)
      let draft = next.answers
      try {
        const stored = sessionStorage.getItem(draftKey)
        if (stored && !next.result) {
          const parsed = JSON.parse(stored) as Record<string, unknown>
          draft = Object.fromEntries(next.questions.flatMap((question) => {
            const value = parsed[question.id]
            return question.options.some(({ key }) => key === value) ? [[question.id, String(value)]] : []
          }))
        }
      } catch { /* The attempt remains usable when browser storage is unavailable. */ }
      setAnswers(draft)
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (!supabase || !attempt || busy) return
    const expired = Date.now() >= Date.parse(attempt.deadline)
    if (!window.confirm(expired ? 'Finish the expired assessment using the answers saved before the deadline?' : 'Submit your answers? You cannot change them after submitting.')) return
    setBusy(true)
    setError('')
    try {
      await saveQueue.current
      const { data, error } = await supabase.rpc('submit_mock_assessment', { target_attempt: attempt.id, responses: answers })
      if (error) throw error
      setAttempt({ ...attempt, result: data as Score })
      try { sessionStorage.removeItem(draftKey) } catch { /* The server has recorded the result. */ }
    } catch (error) {
      setError(message(error))
      setNow(Date.now())
    } finally {
      setBusy(false)
    }
  }

  function answer(question: string, value: string) {
    const next = { ...answers, [question]: value }
    setAnswers(next)
    if (supabase && attempt) {
      const client = supabase
      saveQueue.current = saveQueue.current.then(async () => {
        const { error } = await client.rpc('save_mock_response', {
          target_attempt: attempt.id, target_question: question, selected_option: value,
        })
        if (error) throw error
      }).catch(() => setSaveError('An answer could not be saved. Submit before the deadline to include your current answers.'))
    }
    try { sessionStorage.setItem(draftKey, JSON.stringify(next)) } catch { /* Keep the draft in memory. */ }
  }

  return <PageShell eyebrow="MOCK ASSESSMENT" title={attempt?.title ?? 'Timed assessment'} description="The timer starts when you open your first attempt.">
    <Link to="/assessments" className="mb-4 inline-block text-sm font-semibold text-brand underline">All mock assessments</Link>
    {error && <ErrorMessage message={error} />}
    {saveError && !attempt?.result && <p role="alert" className="mb-4 text-red-700">{saveError}</p>}
    {!attempt ? <Button disabled={busy} onClick={() => void start()}>{busy ? 'Opening…' : 'Start or resume assessment'}</Button>
      : attempt.result ? <p role="status" className="rounded-xl border bg-white p-5">Your score is <strong>{attempt.result.score}/{attempt.result.max_score}</strong>. Your result is saved to your dashboard.</p>
      : <>
        <p className="mb-4 font-semibold" role="timer" aria-label="Time remaining">
          {remaining ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} remaining` : 'Time expired'}
        </p>
        <div className="space-y-4">
          {attempt.questions.map((question, index) => <fieldset key={question.id} className="rounded-xl border bg-white p-4" disabled={!running || busy}>
            <legend className="max-w-full break-words px-2 font-semibold">{index + 1}. {question.statement}</legend>
            <p className="mb-2 text-sm text-muted">{question.section} · {question.marks} marks</p>
            {question.options.map((option) => <label key={option.key} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 hover:bg-slate-50">
              <input className="mt-1" type="radio" name={question.id} checked={answers[question.id] === option.key} onChange={() => answer(question.id, option.key)} />
              <span className="min-w-0 break-words">{option.text}</span>
            </label>)}
          </fieldset>)}
        </div>
        <Button className="mt-4" disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : running ? 'Submit assessment' : 'Finish with saved answers'}</Button>
      </>}
  </PageShell>
}

function message(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'The assessment request failed. Try again.'
}
