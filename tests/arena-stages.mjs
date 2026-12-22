// Trusted fixed fixtures only. Use the same container argv and limits as the judge.
// Timestamp the wrapper before compilation, when handing over to the runtime,
// and at the first correct output. No changes to the worker or student programs.
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { arenaCommand, verifySandbox, acceptanceKey } from '../workers/coding/sandbox.mjs'
import { languages } from '../workers/coding/registry.mjs'
const image = process.env.ARENA_IMAGE
await verifySandbox(image, true)
const receipt = JSON.parse(await readFile('.arena-accepted', 'utf8'))
assert.equal(receipt.key, await acceptanceKey())
assert.equal(receipt.image, image)
const docker = '/usr/bin/docker'
const args = ['--host', 'unix:///var/run/docker.sock']
const command = (...a) => promisify(execFile)(docker, [...args, ...a], { timeout: 10000 })
const [doc] = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8'))
for (const [lang, registry] of Object.entries(languages)) {
  for (const starter of [true, false]) {
    const dir = await mkdtemp(join(tmpdir(), 'yp-stage-')),
      file = join(dir, 'source'),
      name = 'yp-stage-' + randomUUID()
    let created = false
    try {
      await writeFile(file, starter ? registry.starter : doc.references[lang], { mode: 0o444, flag: 'wx' })
      const argv = arenaCommand(image, name, file, lang, 4, 512)
      const wrapper = argv.indexOf(image) + 2
      assert.ok(argv[wrapper].includes('cd /tmp'))
      argv[wrapper] = 'echo __COMPILER__ >&2\n' + argv[wrapper]
      const start = performance.now()
      await command(...argv)
      created = true
      const attach = performance.now()
      const child = spawn(docker, [...args, 'start', '--attach', '--interactive', name], { timeout: 20000 })
      let out = '',
        err = '',
        compile,
        run,
        first
      child.stderr.on('data', (s) => {
        err += s.toString()
        if (err.includes('__COMPILER__')) compile ??= performance.now()
        if (err.includes('__START__')) run ??= performance.now()
      })
      child.stdout.on('data', (s) => {
        first ??= performance.now()
        out += s.toString()
      })
      child.stdin.end(doc.samples[0].input)
      const exit = await new Promise((resolve, reject) => {
        child.on('error', reject)
        child.on('close', resolve)
      })
      assert.equal(exit, 0)
      if (!starter) assert.equal(out.trim(), doc.samples[0].expected)
      const end = performance.now()
      assert.ok(compile && run)
      console.log(
        JSON.stringify({
          lang,
          starter,
          create: Math.round(attach - start),
          attachToWrapper: Math.round(compile - attach),
          compile: Math.round(run - compile),
          toOutput: first ? Math.round(first - run) : null,
          runToExit: Math.round(end - run),
        }),
      )
    } finally {
      if (created) await command('rm', '--force', name)
      await rm(dir, { recursive: true, force: true })
    }
  }
}
