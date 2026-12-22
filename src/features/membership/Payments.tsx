import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'

type Order = {
  id: string
  status: string
  amount: number
  created_at: string
  title: string
  reference?: string
  refund?: string
  student: string
  payment?: string
  provider_order: string
  deliveries: number
}
export default function Payments({ staff = false }: { staff?: boolean }) {
  const [filter, setFilter] = useState('')
  const [page, go] = useState(0)
  const [data, set] = useState<{ orders: Order[]; net: number }>()
  const [error, say] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    void supabase!
      .rpc('payment_history', { staff, filter_status: filter, page_number: page })
      .abortSignal(abort.signal)
      .then((r) => {
        if (abort.signal.aborted) return
        set(r.data)
        say(r.error?.message ?? '')
      })
    return () => abort.abort()
  }, [page, filter, staff])
  return (
    <section className="space-y-4 rounded-2xl border bg-white p-5">
      <h2 className="text-xl font-bold">{staff ? 'Test payment reconciliation' : 'My purchases'}</h2>
      <p>Checkout disabled · No real money is collected.</p>
      {staff && data && <p>Net captured across all filters · ₹{(data.net / 100).toFixed(2)} simulated</p>}
      <select
        className="rounded-xl border p-2"
        aria-label="Payment status"
        value={filter}
        onChange={(e) => {
          go(0)
          setFilter(e.target.value)
        }}
      >
        {['', 'pending', 'captured', 'failed', 'refunded', 'review'].map((v) => (
          <option key={v} value={v}>
            {v || 'All orders'}
          </option>
        ))}
      </select>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading records…</p>
      ) : !data.orders.length ? (
        <p>No matching orders.</p>
      ) : (
        data.orders.map((o) => (
          <article className="break-all rounded-xl border p-4 text-sm" key={o.id}>
            <strong>
              {o.title} · ₹{(o.amount / 100).toFixed(2)} · {o.status} (test)
            </strong>
            <p>
              {new Date(o.created_at).toLocaleString()} · {o.id}
            </p>
            {staff && (
              <p>
                Student {o.student} · {o.deliveries} verified events
              </p>
            )}
            <p>
              {o.provider_order} · {o.payment} {o.reference}
            </p>
            {o.refund && <p>Refund {o.refund}</p>}
          </article>
        ))
      )}
      <div className="flex gap-3">
        <Button variant="ghost" disabled={page === 0} onClick={() => go(page - 1)}>
          Previous
        </Button>
        <Button variant="ghost" disabled={data?.orders.length !== 20} onClick={() => go(page + 1)}>
          Next
        </Button>
      </div>
    </section>
  )
}
