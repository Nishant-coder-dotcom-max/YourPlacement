import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

// No HTTP endpoint, keys, live URLs or default provider. Instantiate only in an isolated fixture.
function signed(raw, secret, signature) {
  if (
    !Buffer.isBuffer(raw) ||
    raw.length > 65536 ||
    !Buffer.isBuffer(secret) ||
    secret.length < 32 ||
    typeof signature !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(signature)
  )
    throw Error('Invalid signature input')
  const expected = createHmac('sha256', secret).update(raw).digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw Error('Invalid signature')
  return JSON.parse(raw.toString('utf8'))
}
export function localProvider(secret) {
  const ledger = new Map()
  return {
    register(order) {
      if (!order.provider_order.startsWith('test_') || order.currency !== 'INR') throw Error('Test orders only')
      if (ledger.has(order.id)) return
      ledger.set(order.id, {
        order: order.id,
        providerOrder: order.provider_order,
        amount: order.amount,
        currency: 'INR',
        method: 'upi',
        payment: 'test_pay_' + randomUUID(),
        status: 'pending',
      })
    },
    simulate(id, status) {
      if (!ledger.has(id)) throw Error('Unknown order')
      const payment = { ...ledger.get(id), status }
      ledger.set(id, payment)
      const raw = Buffer.from(JSON.stringify({ ...payment, event: randomUUID(), at: Date.now() }))
      return { raw, signature: createHmac('sha256', secret).update(raw).digest('hex') }
    },
    verify(raw, signature) {
      const e = signed(raw, secret, signature)
      if (!Number.isSafeInteger(e.at) || Math.abs(Date.now() - e.at) > 300000) throw Error('Stale delivery')
      return e
    },
    async fetch(id) {
      return ledger.get(id)
    },
  }
}
export async function reconcile(provider, delivery, apply) {
  const e = provider.verify(delivery.raw, delivery.signature)
  const record = await provider.fetch(e.order)
  if (
    !record ||
    e.method !== 'upi' ||
    e.currency !== 'INR' ||
    !Number.isSafeInteger(e.amount) ||
    e.amount <= 0 ||
    !['pending', 'failed', 'captured', 'refunded'].includes(e.status) ||
    ['order', 'providerOrder', 'amount', 'currency', 'method', 'payment', 'status'].some((k) => record[k] !== e[k])
  )
    throw Error('Provider reconciliation required')
  return apply({ ...record, event: e.event })
}

// Parse a future verified Razorpay delivery for manual review only. Never routes to settlement.
export function inspectRazorpay(raw, signature, secret) {
  const event = signed(raw, secret, signature)
  const p = event.payload?.payment?.entity
  if (
    !p?.order_id ||
    !p.id ||
    p.currency !== 'INR' ||
    p.method !== 'upi' ||
    !Number.isSafeInteger(p.amount) ||
    p.amount <= 0
  )
    throw Error('Unexpected payment')
  return {
    providerOrder: p.order_id,
    payment: p.id,
    reference: p.acquirer_data?.rrn ?? null,
    amount: p.amount,
    status: p.status,
    needsReconciliation: true,
  }
}
