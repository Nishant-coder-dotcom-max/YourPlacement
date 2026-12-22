import { createClient } from '@supabase/supabase-js'
import { readSupabaseConfig, supabaseFetch, transportError } from './supabase-transport.mjs'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { get } from 'node:https'

try {
  const { url, publicKey, serviceKey } = readSupabaseConfig(process.env)
  const local = parseEnv(readFileSync('.env.local', 'utf8'))
  console.log('Relay environment', {
    projectMatchesEnvFile: new URL(local.VITE_SUPABASE_URL).origin === url,
    publicKeyMatchesEnvFile: local.VITE_SUPABASE_ANON_KEY?.trim() === publicKey,
    nodeEnvProxy: process.env.NODE_USE_ENV_PROXY === '1' || process.execArgv.includes('--use-env-proxy'),
    proxyVariablesPresent: Object.keys(process.env).some(name => /^(https?|all)_proxy$/i.test(name)),
    nodeOptionsPresent: Boolean(process.env.NODE_OPTIONS),
  })
  const options = {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: supabaseFetch },
  }
  const auth = createClient(url, publicKey, options)
  const database = createClient(url, serviceKey, options)
  async function check(label, execute) {
    const started = Date.now()
    try {
      const result = await execute()
      console.log(label, { ...result, ms: Date.now() - started })
    } catch (error) {
      console.log(label, { transport: transportError(error), ms: Date.now() - started })
    }
  }
  await Promise.all([
    ...(url.startsWith('https:') ? [check('Native HTTPS Auth request', () => new Promise((resolve, reject) => {
      const request = get(url + '/auth/v1/user', {
        agent: false,
        headers: { apikey: publicKey, authorization: 'Bearer invalid-test-session' },
        signal: AbortSignal.timeout(5000),
      }, response => {
        response.resume()
        resolve({ status: response.statusCode })
      })
      request.on('error', reject)
    }))] : []),
    check('Direct Auth request', async () => {
      const response = await supabaseFetch(url + '/auth/v1/user', {
        headers: { apikey: publicKey, authorization: 'Bearer invalid-test-session' },
      })
      await response.body?.cancel()
      return { status: response.status }
    }),
    check('SDK Auth request', async () => {
      const { error } = await auth.auth.getUser('invalid-test-session')
      return { status: error?.status || 'no HTTP response' }
    }),
    check('Service key and pilot migration', async () => {
      const { status, data, error } = await database.from('interview_limits')
        .select('enabled,voice').eq('id', 1).retry(false).single()
      return { status, code: error?.code, enabled: data?.enabled, voice: data?.voice }
    }),
  ])
} catch (error) {
  // The validator creates fixed messages. Native URL errors can contain the input.
  console.error(error.code === 'ERR_INVALID_URL' ? 'Invalid Supabase URL.' : error.message)
  process.exitCode = 1
}
