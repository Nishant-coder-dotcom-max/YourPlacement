import { useEffect, useRef, useState } from 'react'
import Papa from 'papaparse'
import { api, type Library, type Private, type Problem, type Registry } from './api'
import { Validation } from './Validation'
import { active, eligible, ready, target, type Check } from './referenceChecks'
import { Statement } from './Arena'
import { supabase } from '../../lib/supabase'
const sample = { input: '', expected: '', explanation: '' }
const empty: Private = {
  title: '',
  statement: '',
  difficulty: 'Easy',
  topic: '',
  tags: [],
  links: [],
  input: '',
  output: '',
  constraints: '',
  seconds: 4,
  memory: 512,
  marks: 10,
  samples: [sample],
  hidden: [sample],
  starters: {},
  references: {},
}
const template = Papa.unparse([
  Object.fromEntries(
    Object.entries(empty).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : v]),
  ),
])
type Settings = {
  enabled: boolean
  capacity: number
  hourly: number
  concurrency: number
  registry: Registry
  pending: number
  seen: string
}
type Item = Problem<Private>
type Option = { id: string; name: string; parent?: string }

export default function ArenaAdmin() {
  const [lib, set] = useState<
      Library<Private> & {
        settings: Settings
        validations?: Check[]
        workerOnline?: boolean
        waiting?: number
      }
    >(),
    [current, edit] = useState<Item>(),
    [d, doc] = useState(empty),
    [message, note] = useState(''),
    [batch, preview] = useState<Private[]>([]),
    [busy, lock] = useState(false)
  const request = useRef(0)
  const [connectionError, connection] = useState('')
  const [companies, c] = useState<Option[]>([]),
    [roles, r] = useState<Option[]>([]),
    [rounds, g] = useState<Option[]>([])
  function open(p?: Item) {
    edit(p)
    doc(p?.doc ?? empty)
  }
  async function refresh(reopen?: string) {
    const serial = ++request.current
    try {
      const next = await api<NonNullable<typeof lib>>('manage')
      if (serial === request.current) {
        set(next)
        connection('')
        if (reopen) open(next.problems.find((p) => p.id === reopen))
      }
    } catch (e) {
      if (serial === request.current) connection(String(e))
    }
  }
  useEffect(() => {
    let stopped = false
    let timer: number
    const poll = async () => {
      await refresh()
      if (!stopped) timer = window.setTimeout(poll, 5000)
    }
    void Promise.resolve().then(poll)
    void supabase
      ?.from('companies')
      .select('id,name')
      .then((x) => c(x.data ?? []))
    void supabase
      ?.from('company_roles')
      .select('id,name:title,parent:company_id')
      .then((x) => r(x.data ?? []))
    void supabase
      ?.from('recruitment_stages')
      .select('id,name:title,parent:company_role_id')
      .then((x) => g(x.data ?? []))
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [])
  async function act(action: string, data: object = {}) {
    let reopen: string | undefined
    try {
      lock(true)
      const result = await api<number>(action, data)
      if (action === 'save') {
        if ('id' in data && typeof data.id === 'string') reopen = data.id
        else open()
        preview([])
      }
      note(
        action === 'save'
          ? result + ' draft(s) saved'
          : action === 'validate_many'
            ? result + ' reference(s) queued. Progress updates automatically.'
            : action === 'publish_many'
              ? result + ' validated problem(s) published.'
              : 'Updated',
      )
    } catch (e) {
      note(String(e))
    } finally {
      await refresh(reopen)
      lock(false)
    }
  }
  async function parse(file: File) {
    preview([])
    try {
      const text = await file.text()
      const csv = file.name.endsWith('.csv')
      const raw = csv
        ? Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true })
        : null
      if (raw?.errors.length) throw Error(JSON.stringify(raw.errors))
      const rows = raw?.data ?? JSON.parse(text)
      if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw Error('Choose 1 to 100 problems')
      const names = new Set(lib?.problems.map((p) => p.doc.title.trim().toLowerCase()))
      const items = rows.map((row: Record<string, string>, i: number) => {
        try {
          const x = Object.fromEntries(
            Object.entries(empty).map(([k, v]) => [
              k,
              csv && typeof v === 'object'
                ? JSON.parse(row[k])
                : typeof v === 'number'
                  ? Number(row[k])
                  : row[k],
            ]),
          ) as Private
          const key = x.title.trim().toLowerCase()
          if (!key || names.has(key)) throw Error('Missing or duplicate title')
          names.add(key)
          x.links = x.links.map((l) => {
            const matches = companies.filter((a) => a.name === l.company)
            if (matches.length > 1) throw Error('Ambiguous company, use its ID')
            return { ...l, company: matches[0]?.id ?? l.company }
          })
          if (
            !Array.isArray(x.tags) ||
            !Array.isArray(x.samples) ||
            !Array.isArray(x.hidden) ||
            !x.samples.length ||
            !x.hidden.length ||
            !x.topic ||
            !x.statement
          )
            throw Error('Missing tests, topic or statement')
          return x
        } catch (e) {
          throw Error('Row ' + (i + 1) + ' — ' + String(e))
        }
      })
      preview(items)
      note(items.length + ' rows ready for review')
    } catch (e) {
      note(String(e))
    }
  }
  function options(label: string, value: string | undefined, items: Option[], change: (id: string) => void) {
    return (
      <select aria-label={label} value={value ?? ''} onChange={(e) => change(e.target.value)}>
        <option value="">{label}</option>
        {items.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    )
  }
  const s = lib?.settings
  const online = !connectionError && lib?.workerOnline === true
  const checks = (p: Item) =>
    lib?.validations?.filter((v) => v.problem === p.id && v.revision === p.revision) ?? []
  const drafts = lib?.problems.filter((p) => p.state === 'draft') ?? []
  const all = drafts.flatMap(checks)
  const passed = all.filter((v) => v.status === 'accepted').length
  const outstanding = all.filter(active).length
  const publishable = drafts.filter((p) => ready(checks(p))).slice(0, 100)
  const candidates = drafts.filter((p) => checks(p).some(eligible)).slice(0, 100)
  const selected = lib?.problems.find((p) => p.id === current?.id && p.revision === current.revision)
  const validate = (p: Item) => void act('validate_many', { targets: [target(p)] })
  const validation = (p: Item, dirty = false) => (
    <Validation problem={p} checks={checks(p)} disabled={busy || !online || dirty} validate={validate} />
  )

  return (
    <div className="arena">
      <h2>Coding Arena</h2>
      <div className="sticky top-0 z-10 bg-blue-50 p-2" role="status">
        {message}
      </div>
      <article>
        <strong>
          Worker{' '}
          {connectionError || lib?.workerOnline === undefined ? 'unknown' : online ? 'Online' : 'Offline'}
        </strong>
        {' · '}Student execution {s?.enabled ? 'enabled' : 'disabled'} · {s?.pending ?? 0}/{s?.capacity ?? 0}{' '}
        jobs · Last heartbeat {s?.seen ? new Date(s.seen).toLocaleString() : 'never'}{' '}
        {connectionError && <p role="alert">{connectionError}</p>}
        {lib && !lib.validations && (
          <p role="alert">
            Reference validation requires the Arena reference validation migration (20261219020000).
          </p>
        )}
        <button onClick={() => void refresh()}>Refresh</button>
        {s && (
          <form
            className="bar"
            key={JSON.stringify([s.enabled, s.capacity, s.hourly, s.concurrency, lib?.languages])}
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void act('settings', {
                ...Object.fromEntries(f),
                enabled: f.has('enabled'),
                languages: f.getAll('languages'),
              })
            }}
          >
            <label>
              <input type="checkbox" name="enabled" defaultChecked={s.enabled} /> Student execution
            </label>
            {Object.keys(s.registry).map((l) => (
              <label key={l}>
                <input type="checkbox" name="languages" value={l} defaultChecked={!!lib?.languages[l]} />
                {l}
              </label>
            ))}
            {(['capacity', 'hourly', 'concurrency'] as const).map((k) => (
              <label key={k}>
                {k}{' '}
                <input
                  className="w-20"
                  type="number"
                  min={1}
                  max={k === 'concurrency' ? 4 : 100}
                  name={k}
                  defaultValue={s[k]}
                />
              </label>
            ))}
            <button>Apply limits</button>
          </form>
        )}
      </article>
      <article>
        <h2>Draft validation</h2>
        <p>
          Checks use saved references and the verified worker languages. Student execution can stay disabled.
        </p>
        <p className="my-2">
          {passed}/{all.length} passed · {outstanding} queued or running · {lib?.waiting ?? 0} waiting for a
          slot
        </p>
        <progress className="w-full" aria-label="References passed" value={passed} max={all.length || 1} />
        <div className="bar">
          <button
            disabled={!online || busy || !candidates.length}
            onClick={() => act('validate_many', { targets: candidates.map(target) })}
          >
            Validate All References
          </button>
          <button
            className="primary"
            disabled={busy || !publishable.length || !!connectionError}
            onClick={() => {
              if (
                confirm(
                  'Publish ' +
                    publishable.length +
                    ' validated draft(s) to the student library? Student execution settings will stay unchanged.\n\n' +
                    publishable.map((p) => p.doc.title).join('\n'),
                )
              )
                void act('publish_many', { targets: publishable.map(target) })
            }}
          >
            Bulk Publish Validated Problems ({publishable.length})
          </button>
        </div>
        <small>
          Up to 100 drafts per batch. Passed references are retained. Publishing requires one passing
          reference on the current revision and worker image, with no checks pending. Review any failed
          languages first.
        </small>
      </article>
      <details>
        <summary>Bulk import · CSV or JSON</summary>
        <div className="bar">
          <a
            className="btn"
            download="arena.csv"
            href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)}
          >
            Download CSV
          </a>
          <input
            type="file"
            accept=".csv,.json"
            onChange={(e) => {
              if (e.target.files?.[0]) void parse(e.target.files[0])
            }}
          />
        </div>
        {batch.length > 0 && (
          <>
            <pre className="max-h-72 overflow-auto">{JSON.stringify(batch, null, 2)}</pre>
            <button onClick={() => act('save', { docs: batch })}>Import drafts</button>
          </>
        )}
      </details>
      <button onClick={() => open()}>New problem</button>
      {lib?.problems.map((p) => (
        <article key={p.id}>
          <div className="bar">
            <strong>{p.doc.title}</strong>
            {p.state} · {p.attempts} submissions · {p.solved} solved
            <p>
              {p.doc.samples.length} public · {p.doc.hidden.length} private ·{' '}
              {p.doc.samples.length + p.doc.hidden.length} total ·{' '}
              {ready(checks(p)) ? 'Reference verified' : 'Reference check required'}
            </p>
            <button onClick={() => open(p)}>Edit</button>
            <button
              onClick={() => {
                open()
                doc({ ...p.doc, title: p.doc.title + ' v2' })
              }}
            >
              Copy as new draft
            </button>
            {['published', 'draft', 'archived', 'delete']
              .filter((a) => a !== p.state && !(a === 'published' && p.state === 'archived'))
              .map((a) => (
                <button
                  key={a}
                  disabled={busy || (a === 'published' && (!ready(checks(p)) || !!connectionError))}
                  onClick={() => {
                    if (a !== 'delete' || confirm('Delete unused problem?'))
                      void act(a, { id: p.id, revision: p.revision })
                  }}
                >
                  {
                    {
                      published: 'Publish',
                      draft: p.state === 'archived' ? 'Restore' : 'Unpublish',
                      archived: 'Archive',
                      delete: 'Delete',
                    }[a]
                  }
                </button>
              ))}
          </div>
          {p.state !== 'archived' && validation(p)}
        </article>
      ))}
      <article>
        <h2>{current ? 'Edit' : 'Create'} draft</h2>
        {(['title', 'topic', 'statement', 'input', 'output', 'constraints'] as const).map((k) => (
          <label key={k} className="block capitalize">
            {k}
            <textarea
              rows={k === 'statement' ? 4 : 1}
              value={d[k]}
              onChange={(e) => doc({ ...d, [k]: e.target.value })}
            />
          </label>
        ))}
        <div className="bar">
          <label>
            Tags{' '}
            <input
              value={d.tags.join(',')}
              onChange={(e) => doc({ ...d, tags: e.target.value.split(',') })}
            />
          </label>
          <select
            aria-label="Difficulty"
            value={d.difficulty}
            onChange={(e) => doc({ ...d, difficulty: e.target.value })}
          >
            {['Easy', 'Medium', 'Hard'].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          {(['marks', 'seconds', 'memory'] as const).map((k) => (
            <label key={k}>
              {k}{' '}
              <input
                type="number"
                min={k === 'memory' ? 256 : 1}
                step={k === 'memory' ? 128 : 1}
                max={k === 'memory' ? 512 : k === 'seconds' ? 4 : 1000}
                className="w-24"
                value={d[k]}
                onChange={(e) => doc({ ...d, [k]: +e.target.value })}
              />
            </label>
          ))}
        </div>
        {d.links.map((l, i) => {
          const replace = (x: typeof l) => doc({ ...d, links: d.links.map((a, j) => (i === j ? x : a)) })
          return (
            <div className="bar" key={i}>
              {options('Company', l.company, companies, (company) => replace({ company }))}
              {options(
                'Role',
                l.role,
                roles.filter((a) => a.parent === l.company),
                (role) => replace({ company: l.company, role }),
              )}
              {options(
                'Round',
                l.round,
                rounds.filter((a) => a.parent === l.role),
                (round) => replace({ ...l, round }),
              )}
              <button onClick={() => doc({ ...d, links: d.links.filter((a) => a !== l) })}>Remove</button>
            </div>
          )
        })}
        <button onClick={() => doc({ ...d, links: [...d.links, { company: '' }] })}>Add company path</button>
        <label>
          <input
            type="checkbox"
            checked={!!d.verified}
            onChange={(e) => doc({ ...d, verified: e.target.checked })}
          />{' '}
          Verified previous-year question
        </label>
        <p>
          {d.samples.length} public · {d.hidden.length} private · {d.samples.length + d.hidden.length} of 10
          cases
        </p>
        {(d.samples.length < 3 || d.hidden.length < 7) && (
          <p className="text-amber-800">
            Check boundary inputs, duplicates and common incorrect solutions. Aim for three public and seven
            private cases where meaningful.
          </p>
        )}
        {new Set([...d.samples, ...d.hidden].map((t) => t.input.trim())).size !==
          d.samples.length + d.hidden.length && (
          <p role="alert">Duplicate inputs. Check for conflicting expectations.</p>
        )}
        {(['samples', 'hidden'] as const).map((k) => (
          <section key={k}>
            <h3>{k === 'samples' ? 'Public examples' : 'Private tests'}</h3>
            {d[k].map((t, i) => (
              <div key={i} className="bar">
                {(['input', 'expected', 'explanation'] as const).map((f) => (
                  <label key={f} className="min-w-0 flex-1">
                    {f}
                    <textarea
                      value={t[f] ?? ''}
                      onChange={(e) =>
                        doc({ ...d, [k]: d[k].map((a, j) => (j === i ? { ...a, [f]: e.target.value } : a)) })
                      }
                    />
                  </label>
                ))}
                <button
                  disabled={!i}
                  onClick={() => {
                    const a = [...d[k]]
                    a.splice(i, 1)
                    a.splice(i - 1, 0, t)
                    doc({ ...d, [k]: a })
                  }}
                >
                  Move up
                </button>
                <button onClick={() => doc({ ...d, [k]: d[k].filter((_, j) => i !== j) })}>Remove</button>
              </div>
            ))}
            <button onClick={() => doc({ ...d, [k]: [...d[k], sample] })}>Add case</button>
          </section>
        ))}
        {['c', 'cpp', 'java', 'python', 'javascript'].map((l) => (
          <details key={l}>
            <summary>{l} templates</summary>
            {(['starters', 'references'] as const).map((k) => (
              <label key={k}>
                {k}
                <textarea
                  rows={5}
                  value={d[k][l] ?? ''}
                  onChange={(e) => doc({ ...d, [k]: { ...d[k], [l]: e.target.value } })}
                />
              </label>
            ))}
          </details>
        ))}
        <details>
          <summary>Student preview</summary>
          <Statement d={d} />
        </details>
        <button
          className="primary"
          onClick={() => act('save', { id: current?.id, revision: current?.revision, docs: [d] })}
        >
          Save as draft
        </button>
        {current && selected && selected.state !== 'archived' && (
          <>
            {current.doc !== d && (
              <p>Save your changes to validate a new revision. These results belong to the saved revision.</p>
            )}
            {validation(selected, current.doc !== d)}
          </>
        )}
        {current && !selected && <p>This revision has changed. Reopen the problem before editing.</p>}
      </article>
    </div>
  )
}
