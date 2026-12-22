import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import type { Entry, Feedback, Turn } from './contracts'

export function Transcript({ turns }: { turns: Turn[] }) {
  return (
    <ol className="space-y-3">
      {turns.map((turn, i) => (
        <li
          key={i}
          className={
            'whitespace-pre-wrap rounded-xl p-4 ' +
            (turn.speaker === 'student' ? 'ml-5 bg-blue-50' : 'mr-5 bg-slate-100')
          }
        >
          <strong className="mb-1 block text-xs uppercase tracking-wide text-brand">
            {turn.speaker === 'student' ? 'You' : 'Interviewer'}
          </strong>
          {turn.text}
        </li>
      ))}
    </ol>
  )
}
export function Report({ report, turns }: { report?: Feedback | null; turns: Turn[] }) {
  return (
    <div className="space-y-3">
      {report && (
        <>
          <h3 className="text-xl font-bold">Practice score · {report.score}/100</h3>
          <p>
            AI feedback · {report.rubric} · Equal average of observed categories. Practice feedback only.
            Employers do not use this report to make hiring decisions.
          </p>
          <p>{report.summary}</p>
          <p>
            Stronger areas ·{' '}
            {report.dimensions
              .filter((r) => r.score >= 75)
              .map((r) => r.name)
              .join(', ') || 'More evidence needed'}
          </p>
          <p>
            Focus next ·{' '}
            {report.dimensions
              .filter((r) => r.score < 75)
              .map((r) => r.name)
              .join(', ') || 'Practise harder follow-ups'}
          </p>
          {report.dimensions.map((row) => (
            <section key={row.name} className="rounded-lg border p-3">
              <strong>
                {row.name} · {row.score}
              </strong>
              <blockquote className="my-2 text-muted">“{row.evidence}”</blockquote>
              {row.improvement}
            </section>
          ))}
          <h4 className="font-bold">Next steps</h4>
          <ul className="list-inside list-disc">
            {report.nextSteps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-4 font-medium text-brand">
            <Link to="/studio">Rehearse communication</Link>
            <Link to="/arena">Practise coding</Link>
          </div>
          <Link className="block text-brand underline" to="/my-batches">
            Review your practice topics
          </Link>
        </>
      )}
      {!!turns.length && (
        <button
          className="font-semibold text-brand underline"
          onClick={() => {
            const a = document.createElement('a')
            a.href = URL.createObjectURL(
              new Blob([JSON.stringify({ report, turns }, null, 2)], { type: 'application/json' }),
            )
            a.download = 'interview-practice.json'
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 1000)
          }}
        >
          Download transcript and feedback
        </button>
      )}
    </div>
  )
}
export function History() {
  const [now] = useState(() => Date.now())
  const [rows, set] = useState<Entry[]>([])
  const [notice, say] = useState('Loading history…')
  useEffect(() => {
    void supabase
      ?.from('interview_sessions')
      .select('id,started_at,expires_at,context,status,turns,report')
      .order('started_at', { ascending: false })
      .limit(35)
      .then(({ data, error }) => {
        set(data ?? [])
        say(
          error ? 'History unavailable. Check interview setup.' : data?.length ? '' : 'No recent interviews.',
        )
      })
  }, [])
  return (
    <section className="mt-6 space-y-3">
      <h2 className="text-xl font-semibold">Last seven days</h2>
      {notice && <p>{notice}</p>}
      {rows.map((row) => (
        <details className="space-y-3 rounded-xl border bg-white p-4" key={row.id}>
          <summary className="cursor-pointer">
            {new Date(row.started_at).toLocaleString()} ·{' '}
            {[row.context?.company, row.context?.role, row.context?.stage].filter(Boolean).join(' / ')} ·{' '}
            {row.report ? row.report.score + '/100' : row.status + ' · unscored'}
          </summary>
          <Report report={row.report} turns={row.turns} />
          <Transcript turns={row.turns} />
          {(row.status !== 'active' || Date.parse(row.expires_at) <= now) && (
            <button
              className="text-red-700 underline"
              onClick={async () => {
                if (!confirm('Delete this transcript and feedback? Daily usage is still counted.')) return
                const result = await supabase!.rpc('erase_interview', { target: row.id })
                if (result.error) say('Could not delete this interview.')
                else set(rows.filter((r) => r.id !== row.id))
              }}
            >
              Delete interview
            </button>
          )}
        </details>
      ))}
    </section>
  )
}
