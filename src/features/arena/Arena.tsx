import { useExitGuard } from '../../components/layout/useExitGuard'
import { LearningNav } from '../../components/layout/LearningNav'
import { StudentNav } from '../../components/layout/StudentNav'
import { Block, Summary, History, Cases } from './Results'
import { useCallback, lazy, Suspense, useEffect, useState, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageShell } from '../../pages/BatchesPage'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'
import { api, pending, type Library, type Job, type Problem, type Doc } from './api'
const Editor = lazy(() =>
  import('./Editor').catch(() => ({
    default: ({ code, change }: { code: string; change: (s: string) => void }) => (
      <textarea rows={20} value={code} onChange={(e) => change(e.target.value)} />
    ),
  })),
)
const status = (p: Problem) => (p.solved ? 'Solved' : p.attempts ? 'Attempted' : 'Unsolved')
export function Statement({ d }: { d: Doc }) {
  return (
    <article className="statement">
      <span className="text-brand">
        {d.difficulty} · {d.topic} · {d.marks} marks
      </span>
      <h2>{d.title}</h2>
      <p>
        {d.seconds}s per case · {d.memory} MiB
      </p>
      <p className="my-5 whitespace-pre-line">{d.statement}</p>
      {(['input', 'output', 'constraints'] as const).map((k) => (
        <section key={k}>
          <h3 className="capitalize">
            {k}
            {k !== 'constraints' && ' format'}
          </h3>
          <p className="whitespace-pre-line">{d[k]}</p>
        </section>
      ))}
      {d.samples.map((s, i) => (
        <section key={i}>
          <h3>Example {i + 1}</h3>
          <Block label="Input" value={s.input} />
          <Block label="Expected output" value={s.expected} />
          {s.explanation}
        </section>
      ))}
      <p className="mt-4 text-muted">{d.tags.join(' · ')}</p>
      {d.links.length > 0 &&
        (d.verified ? 'Verified previous-year problem' : 'Illustrative company practice')}
    </article>
  )
}

