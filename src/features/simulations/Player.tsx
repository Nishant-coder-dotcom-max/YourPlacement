import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageShell } from '../../pages/BatchesPage'
import { useExitGuard } from '../../components/layout/useExitGuard'
import { Button } from '../../components/ui/Button'
import { Listen, Recorder } from '../studio/Audio'
import { feedback } from '../studio/feedback'
import { useAuth } from '../auth/useAuth'
import { Challenge } from './Challenge'
import {
  action,
  card,
  clock,
  totals,
  pending,
  simulation,
  type Plan,
  type Score,
  type Sitting,
  type Item,
} from './api'

export function Catalogue({ company, role, catalogue }: { company?: string | null; role?: string; catalogue?: Plan[] }) {
  const [rows, set] = useState<Plan[]>([])
  const [error, fail] = useState('')
  useEffect(() => {
    if (catalogue) return
    let live = true
    simulation<Plan[]>('list', { company })
      .then((data) => {
        if (live && Array.isArray(data)) set(data)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [company, catalogue])
  const shown = (catalogue ?? rows).filter((r) => (!company || r.company === company) && (!role || r.role === role))
  if (!shown.length && !error) return null
  return (
    <section className="mb-8 mt-5">
      <h2 className="text-xl font-bold">Company simulations</h2>
      <p className="my-2 text-sm text-muted">
        Original YourPlacement practice · All durations are practice settings.
      </p>
      {error && <p>{error}</p>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => (
          <article className={card + ' flex flex-col gap-3'} key={r.id}>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
              {r.roleName} · v{r.version}
            </p>
            <h3 className="text-lg font-bold">{r.title}</h3>
            <p className="text-sm text-muted">{r.plan.map((s) => s.title).join(' → ')}</p>
            {r.started && (
              <label className="text-sm">
                {r.completed ? 'Completed' : 'Section ' + ((r.pos ?? 0) + 1) + ' of ' + r.plan.length}
                <progress className="block w-full" value={r.pos ?? 0} max={r.plan.length} />
              </label>
            )}
            <p className="mt-auto text-sm">
              {r.plan.length} sections · {clock(r.plan.reduce((n, s) => n + s.seconds, 0))} min
            </p>
            <Link
              className={action}
              state={{ parent: location.pathname + location.search }}
              to={'/assessments/company/' + r.id}
            >
              {r.completed
                ? 'View result'
                : r.started
                  ? 'Resume mock'
                  : r.allowed
                    ? 'Preview mock'
                    : 'View requirements'}
            </Link>
          </article>
        ))}
      </div>
    </section>
  )
}

function Result({ rows, plan }: { rows: Score[]; plan: Plan }) {
  const t = totals(rows)
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-slate-950 p-6 text-white">
        <p className="text-sm text-teal-300">PRACTICE REPORT</p>
        <h2 className="mt-2 text-3xl font-bold">
          {t.score} / {t.max} marks · {t.accuracy} graded accuracy
        </h2>
        <p className="my-4">
          {t.attempted} attempted · {t.correct} correct · {t.incorrect} incorrect · {t.unanswered} unanswered
        </p>
        <Link
          className={action}
          to={'/interviews?company=' + plan.company + '&role=' + plan.role + '&format=Mixed'}
        >
          Prepare for Your {plan.name} Interview
        </Link>
        <p className="mt-2 text-xs">Choose your settings before starting. Opening setup uses no quota.</p>
      </div>
      {rows.map((s, i) => {
        const section = totals([s])
        return (
          <article className={card} key={i}>
            <h3 className="font-semibold">
              {s.title} · {section.max ? section.score + ' / ' + section.max : 'Unscored'}
            </h3>
            <p className="text-sm text-muted">
              {clock(s.elapsed)} of {clock(s.seconds)} used
            </p>
            {s.items.map((q, j) => (
              <div key={j} className="mt-3 border-t pt-3 text-sm">
                <strong>{q.label}</strong>
                <p>
                  {q.status.replaceAll('_', ' ')}
                  {q.max > 0 && ' · ' + q.marks + ' / ' + q.max}
                </p>
                {q.response && (
                  <>
                    <p className="my-2 whitespace-pre-wrap">{q.response}</p>
                    <p>
                      Text observations only ·{' '}
                      {feedback(
                        {
                          kind: q.kind === 'writing' && /email/i.test(q.label) ? 'email' : 'open',
                          prompt: q.label,
                          audio: '',
                          answers: [],
                        },
                        q.response,
                      )}{' '}
                      {q.kind === 'speaking'
                        ? 'Review your pacing and clarity in Studio.'
                        : 'Check purpose, tone and next steps.'}
                    </p>
                  </>
                )}
              </div>
            ))}
            <Link
              className="mt-4 inline-block font-semibold text-brand underline"
              to={
                s.items.some((q) => q.kind === 'code')
                  ? '/arena'
                  : s.items.some((q) => ['writing', 'speaking', 'listening'].includes(q.kind))
                    ? '/studio'
                    : '/companies/' + plan.company
              }
            >
              {section.max && section.score === section.max
                ? 'Strength · Extend your practice in '
                : 'Practise next · '}
              {s.title}
            </Link>
          </article>
        )
      })}
    </div>
  )
}

export function Response({
  q,
  value,
  change,
  disabled,
}: {
  q: Item
  value: string
  change: (v: string) => void
  disabled: boolean
}) {
  const [plays, replay] = useState(0)
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">{q.prompt}</h3>
      {q.kind === 'listening' && (
        <Listen
          count={plays}
          sound={plays ? q.audio : undefined}
          disabled={disabled}
          play={() => replay(plays + 1)}
        />
      )}
      {q.kind === 'speaking' && <Recorder active={!disabled} onText={change} />}
      {q.options ? (
        q.options.map((o, i) => (
          <label
            key={i}
            className={
              'flex gap-3 rounded-xl border p-4 ' + (value === String(i) ? 'border-blue-700 bg-blue-50' : '')
            }
          >
            <input
              type="radio"
              name="response"
              checked={value === String(i)}
              disabled={disabled}
              onChange={() => change(String(i))}
            />
            {o}
          </label>
        ))
      ) : (
        <label className="block">
          Your {q.kind === 'speaking' ? 'transcript' : 'response'} · unscored
          <textarea
            className="mt-2 block w-full rounded-xl border p-3"
            rows={7}
            disabled={disabled}
            maxLength={5000}
            value={value}
            onChange={(e) => change(e.target.value)}
          />
        </label>
      )}
    </div>
  )
}

