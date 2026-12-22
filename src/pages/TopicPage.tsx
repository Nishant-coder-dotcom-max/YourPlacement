import { useExitGuard } from '../components/layout/useExitGuard'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { useParams, useSearchParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { Button } from '../components/ui/Button'
import { AccessNotice } from '../features/membership/AccessNotice'
import { Prompt } from '../features/Prompt'
import { CodingPractice } from '../features/coding/CodingPractice'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import type { Lesson, PracticeAttempt, PracticeQuestion, PracticeReview, PracticeSubmission, Topic } from '../types/learning'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

const labels: Record<PracticeQuestion['question_type'], string> = { mcq: 'Multiple choice', multiple_select: 'Multiple select', numerical: 'Numerical', fill_in_blank: 'Fill in the blank', essay: 'Essay', email: 'Email writing', reading_comprehension: 'Reading comprehension', coding: 'Coding' }
const answerableTypes = new Set<PracticeQuestion['question_type']>(['mcq', 'multiple_select', 'numerical', 'fill_in_blank', 'essay', 'email', 'reading_comprehension'])
type Result = { submission: PracticeSubmission; review: PracticeReview | null }

async function readReview(client: NonNullable<typeof supabase>, attemptId: string) {
  const { data, error } = await client.rpc('get_practice_review', { target_attempt_id: attemptId })
  return { review: (data?.[0] as PracticeReview | undefined) ?? null, error: error?.message }
}

function isMissingBatchReviewRpc(error: { code?: string; message?: string } | null) {
  return error?.code === 'PGRST202' || /could not find the function public\.get_practice_reviews\(attempt_ids\)/i.test(error?.message ?? '')
}

function CodingExamples({ examples }: { examples: PracticeQuestion['sample_test_cases'] }) {
  return <div className="mt-4 space-y-3">
    {examples.map((example) => <div key={example.order} className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
      <div className="min-w-0"><h4 className="text-sm font-semibold">Sample input</h4><pre className="mt-1 overflow-auto text-sm">{example.input}</pre></div>
      <div className="min-w-0"><h4 className="text-sm font-semibold">Expected output</h4><pre className="mt-1 overflow-auto text-sm">{example.expected_output}</pre></div>
    </div>)}

  </div>
}

export function TopicPage() {
  const { batchId, topicId } = useParams()
  const [params] = useSearchParams()
  const round = params.get('round')
  return <TopicContent key={batchId + ":" + topicId + ":" + round} batchId={batchId} topicId={topicId} round={round} />
}

function TopicContent({ batchId, topicId, round }: { batchId?: string; topicId?: string; round: string | null }) {
  const [view,switchView]=useSearchParams()
  const tab=view.get('tab')
  const userId = useAuth().session?.user.id
  const [topic, setTopic] = useState<Topic | null>(null)
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [completed, setCompleted] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [questions, setQuestions] = useState<PracticeQuestion[]>([])
  const [questionsLoading, setQuestionsLoading] = useState(true)
  const [questionsError, setQuestionsError] = useState<string | null>(null)
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({})
  const [multipleAnswers, setMultipleAnswers] = useState<Record<string, string[]>>({})
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({})
  const [submittingId, setSubmittingId] = useState<string | null>(null)
  const submitting = useRef(false)
  const [submissionErrors, setSubmissionErrors] = useState<Record<string, string>>({})
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Record<string, Result>>({})
  const [restored, setRestored] = useState(false)
  const restoring = !restored && questions.some((question) => answerableTypes.has(question.question_type))
  const [restoreError, setRestoreError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase || !userId || !topicId) return
    const client = supabase
    const abort = new AbortController()
    Promise.all([
      client.from('topics').select('id, slug, title, description, category').eq('id', topicId).eq('is_published', true).abortSignal(abort.signal).maybeSingle(),
      client.from('lessons').select('id, slug, title, content, lesson_order, estimated_minutes').eq('topic_id', topicId).eq('is_published', true).order('lesson_order').abortSignal(abort.signal),
      client.from('lesson_progress').select('lesson_id').eq('student_id', userId).abortSignal(abort.signal),
    ]).then(([topicResult, lessonResult, progressResult]) => {
      if (abort.signal.aborted) return
      setTopic(topicResult.data as Topic | null)
      setLessons((lessonResult.data ?? []) as Lesson[])
      setCompleted(new Set((progressResult.data ?? []).map((item) => item.lesson_id)))
      setError(topicResult.error?.message ?? lessonResult.error?.message ?? progressResult.error?.message ?? null)
      setLoading(false)
    })
    return () => abort.abort()
  }, [userId, topicId])

  useEffect(() => {
    if (!supabase || !userId || !batchId || !topicId) return
    let active = true
    const args = { target_batch_id: batchId, target_topic_id: topicId }
    const request = round ? supabase.rpc('get_round_practice_questions', { ...args, target_stage_id: round })
      : supabase.rpc('get_practice_questions', args)
    request.then(({ data, error: rpcError }) => {
      if (!active) return
      if (rpcError) { setQuestionsError(rpcError.message); setQuestions([]) } else setQuestions((data ?? []) as PracticeQuestion[])
      setQuestionsLoading(false)
    })
    return () => { active = false }
  }, [batchId, userId, topicId, round])

  useEffect(() => {
    if (!supabase || !userId || !batchId || !topicId || questionsLoading) return
    const client = supabase
    const mcqIds = questions.filter((question) => question.question_type === 'mcq').map((question) => question.id)
    const nonCodingIds = questions.filter((question) => answerableTypes.has(question.question_type) && question.question_type !== 'mcq').map((question) => question.id)
    if (mcqIds.length + nonCodingIds.length === 0) return
    let active = true
    const restore = async () => {
      try {
        const [mcqResponse, nonCodingResponse] = await Promise.all([
          mcqIds.length ? client.rpc('get_practice_attempts', { target_batch_id: batchId, target_topic_id: topicId, target_question_ids: mcqIds }) : Promise.resolve({ data: [], error: null }),
          nonCodingIds.length ? client.rpc('get_non_coding_practice_attempts', { target_batch_id: batchId, target_topic_id: topicId, target_question_ids: nonCodingIds }) : Promise.resolve({ data: [], error: null }),
        ])
        if (!active) return
        if (mcqResponse.error || nonCodingResponse.error) { setRestoreError(mcqResponse.error?.message ?? nonCodingResponse.error?.message ?? 'Unable to restore previous answers.'); setRestored(true); return }
        const attempts = [...((mcqResponse.data ?? []) as PracticeAttempt[]), ...((nonCodingResponse.data ?? []) as PracticeAttempt[])]
        const reviews = new Map<string, PracticeReview>()
        const nextReviewErrors: Record<string, string> = {}
        for (let offset = 0; offset < attempts.length; offset += 50) {
          const group = attempts.slice(offset, offset + 50)
          const { data, error } = await client.rpc('get_practice_reviews', { attempt_ids: group.map((attempt) => attempt.attempt_id) })
          if (!active) return
          if (isMissingBatchReviewRpc(error)) {
            // Older projects expose the same ownership-checked review one attempt at a time.
            for (let index = 0; index < group.length; index += 5) {
              await Promise.all(group.slice(index, index + 5).map(async (attempt) => {
                const result = await readReview(client, attempt.attempt_id)
                if (result.review) reviews.set(attempt.attempt_id, result.review)
                else nextReviewErrors[attempt.question_id] = result.error ?? 'No review result was returned.'
              }))
              if (!active) return
            }
          } else if (error) group.forEach(({ question_id }) => { nextReviewErrors[question_id] = error.message })
          else for (const review of (data ?? []) as PracticeReview[]) reviews.set(review.attempt_id, review)
        }
        if (!active) return
        const nextResults: Record<string, Result> = {}
        for (const attempt of attempts) {
          nextResults[attempt.question_id] = { submission: attempt, review: reviews.get(attempt.attempt_id) ?? null }
        }
        setResults(nextResults)
        setReviewErrors(nextReviewErrors)
        setRestored(true)
      } catch (requestError) {
        if (!active) return
        setRestoreError(requestError instanceof Error ? requestError.message : 'Unable to restore previous answers.')
        setRestored(true)
      }
    }
    void restore()
    return () => { active = false }
  }, [batchId, questions, questionsLoading, userId, topicId])

  const toggleLesson = async (lessonId: string) => {
    if (!supabase || !userId) return
    setSaving(lessonId)
    setError(null)
    const isDone = completed.has(lessonId)
    const result = isDone ? await supabase.from('lesson_progress').delete().eq('student_id', userId).eq('lesson_id', lessonId) : await supabase.from('lesson_progress').insert({ student_id: userId, lesson_id: lessonId })
    setSaving(null)
    if (result.error) { setError(result.error.message); return }
    setCompleted((current) => { const next = new Set(current); if (isDone) next.delete(lessonId); else next.add(lessonId); return next })
  }

  const loadReview = async (questionId: string, submission: PracticeSubmission) => {
    if (!supabase) return
    try {
      const { review, error } = await readReview(supabase, submission.attempt_id)
      setReviewErrors((current) => ({ ...current, [questionId]: review ? '' : error ?? 'No review result was returned.' }))
      if (review) setResults((current) => ({ ...current, [questionId]: { submission, review } }))
    } catch {
      setReviewErrors((current) => ({ ...current, [questionId]: 'The review request failed. Try loading it again.' }))
    }
  }

  const submitAnswer = async (question: PracticeQuestion) => {
    if (!supabase || !userId || !batchId || !topicId || submitting.current || results[question.id] || restoring || restoreError) return
    let response: Record<string, string | string[] | number>
    if (question.question_type === 'mcq') {
      const optionKey = mcqAnswers[question.id]
      if (!optionKey) { setSubmissionErrors((current) => ({ ...current, [question.id]: 'Select one option before submitting.' })); return }
      response = { option_key: optionKey }
    } else if (question.question_type === 'multiple_select') {
      const optionKeys = multipleAnswers[question.id] ?? []
      if (optionKeys.length === 0) { setSubmissionErrors((current) => ({ ...current, [question.id]: 'Select at least one option before submitting.' })); return }
      response = { option_keys: optionKeys }
    } else if (question.question_type === 'numerical') {
      const value = textAnswers[question.id]?.trim()
      if (!value || !Number.isFinite(Number(value))) { setSubmissionErrors((current) => ({ ...current, [question.id]: 'Enter a finite numeric answer before submitting.' })); return }
      response = { value: Number(value) }
    } else {
      const value = textAnswers[question.id]?.trim()
      if (!value) { setSubmissionErrors((current) => ({ ...current, [question.id]: 'Enter a response before submitting.' })); return }
      response = { value }
    }
    submitting.current = true
    setSubmittingId(question.id)
    setSubmissionErrors((current) => ({ ...current, [question.id]: '' }))
    setReviewErrors((current) => ({ ...current, [question.id]: '' }))
    try {
      const { data, error: submitError } = await supabase.rpc('submit_practice_answer', { target_batch_id: batchId, target_topic_id: topicId, target_question_id: question.id, submitted_response: response })
      if (submitError) { setSubmissionErrors((current) => ({ ...current, [question.id]: submitError.message })); return }
      const submission = (data ?? [])[0] as PracticeSubmission | undefined
      if (!submission) { setSubmissionErrors((current) => ({ ...current, [question.id]: 'No submission result was returned.' })); return }
      setResults((current) => ({ ...current, [question.id]: { submission, review: null } }))
      await loadReview(question.id, submission)
    } catch (requestError) {
      setSubmissionErrors((current) => ({ ...current, [question.id]: requestError instanceof Error ? requestError.message : 'The submission request failed.' }))
    } finally { submitting.current = false; setSubmittingId(null) }
  }

  useExitGuard(!!submittingId || Object.keys({...mcqAnswers,...multipleAnswers,...textAnswers}).some(id=>!results[id]))
  return <PageShell eyebrow="TOPIC" title={topic?.title || 'Topic'} description={topic?.description || 'Read each lesson and mark it complete when you are done.'}>
    {error && <ErrorMessage message={error} />}
    <div className="mb-4 flex flex-wrap gap-2">
      {['all','lessons','practice'].map(v=><button key={v} aria-pressed={(tab??'all')===v} className="rounded-lg border bg-white px-4 py-2 text-sm font-semibold capitalize aria-pressed:bg-blue-100" onClick={()=>{const params=new URLSearchParams(view);params.set('tab',v);switchView(params,{state:history.state?.usr})}}>{v==='all'?'All content':v}</button>)}
    </div>
    <AccessNotice feature="technical" batch={batchId}/>{loading ? <div className="mt-6"><Loading /></div> : !topic ? <div className="mt-6"><EmptyState>This topic is unavailable or has not been published.</EmptyState></div> : <div className="mt-6 space-y-10">
      <section hidden={tab==='practice'}><h2 className="text-xl font-bold tracking-tight text-ink">Lessons</h2><div className="mt-4 space-y-4">{lessons.length === 0 ? <EmptyState>Lessons will appear when this topic content is published.</EmptyState> : lessons.map((lesson) => <article className="rounded-xl border bg-white p-5" key={lesson.id}><div className="flex items-start justify-between gap-4"><div><p className="font-semibold text-ink">{lesson.lesson_order}. {lesson.title}</p>{lesson.estimated_minutes && <p className="mt-1 text-xs text-muted">Estimated time: {lesson.estimated_minutes} minutes</p>}</div><Button variant={completed.has(lesson.id) ? 'secondary' : 'primary'} onClick={() => void toggleLesson(lesson.id)} disabled={saving === lesson.id}>{completed.has(lesson.id) ? <><CheckCircle2 size={16} /> Completed</> : <><Circle size={16} /> Mark complete</>}</Button></div>{lesson.content && <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted">{lesson.content}</p>}</article>)}</div></section>
      <section hidden={tab==='lessons'}><p className="text-sm font-semibold text-brand">PRACTICE</p><h2 className="mt-1 text-xl font-bold tracking-tight text-ink">Practice questions</h2>{questionsError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">Unable to load practice questions: {questionsError}</p>}{restoreError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">Unable to restore previous submissions: {restoreError}</p>}{questionsLoading ? <p className="mt-4 text-sm text-muted">Loading practice questions…</p> : questions.length === 0 ? <div className="mt-4"><EmptyState>No practice questions are available for this topic yet.</EmptyState></div> : <div className="mt-4 space-y-4">{questions.map((question, index) => {
        const result = results[question.id]; const disabled = restoring || Boolean(result) || submittingId === question.id || Boolean(restoreError); const outcome = result?.review ?? result?.submission; const manual = ['essay', 'email', 'reading_comprehension'].includes(question.question_type)
        return <article key={question.id} className="rounded-xl border bg-white p-5"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-brand">{labels[question.question_type]}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold capitalize text-muted">{question.difficulty}</span></div><h3 className="mt-4 font-semibold text-ink">Question {index + 1}</h3><p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink">{question.statement}</p>{question.instructions && <div className="mt-4 rounded-lg bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Instructions</p><Prompt text={question.instructions}/></div>}{question.fill_blank_template && <p className="mt-4 rounded-lg border border-dashed border-slate-200 p-4 whitespace-pre-line text-sm text-ink">{question.fill_blank_template}</p>}{question.question_type === 'mcq' && <div className="mt-4 space-y-2">{question.options.map((option) => <label key={option.key} className="flex gap-3 rounded-lg border p-3 text-sm"><input type="radio" name={question.id} checked={mcqAnswers[question.id] === option.key} disabled={disabled} onChange={() => setMcqAnswers((current) => ({ ...current, [question.id]: option.key }))} />{option.text}</label>)}</div>}{question.question_type === 'multiple_select' && <div className="mt-4 space-y-2">{question.options.map((option) => { const selected = (multipleAnswers[question.id] ?? []).includes(option.key); return <label key={option.key} className="flex gap-3 rounded-lg border p-3 text-sm"><input type="checkbox" checked={selected} disabled={disabled} onChange={() => setMultipleAnswers((current) => ({ ...current, [question.id]: selected ? (current[question.id] ?? []).filter((key) => key !== option.key) : [...(current[question.id] ?? []), option.key] }))} />{option.text}</label> })}</div>}{question.question_type === 'numerical' && <input className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-label="Numerical answer" type="number" step="any" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} />}{question.question_type === 'fill_in_blank' && <input className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-label="Your answer" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} />}{manual && <textarea className="mt-4 min-h-36 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" aria-label="Your answer" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} placeholder={question.question_type === 'email' ? 'Write your email response here.' : 'Write your response here.'} />}{question.question_type === 'coding' && <><CodingExamples examples={question.sample_test_cases} />{batchId && topicId && <CodingPractice batch={batchId} topic={topicId} question={question.id} />}</>}{answerableTypes.has(question.question_type) && <div className="mt-5"><Button onClick={() => void submitAnswer(question)} disabled={disabled}>{restoring ? 'Restoring answers…' : submittingId === question.id ? 'Submitting…' : result ? 'Answer submitted' : 'Submit answer'}</Button>{submissionErrors[question.id] && <p role="alert" className="mt-3 text-sm text-red-700">{submissionErrors[question.id]}</p>}{result && <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm"><p className="font-semibold">{outcome?.status === 'pending_review' ? 'Submitted for review' : outcome?.is_correct ? 'Correct answer' : 'Incorrect answer'}</p>{!manual || outcome?.status === 'reviewed' ? <p className="mt-1">Score: {outcome?.score ?? 'Not available'} / 100</p> : null}{result.review?.review_feedback && <p className="mt-3 whitespace-pre-line">Reviewer feedback: {result.review.review_feedback}</p>}{result.review?.explanation && <div className="mt-3 border-t pt-3"><p className="font-semibold">Explanation</p><p className="mt-1 whitespace-pre-line">{result.review.explanation}</p></div>}</div>}{result && reviewErrors[question.id] && <div className="mt-3"><p role="alert" className="text-sm text-red-700">Answer submitted, but review details could not be loaded: {reviewErrors[question.id]}</p><Button variant="secondary" onClick={() => void loadReview(question.id, result.submission)}>Retry review</Button></div>}</div>}</article>
      })}</div>}</section>
    </div>}
  </PageShell>
}