function restriction(lib: Library) {
  if (lib.enabled === false) return 'Student execution disabled'
  if (lib.workerOnline === false) return 'Worker offline · Waiting for heartbeat'
  if (!lib.online) return 'Judge offline · Execution unavailable'
  if (!lib.workspace) return 'Workspace database upgrade required'
  if (!Object.keys(lib.languages).length) return 'Language unavailable'
  if (lib.active) return 'A job is in progress. Results will update automatically.'
  if (lib.remaining === 0) return 'Hourly quota exhausted · Retry when older runs expire'
  if (lib.queueFull) return 'Queue capacity reached · Retry shortly'
  return ''
}
type Props = { p: Problem; lib: Library; jobs: Job[]; refresh: () => void; next?: string; list: string }
function Workspace({ p, lib, jobs, refresh, next, list }: Props) {
  const [width, resize] = useState(41),
    [history, show] = useState(false),
    [full, expand] = useState(false)
  const [choice, choose] = useState(jobs[0]?.lang ?? ''),
    lang = lib.languages[choice] ? choice : Object.keys(lib.languages)[0]
  const [tab, open] = useState(jobs[0] ? 'Output' : 'Test Cases'),
    [input, type] = useState(''),
    [jobId, track] = useState<string | undefined>(jobs[0]?.id),
    [job, receive] = useState<Job>(),
    [sending, lock] = useState(false),
    [error, fail] = useState(''),
    [source, review] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const target = jobs.find(pending)?.id ?? jobId
  const selected = job?.id === target ? job : undefined
  const busy = sending || !!(jobId && (!selected || pending(selected))) || jobs.some(pending)
  const reason = restriction(lib)
  useEffect(() => {
    if (!target) return
    let live = true,
      t: number
    async function poll() {
      try {
        const [j] = await api<Job[]>('job', { id: target })
        if (!live) return
        if (!j) {
          fail('Execution unavailable. Reload history.')
          track(undefined)
          return
        }
        track(j.id)
        receive(j)
        fail('')
        if (pending(j)) {
          t = window.setTimeout(poll, document.hidden ? 4500 : 900)
        } else {
          open(j.status === 'compilation_error' ? 'Compiler Errors' : 'Output')
          panel.current?.scrollTo(0, 0)
          refresh()
        }
      } catch {
        if (live) {
          fail('Connection interrupted. Retrying results…')
          t = window.setTimeout(poll, 4500)
        }
      }
    }
    void poll()
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [target, refresh])
  async function send(action: string, code: string) {
    lock(true)
    fail('')
    review(false)
    track(undefined)
    receive(undefined)
    open('Output')
    panel.current?.scrollTo(0, 0)
    if (window.matchMedia('(max-width: 960px)').matches)
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }))
    try {
      const id = await api<string>(action, {
        id: p.id,
        revision: p.revision,
        lang,
        input: action === 'custom' ? input : '',
        source: code,
        request: crypto.randomUUID(),
      })
      track(id)
    } catch (e) {
      fail(String(e) + ' · Check Submissions before retrying.')
    } finally {
      lock(false)
    }
  }
  const sample = p.doc.samples[0]
  const adjust = (value: number) => resize(Math.max(28, Math.min(62, value)))
  return (
    <div className="desk" style={{ gridTemplateColumns: width + '% 12px minmax(0,1fr)' }}>
      <section className="pane">
        <div className="tabs">
          <button aria-pressed={!history} onClick={() => show(false)}>
            Description
          </button>
          <button aria-pressed={history} onClick={() => show(true)}>
            Submissions
          </button>
        </div>
        <div className="scroll" key={String(history)}>
          {history ? (
            <History
              disabled={busy}
              jobs={jobs}
              view={(id) => {
                track(id)
                open('Output')
                review(true)
                panel.current?.scrollTo(0, 0)
                panel.current?.scrollIntoView({ block: 'nearest' })
              }}
            />
          ) : (
            <Statement d={p.doc} />
          )}
        </div>
      </section>
      <div
        role="separator"
        aria-label="Resize problem panel"
        aria-orientation="vertical"
        aria-valuenow={Math.round(width)}
        aria-valuemin={28}
        aria-valuemax={62}
        tabIndex={0}
        className="divider"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft')
            adjust(width + (e.key === 'ArrowRight' ? 2 : -2))
        }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            const box = e.currentTarget.parentElement!.getBoundingClientRect()
            adjust((100 * (e.clientX - box.left)) / box.width)
          }
        }}
      />
      <section className={'pane coding ' + (full ? 'wide' : '')}>
        {lang ? (
          <Program
            key={lang}
            {...{ p, lang, full, expand, send }}
            disabled={!!reason || busy}
            custom={tab === 'Custom Input'}
            starter={p.doc.starters[lang] ?? lib.languages[lang].starter}
            selector={
              <select aria-label="Language" value={lang} onChange={(e) => choose(e.target.value)}>
                {Object.entries(lib.languages).map(([id, l]) => (
                  <option key={id} value={id}>
                    {l.name}
                  </option>
                ))}
              </select>
            }
          />
        ) : (
          <p className="p-3">No verified languages enabled.</p>
        )}
        <div className="tabs">
          {['Test Cases', 'Custom Input', 'Output', 'Compiler Errors'].map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => open(t)}>
              {t}
            </button>
          ))}
        </div>
        <div ref={panel} className="scroll console" key={tab} aria-live="polite">
          {reason && !(selected && pending(selected)) && <p className="notice">{reason}</p>}
          {error && <p role="alert">{error}</p>}
          {tab === 'Test Cases' ? (
            <Cases samples={p.doc.samples} />
          ) : tab === 'Custom Input' ? (
            <>
              <div className="actions">
                <button onClick={() => type(sample.input)}>Use sample input</button>
                <button onClick={() => type('')}>Clear</button>Standard input only · No marks
              </div>
              <textarea
                rows={5}
                placeholder={p.doc.input}
                aria-label="Custom standard input"
                value={input}
                onChange={(e) => type(e.target.value)}
              />
              {!input.trim() && (
                <p>Enter the required values or use a sample. Empty input sends end-of-file.</p>
              )}
            </>
          ) : sending ? (
            'Sending…'
          ) : target && !selected ? (
            'Loading execution…'
          ) : !selected ? (
            'Run samples, test custom input or submit for marks.'
          ) : tab === 'Compiler Errors' && selected.status !== 'compilation_error' ? (
            'No compiler errors reported.'
          ) : (
            <>
              <Summary j={selected} next={next} list={list} />
              <div className="actions">
                <button onClick={() => review(!source)}>{source ? 'Hide' : 'Review'} source</button>
                {new Date(selected.created).toLocaleString()}
              </div>
              {source && <Block label="Submitted source" value={selected.source ?? ''} />}
              {tab === 'Compiler Errors' && (
                <Block
                  label="Compiler diagnostics"
                  value={selected.result.rows?.[0]?.stderr || 'No diagnostics returned'}
                />
              )}
              {!pending(selected) && (
                <Cases key={selected.id} samples={selected.samples ?? []} j={selected} />
              )}
            </>
          )}
        </div>
      </section>
    </div>
  )
}
// Serialize draft writes per student/problem/language across rapid editor remounts.
const saving = new Map<string, Promise<boolean>>()
const unsaved = new Map<string, string>()
function Program({
  p,
  lang,
  starter,
  full,
  expand,
  send,
  disabled,
  custom,
  selector,
}: {
  p: Problem
  lang: string
  starter: string
  full: boolean
  expand: (v: boolean) => void
  send: (action: string, code: string) => void
  disabled: boolean
  custom: boolean
  selector: React.ReactNode
}) {
  const student = useAuth().session!.user.id,
    problem = p.id,
    key = [student, problem, lang].join('/')
  const flush = useRef<(() => void) | null>(null)
  useEffect(
    () => () => {
      flush.current?.()
    },
    [],
  )
  const [local] = useState(() => unsaved.get(key))
  const [code, set] = useState<string | undefined>(local),
    [dark, theme] = useState(true),
    [size, font] = useState(15),
    [version, bump] = useState(local === undefined ? 0 : 1),
    [error, fail] = useState(''),
    [saved, note] = useState('')
  useEffect(() => {
    let live = true
    if (local !== undefined) return
    void supabase!
      .from('arena_drafts')
      .select('source')
      .match({ student, problem, lang })
      .maybeSingle()
      .then((r) => {
        if (live) {
          if (r.error) fail(r.error.message)
          else set(r.data?.source ?? starter)
        }
      })
    return () => {
      live = false
    }
  }, [student, problem, lang, starter, local])
  useEffect(() => {
    if (code === undefined || !version) return
    let live = true
    unsaved.set(key, code)
    const save = () => {
      const write = Promise.resolve(saving.get(key))
        .then(async () => {
          const result = await supabase!.from('arena_drafts').upsert({ student, problem, lang, source: code })
          return !result.error
        })
        .catch(() => false)
      saving.set(key, write)
      void write.then((ok) => {
        if (saving.get(key) === write) {
          saving.delete(key)
          if (ok && unsaved.get(key) === code) unsaved.delete(key)
        }
        if (!live) return
        note(ok ? 'Draft saved' : 'Save failed · Retrying…')
        if (!ok) timer = setTimeout(save, 8000)
      })
      flush.current = null
    }
    flush.current = save
    let timer = setTimeout(save, 650)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [code, student, problem, lang, version, key])
  useExitGuard(!!version && saved !== 'Draft saved')
  function change(v: string) {
    set(v)
    if (!version) bump(1)
    note('Editing…')
  }

  return (
    <>
      <div className="actions tools">
        {selector}
        <button onClick={() => theme(!dark)}>{dark ? 'Light' : 'Dark'}</button>
        <select aria-label="Font size" value={size} onChange={(e) => font(+e.target.value)}>
          {[12, 14, 15, 16, 18, 20, 22, 24].map((n) => (
            <option key={n} value={n}>
              {n}px
            </option>
          ))}
        </select>
        <button onClick={() => expand(!full)}>{full ? 'Exit fullscreen' : 'Fullscreen'}</button>
        <button
          disabled={code === undefined}
          onClick={() => {
            if (confirm('Replace your draft with the starter?')) {
              change(starter)
              bump((v) => v + 2)
            }
          }}
        >
          Reset
        </button>
      </div>
      <div className={dark ? 'editor night' : 'editor'} style={{ fontSize: size }}>
        {error ? (
          <p role="alert">{error}</p>
        ) : code === undefined ? (
          'Loading draft…'
        ) : (
          <Suspense fallback="Loading editor…">
            <Editor key={version > 1 ? version : 0} {...{ lang, code, change, dark }} />
          </Suspense>
        )}
      </div>
      <div className="actions run">
        <small>{saved}</small>
        {['run', ...(custom ? ['custom'] : []), 'submit'].map((a) => (
          <button
            key={a}
            className={a === 'submit' ? 'primary' : ''}
            disabled={disabled || !code?.trim()}
            onClick={() => send(a, code!)}
          >
            {a === 'submit' ? 'Submit Code' : a === 'custom' ? 'Run Custom Input' : 'Run Code'}
          </button>
        ))}
      </div>
    </>
  )
}
export default function Arena() {
  const [params, update] = useSearchParams(),
    id = params.get('problem'),
    company = params.get('company'),
    role = params.get('role'),
    round = params.get('round')
  const [lib, load] = useState<Library>(),
    [jobs, history] = useState<Job[]>([]),
    [error, fail] = useState(''),
    [nonce, reload] = useState(0)
  const refresh = useCallback(() => reload((v) => v + 1), [])
  const [rounds, setRounds] = useState<{ id: string; title: string }[]>([])
  const [loadedId, setLoaded] = useState<string | null>()
  const [companies, list] = useState<{ id: string; name: string }[]>([]),
    q = params.get('q') ?? '',
    topic = params.get('topic') ?? '',
    difficulty = params.get('difficulty') ?? '',
    state = params.get('status') ?? '',
    limit = Math.max(20, Number(params.get('limit')) || 20)
  useEffect(() => {
    void supabase
      ?.from('recruitment_stages')
      .select('id,title')
      .then((r) => setRounds(r.data ?? []))
    void supabase
      ?.from('companies')
      .select('id,name')
      .eq('is_published', true)
      .then((r) => list(r.data ?? []))
  }, [])
  useEffect(() => {
    let live = true,
      t: number
    let synced = false
    async function sync() {
      t = 0
      if (document.hidden && synced) {
        t = window.setTimeout(sync, 10000)
        return
      }
      try {
        const [j, data] = await Promise.all([api<Job[]>('history', { id }), api<Library>('library')])
        if (!live) return
        synced = true
        history(data.workspace ? j : [])
        setLoaded(id)
        load(data)
        fail('')
        t = window.setTimeout(sync, data.active || data.queueFull || !data.online ? 6000 : 30000)
      } catch (e) {
        if (live) {
          fail('Unable to sync. Retrying… ' + String(e))
          t = window.setTimeout(sync, 5000)
        }
      }
    }
    void sync()
    const resume = () => {
      if (!document.hidden && t) {
        clearTimeout(t)
        t = 0
        void sync()
      }
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      live = false
      clearTimeout(t)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [id, nonce])
  const all = lib?.problems ?? [],
    p = all.find((x) => x.id === id)
  const shown = all.filter((a) => {
    const d = a.doc
    return (
      (!(company || round || role) ||
        d.links.some(
          (l) =>
            (!company || l.company === company) &&
            (!role || l.role === role) &&
            (!round || l.round === round),
        )) &&
      (!topic || d.topic === topic) &&
      (!difficulty || d.difficulty === difficulty) &&
      (!state || a.id === id || status(a) === state) &&
      [d.title, ...d.tags].join(' ').toLowerCase().includes(q.toLowerCase())
    )
  })
  function changeFilter(name: string, value: string) {
    const next = new URLSearchParams(params)
    if (name === 'company') {
      next.delete('role')
      next.delete('round')
    }
    if (value) next.set(name, value)
    else next.delete(name)
    next.delete('limit')
    update(next, { replace: true })
  }
  function select(label: string, value: string, name: string, opts: string[]) {
    return (
      <select aria-label={label} value={value} onChange={(e) => changeFilter(name, e.target.value)}>
        <option value="">{label}</option>
        {opts.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    )
  }
  function url(problem: string) {
    const next = new URLSearchParams(params)
    if (problem) next.set('problem', problem)
    else next.delete('problem')
    return '?' + next
  }

  const index = shown.findIndex((a) => a.id === id)
  const prev = index > 0 ? url(shown[index - 1].id) : undefined,
    next = index >= 0 && shown[index + 1] ? url(shown[index + 1].id) : undefined
  const score = lib?.score ?? 0
  const recent = [...new Set(jobs.map((j) => shown.find((a) => a.id === j.problem)))]
    .filter((a): a is Problem => !!a)
    .slice(0, 3)
  if (id)
    return (
      <main className="bg-slate-50">
        <StudentNav />
        <div className="arena workspace">
          <div className="actions heading">
            <LearningNav title={p?.doc.title ?? 'Problem'} />
            <Link className="btn" aria-disabled={!prev} to={prev ?? url(id)}>
              Previous Problem
            </Link>
            <Link className="btn" aria-disabled={!next} to={next ?? url(id)}>
              Next Problem
            </Link>
            {p && (
              <strong>
                {status(p)} · Arena score {score}
              </strong>
            )}
            {lib?.remaining != null && <span>{lib.remaining} executions left · rolling hour</span>}
          </div>
          {error && <p role="alert">{error}</p>}
          {loadedId !== id || !lib ? (
            'Loading problem…'
          ) : p ? (
            <Workspace key={p.id + p.revision} {...{ p, lib, jobs, refresh, next }} list={url('')} />
          ) : (
            'Problem unavailable'
          )}
        </div>
      </main>
    )
  return (
    <PageShell
      eyebrow="PRACTICE / CODE"
      title="Coding Arena"
      description="Explore problems, test examples and submit your solution."
    >
      <div className="arena catalogue">
        {lib?.limited && (
          <Link className="text-brand underline" to="/plans">
            Limited catalogue · View Coding Pro and Placement Elite
          </Link>
        )}
        {error && <p role="alert">{error}</p>}
        {lib && restriction(lib) && <p className="notice">{restriction(lib)}</p>}
        {recent.length > 0 && (
          <div className="bar">
            <Link className="primary btn" to={url(recent[0].id)}>
              Continue Practice
            </Link>
            Recent{' '}
            {recent.map((a) => (
              <Link className="text-brand" key={a.id} to={url(a.id)}>
                {a.doc.title}
              </Link>
            ))}
          </div>
        )}
        <div className="bar">
          <strong>
            {all.filter((x) => x.solved).length} / {all.length} solved · {score} marks
          </strong>
          <Link className="text-brand" to="/coding-solved">
            All solved problems →
          </Link>
        </div>
        <div className="bar">
          <input
            aria-label="Search problems"
            placeholder="Search titles and tags"
            value={q}
            onChange={(e) => changeFilter('q', e.target.value)}
          />
          {select('Difficulty', difficulty, 'difficulty', ['Easy', 'Medium', 'Hard'])}
          {select('Topic', topic, 'topic', [...new Set(all.map((a) => a.doc.topic))])}
          {select('All statuses', state, 'status', ['Solved', 'Attempted', 'Unsolved'])}
          <select
            aria-label="Company"
            value={company ?? ''}
            onChange={(e) => changeFilter('company', e.target.value)}
          >
            <option value="">All companies</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Recruitment round"
            value={round ?? ''}
            onChange={(e) => changeFilter('round', e.target.value)}
          >
            <option value="">All rounds</option>
            {rounds
              .filter((r) =>
                all.some((a) =>
                  a.doc.links.some(
                    (l) =>
                      l.round === r.id && (!company || l.company === company) && (!role || l.role === role),
                  ),
                ),
              )
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
          </select>
          {(round || role) && (
            <button onClick={() => changeFilter('company', company ?? '')}>Clear role / round</button>
          )}
        </div>
        {shown.slice(0, limit).map((a) => (
          <Link
            key={a.id}
            to={url(a.id)}
            className="problem-row mb-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 hover:border-blue-500"
          >
            <span>
              <strong>{a.doc.title}</strong>
              <br />
              {[a.doc.topic, ...a.doc.tags.filter((t) => t.toLowerCase() !== a.doc.topic.toLowerCase())].join(
                ' · ',
              )}
            </span>
            <span className={a.solved ? 'success' : 'text-brand'}>
              {a.solved ? '✓ ' : ''}
              {a.doc.difficulty} · {a.doc.marks} marks · {status(a)}
            </span>
          </Link>
        ))}
        {lib && !shown.length && <p>No matching published problems.</p>}
        {shown.length > limit && (
          <button
            onClick={() =>
              update({ ...Object.fromEntries(params), limit: String(limit + 20) }, { replace: true })
            }
          >
            Load more
          </button>
        )}
      </div>
    </PageShell>
  )
}
