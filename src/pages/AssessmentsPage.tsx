import { Catalogue } from '../features/simulations/Player'
import { useExitGuard } from '../components/layout/useExitGuard'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Button } from '../components/ui/Button'
import { supabase } from '../lib/supabase'
import { useAuth } from '../features/auth/useAuth'
import { AccessNotice } from '../features/membership/AccessNotice'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

type Assessment = { id: string; title: string; duration_minutes: number; starts_at: string | null; ends_at: string | null }
type Score = { score: number; max_score: number }
type Answer = string | number | string[]
type Question = { id: string; section: string; statement: string; marks: number; question_type?: string; input_kind?: string; instructions?: string; fill_blank_template?: string; options: { key: string; text: string }[] }
type Attempt = { id: string; title: string; deadline: string; questions: Question[]; answers: Record<string, Answer>; result: Score | null }
type Detail = { id: string; section: string; statement: string; status: string; marks: number | null; max_marks: number; explanation: string | null }
const pageSize = 20

export function AssessmentsPage() {
  const [search] = useSearchParams()
  const company = search.get('company')
  const batch = search.get('batch')
  const round = search.get('round')
  return <AssessmentCatalogue key={company + ':' + batch + ':' + round} company={company} batch={batch} round={round} />
}

function AssessmentCatalogue({ company, batch, round }: { company: string | null; batch: string | null; round: string | null }) {
  const [params,change]=useSearchParams()
  const page=Math.max(0,parseInt(params.get('page')??'0')||0)
  const setPage=(n:number)=>{params.set('page',String(n));change(params)}
  const [result, setResult] = useState<{ page: number; rows: Assessment[]; count: number; error?: string }>()
  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    let query = supabase.from('mock_assessments').select('id,title,duration_minutes,starts_at,ends_at', { count: 'exact' }).eq('is_published', true)
    if (company) query = query.eq('company_id', company)
    if (batch) query = query.eq('batch_id', batch)
    if (round) query = query.eq('recruitment_stage_id', round)
    void query.order('title').order('id').range(page * pageSize, (page + 1) * pageSize - 1)
      .abortSignal(abort.signal).then(({ data, count, error }) => {
        if (!abort.signal.aborted) setResult({ page, rows: data ?? [], count: count ?? 0, error: error?.message })
      })
    return () => abort.abort()
  }, [batch, company, page, round])
  return <PageShell eyebrow="PRACTICE" title="Mock assessments" description="Choose a timed mock test.">
    <AccessNotice feature="mock"/>
    {!batch&&!round&&<Catalogue company={company}/>}
    <h2 className="mb-3 text-lg font-bold">Single assessments</h2>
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
          <Link state={{parent:location.pathname+location.search}} to={`/assessments/${row.id}`} className="rounded-md px-3 py-2 font-semibold text-brand underline">Open assessment</Link>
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
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [details, setDetails] = useState<Detail[]>([])
  const [detailsError, setDetailsError] = useState('')
  const saveQueue = useRef(Promise.resolve())
  const [saveError, setSaveError] = useState('')
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { session } = useAuth()
  const draftKey = `placementguide.mock.${session?.user.id}.${assessmentId}`
  const remaining = attempt ? Math.max(0, Math.ceil((Date.parse(attempt.deadline) - now) / 1000)) : 0
  const running = Boolean(attempt && !attempt.result && remaining > 0)
  useExitGuard(running)
  const completedAttempt = attempt?.result ? attempt.id : undefined

  useEffect(() => {
    if (!supabase || !completedAttempt) return
    const abort = new AbortController()
    void supabase.rpc('get_mock_result', { target_attempt: completedAttempt }).abortSignal(abort.signal).then(({ data, error }) => {
      if (abort.signal.aborted) return
      setDetails((data?.questions ?? []) as Detail[])
      setDetailsError(error?.message ?? '')
    })
    return () => abort.abort()
  }, [completedAttempt])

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
          draft = { ...draft, ...Object.fromEntries(next.questions.flatMap<[string, Answer]>((question) => {
            const value = parsed[question.id]
            if (question.question_type === 'multiple_select') return Array.isArray(value) && value.every((key) => question.options.some((option) => option.key === key)) ? [[question.id, value]] : []
            if (question.question_type === 'numerical') return typeof value === 'number' && Number.isFinite(value) ? [[question.id, value]] : []
            if (usesChoices(question)) return question.options.some(({ key }) => key === value) ? [[question.id, String(value)]] : []
            return typeof value === 'string' && value.trim() ? [[question.id, value]] : []
          })) }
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

  function answer(question: string, value: Answer | null) {
    const next = { ...answers, [question]: value }
    const saved = Object.fromEntries(Object.entries(next).filter((entry): entry is [string, Answer] => entry[1] !== null))
    setAnswers(saved)
    if (supabase && attempt) {
      const client = supabase
      saveQueue.current = saveQueue.current.then(async () => {
        const args = { target_attempt: attempt.id, target_question: question }
        const { error } = typeof value === 'string' && (attempt.questions.find((item) => item.id === question)?.question_type ?? 'mcq') === 'mcq'
          ? await client.rpc('save_mock_response', { ...args, selected_option: value })
          : await client.rpc('save_mock_answer', { ...args, response: value })
        if (error) throw error
      }).catch(() => setSaveError('An answer could not be saved. Submit before the deadline to include your current answers.'))
    }
    try { sessionStorage.setItem(draftKey, JSON.stringify(saved)) } catch { /* Keep the draft in memory. */ }
  }

  return <PageShell eyebrow="MOCK ASSESSMENT" title={attempt?.title ?? 'Timed assessment'} description="The timer starts when you open your first attempt.">
    {error && <ErrorMessage message={error} />}
    {saveError && !attempt?.result && <p role="alert" className="mb-4 text-red-700">{saveError}</p>}
    {!attempt ? <Button disabled={busy} onClick={() => void start()}>{busy ? 'Opening…' : 'Start or resume assessment'}</Button>
      : attempt.result ? <section className="space-y-4 rounded-xl border bg-white p-5">
        <p role="status">Your score is <strong>{attempt.result.score}/{attempt.result.max_score}</strong>. Your result is saved to your dashboard.</p>
        {detailsError && <ErrorMessage message={detailsError} />}
        {details.some((item) => item.status === 'pending_review') && <p>Some responses are awaiting manual evaluation. The displayed score is provisional.</p>}
        {details.map((item) => <article key={item.id} className="border-t pt-3">
          <p className="text-sm text-muted">{item.section} · {item.status.replaceAll('_', ' ')}</p>
          <p className="whitespace-pre-wrap break-words">{item.statement}</p>
          {item.marks !== null && <p>{item.marks}/{item.max_marks} marks</p>}
          {item.explanation && <p className="mt-2 whitespace-pre-wrap">{item.explanation}</p>}
        </article>)}
      </section>
      : <>
        <p className="mb-4 font-semibold" role="timer" aria-label="Time remaining">
          {remaining ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} remaining` : 'Time expired'}
        </p>
        <div className="space-y-4">
          {attempt.questions.map((question, index) => <fieldset key={question.id} className="rounded-xl border bg-white p-4" disabled={!running || busy}>
            <legend className="max-w-full break-words px-2 font-semibold">{index + 1}. {question.statement}</legend>
            <p className="mb-2 text-sm text-muted">{question.section} · {question.marks} marks</p>
            {question.instructions && <p className="whitespace-pre-wrap">{question.instructions}</p>}
            {question.fill_blank_template && <p className="whitespace-pre-wrap">{question.fill_blank_template}</p>}
            {usesChoices(question) ? question.options.map((option) => <label key={option.key} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 hover:bg-slate-50">
              <input className="mt-1" type={question.question_type === 'multiple_select' ? 'checkbox' : 'radio'} name={question.id}
                checked={Array.isArray(answers[question.id]) ? (answers[question.id] as string[]).includes(option.key) : answers[question.id] === option.key}
                onChange={(event) => {
                  if (question.question_type !== 'multiple_select') { answer(question.id, option.key); return }
                  const keys = (answers[question.id] as string[] | undefined) ?? []
                  const next = event.target.checked ? [...keys, option.key] : keys.filter((key) => key !== option.key)
                  answer(question.id, next.length ? next : null)
                }} />
              <span className="min-w-0 break-words">{option.text}</span>
            </label>) : <label className="grid gap-2">Your answer
              {question.question_type === 'numerical'
                ? <input className="rounded border p-2" type="number" step="any" defaultValue={String(answers[question.id] ?? '')}
                  onChange={(event) => answer(question.id, Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} />
                : <textarea className="rounded border p-2" maxLength={10000} defaultValue={String(answers[question.id] ?? '')}
                  onChange={(event) => answer(question.id, event.target.value.trim() ? event.target.value : null)} />}
            </label>}
          </fieldset>)}
        </div>
        <Button className="mt-4" disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : running ? 'Submit assessment' : 'Finish with saved answers'}</Button>
      </>}
  </PageShell>
}

function message(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'The assessment request failed. Try again.'
}

function usesChoices(question: Question) {
  return question.input_kind ? ['single_choice', 'multiple_choice'].includes(question.input_kind)
    : question.options.length > 0 && question.question_type !== 'fill_in_blank'
}
