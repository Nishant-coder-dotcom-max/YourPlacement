import {useAuth} from '../auth/useAuth'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'

const labels = {
  queued: 'Queued',
  running: 'Running test cases',
  accepted: 'Accepted',
  wrong_answer: 'Wrong answer',
  runtime_error: 'Runtime error or resource limit exceeded',
  time_limit_exceeded: 'Time limit exceeded',
  judge_unavailable: 'The runner could not finish this submission',
}

type Submission = { id: string | null; status: keyof typeof labels | null; available: boolean }
const pending = (status: Submission['status']) => status === 'queued' || status === 'running'

export function CodingPractice({ batch, topic, question }: { batch: string; topic: string; question: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button variant="secondary" className="mt-4" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Close JavaScript editor' : 'Open JavaScript editor'}
    </Button>
    {open && <CodingEditor batch={batch} topic={topic} question={question} />}
  </>
}

function CodingEditor({ batch, topic, question }: { batch: string; topic: string; question: string }) {
  const draftKey=['yp.legacy',useAuth().session?.user.id,batch,topic,question].join('.')
  const [source,setSource]=useState(()=>sessionStorage.getItem(draftKey)??'')
  const [submission, setSubmission] = useState<Submission>()
  const [sending, setSending] = useState(false)
  const [sequence, setSequence] = useState(0)
  const [readError, setReadError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const request = useRef<{ id: string; source: string } | null>(null)
  const occupied = pending(submission?.status ?? null)

  useEffect(() => {
    if (!supabase) return
    const client = supabase
    const abort = new AbortController()
    let timer: number | undefined
    const refresh = async () => {
      const { data, error } = await client.rpc('my_coding_submission', { question }).abortSignal(abort.signal).maybeSingle()
      if (abort.signal.aborted) return
      if (error || !data) {
        setReadError('Could not check the coding runner. Try again.')
        return
      }
      const state = data as Submission
      setReadError('')
      setSubmission(state)
      if (pending(state.status)) timer = window.setTimeout(() => void refresh(), 1800)
    }
    void refresh()
    return () => {
      abort.abort()
      window.clearTimeout(timer)
    }
  }, [question, sequence])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending || occupied || !source.trim() || !supabase || !submission?.available) return
    if (new TextEncoder().encode(source).byteLength > 16384) {
      setSubmitError('Keep your JavaScript solution under 16 KiB.')
      return
    }
    if (request.current?.source !== source) request.current = { id: crypto.randomUUID(), source }
    setSending(true)
    setSubmitError('')
    try {
      const { data, error } = await supabase.rpc('queue_coding_submission', { batch, topic, question, request: request.current.id, program: source })
      if (error) {
        setSubmitError(error.message)
        return
      }
      if(sessionStorage.getItem(draftKey)===source)sessionStorage.removeItem(draftKey)
      request.current = null
      setSubmission({ id: String(data), status: 'queued', available: true })
      setSequence((value) => value + 1)
    } catch {
      setSubmitError('Could not submit your solution. Try again.')
    } finally {
      setSending(false)
    }
  }

  return <form className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3" onSubmit={(event) => void submit(event)}>
    <label className="grid gap-1 text-sm font-semibold">
      JavaScript solution
      <textarea className="w-full rounded-md border bg-white p-2 font-mono text-sm" rows={8} spellCheck={false}
        autoCapitalize="off" maxLength={16384} required value={source} onChange={(event) => {setSource(event.target.value);sessionStorage.setItem(draftKey,event.target.value)}} />
    </label>
    <p className="text-sm text-muted">Read test input from standard input and print the expected output to standard output.</p>
    {!submission && !readError && <p role="status" className="text-sm">Checking runner availability…</p>}
    {submission?.status && <p role="status" className="text-sm font-semibold">{labels[submission.status]}</p>}
    {submission && !submission.available && !occupied && <p role="status" className="text-sm">The coding runner is offline.</p>}
    {readError && <p role="alert" className="text-sm text-red-700">{readError}</p>}
    {submitError && <p role="alert" className="text-sm text-red-700">{submitError}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={!submission?.available || Boolean(readError) || occupied || sending || !source.trim()}>
        {sending ? 'Submitting…' : 'Submit solution'}
      </Button>
      {(readError || (submission && !submission.available && !occupied)) && <Button variant="secondary" type="button"
        onClick={() => { setReadError(''); setSequence((value) => value + 1) }}>Check runner again</Button>}
    </div>
  </form>
}
