import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { supabase } from '../../lib/supabase'
import { explain } from './errors'
import { Pagination } from './Records'

type Submission = {
  id: string
  student_id: string
  question_id: string
  response: { text?: string; answer?: string }
  submitted_at: string
  questions: { statement: string } | null
}

export function ReviewQueue() {
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState('')
  const [feedback, setFeedback] = useState('')
  const [result, setResult] = useState<{ key: string; rows: Submission[]; count: number; error?: string }>()
  const key = page + ':' + revision
  const busy = result?.key !== key

  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    void supabase.from('practice_attempts').select('id,student_id,question_id,response,submitted_at,questions(statement)', { count: 'exact' })
      .eq('status', 'pending_review').order('submitted_at').order('id').range(page * 20, page * 20 + 19)
      .abortSignal(abort.signal).then(({ data, count, error }) => {
        if (!abort.signal.aborted) setResult({ key, rows: (data ?? []) as unknown as Submission[], count: count ?? 0, error: error?.message })
      })
    return () => abort.abort()
  }, [key, page])

  async function review(event: FormEvent<HTMLFormElement>, item: Submission) {
    event.preventDefault()
    if (!supabase || saving) return
    const form = new FormData(event.currentTarget)
    setSaving(item.id)
    setFeedback('')
    try {
      const { error } = await supabase.rpc('review_practice_attempt', {
        target_attempt_id: item.id, reviewed_correct: form.get('correct') === 'true',
        reviewed_score: Number(form.get('score')), reviewer_feedback: String(form.get('feedback') ?? '').trim(),
      })
      if (error) throw error
      setFeedback('Review saved.')
      if (result?.rows.length === 1 && page > 0) setPage(page - 1)
      setRevision(revision + 1)
    } catch (error) {
      setFeedback(explain(error))
    } finally {
      setSaving('')
    }
  }

  return <section className="mt-10">
    <h2 className="mb-4 text-xl font-semibold">Descriptive practice reviews</h2>
    {feedback && <p role="status" className="mb-4">{feedback}</p>}
    {busy ? <p role="status">Loading review queue…</p> : result.error ? <p role="alert">{result.error}</p>
      : result.rows.length === 0 ? <p>No submissions are awaiting review.</p>
      : <div className="grid gap-4">{result.rows.map((item) => <form key={item.id}
        className="grid gap-3 rounded-xl border bg-white p-4" onSubmit={(event) => void review(event, item)}>
        <h3 className="font-semibold">{item.questions?.statement ?? 'Question ' + item.question_id}</h3>
        <p className="break-all text-xs text-muted">Student {item.student_id} · {new Date(item.submitted_at).toLocaleString()}</p>
        <p className="whitespace-pre-wrap break-words rounded-md bg-slate-50 p-3 text-sm">{item.response?.text ?? item.response?.answer ?? JSON.stringify(item.response)}</p>
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Score out of 100" type="number" name="score" min="0" max="100" step="0.01" required />
          <label className="text-sm font-semibold">Outcome
            <select className="mt-2 block rounded-lg border px-3 py-2" name="correct" required defaultValue="">
              <option value="">Select outcome</option><option value="true">Correct</option><option value="false">Incorrect</option>
            </select>
          </label>
        </div>
        <label className="text-sm font-semibold">Feedback<textarea name="feedback" className="mt-2 block w-full rounded-lg border p-2" rows={3} /></label>
        <Button type="submit" disabled={Boolean(saving)}>Save review</Button>
      </form>)}</div>}
    <Pagination page={page} count={result?.count ?? 0} busy={busy} onPage={setPage} />
  </section>
}
