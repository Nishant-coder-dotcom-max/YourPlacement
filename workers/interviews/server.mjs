import { InterviewChannel, reconnect } from './channel.mjs'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { lookup } from 'node:dns/promises'
import { createClient } from '@supabase/supabase-js'
import { WebSocketServer } from 'ws'
import { provider } from './gemini.mjs'
import { context, runSession, quota, quotaMessage } from './session.mjs'
import { readSupabaseConfig, supabaseFetch } from './supabase-transport.mjs'

const env = process.env
// Node gives inherited shell variables precedence over --env-file.
if (process.execArgv.includes('--env-file=.env.local')) {
  const local = parseEnv(readFileSync('.env.local', 'utf8'))
  if (local.VITE_SUPABASE_URL && local.VITE_SUPABASE_URL !== env.VITE_SUPABASE_URL) {
    throw Error('Relay Supabase URL differs from .env.local. Clear the stale shell override and restart.')
  }
}
const config = readSupabaseConfig(env)
if (process.argv.includes('--preflight')) {
  if (!env.INTERVIEW_ORIGIN || new URL(env.INTERVIEW_ORIGIN).origin !== env.INTERVIEW_ORIGIN)
    throw Error('Set INTERVIEW_ORIGIN to the exact frontend origin.')
  if (!env.GEMINI_API_KEY || env.INTERVIEW_UNBILLED_CONFIRMED !== 'yes' || !env.INTERVIEW_ADULT_IDS?.trim())
    throw Error('Pilot configuration incomplete. Check the unbilled project and approved adult allowlist.')
  console.info('Relay configuration parsed. No listener, maintenance, authentication or provider request.')
  process.exit(0)
}
for (const host of [new URL(config.url).hostname, 'generativelanguage.googleapis.com']) {
  const service = host === 'generativelanguage.googleapis.com' ? 'Gemini' : 'Supabase'
  const timer = setTimeout(() => console.warn(service, 'DNS lookup still pending after 4s'), 4000)
  lookup(host, { all: true })
    .then(
      (addresses) =>
        console.info(service, 'DNS families', [...new Set(addresses.map((item) => item.family))]),
      (error) => console.warn(service, 'DNS lookup failed', error.code),
    )
    .finally(() => clearTimeout(timer))
}
const options = {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: supabaseFetch },
}
const authClient = createClient(config.url, config.publicKey, options)
const db = createClient(config.url, config.serviceKey, options)
const ai =
  env.GEMINI_API_KEY && env.INTERVIEW_UNBILLED_CONFIRMED === 'yes' ? provider(env.GEMINI_API_KEY) : null
const allowed = new Set(
  (env.INTERVIEW_ADULT_IDS ?? '')
    .split(',')
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean),
)
console.info('Interview relay configuration', {
  geminiKey: Boolean(env.GEMINI_API_KEY),
  unbilled: env.INTERVIEW_UNBILLED_CONFIRMED === 'yes',
  approvedAccounts: allowed.size,
  originConfigured: Boolean(env.INTERVIEW_ORIGIN),
  serviceKey: Boolean(env.INTERVIEW_SERVICE_KEY),
})
const tickets = new Map(),
  cooldown = new Map(),
  checks = new Map(),
  pendingChecks = new Map(),
  rates = new Map()
