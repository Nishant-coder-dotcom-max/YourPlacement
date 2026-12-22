import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { api, type Job } from '../arena/api'
import { History, Summary, Cases, Block } from '../arena/Results'
import { Button } from '../../components/ui/Button'

type Mock = {
  assessment_id: string
  title: string
  completed_at: string | null
  score: number
  max_score: number
}

export default function ActivityHistory() {
  const [jobs, show] = useState<Job[]>([])
  const [detail, view] = useState<Job>()
  const [tests, list] = useState<Mock[]>([])
  const [offset, page] = useState(0)
  const [error, say] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    let live = true
    void api<Job[]>('history')
      .then((data) => {
        if (live) show(data)
      })
      .catch(() => {
        if (live) say('Execution history unavailable.')
      })
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    void supabase!
      .rpc('my_mock_history', { page_offset: offset })
      .abortSignal(abort.signal)
      .then((r) => {
        if (abort.signal.aborted) return
        if (r.error) say('Assessment history unavailable.')
        else list(r.data)
      })
    return () => abort.abort()
  }, [offset])
  async function inspect(id: string) {
    wait(true)
    try {
      view((await api<Job[]>('job', { id }))[0])
    } catch {
      say('Execution details unavailable.')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="space-y-4 rounded-3xl border bg-white p-5">
      <h2 className="text-xl font-bold">Practice history</h2>
      {error && <p role="alert">{error}</p>}
      <details>
        <summary className="cursor-pointer font-semibold">Mock assessments</summary>
        {tests.map((m) => (
          <Link
            className="block border-t py-3 text-brand"
            key={m.assessment_id}
            to={'/assessments/' + m.assessment_id}
          >
            {m.title} · {m.completed_at ? m.score + ' / ' + m.max_score : 'Resume'}
          </Link>
        ))}
        {!tests.length && <p className="py-2">No attempts on this page.</p>}
        {offset > 0 && (
          <Button variant="ghost" onClick={() => page(offset - 20)}>
            Previous
          </Button>
        )}
        {tests.length === 20 && (
          <Button variant="ghost" onClick={() => page(offset + 20)}>
            Next
          </Button>
        )}
      </details>
      <details>
        <summary className="cursor-pointer font-semibold">Recent coding executions</summary>
        <div className="arena mt-3 max-h-96 overflow-auto">
          {detail ? (
            <>
              <Button variant="secondary" onClick={() => view(undefined)}>
                Back to executions
              </Button>
              <Summary j={detail} />
              <Block label="Source" value={detail.source ?? ''} />
              {!!detail.samples?.length && <Cases samples={detail.samples} j={detail} />}
            </>
          ) : (
            <History jobs={jobs} view={inspect} disabled={busy} />
          )}
        </div>
      </details>
    </section>
  )
}
