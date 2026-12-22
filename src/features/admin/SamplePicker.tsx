import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { labels } from '../membership/access'

const fieldClass = 'mt-2 block w-full rounded-lg border bg-white p-2 text-sm'

type Choice = { id: string; label: string }
export function SamplePicker({ initial, resource }: { initial: string; resource: string }) {
  const [feature, select] = useState(initial)
  const [term, search] = useState('')
  const [results, list] = useState<Choice[]>([])
  const [error, say] = useState('')
  const [chosen, choose] = useState(resource)
  useEffect(() => {
    const abort = new AbortController()
    const handle = setTimeout(() => {
      void supabase!
        .rpc('sample_choices', { module_name: feature, term })
        .abortSignal(abort.signal)
        .then((r) => {
          if (abort.signal.aborted) return
          list(r.data ?? [])
          say(r.error?.message ?? '')
        })
    }, 200)
    return () => {
      clearTimeout(handle)
      abort.abort()
    }
  }, [feature, term])
  return (
    <fieldset className="col-span-full min-w-0 space-y-4">
      <legend className="font-bold">Choose published content</legend>
      <label className="block">
        Feature
        <select
          name="feature"
          className={fieldClass}
          value={feature}
          onChange={(e) => {
            select(e.target.value)
            choose('')
            search('')
            list([])
          }}
        >
          {Object.entries(labels)
            .filter(([f]) => !['interview', 'analytics'].includes(f))
            .map(([f, label]) => (
              <option key={f} value={f}>
                {label}
              </option>
            ))}
        </select>
      </label>
      <p className="text-sm text-muted">
        Selecting samples replaces the automatic selection for this feature across all limited plans. Removing
        the last sample restores automatic selection.
      </p>
      <label className="block">
        Find by title, prompt or ID
        <input
          type="search"
          className={fieldClass}
          maxLength={100}
          value={term}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <label className="block">
        Published resource
        <select
          name="resource"
          className={fieldClass}
          required
          value={chosen}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Select one of up to 50 matches</option>
          {chosen && !results.some((r) => r.id === chosen) && <option value={chosen}>{chosen}</option>}
          {results.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label} · {r.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  )
}
