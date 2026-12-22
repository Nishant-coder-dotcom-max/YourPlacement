import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

export async function verifySandbox(image, arena = false) {
  if (process.platform !== 'linux') throw Error('The worker requires a dedicated Linux host.')
  if (!docker.startsWith('/') || !socket.startsWith('/')) throw Error('Docker requires absolute Linux paths.')
  if (
    !(arena && /^sha256:[a-f0-9]{64}$/.test(image)) &&
    !/^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/.test(image ?? '')
  ) {
    throw Error('CODING_IMAGE must be a trusted image pinned by SHA-256 digest.')
  }
  const { stdout } = await dockerCommand(['info', '--format', '{{json .}}'])
  const info = JSON.parse(stdout)
  if (
    !info.Runtimes?.runsc ||
    !info.MemoryLimit ||
    !info.SwapLimit ||
    (info.CpuCfsQuota ?? info.CPUCfsQuota) !== true ||
    !info.PidsLimit
  ) {
    throw Error('Docker must provide runsc, memory, swap, CPU quota and PID limits.')
  }
  if (arena) {
    const runtime = info.Runtimes.runsc.path ?? info.Runtimes.runsc.Path
    if (!runtime || !/(^|\/)runsc$/.test(runtime)) throw Error('Unrecognized runtime')
    return
  }
  // Fail before accepting jobs if the image or sandbox cannot start.
  const result = await runCase(image, 'console.log("sandbox-ready")', '')
  if (result.verdict !== 'ok' || normalize(result.stdout) !== 'sandbox-ready') {
    throw Error('The gVisor startup probe failed.')
  }
}

export function sandboxArguments(image, name, file) {
  return [
    'create',
    '--name',
    name,
    '--label',
    label,
    '--pull=never',
    '--runtime=runsc',
    '--network=none',
    '--ipc=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    // Legacy timeout supervises Node directly within the restricted PID budget.
    '--memory=128m',
    '--memory-swap=128m',
    '--cpus=0.5',
    '--pids-limit=32',
    '--ulimit=cpu=3:3',
    '--ulimit=nofile=64:64',
    '--ulimit=core=0:0',
    '--log-driver=none',
    '--env=HTTP_PROXY=',
    '--env=HTTPS_PROXY=',
    '--env=FTP_PROXY=',
    '--env=ALL_PROXY=',
    '--env=NO_PROXY=',
    '--env=http_proxy=',
    '--env=https_proxy=',
    '--env=ftp_proxy=',
    '--env=all_proxy=',
    '--env=no_proxy=',
    '--mount',
    `type=bind,src=${file},dst=/submission.cjs,readonly`,
    '--interactive',
    '--entrypoint=/usr/bin/timeout',
    image,
    '--signal=TERM',
    '--kill-after=1s',
    '3s',
    '/usr/local/bin/node',
    '--max-old-space-size=64',
    '/submission.cjs',
  ]
}