export default function Player() {
  const { id } = useParams()
  const { session } = useAuth()
  return <Attempt key={session?.user.id + ':' + id} id={id!} student={session?.user.id} />
}

function Attempt({id, student}: {id: string; student?: string}) {
  const [plan, set] = useState<Plan>()
  const [attempt, show] = useState<Sitting>()
  const [error, fail] = useState('')
  const [saving, busy] = useState(false)
  const [selected, choose] = useState(0)
  const [now, tick] = useState(0)
  const [pendingDraft, write] = useState<{ key: string; value: string }>()
  const timer = useRef(0),
    lock = useRef(false)
  const q = attempt?.items?.[selected] ?? attempt?.items?.[0]
  const active = !!attempt && !attempt.result
  const draftKey = ['yp.response', student, id, attempt?.pos, q?.index].join('.')
  const draft =
    pendingDraft?.key === draftKey ? pendingDraft.value : (sessionStorage.getItem(draftKey) ?? undefined)
  const immediate = !!q?.options
  const pendingGrade = attempt?.result?.some((s) => s.items.some((x) => pending.includes(x.status)))
  const left = (date?: string) => Math.max(0, Math.ceil((Date.parse(date ?? '') - now) / 1000))
  const expired = active && !left(attempt.until ?? attempt.deadline)
  useExitGuard(active)
  async function request(op: string, extra: object = {}) {
    if (lock.current) return
    lock.current = true
    busy(true)
    try {
      const data = await simulation<Sitting>(op, { id, pos: attempt?.pos, index: q?.index, ...extra })
      if (!data?.items && !data?.result) throw Error('Invalid assessment response')
      if (data.pos !== attempt?.pos || data.until) choose(0)
      timer.current = Date.parse(data.now) - performance.now()
      tick(Date.parse(data.now))
      show(data)
      fail('')
      if (op === 'answer' && sessionStorage.getItem(draftKey) === (extra as { value?: string }).value) {
        sessionStorage.removeItem(draftKey)
        write((current) => (current?.key === draftKey ? undefined : current))
      }
    } catch (e) {
      fail(String(e))
    } finally {
      busy(false)
      lock.current = false
    }
  }
  const syncRequest = useEffectEvent(request)
  useEffect(() => {
    let live = true
    simulation<Plan[]>('list', { id })
      .then((data) => {
        if (!live) return
        const row = data?.[0]
        if (!row) throw Error('This assessment is unavailable.')
        set(row)
        if (row.started) void syncRequest('resume')
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    return () => {
      live = false
    }
  }, [id])
  useEffect(() => {
    if (!active && !pendingGrade) return
    const sync = () => {
      if (document.visibilityState === 'visible') void syncRequest('resume')
    }
    const interval = setInterval(
      () => {
        if (!pendingGrade) tick(performance.now() + timer.current)
        if (expired || pendingGrade) sync()
      },
      pendingGrade ? 2500 : expired ? 1200 : 500,
    )
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(interval)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [active, expired, pendingGrade, attempt?.pos])
  useEffect(() => {
    if (draft === undefined || !active || saving || expired) return
    const delay = setTimeout(
      () => void syncRequest('answer', { value: draft }),
      error ? 3500 : immediate ? 0 : 600,
    )
    return () => clearTimeout(delay)
  }, [draft, active, saving, expired, error, draftKey, immediate])
  const disabled = saving || expired || draft !== undefined
  return (
    <PageShell
      eyebrow="COMPANY SIMULATION"
      title={plan?.title ?? 'Company simulation'}
      description={plan?.roleName ?? 'Loading assessment…'}
    >
      <div className="space-y-5 [overflow-wrap:anywhere]">
        {error && (
          <p role="alert" className="rounded-xl bg-amber-50 p-4">
            {error}{' '}
            {plan?.started && (
              <button className="underline" onClick={() => void request('resume')}>
                Refresh attempt
              </button>
            )}
          </p>
        )}
        {plan && !attempt && (
          <section className={card}>
            <h2 className="text-lg font-bold">Before you start</h2>
            <p className="my-3">
              YourPlacement practice settings · One attempt per version. Timers continue offline. Finish each
              section to unlock the next. Written and spoken responses receive text observations only. Run and
              Submit use your Arena allowance.
            </p>
            <ol>
              {plan.plan.map((s, i) => (
                <li className="border-t py-3" key={i}>
                  {i + 1}. {s.title} {s.optional ? '(optional)' : ''} · {s.count} tasks · {clock(s.seconds)}
                </li>
              ))}
            </ol>
            {plan.allowed || plan.started ? (
              <Button disabled={saving} onClick={() => void request('start')}>
                Start or resume simulation
              </Button>
            ) : (
              <Link className={action} to="/plans">
                Check full module access
              </Link>
            )}
          </section>
        )}
        {pendingGrade && (
          <p role="status" className="rounded-xl border bg-amber-50 p-4">
            Waiting for verified coding results. All scores are provisional until grading completes.
          </p>
        )}
        {plan && attempt?.result && <Result plan={plan} rows={attempt.result} />}
        {active && q && (
          <section className={card + ' space-y-5'}>
            <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950 p-4 text-white">
              <div>
                <p className="text-xs text-teal-300">
                  SECTION {attempt.pos + 1} OF {plan?.plan.length}
                </p>
                <h2 className="text-xl font-bold">{attempt.title}</h2>
              </div>
              <strong className="tabular-nums">
                {clock(left(attempt.deadline))}{' '}
                {attempt.until && ' · ' + left(attempt.until) + 's this question'}
              </strong>
            </header>
            <div className="flex flex-wrap gap-2">
              {!attempt.until && !attempt.free && q.index + 1 < attempt.count && (
                <Button disabled={disabled} onClick={() => void request('forward')}>
                  Next question
                </Button>
              )}
              {!attempt.until &&
                attempt.free &&
                attempt.items.map((item, i) => (
                  <button
                    key={i}
                    disabled={disabled}
                    aria-pressed={i === selected}
                    className="rounded-lg border px-3 py-2 aria-pressed:bg-blue-100"
                    onClick={() => choose(i)}
                  >
                    {i + 1}
                    {item.flag ? ' ⚑' : ''}
                    {item.answer ? ' ✓' : ''}
                  </button>
                ))}
              {!attempt.until && attempt.free && (
                <button
                  disabled={disabled}
                  className="text-brand underline"
                  onClick={() => void request('flag', { value: !q.flag })}
                >
                  {q.flag ? 'Clear flag' : 'Flag for review'}
                </button>
              )}
            </div>
            <p className="text-sm text-muted">
              Question {q.index + 1} · {q.marks} marks
              {q.penalty ? ' (−' + q.penalty + ' for an incorrect answer)' : ''} ·{' '}
              {draft !== undefined ? 'Saving draft…' : saving ? 'Syncing…' : 'Synced'}
            </p>
            {q.kind === 'code' ? (
              <Challenge
                key={draftKey}
                disabled={expired}
                mock={{
                  id: id!,
                  pos: attempt.pos,
                  index: q.index,
                  refId: q.ref!,
                  job: q.answer && typeof q.answer === 'object' ? q.answer.job : undefined,
                }}
              />
            ) : (
              <Response
                key={draftKey}
                q={q}
                disabled={expired || !!(saving && q.options)}
                value={draft ?? String(q.answer ?? '')}
                change={(v) => {
                  sessionStorage.setItem(draftKey, v)
                  write({ key: draftKey, value: v })
                }}
              />
            )}
            <div className="flex flex-wrap gap-2">
              {attempt.optional && (
                <Button variant="secondary" disabled={disabled} onClick={() => void request('skip')}>
                  Skip optional section
                </Button>
              )}
              <Button
                disabled={disabled}
                onClick={() => {
                  if (confirm('Finish this section? You cannot return to it.')) void request('next')
                }}
              >
                Finish section
              </Button>
            </div>
          </section>
        )}
      </div>
    </PageShell>
  )
}
