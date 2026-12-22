import { lazy, useEffect, useRef, useState } from 'react'
import { api, pending, type Library, type Job } from '../arena/api'
import { Cases, Summary } from '../arena/Results'
import { useAuth } from '../auth/useAuth'
import { simulation } from './api'
const Editor = lazy(() => import('../arena/Editor'))
type Binding = { id: string; pos: number; index: number; refId: string; job?: string }

export function Challenge({
  mock,
  discuss,
  disabled = false,
}: {
  mock?: Binding
  discuss?: (text: string) => void
  disabled?: boolean
}) {
  const { session } = useAuth()
  const [lib, set] = useState<Library>()
  const [message, note] = useState('')
  const [choice, pick] = useState('')
  const [drafts, edit] = useState<Record<string, string>>({})
  const [sending, lock] = useState(false)
  const [jobId, track] = useState(mock?.job)
  const [job, result] = useState<Job>()
  const [final, submitted] = useState(!!mock?.job)
  const [reload, refresh] = useState(0)
  const retry = useRef<{signature: string; request: string} | null>(null)
  useEffect(() => {
    let live = true
    api<Library>('library')
      .then((v) => {
        if (live) {
          set(v)
          note('')
        }
      })
      .catch(() => {
        if (live) note('Cannot reach the Arena.')
      })
    return () => {
      live = false
    }
  }, [reload])
  useEffect(() => {
    if (!jobId) return
    let live = true,
      t: number
    async function poll() {
      try {
        const [value] = await api<Job[]>('job', { id: jobId })
        if (!live) return
        if (!value) {
          note('Execution unavailable. Check your submission history before retrying.')
          track(undefined)
          return
        }
        result(value)
        note('')
        if (pending(value)) t = window.setTimeout(poll, document.hidden ? 4500 : 1000)
      } catch {
        if (live) {
          note('Reconnecting to the judge…')
          t = window.setTimeout(poll, 3500)
        }
      }
    }
    void poll()
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [jobId])
  const problem = lib?.problems.find((x) => (mock ? x.id === mock.refId : x.doc.title === 'Reserve battery'))
  const languages = lib?.languages ?? {}
  const lang = choice || Object.keys(languages)[0] || 'text'
  const key = ['yp.code', session?.user.id, mock?.id, mock?.pos, mock?.index, lang].join('.')
  const code =
    drafts[lang] ??
    (mock ? sessionStorage.getItem(key) : null) ??
    problem?.doc.starters[lang] ??
    languages[lang]?.starter ??
    ''
  const waiting = sending || !!(jobId && (!job || pending(job)))
  const online = !!problem && lib?.online && lang !== 'text'
  async function execute(op: 'run' | 'submit') {
    if (!problem || waiting || disabled) return
    lock(true)
    note('')
    try {
      const signature = JSON.stringify([op, problem.id, problem.revision, lang, code])
      if (retry.current?.signature !== signature) retry.current = { signature, request: crypto.randomUUID() }
      const data = { source: code, lang, request: retry.current.request }
      const id = mock
        ? await simulation<string>(op, { ...data, id: mock.id, pos: mock.pos, index: mock.index })
        : await api<string>('run', { ...data, id: problem.id, revision: problem.revision })
      if (typeof id !== 'string') throw Error('The submission window has closed.')
      retry.current = null
      result(undefined)
      track(id)
      if (op === 'submit') submitted(true)
    } catch (e) {
      note(String(e))
    } finally {
      lock(false)
    }
  }
  return (
    <div className="arena space-y-3">
      {problem ? (
        <>
          <h3 className="text-xl font-bold">{problem.doc.title}</h3>
          <p>{problem.doc.statement}</p>
          <p>
            <b>Constraints</b> · {problem.doc.constraints}
          </p>
          <p>
            <b>Input</b> · {problem.doc.input} <b>Output</b> · {problem.doc.output}
          </p>
          <details className="rounded-xl border p-3" open>
            <summary className="cursor-pointer font-semibold">Public examples</summary>
            <Cases samples={problem.doc.samples} />
          </details>
        </>
      ) : !mock ? (
        <p>
          Find the minimum nonnegative starting charge so a sequence of changes never leaves a negative
          balance. Input is n (1–100) and n integers from −100 to 100. For 3 followed by −4 2 −1, print 4.
        </p>
      ) : (
        <p>{lib ? 'This problem is no longer available. Contact the administrator.' : 'Loading the assigned problem from Arena…'}</p>
      )}
      {!online && (
        <p role="status">
          {mock
            ? 'Execution unavailable. Check worker status before the deadline.'
            : 'Manual code discussion · No execution verdict. SQL or pseudocode is welcome.'}{' '}
          <button onClick={() => refresh(reload + 1)}>Check again</button>
        </p>
      )}
      {Object.keys(languages).length > 0 && (
        <label>
          Language{' '}
          <select value={lang} disabled={waiting || final} onChange={(e) => pick(e.target.value)}>
            {Object.entries(languages).map(([k, l]) => (
              <option key={k} value={k}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="max-h-96 overflow-auto rounded-xl bg-slate-900 [&_.cm-editor]:min-h-52">
        <Editor
          key={lang + String(!!problem)}
          lang={lang}
          dark
          code={code}
          change={(v) => {
            edit({ ...drafts, [lang]: v })
            if (mock) sessionStorage.setItem(key, v)
          }}
        />
      </div>
      <div className="bar">
        <button
          disabled={!online || disabled || waiting || final || !code.trim()}
          onClick={() => void execute('run')}
        >
          Run Code
        </button>
        {mock ? (
          <button
            className="primary"
            disabled={!online || disabled || waiting || final || !code.trim()}
            onClick={() => {
              if (confirm('Submit this solution for final grading? One submission per problem.'))
                void execute('submit')
            }}
          >
            {final ? 'Submitted' : 'Submit Code'}
          </button>
        ) : (
          <button
            className="primary"
            disabled={disabled || waiting || !code.trim() || code.length > 1800}
            onClick={() =>
              discuss?.(
                'Code discussion (' +
                  lang +
                  '). Review statically. Ask for complexity, edge cases and an explanation.\n' +
                  code,
              )
            }
          >
            Submit Answer
          </button>
        )}
      </div>
      {!mock && (
        <p>
          Submitting sends up to 1,800 characters to the interviewer. Use fictional examples only. Only Run
          Code checks public samples.
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      {waiting && !job && <p role="status">Requesting execution…</p>}
      {job && (
        <>
          <Summary j={job} />
          {!pending(job) && <Cases key={job.id} j={job} samples={job.samples ?? []} />}
        </>
      )}
    </div>
  )
}
