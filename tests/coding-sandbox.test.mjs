import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalize, runCase, sandboxArguments, verifySandbox } from '../workers/coding/sandbox.mjs'

test('coding container policy specifies gVisor and resource limits', () => {
  const args = sandboxArguments('pinned-image', 'test-name', '/tmp/trusted-file')
  for (const option of ['--runtime=runsc', '--network=none', '--read-only', '--cap-drop=ALL', '--user=65534:65534',
    '--memory=128m', '--memory-swap=128m', '--cpus=0.5', '--pids-limit=32', '--ulimit=cpu=3:3', '--log-driver=none']) {
    assert.ok(args.includes(option), option)
  }
  assert.ok(args.includes('type=bind,src=/tmp/trusted-file,dst=/submission.cjs,readonly'))
  assert.equal(args.some((value) => value.includes('docker.sock')), false)
  assert.equal(normalize('line 1\r\nline 2\r\n'), 'line 1\nline 2')
  assert.notEqual(normalize('42 '), normalize('42'))
  assert.throws(() => normalize(Buffer.from([255])), TypeError)
})

test('gVisor enforces isolation, memory and time on the configured Linux runner', { skip: process.env.TEST_CODING_SANDBOX !== '1' }, async () => {
  const image = process.env.CODING_IMAGE
  await verifySandbox(image)
  const echo = await runCase(image, 'process.stdin.pipe(process.stdout)', 'test input\n')
  assert.equal(echo.verdict, 'ok')
  assert.equal(normalize(echo.stdout), 'test input')
  const isolation = await runCase(image, `
    const fs = require('node:fs')
    const os = require('node:os')
    const hasNetwork = Object.values(os.networkInterfaces()).flat().some((entry) => !entry.internal)
    let writable = true
    try { fs.writeFileSync('/tmp/probe', 'probe') } catch { writable = false }
    if (process.getuid() === 0 || writable || hasNetwork) process.exit(1)
    console.log('isolated')
  `, '')
  assert.equal(isolation.verdict, 'ok')
  assert.equal(normalize(isolation.stdout), 'isolated')
  assert.equal((await runCase(image, 'console.log("x".repeat(20000))', '')).verdict, 'runtime_error')
  assert.equal((await runCase(image, 'process.exit(125)', '')).verdict, 'runtime_error')
  assert.equal((await runCase(image, 'console.log(Buffer.alloc(256 * 1024 * 1024, 1).length)', '')).verdict, 'runtime_error')
  assert.equal((await runCase(image, 'for (;;) {}', '')).verdict, 'time_limit_exceeded')
})
