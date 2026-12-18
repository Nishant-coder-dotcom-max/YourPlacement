import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify, TextDecoder } from 'node:util'

const exec = promisify(execFile)
const docker = process.env.CODING_DOCKER_BINARY ?? '/usr/bin/docker'
const socket = process.env.CODING_DOCKER_SOCKET ?? '/var/run/docker.sock'
const host = ['--host', 'unix://' + socket]
const outputLimit = 16 * 1024
const wallLimit = 4500
export const label = 'com.yourplacement.coding-sandbox=true'

function dockerCommand(args, options = {}) {
  return exec(docker, [...host, ...args], { timeout: 6000, maxBuffer: 128 * 1024, ...options })
}

export async function verifySandbox(image) {
  if (process.platform !== 'linux') throw Error('The worker requires a dedicated Linux host.')
  if (!docker.startsWith('/') || !socket.startsWith('/')) throw Error('Docker requires absolute Linux paths.')
  if (!/^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/.test(image ?? '')) {
    throw Error('CODING_IMAGE must be a trusted image pinned by SHA-256 digest.')
  }
  const { stdout } = await dockerCommand(['info', '--format', '{{json .}}'])
  const info = JSON.parse(stdout)
  if (!info.Runtimes?.runsc || !info.MemoryLimit || !info.SwapLimit || !info.CPUCfsQuota || !info.PidsLimit) {
    throw Error('Docker must provide runsc, memory, swap, CPU quota and PID limits.')
  }
  // Fail before accepting jobs if the image or sandbox cannot start.
  const result = await runCase(image, 'console.log("sandbox-ready")', '')
  if (result.verdict !== 'ok' || normalize(result.stdout) !== 'sandbox-ready') {
    throw Error('The gVisor startup probe failed.')
  }
}

export function sandboxArguments(image, name, file) {
  return [
    'create', '--name', name, '--label', label, '--pull=never', '--runtime=runsc',
    '--network=none', '--ipc=none', '--read-only', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--user=65534:65534', '--init',
    '--memory=128m', '--memory-swap=128m', '--cpus=0.5', '--pids-limit=32',
    '--ulimit=cpu=3:3', '--ulimit=nofile=64:64', '--ulimit=core=0:0', '--log-driver=none',
    '--env=HTTP_PROXY=', '--env=HTTPS_PROXY=', '--env=FTP_PROXY=', '--env=ALL_PROXY=', '--env=NO_PROXY=',
    '--env=http_proxy=', '--env=https_proxy=', '--env=ftp_proxy=', '--env=all_proxy=', '--env=no_proxy=',
    '--mount', `type=bind,src=${file},dst=/submission.cjs,readonly`,
    '--interactive', '--entrypoint=/usr/bin/timeout', image, '--signal=TERM', '--kill-after=1s', '3s',
    '/usr/local/bin/node', '--max-old-space-size=64', '/submission.cjs',
  ]
}

function attach(name, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(docker, [...host, 'start', '--attach', '--interactive', name], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stopped
    let size = 0
    const chunks = []
    const stop = (reason) => {
      stopped ??= reason
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => stop('time_limit_exceeded'), wallLimit)
    const collect = (chunk, keep) => {
      size += chunk.length
      if (size > outputLimit) stop('runtime_error')
      else if (keep) chunks.push(chunk)
    }
    child.stdout.on('data', (chunk) => collect(chunk, true))
    child.stderr.on('data', (chunk) => collect(chunk, false))
    child.stdin.on('error', () => {}) // A submission may exit without reading stdin.
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (stopped) return resolve({ verdict: stopped })
      if (code === 0) return resolve({ verdict: 'ok', stdout: Buffer.concat(chunks) })
      return resolve({ exit: code })
    })
    child.stdin.end(input, 'utf8')
  })
}

export async function runCase(image, source, input) {
  const dir = await mkdtemp(join(tmpdir(), 'placement-code-'))
  const file = join(dir, 'submission.cjs')
  const name = 'placement-code-' + randomUUID()
  let created = false
  try {
    await writeFile(file, source, { mode: 0o644, flag: 'wx' })
    await dockerCommand(sandboxArguments(image, name, file))
    created = true
    const attached = await attach(name, input)
    if (attached.verdict) return attached
    const { stdout } = await dockerCommand(['inspect', '--type=container', '--format={{json .State}}', name])
    const state = JSON.parse(stdout)
    if (state.Status !== 'exited' || state.Error) return { verdict: 'judge_unavailable' }
    if (state.ExitCode === 124) return { verdict: 'time_limit_exceeded' }
    return { verdict: 'runtime_error' }
  } finally {
    try {
      await removeSandbox(name, created)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}

async function removeSandbox(name, created) {
  // Creation can time out after the daemon receives the request.
  try {
    await dockerCommand(['rm', '--force', name])
  } catch (error) {
    if (created || !String(error.stderr).includes('No such container')) {
      throw Error('Sandbox cleanup could not be confirmed.')
    }
  }
}

export function normalize(output) {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(Buffer.from(output)).replaceAll('\r\n', '\n').replace(/\n$/, '')
}

export async function evaluate(image, { source, cases }) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > outputLimit || !source.trim()
    || !Array.isArray(cases) || cases.length < 1 || cases.length > 10
    || cases.some((item) => !item || typeof item.input !== 'string' || typeof item.expected !== 'string'
      || Buffer.byteLength(item.input) > outputLimit || Buffer.byteLength(item.expected) > outputLimit)) {
    return 'judge_unavailable'
  }
  const started = performance.now()
  for (const { input, expected } of cases) {
    if (performance.now() - started > 60_000) return 'time_limit_exceeded'
    const result = await runCase(image, source, input)
    if (result.verdict !== 'ok') return result.verdict
    try {
      if (normalize(result.stdout) !== normalize(expected)) return 'wrong_answer'
    } catch {
      return 'wrong_answer'
    }
  }
  return 'accepted'
}
