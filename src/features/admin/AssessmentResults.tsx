import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { supabase } from '../../lib/supabase'
import { Pagination } from './Records'

type Result = {
  id: string
  assessment_id: string
  student_id: string
  title: string
  score: number
  max_score: number
  completed_at: string
}

export function AssessmentResults() {
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [result, setResult] = useState<{ key: string; rows: Result[]; count: number; error?: string }>()
  const key = JSON.stringify([page, search])
  const loading = result?.key !== key
  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    let query = supabase.from('admin_mock_results').select('id,assessment_id,student_id,title,score,max_score,completed_at', { count: 'exact' })
    if (search) query = query.ilike('title', '%' + search.replace(/[\\%_]/g, '\\$&') + '%')
    void query.order('completed_at', { ascending: false }).order('id').range(page * 20, page * 20 + 19)
      .abortSignal(abort.signal).then(({ data, count, error }) => {
        if (!abort.signal.aborted) setResult({ key, rows: data ?? [], count: count ?? 0, error: error?.message })
      })
    return () => abort.abort()
  }, [key, page, search])

  return <section className="mt-10">
    <h2 className="mb-4 text-xl font-semibold">Completed mock results</h2>
    <form className="mb-4 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); setSearch(term.trim()); setPage(0) }}>
      <TextField label="Filter results by test title" value={term} maxLength={200} onChange={(event) => setTerm(event.target.value)} />
      <Button variant="secondary" type="submit">Search results</Button>
    </form>
    {loading ? <p role="status">Loading results…</p> : result.error ? <p role="alert">{result.error}</p>
      : result.rows.length === 0 ? <p>No matching results.</p> : <ul className="divide-y rounded-xl border bg-white">
        {result.rows.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
          <div className="min-w-0">
            <h3 className="font-semibold">{row.title}</h3>
            <p className="text-sm">{new Date(row.completed_at).toLocaleString()}</p>
            <p className="break-all text-xs">Student {row.student_id} · Assessment {row.assessment_id}</p>
          </div>
          <strong>{row.score}/{row.max_score}</strong>
        </li>)}
      </ul>}
    <Pagination page={page} count={result?.count ?? 0} busy={loading} onPage={setPage} />
  </section>
}
