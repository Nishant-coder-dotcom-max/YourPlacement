import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { supabase } from '../../lib/supabase'
import { readQuestionCsv, writeQuestionCsv } from './questionCsv'
import { explain } from './errors'
import { SamplePicker } from './SamplePicker'
import type { Resource } from './resources'

export type Row = Record<string, unknown>
const pageSize = 20
export const fieldClass = 'mt-2 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-ink focus-visible:outline-brand'
const pretty = (value: string) => value.replaceAll('_', ' ')


function downloadQuestions(rows: Row[]) {
  const url = URL.createObjectURL(new Blob([writeQuestionCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = rows.length ? 'questions.csv' : 'question-template.csv'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function QuestionImport({ onSaved }: { onSaved: () => void }) {
  const [preview, setPreview] = useState<Row[]>([])
  const [duplicates, setDuplicates] = useState<number[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function commit() {
    if (!supabase || pending || !preview.length || duplicates.length) return
    setPending(true)
    setError('')
    try {
      const { data, error } = await supabase.rpc('admin_import_questions', { rows: preview })
      if (error) throw error
      setPreview([])
      setMessage(`Imported ${data} questions.`)
      onSaved()
    } catch (error) {
      setError(explain(error))
    } finally {
      setPending(false)
    }
  }

  return <section className="mb-6 grid gap-3 rounded-xl border bg-white p-4">
    <h2 className="font-semibold">CSV import</h2>
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => downloadQuestions([])}>Download template</Button>
      <TextField label="Preview a CSV" type="file" accept=".csv,text/csv" disabled={pending} onChange={async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file || !supabase) return
        setError('')
        setMessage('')
        setPreview([])
        setPending(true)
        try {
          if (file.size > 1_000_000) throw new Error('The file must be under 1 MB.')
          const rows = readQuestionCsv(await file.text())
          const { data, error } = await supabase.rpc('admin_preview_question_import', { rows })
          if (error) throw error
          setDuplicates(data ?? [])
          setPreview(rows)
        } catch (error) {
          setError(explain(error))
        } finally {
          setPending(false)
        }
      }} />
    </div>
    {preview.length > 0 && <>
      <p>{preview.length} questions in this file.</p>
      {duplicates.length > 0 && <p role="alert" className="text-red-700">Questions already exist for CSV records {duplicates.join(", ")}.</p>}
      <ul className="max-h-52 space-y-1 overflow-auto rounded border p-3 text-sm">
        {preview.map((row, index) => <li key={index}>{String(row.statement)} · {String(row.question_type)} · {String(row.difficulty)}</li>)}
      </ul>
      <Button disabled={pending || duplicates.length > 0} onClick={() => void commit()}>Import {preview.length} questions</Button>
    </>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>
}

function initialDate(value: unknown) {
  if (typeof value !== 'string' || !value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

const lookupQueries: Record<string, string> = {
  packages: 'id,title', studio_assets: 'id,title', studio_material: 'id,title', curriculum_categories: 'id,title', companies: 'id,name', batches: 'id,title', topics: 'id,title',
  company_roles: 'id,title,hiring_year,drive_name,companies(name)',
  recruitment_stages: 'id,title,stage_order,company_roles(title,hiring_year,drive_name,companies(name))',
}

function lookupLabel(row: Row): string {
  const parent = (row.company_roles ?? row.companies) as Row | null
  return [parent && lookupLabel(parent), row.stage_order, row.title ?? row.name, row.hiring_year, row.drive_name].filter(Boolean).join(' · ')
}

function RecordLookup({ name, table, label, value, required }: { name: string; table: string; label: string; value: unknown; required?: boolean }) {
  const [result, setResult] = useState<{ rows: Row[]; error?: string }>()
  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    void supabase.from(table).select(lookupQueries[table]).order('id').abortSignal(abort.signal).then(({ data, error }) => {
      if (!abort.signal.aborted) setResult({ rows: (data ?? []) as unknown as Row[], error: error?.message })
    })
    return () => abort.abort()
  }, [table])
  if (!result || result.error) return <p role={result?.error ? 'alert' : 'status'}>{result?.error ?? `Loading ${label.toLowerCase()} choices…`}</p>
  return <label className="text-sm font-semibold">{label}
    <select className={fieldClass} name={name} required={required} defaultValue={String(value ?? '')}>
      <option value="">Select {label.toLowerCase()}</option>
      {result.rows.slice().sort((a, b) => lookupLabel(a).localeCompare(lookupLabel(b))).map((row) =>
        <option key={String(row.id)} value={String(row.id)}>{lookupLabel(row)}</option>)}
    </select>
  </label>
}

function RecordForm({ resource, row, onSave, onCancel }: {
  resource: Resource
  row: Row
  onSave: (values: Row) => Promise<void>
  onCancel: () => void
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const data = new FormData(event.currentTarget)
    if (resource.fields.some((field) => field.lookup && !data.has(field.key))) {
      setError('Wait for all catalogue choices to load before saving.')
      return
    }
    setPending(true)
    setError('')
    try {
      const payload: Row = {}
      for (const field of resource.fields) {
        if (!data.has(field.key) && (field.type !== 'boolean' || (resource.table === 'companies' && field.key === 'is_published' && row.archived_at))) continue
        const value = String(data.get(field.key) ?? '').trim()
        if (field.required && value === '') throw new Error(`${field.label} is required.`)
        if (field.type === 'json' && value) {
          try { payload[field.key] = JSON.parse(value) }
          catch { throw new Error(`${field.label} contains invalid JSON.`) }
        } else if (field.type === 'boolean') payload[field.key] = data.has(field.key)
        else if (value === '') payload[field.key] = null
        else if (field.type === 'number') payload[field.key] = Number(value)
        else if (field.type === 'date') payload[field.key] = new Date(value).toISOString()
        else if (field.type === 'url') {
          if (!['http:', 'https:'].includes(new URL(value).protocol)) throw new Error('Enter an HTTP or HTTPS website.')
          payload[field.key] = value
        } else payload[field.key] = value
      }
      if (resource.table === 'questions' && row.id) payload.id = row.id
      await onSave(payload)
    } catch (error) {
      setError(explain(error))
    } finally {
      setPending(false)
    }
  }

  return <form className="my-4 grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2" onSubmit={submit}>
    <h2 className="font-semibold sm:col-span-2">{Object.keys(row).length ? 'Edit record' : 'Add record'}</h2>
    {resource.table==='access_samples'?<SamplePicker initial={String(row.feature??'aptitude')} resource={String(row.resource??'')}/>:resource.fields.map((field) => {
      const value = row[field.key] ?? field.initial
      const locked = Object.keys(row).length > 0 && (resource.key?.includes(field.key) || (resource.table==='packages'&&field.key==='code'))
      if (field.lookup) return <RecordLookup key={field.key} name={field.key} table={field.lookup} label={field.label} value={value} required={field.required} />
      if (field.type === 'boolean') return <label key={field.key} className="flex min-h-10 items-center gap-2">
        <input name={field.key} type="checkbox" defaultChecked={Boolean(value)} disabled={resource.table === 'companies' && field.key === 'is_published' && Boolean(row.archived_at)} />{field.label}
      </label>
      if (field.choices) return <label key={field.key} className="text-sm font-semibold">{field.label}
        <select className={fieldClass} name={field.key} defaultValue={String(value ?? field.choices[0])}>
          {field.choices.map((choice) => <option key={choice} value={choice}>{pretty(choice)}</option>)}
        </select>
      </label>
      if (field.type === 'json' || field.type === 'textarea') return <label key={field.key} className="text-sm font-semibold sm:col-span-2">
        {field.label}
        <textarea className={fieldClass} name={field.key} rows={3} required={field.required} defaultValue={value === undefined ? '' : field.type === 'json' ? JSON.stringify(value, null, 2) : String(value)} />
        {field.hint && <span className="mt-1 block break-words text-xs font-normal text-muted">{field.hint}</span>}
      </label>
      return <TextField key={field.key} label={field.label} name={field.key} required={field.required} disabled={locked}
        type={field.type === 'date' ? 'datetime-local' : field.type ?? 'text'} step={field.type === 'number' ? 'any' : undefined}
        defaultValue={field.type === 'date' ? initialDate(value) : String(value ?? '')} />
    })}
    {error && <p role="alert" className="text-red-700 sm:col-span-2">{error}</p>}
    <div className="flex gap-2 sm:col-span-2">
      <Button type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save'}</Button>
      <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>Cancel</Button>
    </div>
  </form>
}

function withQuestionDetails(row: Row): Row {
  const options = row.question_options as { display_order: number; option_key: string; option_text: string }[] | undefined
  const cases = row.question_test_cases as { display_order: number; input: string; expected_output: string; is_sample: boolean }[] | undefined
  const answer = row.question_answer_keys as { answer_config: unknown } | null | undefined
  return {
    ...row,
    options: options?.slice().sort((a, b) => a.display_order - b.display_order).map(({ option_key, option_text }) => ({ option_key, option_text })) ?? [],
    answer_config: answer?.answer_config ?? null,
    test_cases: cases?.slice().sort((a, b) => a.display_order - b.display_order).map(({ input, expected_output, is_sample }) => ({ input, expected_output, is_sample })) ?? [],
  }
}

export function Records({ resource }: { resource: Resource }) {
  const [rows, setRows] = useState<Row[]>([])
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [difficulty, setDifficulty] = useState('')
  const [newest, setNewest] = useState(false)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [edit, setEdit] = useState<Row | null>(null)
  const [error, setError] = useState('')
  const [resultKey, setResultKey] = useState('')
  const [changing, setChanging] = useState(false)
  const question = resource.table === 'questions'
  const company = resource.table === 'companies'
  const canDelete = ['studio_material','studio_presets','studio_questions','access_samples','curriculum_categories', 'companies', 'company_roles', 'recruitment_stages', 'recruitment_stage_topics'].includes(resource.table)
  const keys = resource.key ?? ['id']
  const requestKey = JSON.stringify([search, difficulty, newest, page, revision])
  const busy = resultKey !== requestKey
  const refresh = () => setRevision((value) => value + 1)

  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    const select = question ? '*,question_options(option_key,option_text,display_order),question_answer_keys(answer_config),question_test_cases(display_order,input,expected_output,is_sample)' : '*'
    let query = supabase.from(resource.table).select(select, { count: 'exact' })
    if (search) query = query.ilike(resource.search, '%' + search.replace(/[\\%_]/g, '\\$&') + '%')
    if (difficulty) query = query.eq('difficulty', difficulty)
    query = query.order(newest ? 'created_at' : resource.columns[0], { ascending: !newest })
    for (const key of resource.key ?? ['id']) query = query.order(key)
    void query.range(page * pageSize, (page + 1) * pageSize - 1).abortSignal(abort.signal).then(({ data, count, error }) => {
      if (abort.signal.aborted) return
      setRows((data ?? []) as unknown as Row[])
      setCount(count ?? 0)
      setError(error?.message ?? '')
      setResultKey(requestKey)
    })
    return () => abort.abort()
  }, [difficulty, newest, page, question, requestKey, resource, search])

  async function save(values: Row) {
    if (!supabase || !edit) return
    if (resource.table==='memberships') {
      const result=await supabase.rpc('grant_membership',{student:values.student_id,plan:values.package_id})
      if(result.error)throw result.error
    } else if (question) {
      const result = await supabase.rpc('admin_save_question', { payload: values })
      if (result.error) throw result.error
    } else if (Object.keys(edit).length) {
      let query = supabase.from(resource.table).update(values)
      for (const key of keys) query = query.eq(key, edit[key])
      const result = await query.select(keys.join(',')).single()
      if (result.error) throw result.error
    } else {
      const result = await supabase.from(resource.table).insert(values)
      if (result.error) throw result.error
    }
    setEdit(null)
    refresh()
  }

  async function changeQuestion(row: Row, remove: boolean) {
    if (!supabase || changing) return
    if (!window.confirm(remove ? 'Permanently delete this question? Questions with practice history must be archived.' : 'Archive this question and remove it from new practice sessions?')) return
    setChanging(true)
    setError('')
    const query = supabase.from('questions')
    const operation = remove ? query.delete() : query.update({ is_published: false, verification_status: 'archived' })
    try {
      const result = await operation.eq('id', row.id).select('id').single()
      if (result.error) throw result.error
      setEdit(null)
      if (rows.length === 1 && page > 0 && remove) setPage(page - 1)
      refresh()
    } catch (error) {
      setError(explain(error))
    } finally {
      setChanging(false)
    }
  }

  async function changeCatalogue(row: Row, action: 'archive' | 'restore' | 'delete') {
    if (!supabase || changing || !window.confirm(
      action === 'delete' ? 'Permanently delete this record? Linked content and assessment history block deletion.'
        : action === 'archive' ? 'Archive this company and hide its preparation path?' : 'Restore and publish this company?',
    )) return
    setChanging(true)
    setError('')
    try {
      const table = supabase.from(resource.table)
      const operation = action === 'delete' ? table.delete() : table.update({
        archived_at: action === 'archive' ? new Date().toISOString() : null,
        is_published: action === 'restore',
      })
      const { error } = await operation.eq('id', row.id).select('id').single()
      if (error?.code === '23503') throw new Error('This record is still linked to roles, rounds, preparation topics, questions, or assessments.')
      if (error) throw error
      setEdit(null)
      if (action === 'delete' && page > 0 && rows.length === 1) setPage(page - 1)
      refresh()
    } catch (cause) {
      setError(explain(cause))
    } finally {
      setChanging(false)
    }
  }

  return <>
    {question && <QuestionImport onSaved={refresh} />}
    <div className="flex flex-wrap items-end gap-3">
      {resource.search && <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); setSearch(term.trim()); setPage(0) }}>
        <TextField label={`Search ${resource.title.toLowerCase()}`} value={term} maxLength={200} onChange={(event) => setTerm(event.target.value)} />
        <Button type="submit" variant="secondary">Search</Button>
      </form>}
      {question && <>
        <label className="text-sm font-semibold">Difficulty
          <select className={fieldClass} value={difficulty} onChange={(event) => { setDifficulty(event.target.value); setPage(0) }}>
            <option value="">All</option><option>easy</option><option>medium</option><option>hard</option>
          </select>
        </label>
        <label className="text-sm font-semibold">Sort by
          <select className={fieldClass} value={String(newest)} onChange={(event) => { setNewest(event.target.value === 'true'); setPage(0) }}>
            <option value="false">Question</option><option value="true">Newest</option>
          </select>
        </label>
        <Button variant="secondary" disabled={busy || !rows.length} onClick={() => downloadQuestions(rows.map(withQuestionDetails))}>Export current page</Button>
      </>}
      {!['platform_config','feature_limits'].includes(resource.table)&&<Button onClick={() => setEdit({})}>Add record</Button>}
      {!question&&<Button variant="secondary" onClick={()=>setNewest(!newest)}>{newest?'Sort by first column':'Newest first'}</Button>}
    </div>
    {edit && <RecordForm key={keys.map((key) => edit[key]).join('-')} resource={resource} row={edit} onSave={save} onCancel={() => setEdit(null)} />}
    {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
    {busy ? <p role="status" className="mt-4">Loading records…</p> : rows.length === 0 ? <p className="mt-4">No records found.</p> :
      <div className="mt-4 overflow-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead><tr>{resource.columns.map((column) => <th scope="col" key={column} className="p-3 capitalize">{pretty(column)}</th>)}<th scope="col" className="p-3">Actions</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={keys.map((key) => row[key]).join(':')} className="border-t">
            {resource.columns.map((column) => <td key={column} className="max-w-80 break-words p-3">{String(row[column] ?? '—')}</td>)}
            <td className="p-3">
              <div className="flex flex-wrap gap-1">
                {resource.table==='memberships'?(!row.revoked&&<>
                {row.expires!=='infinity'&&<form className="flex gap-2" onSubmit={async e=>{
                  e.preventDefault()
                  const expiry=new Date(String(new FormData(e.currentTarget).get('expiry'))).toISOString()
                  if(!confirm('Set membership expiry to '+expiry+'?'))return
                  const r=await supabase!.from('memberships').update({expires:expiry}).eq('id',row.id).select('id').single()
                  if(r.error)setError(r.error.message)
                  else refresh()
                }}>
                  <input aria-label="New expiry" type="datetime-local" name="expiry" required defaultValue={initialDate(row.expires)}/>
                  <Button variant="secondary">Set expiry</Button>
                </form>}
                <Button variant="ghost" onClick={async()=>{
                  if(!confirm('Revoke this pass immediately?'))return
                  const r=await supabase!.from('memberships').update({revoked:new Date().toISOString()}).eq('id',row.id).select('id').single()
                  if(r.error)setError(r.error.message)
                  else refresh()
                }}>Revoke</Button></>):<Button variant="ghost" disabled={changing} onClick={() => setEdit(question ? withQuestionDetails(row) : row)}>Edit</Button>}
                {resource.table.startsWith('studio_')&&<details><summary>Preview</summary><pre className="max-w-60 whitespace-pre-wrap break-all">{JSON.stringify(row,null,2)}</pre></details>}
                {company && <Button variant="ghost" disabled={changing} onClick={() => void changeCatalogue(row, row.archived_at ? 'restore' : 'archive')}>{row.archived_at ? 'Restore' : 'Archive'}</Button>}
                {canDelete && (!company || Boolean(row.archived_at)) && <Button variant="ghost" disabled={changing} onClick={() => void changeCatalogue(row, 'delete')}>Delete permanently</Button>}
                {question && <>
                  <Button variant="ghost" disabled={changing} onClick={() => void changeQuestion(row, false)}>Archive</Button>
                  <Button variant="ghost" disabled={changing} onClick={() => void changeQuestion(row, true)}>Delete</Button>
                </>}
              </div>
              {row.id !== undefined && <code className="block max-w-40 break-all text-xs">{String(row.id)}</code>}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    <Pagination page={page} count={count} busy={busy} onPage={setPage} />
  </>
}

export function Pagination({ page, count, busy, onPage }: { page: number; count: number; busy: boolean; onPage: (page: number) => void }) {
  if (count <= pageSize && !page) return null
  return <nav className="mt-4 flex flex-wrap items-center gap-3" aria-label="Pages">
    <Button variant="secondary" disabled={busy || !page} onClick={() => onPage(page - 1)}>Previous</Button>
    <span>Page {page + 1} of {Math.max(1, Math.ceil(count / pageSize))}</span>
    <Button variant="secondary" disabled={busy || (page + 1) * pageSize >= count} onClick={() => onPage(page + 1)}>Next</Button>
  </nav>
}
