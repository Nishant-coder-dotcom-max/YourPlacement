import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { pending, type Job, type Sample } from './api'

export function Block({ label, value }: { label: string; value: string }) {
  const [copy, set] = useState('Copy')
  return (
    <div className="io">
      <div>
        {label}
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              set('Copied')
            } catch {
              set('Select text to copy')
            }
            setTimeout(() => set('Copy'), 1800)
          }}
        >
          {copy}
        </button>
      </div>
      <pre>{value || '(empty)'}</pre>
    </div>
  )
}
const language: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  python: 'Python',
  java: 'Java',
  javascript: 'JavaScript',
}
const good = ['accepted', 'passed', 'completed', 'ok']
function verdict(s: string) {
  return (
    (
      {
        passed: 'Samples passed',
        completed: 'Custom run completed',
        ok: 'Passed',
        judge_unavailable: 'Judge unavailable',
      } as Record<string, string>
    )[s] ??
    s
      .split('_')
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ')
  )
}
function tone(s: string) {
  return good.includes(s)
    ? 'success'
    : s.endsWith('_exceeded')
      ? 'warning'
      : ['system_error', 'judge_unavailable', 'running', 'queued', 'compiling'].includes(s)
        ? 'neutral'
        : 'failure'
}
function Elapsed({ job }: { job: Job }) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - Date.parse(job.created)) / 1000))
  const phases: Record<string, string> = {
    preparing: 'Preparing sandbox and compiler',
    public: job.mode === 'custom' ? 'Running your input' : 'Running public samples',
    hidden: 'Running hidden tests',
    evaluating: 'Evaluating',
    saving: 'Saving result',
  }
  const fallback =
    job.status === 'queued'
      ? 'Waiting for a worker'
      : job.status === 'compiling'
        ? 'Preparing sandbox and compiler'
        : 'Running tests'
  return (
    <p role="status">
      {phases[job.phase ?? ''] ?? fallback}
      {job.ahead != null ? ' · ' + job.ahead + ' earlier jobs' : ''}
      {Number.isFinite(seconds) ? ' · ' + seconds + 's elapsed' : ''}
    </p>
  )
}
export function Summary({ j, next, list }: { j: Job; next?: string; list?: string }) {
  const r = j.result,
    submit = j.mode === 'submit',
    accepted = submit && j.status === 'accepted',
    unavailable = ['system_error', 'judge_unavailable'].includes(j.status)
  const total = r.publicTotal + r.hiddenTotal,
    passed = r.publicPassed + (r.hiddenPassed ?? 0)
  return (
    <div className={'result ' + tone(j.status)}>
      <strong>
        {accepted ? '✓ ' : ''}
        {verdict(j.status)}
      </strong>{' '}
      · {language[j.lang] ?? j.lang} ·{' '}
      {j.mode === 'submit' ? 'Submission' : j.mode === 'custom' ? 'Custom input' : 'Samples'}
      {pending(j) ? (
        <Elapsed job={j} />
      ) : unavailable ? (
        <p>Results unavailable. Check worker availability and retry.</p>
      ) : j.mode === 'custom' ? (
        j.status === 'runtime_error' ? (
          <p>Check the input format. If you entered an array length, include all required elements.</p>
        ) : null
      ) : (
        <>
          <p>
            {submit ? (
              <b>
                {j.marks} / {j.maximum} marks ·{' '}
              </b>
            ) : (
              'Samples only · No credit · '
            )}
            Public {r.publicPassed}/{r.publicTotal}
            {submit && (
              <>
                {' '}
                · Hidden {r.hiddenPassed ?? '—'}/{r.hiddenTotal}
              </>
            )}
          </p>
          {r.hiddenDone != null && r.hiddenPassed != null && (
            <>
              <progress aria-label="Tests passed" value={passed} max={total} />
              <div>
                {passed}/{total} passed · {r.publicDone + r.hiddenDone} executed ·{' '}
                {total - r.publicDone - r.hiddenDone} unexecuted
              </div>
            </>
          )}
        </>
      )}
      {accepted && list && (
        <div className="actions">
          {next && (
            <Link className="btn primary" to={next}>
              Next Problem →
            </Link>
          )}
          <Link to={list}>Back to Problem List</Link>
        </div>
      )}
    </div>
  )
}
export function Cases({ samples, j }: { samples: Sample[]; j?: Job }) {
  const rows = j?.result.rows,
    custom = j?.mode === 'custom'
  const [index, select] = useState(Math.max(0, rows?.findIndex((r) => r.verdict !== 'ok') ?? 0))
  const s = samples[index],
    r = rows?.[index]
  return (
    <>
      {!custom && (
        <div className="actions">
          {samples.map((_, i) => {
            const v = rows?.[i]?.verdict
            return (
              <button
                key={i}
                className={v ? tone(v) : ''}
                aria-pressed={index === i}
                onClick={() => select(i)}
              >
                {!v ? '' : v === 'ok' ? '✓ ' : '✕ '}Case {i + 1}
              </button>
            )
          })}
        </div>
      )}
      {r && (
        <p>
          {verdict(r.verdict)} {r.wallMs != null && ' · ' + r.wallMs + ' ms including compilation'}
        </p>
      )}
      {j && !pending(j) && !r && (
        <p>{j.status === 'compilation_error' ? 'Not executed' : 'No output recorded'}</p>
      )}
      {s && (
        <>
          <Block label="Input" value={s.input} />
          {!custom && <Block label="Expected output" value={s.expected} />}
        </>
      )}
      {r && (
        <>
          <Block label="Actual output" value={r.stdout} />
          {r.stderr && <Block label="Diagnostics" value={r.stderr} />}
        </>
      )}
    </>
  )
}
export function History({
  jobs,
  view,
  disabled,
}: {
  disabled: boolean
  jobs: Job[]
  view: (id: string) => void
}) {
  return (
    <div className="history">
      {!jobs.length && 'No executions yet.'}
      {jobs.map((j) => (
        <article key={j.id}>
          <small>{new Date(j.created).toLocaleString()}</small>
          <Summary j={j} />
          <button disabled={disabled} onClick={() => view(j.id)}>
            View details &amp; source
          </button>
        </article>
      ))}
    </div>
  )
}
