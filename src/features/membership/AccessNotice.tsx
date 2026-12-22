import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

export function AccessNotice({ feature, batch }: { feature: string; batch?: string }) {
  const [status, set] = useState<{
    paused: boolean
    full: boolean
    plans: string[]
    remaining?: Record<string, number>
  }>()
  useEffect(() => {
    const abort = new AbortController()
    void supabase
      ?.rpc('access_notice', { module_name: feature, batch_id: batch ?? null })
      .abortSignal(abort.signal)
      .then(({ data }) => {
        if (!abort.signal.aborted && typeof data?.full === 'boolean') set(data)
      })
    return () => abort.abort()
  }, [feature, batch])
  if (!status) return null
  const exhausted = Object.values(status.remaining ?? {}).includes(0)
  if (status.full && !exhausted) return null
  return (
    <aside className="mb-5 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm">
      {status.paused ? (
        'New starts are paused for maintenance.'
      ) : (
        <>
          {exhausted ? 'Plan quota exhausted. ' : 'Limited access. '}
          {!status.full && status.plans.length > 0 && 'Full access with ' + status.plans.join(' or ') + '. '}
          <Link className="font-semibold text-brand underline" to="/plans">
            View plans
          </Link>
        </>
      )}
    </aside>
  )
}
