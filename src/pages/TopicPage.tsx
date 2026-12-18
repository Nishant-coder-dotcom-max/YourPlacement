import { useEffect, useState } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { Button } from '../components/ui/Button'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import type { Lesson, PracticeAttempt, PracticeQuestion, PracticeReview, PracticeSubmission, Topic } from '../types/learning'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

const labels: Record<PracticeQuestion['question_type'], string> = { mcq: 'Multiple choice', multiple_select: 'Multiple select', numerical: 'Numerical', fill_in_blank: 'Fill in the blank', essay: 'Essay', email: 'Email writing', reading_comprehension: 'Reading comprehension', coding: 'Coding' }
const answerableTypes = new Set<PracticeQuestion['question_type']>(['mcq', 'multiple_select', 'numerical', 'fill_in_blank', 'essay', 'email', 'reading_comprehension'])
type Result = { submission: PracticeSubmission; review: PracticeReview | null }

export function TopicPage() {
  const { batchId, topicId } = useParams()
  const { session } = useAuth()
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
  const [submissionErrors, setSubmissionErrors] = useState<Record<string, string>>({})
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Record<string, Result>>({})
  const [restoring, setRestoring] = useState(false)
  const [restoreError, setRestoreError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase || !session || !topicId) return
    const client = supabase
    Promise.all([
      client.from('topics').select('id, slug, title, description, category').eq('id', topicId).eq('is_published', true).maybeSingle(),
      client.from('lessons').select('id, slug, title, content, lesson_order, estimated_minutes').eq('topic_id', topicId).eq('is_published', true).order('lesson_order'),
      client.from('lesson_progress').select('lesson_id').eq('student_id', session.user.id),
    ]).then(([topicResult, lessonResult, progressResult]) => {
      setTopic(topicResult.data as Topic | null)
      setLessons((lessonResult.data ?? []) as Lesson[])
      setCompleted(new Set((progressResult.data ?? []).map((item) => item.lesson_id)))
      setError(topicResult.error?.message ?? lessonResult.error?.message ?? progressResult.error?.message ?? null)
      setLoading(false)
    })
  }, [session, topicId])

  useEffect(() => {
    if (!supabase || !session || !batchId || !topicId) return
    let active = true
    setQuestionsLoading(true)
    setQuestionsError(null)
    supabase.rpc('get_practice_questions', { target_batch_id: batchId, target_topic_id: topicId }).then(({ data, error: rpcError }) => {
      if (!active) return
      if (rpcError) { setQuestionsError(rpcError.message); setQuestions([]) } else setQuestions((data ?? []) as PracticeQuestion[])
      setQuestionsLoading(false)
    })
    return () => { active = false }
  }, [batchId, session, topicId])

  useEffect(() => {
    if (!supabase || !session || !batchId || !topicId || questionsLoading) return
    const client = supabase
    const mcqIds = questions.filter((question) => question.question_type === 'mcq').map((question) => question.id)
    const nonCodingIds = questions.filter((question) => answerableTypes.has(question.question_type) && question.question_type !== 'mcq').map((question) => question.id)
    if (mcqIds.length + nonCodingIds.length === 0) { setRestoring(false); return }
    let active = true
    setRestoring(true)
    setRestoreError(null)
    const restore = async () => {
      try {
        const [mcqResponse, nonCodingResponse] = await Promise.all([
          mcqIds.length ? client.rpc('get_practice_attempts', { target_batch_id: batchId, target_topic_id: topicId, target_question_ids: mcqIds }) : Promise.resolve({ data: [], error: null }),
          nonCodingIds.length ? client.rpc('get_non_coding_practice_attempts', { target_batch_id: batchId, target_topic_id: topicId, target_question_ids: nonCodingIds }) : Promise.resolve({ data: [], error: null }),
        ])
        if (!active) return
        if (mcqResponse.error || nonCodingResponse.error) { setRestoreError(mcqResponse.error?.message ?? nonCodingResponse.error?.message ?? 'Unable to restore previous answers.'); setRestoring(false); return }
        const attempts = [...((mcqResponse.data ?? []) as PracticeAttempt[]), ...((nonCodingResponse.data ?? []) as PracticeAttempt[])]
        const restored = await Promise.all(attempts.map(async (attempt) => {
          const { data, error: reviewError } = await client.rpc('get_practice_review', { target_attempt_id: attempt.attempt_id })
          return { attempt, review: reviewError ? null : ((data ?? [])[0] as PracticeReview | undefined), reviewError }
        }))
        if (!active) return
        const nextResults: Record<string, Result> = {}
        const nextReviewErrors: Record<string, string> = {}
        restored.forEach(({ attempt, review, reviewError }) => { nextResults[attempt.question_id] = { submission: attempt, review: review ?? null }; if (reviewError) nextReviewErrors[attempt.question_id] = reviewError.message })
        setResults(nextResults)
        setReviewErrors(nextReviewErrors)
        setRestoring(false)
      } catch (requestError) {
        if (!active) return
        setRestoreError(requestError instanceof Error ? requestError.message : 'Unable to restore previous answers.')
        setRestoring(false)
      }
    }
    void restore()
    return () => { active = false }
  }, [batchId, questions, questionsLoading, session, topicId])

  const toggleLesson = async (lessonId: string) => {
    if (!supabase || !session) return
    setSaving(lessonId)
    setError(null)
    const isDone = completed.has(lessonId)
    const result = isDone ? await supabase.from('lesson_progress').delete().eq('student_id', session.user.id).eq('lesson_id', lessonId) : await supabase.from('lesson_progress').insert({ student_id: session.user.id, lesson_id: lessonId })
    setSaving(null)
    if (result.error) { setError(result.error.message); return }
    setCompleted((current) => { const next = new Set(current); if (isDone) next.delete(lessonId); else next.add(lessonId); return next })
  }

  const loadReview = async (questionId: string, submission: PracticeSubmission) => {
    if (!supabase) return
    const { data, error: reviewError } = await supabase.rpc('get_practice_review', { target_attempt_id: submission.attempt_id })
    if (reviewError) { setReviewErrors((current) => ({ ...current, [questionId]: reviewError.message })); return }
    const review = (data ?? [])[0] as PracticeReview | undefined
    if (!review) { setReviewErrors((current) => ({ ...current, [questionId]: 'Answer submitted, but no review result was returned.' })); return }
    setResults((current) => ({ ...current, [questionId]: { submission, review } }))
  }

  const submitAnswer = async (question: PracticeQuestion) => {
    if (!supabase || !session || !batchId || !topicId || submittingId || results[question.id] || restoring || restoreError) return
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
    } finally { setSubmittingId(null) }
  }

  return <PageShell eyebrow="TOPIC" title={topic?.title || 'Topic'} description={topic?.description || 'Read each lesson and mark it complete when you are done.'}>
    {error && <ErrorMessage message={error} />}<Link to={`/batches/${batchId}`} className="text-sm font-semibold text-brand">← Back to batch</Link>
    {loading ? <div className="mt-6"><Loading /></div> : !topic ? <div className="mt-6"><EmptyState>This topic is unavailable or has not been published.</EmptyState></div> : <div className="mt-6 space-y-10">
      <section><h2 className="text-xl font-bold tracking-tight text-ink">Lessons</h2><div className="mt-4 space-y-4">{lessons.length === 0 ? <EmptyState>Lessons will appear when this topic content is published.</EmptyState> : lessons.map((lesson) => <article className="rounded-xl border bg-white p-5" key={lesson.id}><div className="flex items-start justify-between gap-4"><div><p className="font-semibold text-ink">{lesson.lesson_order}. {lesson.title}</p>{lesson.estimated_minutes && <p className="mt-1 text-xs text-muted">Estimated time: {lesson.estimated_minutes} minutes</p>}</div><Button variant={completed.has(lesson.id) ? 'secondary' : 'primary'} onClick={() => void toggleLesson(lesson.id)} disabled={saving === lesson.id}>{completed.has(lesson.id) ? <><CheckCircle2 size={16} /> Completed</> : <><Circle size={16} /> Mark complete</>}</Button></div>{lesson.content && <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted">{lesson.content}</p>}</article>)}</div></section>
      <section><p className="text-sm font-semibold text-brand">PRACTICE</p><h2 className="mt-1 text-xl font-bold tracking-tight text-ink">Practice questions</h2>{questionsError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">Unable to load practice questions: {questionsError}</p>}{restoreError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">Unable to restore previous submissions: {restoreError}</p>}{questionsLoading ? <p className="mt-4 text-sm text-muted">Loading practice questions…</p> : questions.length === 0 ? <div className="mt-4"><EmptyState>No practice questions are available for this topic yet.</EmptyState></div> : <div className="mt-4 space-y-4">{questions.map((question, index) => {
        const result = results[question.id]; const disabled = restoring || Boolean(result) || submittingId === question.id || Boolean(restoreError); const manual = ['essay', 'email', 'reading_comprehension'].includes(question.question_type)
        return <article key={question.id} className="rounded-xl border bg-white p-5"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-brand">{labels[question.question_type]}</span><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold capitalize text-muted">{question.difficulty}</span></div><h3 className="mt-4 font-semibold text-ink">Question {index + 1}</h3><p className="mt-2 whitespace-pre-line text-sm leading-6 text-ink">{question.statement}</p>{question.instructions && <div className="mt-4 rounded-lg bg-slate-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted">Instructions</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted">{question.instructions}</p></div>}{question.fill_blank_template && <p className="mt-4 rounded-lg border border-dashed border-slate-200 p-4 whitespace-pre-line text-sm text-ink">{question.fill_blank_template}</p>}{question.question_type === 'mcq' && <div className="mt-4 space-y-2">{question.options.map((option) => <label key={option.key} className="flex gap-3 rounded-lg border p-3 text-sm"><input type="radio" name={question.id} checked={mcqAnswers[question.id] === option.key} disabled={disabled} onChange={() => setMcqAnswers((current) => ({ ...current, [question.id]: option.key }))} />{option.text}</label>)}</div>}{question.question_type === 'multiple_select' && <div className="mt-4 space-y-2">{question.options.map((option) => { const selected = (multipleAnswers[question.id] ?? []).includes(option.key); return <label key={option.key} className="flex gap-3 rounded-lg border p-3 text-sm"><input type="checkbox" checked={selected} disabled={disabled} onChange={() => setMultipleAnswers((current) => ({ ...current, [question.id]: selected ? (current[question.id] ?? []).filter((key) => key !== option.key) : [...(current[question.id] ?? []), option.key] }))} />{option.text}</label> })}</div>}{question.question_type === 'numerical' && <input className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="number" step="any" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} />}{question.question_type === 'fill_in_blank' && <input className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} />}{manual && <textarea className="mt-4 min-h-36 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" value={textAnswers[question.id] ?? ''} disabled={disabled} onChange={(event) => setTextAnswers((current) => ({ ...current, [question.id]: event.target.value }))} placeholder={question.question_type === 'email' ? 'Write your email response here.' : 'Write your response here.'} />}{question.question_type === 'coding' && <p className="mt-4 text-sm text-muted">Coding execution is not available yet.</p>}{answerableTypes.has(question.question_type) && <div className="mt-5"><Button onClick={() => void submitAnswer(question)} disabled={disabled}>{restoring ? 'Restoring answers…' : submittingId === question.id ? 'Submitting…' : result ? 'Answer submitted' : 'Submit answer'}</Button>{submissionErrors[question.id] && <p role="alert" className="mt-3 text-sm text-red-700">{submissionErrors[question.id]}</p>}{result && <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm"><p className="font-semibold">{result.submission.status === 'pending_review' ? 'Submitted for review' : result.submission.is_correct ? 'Correct answer' : 'Incorrect answer'}</p>{!manual || result.submission.status === 'reviewed' ? <p className="mt-1">Score: {result.submission.score ?? 'Not available'} / 100</p> : null}{result.review?.review_feedback && <p className="mt-3 whitespace-pre-line">Reviewer feedback: {result.review.review_feedback}</p>}{result.review?.explanation && <div className="mt-3 border-t pt-3"><p className="font-semibold">Explanation</p><p className="mt-1 whitespace-pre-line">{result.review.explanation}</p></div>}</div>}{reviewErrors[question.id] && <p role="alert" className="mt-3 text-sm text-red-700">Answer submitted, but review details could not be loaded: {reviewErrors[question.id]}</p>}</div>}</article>
      })}</div>}</section>
    </div>}
  </PageShell>
}
