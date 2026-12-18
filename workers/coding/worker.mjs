import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import { evaluate, verifySandbox } from './sandbox.mjs'

const image = process.env.CODING_IMAGE
const url = process.env.CODING_DATABASE_URL
const once = process.argv.includes('--once')
const preflight = process.argv.includes('--preflight')

async function main() {
  await verifySandbox(image)
  if (preflight) {
    console.log('gVisor coding preflight passed.')
    return
  }
  if (!url) throw Error('CODING_DATABASE_URL is required.')
  const target = new URL(url)
  if (target.protocol !== 'postgresql:' || target.searchParams.get('sslmode') !== 'verify-full') {
    throw Error('Use a PostgreSQL URL with sslmode=verify-full.')
  }

  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 6000,
    query_timeout: 6000, statement_timeout: 5000, application_name: 'placement-coding-worker' })
  let stopping = false
  process.once('SIGTERM', () => { stopping = true })
  process.once('SIGINT', () => { stopping = true })
  try {
    do {
      const { rows: [job] } = await pool.query('select * from public.claim_coding_job()')
      if (job) {
        let verdict
        try {
          verdict = await evaluate(image, job)
        } catch {
          await pool.query('select public.finish_coding_job($1, $2, $3)', [job.id, job.lease, 'judge_unavailable'])
          throw Error('The sandbox stopped unexpectedly.')
        }
        await pool.query('select public.finish_coding_job($1, $2, $3)', [job.id, job.lease, verdict])
        if (verdict === 'judge_unavailable') throw Error('The sandbox is unavailable.')
      } else if (!once && !stopping) {
        await delay(2000)
      }
    } while (!once && !stopping)
  } finally {
    await pool.end()
  }
}

main().catch(() => {
  // The PostgreSQL client can embed connection details in errors. Keep them out of logs.
  console.error('Coding worker stopped. Check the runtime preflight, pinned image and worker database connection.')
  process.exitCode = 1
})
