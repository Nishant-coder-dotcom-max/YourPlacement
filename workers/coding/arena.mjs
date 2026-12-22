import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { languages } from './registry.mjs'
import { acceptanceKey, grade, verifySandbox, arenaCase } from './sandbox.mjs'

const image = process.env.ARENA_IMAGE
const receiptPath = new URL('../../.arena-accepted', import.meta.url)
let startupStep = 'Set ARENA_IMAGE to the pinned local Docker image ID.'
async function main() {
  if (!image) throw Error()
  startupStep = 'Linux Docker/gVisor sandbox preflight failed.'
  await verifySandbox(image, true)
  startupStep = 'The checkout has no readable Arena acceptance receipt. Run the full Linux acceptance suite.'
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
  startupStep =
    'Arena acceptance does not match the checkout, image or language registry. Rerun the full Linux acceptance suite.'
  if (
    receipt.key !== (await acceptanceKey()) ||
    receipt.image !== image ||
    receipt.registry !== JSON.stringify(languages)
  )
    throw Error()
  startupStep = 'The Arena sandbox startup execution check failed.'
  const check = await arenaCase(
    image,
    { lang: 'javascript', seconds: 4, memory: 512, source: 'console.log(process.getuid())' },
    '',
  )
  if (check.verdict !== 'ok' || check.stdout.trim() !== '65534') throw Error()
  if (process.argv.includes('--preflight')) {
    console.info('Arena sandbox and acceptance receipt verified.')
    return
  }
  startupStep = 'Set CODING_DATABASE_URL to the restricted PostgreSQL worker URL with sslmode=verify-full.'
  const url = new URL(process.env.CODING_DATABASE_URL)
  const sslModes = url.searchParams.getAll('sslmode')
  if (url.protocol !== 'postgresql:' || sslModes.length !== 1 || sslModes[0] !== 'verify-full') throw Error()
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    startupStep = 'Unset NODE_TLS_REJECT_UNAUTHORIZED to use verified PostgreSQL TLS.'
    throw Error()
  }
  const pool = new pg.Pool({
    connectionString: url.href,
    max: 2,
    connectionTimeoutMillis: 6000,
    statement_timeout: 5000,
  })
  const rpc = async (action, data) =>
    (await pool.query('select public.arena_worker($1,$2) as value', [action, data])).rows[0].value
  const registry = Object.fromEntries(
    Object.entries(languages).map(([id, { name, starter }]) => [id, { name, starter }]),
  )
  const pulse = () => rpc('pulse', { image, registry })
  let stop = false
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, () => {
      stop = true
    })
  pool.on('error', () => {
    console.error('Arena stopped after losing its database connection.')
    process.exitCode = 1
    stop = true
  })
  const timer = setInterval(
    () =>
      pulse().catch(() => {
        console.error('Arena database heartbeat failed.')
        process.exitCode = 1
        stop = true
      }),
    12000,
  )
  try {
    startupStep =
      'The initial Arena heartbeat failed. Check PostgreSQL connectivity, TLS trust, worker role, Arena RPC and image registration.'
    await pulse()
    console.info('Arena worker online. Initial database heartbeat succeeded.')
    startupStep = 'Arena queue processing failed. Check the worker database and sandbox.'
    while (!stop) {
      const job = await rpc('claim', { image })
      if (!job) {
        await wait(850)
        continue
      }
      const { id, lease } = job
      let result
      const phase = (name) =>
        pool.query('select public.arena_phase($1,$2,$3)', [id, lease, name]).catch(() => {}) // Optional during rolling upgrades. A phase never decides a verdict.
      try {
        let running,
          index = 0
        void phase('preparing')
        result = await grade(image, job, async (...args) => {
          const r = await arenaCase(...args, () => {
            running ??= rpc('running', { id, lease }).catch(() => false)
            if (index === 0 || index === job.visible) void phase(index < job.visible ? 'public' : 'hidden')
          })
          if (running && !(await running)) throw Error()
          if (++index === job.tests.length) void phase('evaluating')
          return r
        })
      } catch {
        result = { verdict: 'system_error' }
        stop = true
      }
      void phase('saving')
      await rpc('finish', {
        id,
        lease,
        result: JSON.parse(
          JSON.stringify(result, (_, v) => (typeof v === 'string' ? v.replaceAll('\0', '�') : v)),
        ),
      })
    }
  } finally {
    clearInterval(timer)
    await pool.end()
  }
}
main().catch(() => {
  // Errors from PostgreSQL can include connection details.
  console.error('Arena stopped. ' + startupStep)
  process.exitCode = 1
})
