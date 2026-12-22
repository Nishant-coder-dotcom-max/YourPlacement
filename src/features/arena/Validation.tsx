import { active, eligible, ready, type Check } from './referenceChecks'
import type { Private, Problem } from './api'

type Item = Problem<Private>
const names: Record<string, string> = {
  c: 'C',
  cpp: 'C++',
  java: 'Java',
  python: 'Python',
  javascript: 'JavaScript',
}
const labels: Record<string, string> = {
  waiting: 'Queued',
  queued: 'Queued',
  running: 'Running',
  compiling: 'Compiling',
  accepted: 'Passed',
  unvalidated: 'Not validated',
  unavailable: 'Unavailable',
  source_too_large: 'Source exceeds 32 KiB',
}
export function Validation({
  problem,
  checks,
  disabled,
  validate,
}: {
  problem: Item
  checks: Check[]
  disabled: boolean
  validate: (p: Item) => void
}) {
  const failures = checks.filter((v) => !labels[v.status])
  return (
    <div className="border-t pt-2">
      <div className="bar">
        <button disabled={disabled || !checks.some(eligible)} onClick={() => validate(problem)}>
          Validate References
        </button>
        {checks.map((v) => (
          <span
            key={v.lang}
            className={
              'rounded-md px-2 py-1 text-xs font-semibold ' +
              (v.status === 'accepted'
                ? 'bg-emerald-50 text-emerald-800'
                : active(v)
                  ? 'bg-blue-50 text-blue-800'
                  : !labels[v.status] || v.status === 'source_too_large'
                    ? 'bg-red-50 text-red-800'
                    : 'bg-slate-100 text-slate-700')
            }
          >
            {names[v.lang] ?? v.lang} · {labels[v.status] ?? 'Failed'}
          </span>
        ))}
        {!Object.values(problem.doc.references).some((v) => v.trim()) && (
          <span>Add a reference solution and save the draft first.</span>
        )}
        {ready(checks) && problem.state === 'draft' && <strong>Ready to publish</strong>}
      </div>
      {failures.map((v) => (
        <div className="mb-2 rounded-lg bg-red-50 p-3 text-red-900" key={v.lang}>
          <strong>
            {names[v.lang] ?? v.lang} · {v.status.replaceAll('_', ' ')}
          </strong>
          {v.hidden_total != null && v.status !== 'compilation_error' && (
            <span>
              {' '}
              · Hidden tests passed {v.hidden_passed}/{v.hidden_total}
            </span>
          )}
          {v.compiler && <pre className="max-h-40 overflow-auto">{v.compiler}</pre>}
          <p>
            {['judge_unavailable', 'system_error'].includes(v.status)
              ? 'Check the worker heartbeat and retry.'
              : 'Check the reference, limits and expected outputs. Save changes before retrying.'}
          </p>
        </div>
      ))}
    </div>
  )
}
