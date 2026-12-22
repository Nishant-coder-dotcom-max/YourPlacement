import { useEffect, useState } from 'react'
import { simulation, card, clock, type Score, type Section, type Item } from './api'
import { totals } from './api'
import { Response } from './Player'
import { Cases } from '../arena/Results'
import type { Doc } from '../arena/api'
type Definition = {
  id?: string
  role_id: string
  title: string
  version?: number
  state?: string
  sections: Section[]
}
type Management = {
  templates: Definition[]
  roles: { id: string; name: string }[]
  bank: Item[]
  problems: string[]
  examples?: Record<string, Pick<Doc,'statement'|'constraints'|'input'|'output'|'samples'>>
}
function PreviewTask({item, examples}: {item: Item; examples: Management['examples']}) {
  const [value, change] = useState('')
  if (item.kind !== 'code')
    return <Response q={item} value={value} change={change} disabled={false} />
  const problem = examples?.[item.problem ?? '']
  if (!problem) return <p role="alert">Attach a published problem before publishing.</p>
  return <>
    <h3 className="font-semibold">{item.problem}</h3>
    <p>{problem.statement}</p>
    <p>Constraints · {problem.constraints}</p>
    <p>Input · {problem.input} · Output · {problem.output}</p>
    <Cases samples={problem.samples} />
    <textarea className={input + ' font-mono'} aria-label="Example code" rows={6} />
  </>
}
type RecordRow = { student: string; started: string; pos: number; result?: Score[] }
const empty: Definition = { title: '', role_id: '', sections: [] }
const fresh = (): Section => ({
  title: 'New section',
  feature: 'aptitude',
  seconds: 300,
  free: true,
  items: [],
})
const input = 'rounded-lg border bg-white p-2 w-full min-w-0'
function item(kind: string): Item {
  return {
    kind,
    prompt: '',
    index: 0,
    marks: ['speaking', 'writing'].includes(kind) ? 0 : kind === 'code' ? 20 : 1,
    ...(['listening', 'choice'].includes(kind) ? { options: ['', ''], key: 0 } : {}),
  }
}
export default function Builder() {
  const [data, set] = useState<Management>()
  const [doc, edit] = useState(empty)
  const [message, note] = useState('')
  const [preview, view] = useState(false)
  const [busy, lock] = useState(false)
  const [query, search] = useState('')
  const [rows, results] = useState<RecordRow[]>()
  async function load(id?: string) {
    const d = await simulation<Management>('manage', { query })
    if (!d?.roles) throw Error('Database upgrade required.')
    set(d)
    if (id) edit(d.templates.find((t) => t.id === id) ?? empty)
  }
  useEffect(() => {
    void simulation<Management>('manage')
      .then((d) => {
        if (d?.roles) set(d)
        else note('Database upgrade required.')
      })
      .catch((e) => note(e.message))
  }, [])
  async function act(op: string) {
    lock(true)
    note('')
    try {
      if (op === 'analytics') results(await simulation<RecordRow[]>(op, { id: doc.id }))
      else {
        const id = await simulation<string>(op, { ...doc, role: doc.role_id })
        results(undefined)
        await load(id)
        note(op === 'save' ? 'Draft saved.' : 'Status updated.')
      }
    } catch (e) {
      note(String(e))
    } finally {
      lock(false)
    }
  }
  function update(i: number, patch: Partial<Section>) {
    edit({ ...doc, sections: doc.sections.map((s, n) => (n === i ? { ...s, ...patch } : s)) })
  }
  function move(i: number, j: number) {
    const a = [...doc.sections]
    a.splice(j, 0, ...a.splice(i, 1))
    edit({ ...doc, sections: a })
  }
  const clean = data?.templates.some((t) => t.id === doc.id && JSON.stringify(t) === JSON.stringify(doc))
  return (
    <div className="arena space-y-5">
      <h1 className="text-2xl font-bold">Company simulation builder</h1>
      {message && (
        <p role="status" className="bg-amber-50 p-3">
          {message}
        </p>
      )}
      {data && (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <label className="block">
            Template
            <select
              aria-label="Template"
              className={input}
              value={doc.id ?? ''}
              onChange={(e) => {
                edit(data.templates.find((t) => t.id === e.target.value) ?? empty)
                results(undefined)
                view(false)
                note('')
              }}
            >
              <option value="">New assessment</option>
              {data.templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} · v{t.version} · {t.state}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label>
              Assessment title
              <input
                className={input}
                value={doc.title}
                onChange={(e) => edit({ ...doc, title: e.target.value })}
              />
            </label>
            <label>
              Company, role and drive
              <select
                className={input}
                value={doc.role_id}
                onChange={(e) => edit({ ...doc, role_id: e.target.value })}
              >
                <option value="">Choose a published path</option>
                {data.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="bar">
            <button className="primary" onClick={() => void act('save')}>
              {doc.state && doc.state !== 'draft' ? 'Save new version' : 'Save draft'}
            </button>
            <button onClick={() => view(!preview)}>{preview ? 'Edit sections' : 'Preview assessment'}</button>
            {clean && doc.state === 'draft' && (
              <button onClick={() => void act('review')}>Send to review</button>
            )}
            {clean && doc.state === 'review' && (
              <>
                <button onClick={() => void act('published')}>Publish reviewed version</button>
                <button onClick={() => void act('draft')}>Return to draft</button>
              </>
            )}
            {clean && doc.id && doc.state !== 'archived' && (
              <button onClick={() => void act('archived')}>Archive</button>
            )}
            {doc.id && <button onClick={() => void act('analytics')}>Student results</button>}
          </div>
          {rows && (
            <section className={card}>
              <h2>Latest {rows.length} attempts</h2>
              {rows.map((r) => (
                <details key={r.student}>
                  <summary>
                    {r.student} · {r.result ? totals(r.result).accuracy : 'Section ' + (r.pos + 1)}
                  </summary>
                  {r.result?.map((s, i) => (
                    <p key={i}>
                      {s.title} · {totals([s]).score}/{totals([s]).max} · {clock(s.elapsed)} used ·{' '}
                      {totals([s]).unanswered} blank
                    </p>
                  ))}
                </details>
              ))}
            </section>
          )}
          <p>
            {doc.sections.length} sections · {clock(doc.sections.reduce((n, s) => n + s.seconds, 0))} min ·
            Writing and speaking are unscored. Enter each rapid section’s total time as count × seconds per
            question.
          </p>
          {!preview && (
            <div className="bar">
              <input
                aria-label="Search MCQ bank"
                placeholder="Search published MCQs"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button onClick={() => void load().catch((e) => note(e.message))}>Search bank</button>
            </div>
          )}
          {preview && <p role="status">Practice preview · Timers, grading, saving and code execution are off.</p>}
          {doc.sections.map((s, i) => {
            const change = (j: number, patch: Partial<Item>) =>
              update(i, { items: s.items.map((q, n) => (n === j ? { ...q, ...patch } : q)) })
            const append = (q: Item) => update(i, { items: [...s.items, q] })
            return (
              <section key={i} className={card + ' space-y-4'}>
                <h2 className="text-lg font-semibold">
                  {i + 1}. {s.title} · {clock(s.seconds)} · {s.items.length} tasks
                </h2>
                {!preview && (
                  <>
                    <div className="bar">
                      <button disabled={!i} onClick={() => move(i, i - 1)}>
                        Move up
                      </button>
                      <button disabled={i === doc.sections.length - 1} onClick={() => move(i, i + 1)}>
                        Move down
                      </button>
                      <button
                        onClick={() => edit({ ...doc, sections: doc.sections.filter((_, n) => n !== i) })}
                      >
                        Remove section
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <label>
                        Section title
                        <input
                          className={input}
                          value={s.title}
                          onChange={(e) => update(i, { title: e.target.value })}
                        />
                      </label>
                      <label>
                        Plan module
                        <select
                          className={input}
                          value={s.feature}
                          onChange={(e) => update(i, { feature: e.target.value })}
                        >
                          {['aptitude', 'technical', 'communication', 'programming', 'arena'].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Seconds
                        <input
                          type="number"
                          className={input}
                          value={s.seconds}
                          onChange={(e) => update(i, { seconds: +e.target.value })}
                        />
                      </label>
                      <label>
                        Rapid seconds (0 off)
                        <input
                          type="number"
                          className={input}
                          value={s.rapid ?? 0}
                          onChange={(e) => update(i, { rapid: +e.target.value })}
                        />
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={!!s.optional}
                          onChange={(e) => update(i, { optional: e.target.checked })}
                        />{' '}
                        Optional
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={s.free !== false}
                          onChange={(e) => update(i, { free: e.target.checked })}
                        />{' '}
                        Free navigation
                      </label>
                    </div>
                  </>
                )}
                {s.items.map((q, j) =>
                  preview ? (
                    <form key={j} onSubmit={e=>e.preventDefault()} className="space-y-3 rounded-xl bg-slate-50 p-4">
                      <p>{j + 1}. {q.marks} marks · {s.optional ? 'Optional section' : 'Required section'} · {s.rapid ? s.rapid + 's per question' : s.free === false ? 'Forward only' : 'Free navigation'}</p>
                      <PreviewTask item={q} examples={data.examples} />
                    </form>
                  ) : (
                    <div key={j} className="space-y-2 rounded-xl bg-slate-50 p-3">
                      <div className="bar">
                        <strong>
                          {j + 1} · {q.kind}
                        </strong>
                        {q.kind === 'code' ? (
                          <select
                            aria-label="Arena problem"
                            value={q.problem ?? ''}
                            onChange={(e) => change(j, { prompt: e.target.value, problem: e.target.value })}
                          >
                            <option value="">Published problem</option>
                            {data.problems?.map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </select>
                        ) : null}
                        {q.marks > 0 || q.options || q.kind === 'code' ? (
                          <label>
                            Marks{' '}
                            <input
                              className="w-20"
                              type="number"
                              value={q.marks}
                              onChange={(e) => change(j, { marks: +e.target.value })}
                            />
                          </label>
                        ) : null}
                        <button onClick={() => update(i, { items: s.items.filter((_, n) => n !== j) })}>
                          Remove item
                        </button>
                      </div>
                      {q.kind !== 'code' && (
                        <textarea
                          aria-label="Prompt"
                          className={input}
                          value={q.prompt}
                          onChange={(e) => change(j, { prompt: e.target.value })}
                        />
                      )}
                      {q.kind === 'listening' && (
                        <textarea
                          aria-label="Listening script"
                          placeholder="Listening script"
                          className={input}
                          value={q.audio ?? ''}
                          onChange={(e) => change(j, { audio: e.target.value })}
                        />
                      )}
                      {q.options && (
                        <>
                          <label>
                            Choices, one per line
                            <textarea
                              className={input}
                              value={q.options.join('\n')}
                              onChange={(e) => change(j, { options: e.target.value.split('\n') })}
                            />
                          </label>
                          <div className="bar">
                            <label>
                              Correct option{' '}
                              <select value={q.key} onChange={(e) => change(j, { key: +e.target.value })}>
                                {q.options.map((v, n) => (
                                  <option key={n} value={n}>
                                    {n + 1}. {v}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Wrong answer deduction{' '}
                              <input
                                className="w-20"
                                type="number"
                                value={q.penalty ?? 0}
                                onChange={(e) => change(j, { penalty: +e.target.value })}
                              />
                            </label>
                          </div>
                        </>
                      )}
                    </div>
                  ),
                )}
                {!preview && (
                  <div className="bar">
                    {(s.feature === 'arena'
                      ? ['code']
                      : s.feature === 'communication'
                        ? ['choice', 'listening', 'writing', 'speaking']
                        : ['choice']
                    ).map((kind) => (
                      <button key={kind} onClick={() => append(item(kind))}>
                        Add {kind}
                      </button>
                    ))}
                    {s.feature !== 'arena' && (
                      <select
                        aria-label="Add bank question"
                        value=""
                        onChange={(e) => append(data.bank[+e.target.value])}
                      >
                        <option value="">Add published MCQ</option>
                        {data.bank?.map((b, n) => (
                          <option key={n} value={n}>
                            {b.prompt.slice(0, 100)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </section>
            )
          })}
          {!preview && (
            <button onClick={() => edit({ ...doc, sections: [...doc.sections, fresh()] })}>
              Add section
            </button>
          )}
        </fieldset>
      )}
    </div>
  )
}
