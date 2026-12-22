import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'
import { labels, level, type Plan } from '../membership/access'

type Counts = { total: number; active: number; upgrades: number; expired: number }
export function PlanMatrix() {
  const [plans, set] = useState<Plan[]>([])
  const [counts, stats] = useState<Record<string, Counts>>({})
  const [message, say] = useState('')
  const [busy, wait] = useState(false)
  const [version, reload] = useState(0)
  useEffect(() => {
    let live = true
    void Promise.all([
      supabase!.from('packages').select('*').order('display_order'),
      supabase!.rpc('plan_statistics'),
    ]).then(([p, c]) => {
      if (!live) return
      if (p.error || c.error) say(p.error?.message || c.error?.message || 'Unable to load plans')
      else {
        set(p.data as Plan[])
        stats(c.data)
      }
    })
    return () => {
      live = false
    }
  }, [version])
  async function save(event: React.FormEvent<HTMLFormElement>, p: Plan) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const features = Object.keys(labels).filter((f) => values.get(f) === 'full')
    const limited = Object.keys(labels).filter((f) => values.get(f) === 'limited')
    const quotas: Plan['quotas'] = {}
    for (const [key, n] of values) {
      const [f, period] = key.split('.')
      if (period && n !== '') {
        quotas[f] ??= {}
        quotas[f][period] = Number(n)
      }
    }
    wait(true)
    const r = await supabase!
      .from('packages')
      .update({ features, limited, quotas })
      .eq('id', p.id)
      .eq('revision', p.revision)
      .select('revision')
      .single()
    if (r.error) say('Save failed. Refresh and check for concurrent edits. ' + r.error.message)
    else {
      set((all) =>
        all.map((a) => (a.id === p.id ? { ...p, features, limited, quotas, revision: r.data.revision } : a)),
      )
      say(p.title + ' saved for new enrollments.')
    }
    wait(false)
  }
  return (
    <section className="my-6 min-w-0 rounded-2xl border bg-white p-4">
      <h2 className="text-xl font-bold">Plan access matrix</h2>
      <p className="my-2 text-sm text-muted">
        Save each column separately. Existing terms stay in place. Blank limits inherit the defaults. Periods
        use UTC. Service limits always apply.
      </p>
      <div className="overflow-auto">
        <div className="flex min-w-max gap-3">
          <div className="sticky left-0 z-10 bg-white text-sm font-semibold">
            <div className="flex h-32 items-end pb-2">Feature</div>
            {Object.entries(labels).map(([f, name]) => (
              <div key={f} className="flex h-12 items-center border-t pr-2">
                {name}
              </div>
            ))}
          </div>
          {plans.map((p) => {
            const c = counts[p.id]
            return (
              <form key={p.revision} className="w-48" onSubmit={(e) => save(e, p)}>
                <div className="h-32 text-sm">
                  <h3 className="truncate font-bold text-brand" title={p.title}>
                    {p.title}
                  </h3>
                  {c && (
                    <p className="mt-2">
                      {c.active} active · {c.total} total
                      <br />
                      {c.upgrades} upgrades
                      <br />
                      {c.expired} expired
                    </p>
                  )}
                </div>
                {Object.entries(labels).map(([f, name]) => (
                  <div className="flex h-12 items-center border-t" key={f}>
                    <select
                      className="w-full rounded-lg border p-1"
                      name={f}
                      aria-label={p.title + ' ' + name}
                      defaultValue={level(p, f)}
                    >
                      <option value="disabled">Disabled</option>
                      <option value="limited">Limited</option>
                      <option value="full">Full</option>
                    </select>
                  </div>
                ))}
                <details className="my-3 text-sm">
                  <summary className="cursor-pointer font-semibold">Usage limits</summary>
                  {Object.entries(labels)
                    .filter(([f]) => f !== 'analytics')
                    .map(([f, name]) => (
                      <fieldset key={f} className="mt-3 space-y-1">
                        <legend className="font-bold">{name}</legend>
                        {[
                          'hour',
                          'day',
                          'week',
                          'month',
                          'attempts',
                          ...(f === 'interview' ? ['minutes'] : []),
                        ].map((period) => (
                          <label key={period} className="flex items-center justify-between">
                            {period === 'attempts' ? 'All time' : period}
                            <input
                              className="w-24 rounded border p-1"
                              type="number"
                              name={f + '.' + period}
                              min="0"
                              max={period === 'minutes' ? 60 : 999999}
                              defaultValue={p.quotas[f]?.[period]}
                            />
                          </label>
                        ))}
                      </fieldset>
                    ))}
                </details>
                <Button className="w-full" disabled={busy}>
                  Save {p.title}
                </Button>
              </form>
            )
          })}
        </div>
      </div>
      <p className="mt-3 text-sm" role="status">
        {message}
      </p>
      <Button variant="ghost" disabled={busy} onClick={() => reload((v) => v + 1)}>
        Refresh matrix
      </Button>
    </section>
  )
}
