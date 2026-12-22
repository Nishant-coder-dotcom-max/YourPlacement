import { validateHeaderValue } from 'node:http'

export function readSupabaseConfig(env) {
  const url = new URL(env.VITE_SUPABASE_URL)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw Error('VITE_SUPABASE_URL must be the Supabase project origin.')
  }
  function readKey(name) {
    const key = env[name]?.trim()
    if (!key || /[^A-Za-z0-9_.-]/.test(key)) {
      throw Error(name + ' must contain a single Supabase key without quotes or pasted formatting.')
    }
    validateHeaderValue('apikey', key)
    return key
  }
  const publicKey = readKey('VITE_SUPABASE_ANON_KEY')
  const serviceKey = readKey('INTERVIEW_SERVICE_KEY')
  if (publicKey === serviceKey || serviceKey.startsWith('sb_publishable_')) {
    throw Error('INTERVIEW_SERVICE_KEY requires the backend key for the same project.')
  }
  const projectRef = /^([a-z0-9]+)\.supabase\.co$/.exec(url.hostname)?.[1]
  for (const [key, expectedRole] of [[publicKey, 'anon'], [serviceKey, 'service_role']]) {
    if (key.startsWith(expectedRole === 'anon' ? 'sb_publishable_' : 'sb_secret_')) continue
    let claims
    try {
      const parts = key.split('.')
      if (parts.length === 3) claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
    } catch { /* Report a safe configuration error below. */ }
    if (claims?.role !== expectedRole || (projectRef && claims.ref && claims.ref !== projectRef)) {
      throw Error('Supabase ' + expectedRole + ' key type or project does not match the configured URL.')
    }
  }
  return { url: url.origin, publicKey, serviceKey }
}

export function transportError(error) {
  const cause = error.cause
  if (cause?.code !== 'UND_ERR_INVALID_ARG') return cause?.code ?? error.name
  const message = cause.message ?? ''
  const header = /^invalid (apikey|authorization|host|content-type|content-length|connection) header$/i.exec(message)?.[1]
  if (header) return 'UND_ERR_INVALID_ARG invalid ' + header.toLowerCase() + ' header'
  if (/dispatcher|agent|proxy|tunnel/i.test(message)) return 'UND_ERR_INVALID_ARG dispatcher or proxy'
  if (/signal/i.test(message)) return 'UND_ERR_INVALID_ARG signal'
  if (/timeout/i.test(message)) return 'UND_ERR_INVALID_ARG timeout option'
  return 'UND_ERR_INVALID_ARG request argument'
}

export async function supabaseFetch(input, init = {}) {
  const url = new URL(input instanceof Request ? input.url : input)
  const area = url.pathname.startsWith('/auth/v1/') ? 'auth' : 'database'
  const timeout = AbortSignal.timeout(5000)
  const incoming = init.signal ?? (input instanceof Request ? input.signal : undefined)
  try {
    return await fetch(input, { ...init, signal: incoming ? AbortSignal.any([incoming, timeout]) : timeout })
  } catch (error) {
    console.warn('Supabase', area, init.method ?? 'GET', 'transport failure', transportError(error))
    throw error
  }
}