function attach(name, input, limit = wallLimit, arena = false, onStart) {
  return new Promise((resolve, reject) => {
    const child = spawn(docker, [...host, 'start', '--attach', '--interactive', name], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stopped
    let size = 0
    const chunks = [],
      errors = []
    const stop = (reason) => {
      stopped ??= reason
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => stop('time_limit_exceeded'), limit)
    const collect = (chunk, keep) => {
      size += chunk.length
      if (size > outputLimit) stop(arena ? 'output_limit_exceeded' : 'runtime_error')
      else (keep ? chunks : errors).push(chunk)
    }
    child.stdout.on('data', (chunk) => collect(chunk, true))
    let notified = false
    child.stderr.on('data', (chunk) => {
      collect(chunk, false)
      if (onStart && !notified && Buffer.concat(errors).includes('\n__START__\n')) {
        notified = true
        onStart()
      }
    })
    child.stdin.on('error', () => {}) // A submission may exit without reading stdin.
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      if (stopped) return resolve({ verdict: stopped })
      if (arena)
        return resolve({
          exit: code,
          stdout: Buffer.concat(chunks),
          stderr: Buffer.concat(errors).toString(),
        })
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
    await chmod(file, 0o444)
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
    .decode(Buffer.from(output))
    .replaceAll('\r\n', '\n')
    .replace(/\n$/, '')
}

export async function evaluate(image, { source, cases }) {
  if (
    typeof source !== 'string' ||
    Buffer.byteLength(source) > outputLimit ||
    !source.trim() ||
    !Array.isArray(cases) ||
    cases.length < 1 ||
    cases.length > 10 ||
    cases.some(
      (item) =>
        !item ||
        typeof item.input !== 'string' ||
        typeof item.expected !== 'string' ||
        Buffer.byteLength(item.input) > outputLimit ||
        Buffer.byteLength(item.expected) > outputLimit,
    )
  ) {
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

import { languages } from './registry.mjs'

// Only registry argv reach the wrapper. Submission bytes are mounted as data.
const wrapper = `
cd /tmp || exit 125
count=$1; shift
compiler=("\${@:1:count}"); shift "$count"
timeout -k 1 "$1" "\${compiler[@]}" </dev/null >&2
case $? in
  0) ;;
  124) exit 201 ;;
  125|126|127) exit 202 ;;
  *) exit 200 ;;
esac
printf '\\n__START__\\n' >&2
shift
exec timeout -k 1 "$@"
`
export async function acceptanceKey() {
  const hash = createHash('sha256')
  for (const file of [
    'sandbox.mjs',
    'registry.mjs',
    '../../tests/arena.test.mjs',
    '../../supabase/seeds/arena.json',
  ]) {
    hash.update((await readFile(new URL(file, import.meta.url), 'utf8')).replaceAll('\r\n', '\n'))
  }
  return hash.digest('hex')
}

export function arenaCommand(image, name, file, lang, seconds, memory) {
  if (!Object.hasOwn(languages, lang) || ![256, 384, 512].includes(memory) || ![1, 2, 3, 4].includes(seconds))
    throw Error('Invalid limits')
  const l = languages[lang]
  const args = sandboxArguments(image, name, file)
  args.splice(args.indexOf('--mount'))
  args[args.indexOf('--ulimit=nofile=64:64')] = '--ulimit=nofile=256:256'
  return [
    ...args.filter((x) => !/^--(memory|ulimit=cpu|pids-limit)/.test(x)),
    '--memory=' + memory + 'm',
    '--memory-swap=' + memory + 'm',
    '--init',
    '--pids-limit=64',
    '--ulimit=cpu=16:16',
    '--ulimit=fsize=8388608:8388608',
    '--tmpfs=/tmp:rw,exec,nosuid,nodev,size=48m,mode=1777',
    '--mount',
    'type=bind,src=' + file + ',dst=/' + l.file + ',readonly',
    '--interactive',
    '--entrypoint=/bin/bash',
    image,
    '-c',
    wrapper,
    'judge',
    String(l.compile.length),
    ...l.compile,
    String(l.compileSeconds),
    String(seconds),
    ...l.run,
  ]
}

export async function arenaCase(image, { lang, source, seconds, memory }, input, onStart, observe) {
  const dir = await mkdtemp(join(tmpdir(), 'arena-'))
  const file = join(dir, 'source'),
    name = 'arena-' + randomUUID()
  let created = false
  try {
    await writeFile(file, source.replaceAll('\r\n', '\n'), { mode: 0o644, flag: 'wx' })
    // The parent stays 0700. A restrictive worker umask must not block the container UID.
    await chmod(file, 0o444)
    const args = arenaCommand(image, name, file, lang, seconds, memory)
    const creating = performance.now()
    const { stdout: container } = await dockerCommand(args)
    created = true
    const attaching = performance.now()
    let executing
    const started = () => {
      executing = performance.now()
      onStart?.(container.trim())
    }
    const result = await attach(name, input.replaceAll('\r\n', '\n'), (16 + seconds) * 1000, true, started)
    const exited = performance.now()
    if (observe && executing) observe({
      create: Math.round(attaching - creating),
      startupAndCompiler: Math.round(executing - attaching),
      executionAndExit: Math.round(exited - executing),
    })
    if (result.verdict) return result
    const state = JSON.parse((await dockerCommand(['inspect', '--format={{json .State}}', name])).stdout)
    if (state.OOMKilled) return { verdict: 'memory_limit_exceeded' }
    if (state.Status !== 'exited' || state.Error || state.ExitCode !== result.exit)
      throw Error('Sandbox failure')
    const marker = '\n__START__\n',
      pos = result.stderr.indexOf(marker)
    if (pos < 0 && result.exit === 201)
      return { verdict: 'time_limit_exceeded', stderr: 'Compilation timed out' }
    if (pos < 0 && result.exit !== 200) throw Error('Compiler unavailable')
    const verdict =
      pos < 0
        ? 'compilation_error'
        : result.exit === 124
          ? 'time_limit_exceeded'
          : result.exit
            ? 'runtime_error'
            : 'ok'
    const wallMs = Date.parse(state.FinishedAt) - Date.parse(state.StartedAt)
    if (verdict === 'ok') {
      try {
        normalize(result.stdout)
      } catch {
        return { verdict: 'runtime_error', stderr: 'Output must be UTF-8' }
      }
    }
    return {
      verdict,
      wallMs,
      stdout: result.stdout.toString(),
      stderr: pos < 0 ? result.stderr : result.stderr.slice(pos + marker.length),
    }
  } finally {
    try {
      await removeSandbox(name, created)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}
export async function grade(image, job, execute = arenaCase) {
  const rows = []
  let passed = 0,
    verdict = job.mode === 'custom' ? 'completed' : job.mode === 'run' ? 'passed' : 'accepted'
  for (const [i, t] of job.tests.entries()) {
    const r = await execute(image, job, t.input)
    if (r.verdict === 'ok' && job.mode !== 'custom' && normalize(r.stdout) !== normalize(t.expected))
      r.verdict = 'wrong_answer'
    if (i < job.visible) rows.push(r)
    else if (r.verdict === 'ok') passed++
    if (r.verdict !== 'ok' && ['accepted', 'completed', 'passed'].includes(verdict)) verdict = r.verdict
    if (r.verdict === 'compilation_error') break
  }
  return { verdict, rows, passed, total: job.tests.length - job.visible }
}