const throttle = (kind) => cooldown.set(kind, Date.now() + 15 * 60000)
const blocked = (kind) => cooldown.get(kind) > Date.now()
async function available(kind) {
  if (!ai || blocked(kind)) return false
  if (checks.get(kind)?.until > Date.now()) return checks.get(kind).ok
  if (pendingChecks.has(kind)) return pendingChecks.get(kind)
  const check = checkModel(kind).finally(() => pendingChecks.delete(kind))
  pendingChecks.set(kind, check)
  return check
}
async function checkModel(kind) {
  try {
    const ok = Boolean(await ai.verify(kind))
    if (ok) checks.set(kind, { ok, until: Date.now() + 600000 })
    console.info('Gemini model check', kind, ok)
    return ok
  } catch (error) {
    console.warn('Gemini model check failed', kind, error.status ?? error.name)
    if (quota(error)) throttle(kind)
    return false
  }
}
async function cleanup() {
  const now = Date.now()
  for (const [key, t] of tickets) if (t.until < now) tickets.delete(key)
  for (const [key, t] of rates) if (t.until < now) rates.delete(key)
  const { error } = await db
    .from('interview_sessions')
    .delete()
    .lt('started_at', new Date(now - 7 * 86400000).toISOString())
    .retry(false)
  const stale = await db
    .from('interview_sessions')
    .update({ status: 'interrupted' })
    .eq('status', 'active')
    .lt('expires_at', new Date(now - 60000).toISOString())
    .retry(false)
  if (error || stale.error)
    console.error('Interview database maintenance failed', error?.code || stale.error?.code || 'transport')
}
async function settings() {
  const { data, error } = await db.from('interview_limits').select('*').eq('id', 1).retry(false).single()
  if (error) console.warn('Interview settings unavailable', error.code || 'network')
  return data
}
const server = createServer(async (req, res) => {
  const respond = (body, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  try {
    if (
      req.method !== 'POST' ||
      req.headers.origin !== env.INTERVIEW_ORIGIN ||
      !['/interview-api/status', '/interview-api/start'].includes(req.url)
    )
      return respond({}, 403)
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    if (!token) return respond({}, 401)
    const started = Date.now()
    const {
      data: { user },
      error,
    } = await authClient.auth.getUser(token)
    console.info(
      req.url,
      'auth',
      error ? error.status || 'no HTTP response' : 200,
      'approved',
      allowed.has(user?.id),
      'ms',
      Date.now() - started,
    )
    if (error) {
      if ([401, 403].includes(error.status))
        return respond({ error: 'Session rejected. Sign in again.' }, 401)
      return respond({ error: 'Supabase authentication unavailable. Retry shortly.' }, 503)
    }
    if (!user || user.is_anonymous || !allowed.has(user.id))
      return respond({ error: 'Access requires approval for the adult pilot.' }, 403)
    const rate = rates.get(user.id)
    if (!rate || rate.until < Date.now()) rates.set(user.id, { until: Date.now() + 60000, count: 1 })
    else if (++rate.count > 20) return respond({ error: 'Too many requests. Try again in one minute.' }, 429)
    const cfg = await settings()
    if (!cfg)
      return respond({ error: 'Cannot read interview settings. Check the migration and backend key.' }, 503)
    console.info('Pilot enabled', cfg.enabled, 'native audio', cfg.voice, 'ms', Date.now() - started)
    if (!ai || !cfg.enabled)
      return respond({ error: 'Interview setup required. The free pilot is disabled.' }, 503)
    const access = await db.rpc('interview_access', { candidate: user.id }).retry(false)
    if (access.error || !access.data) return respond({ error: 'Plan verification unavailable.' }, 503)
    const { reason, minutes } = access.data
    if (reason) {
      const message =
        reason === 'quota_exhausted'
          ? 'Interview plan quota reached. Check My Learning.'
          : reason === 'service_unavailable'
            ? 'Interview starts are paused.'
            : 'An eligible plan is required. Check My Learning.'
      return respond({ reason, error: message }, reason === 'quota_exhausted' ? 429 : 403)
    }
    const [text, voice] = await Promise.all([available('text'), cfg.voice && available('voice')])
    console.info(req.url, 'available', { text, voice, ms: Date.now() - started })
    if (req.url.endsWith('/status'))
      return respond({
        text,
        voice,
        minutes,
        daily: cfg.daily,
        notice: [
          blocked('voice') ? 'Voice: ' + quotaMessage : '',
          blocked('text') ? 'Text and evaluation: ' + quotaMessage : '',
        ]
          .filter(Boolean)
          .join(' '),
      })
    if (Number(req.headers['content-length']) > 10000) return respond({}, 413)
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 10000) return respond({}, 413)
      chunks.push(chunk)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString()),
      details = context(body)
    if (body.minutes > minutes)
      return respond(
        { reason: 'duration_restricted', error: 'Choose a shorter interview for your plan.' },
        403,
      )
    if (!(body.mode === 'voice' ? voice : text))
      return respond({ error: 'Selected free model unavailable.' }, 503)
    const ticket = randomBytes(32).toString('hex')
    tickets.set(ticket, {
      candidate: user.id,
      details,
      channel: body.mode,
      duration: body.minutes,
      until: Date.now() + 20000,
    })
    respond({ ticket })
  } catch {
    respond({ error: 'Could not start. Check setup, consent and input lengths.' }, 400)
  }
})
const sockets = new WebSocketServer({ noServer: true, maxPayload: 12000, perMessageDeflate: false })
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/interview-api/live' || req.headers.origin !== env.INTERVIEW_ORIGIN)
    return socket.destroy()
  sockets.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', () => ws.terminate())
    const timer = setTimeout(() => ws.terminate(), 5000)
    ws.once('message', async (data) => {
      clearTimeout(timer)
      const key = data.toString()
      if (reconnect(key, ws)) return
      const ticket = tickets.get(key)
      tickets.delete(key)
      const reject = (message) => {
        ws.send(JSON.stringify({ done: true, message }))
        ws.close()
      }
      if (!ticket || ticket.until < Date.now()) return reject('Interview ticket expired.')
      const { until: _expiry, ...args } = ticket
      const kind = args.channel === 'voice' ? 'voice' : 'text'
      if (blocked(kind)) return reject(quotaMessage)
      try {
        const cfg = await settings()
        if (!cfg || ws.readyState !== 1) return ws.close()
        const { data: row, error } = await db.rpc('reserve_interview', args).single()
        if (error)
          return reject(
            /^(Daily interview quota|Interview already|Interview unavailable)/.test(error.message)
              ? error.message
              : 'Interview reservation failed.',
          )
        const save = async (snapshot) => {
          const result = await db
            .from('interview_sessions')
            .update(snapshot)
            .eq('id', row.id)
            .eq('student_id', args.candidate)
            .eq('status', 'active')
            .select('id')
            .single()
          if (result.error) throw Error('History unavailable')
        }
        if (ws.readyState !== 1) return await save({ status: 'interrupted' })
        const channel = new InterviewChannel()
        channel.attach(ws)
        await runSession(channel, { row, ai, save, guidance: cfg.guidance, throttle, blocked })
      } catch {
        reject('Interview service unavailable.')
      }
    })
  })
})
server.listen(8787, '127.0.0.1', () => {
  setInterval(cleanup, 60000)
  void cleanup()
})
