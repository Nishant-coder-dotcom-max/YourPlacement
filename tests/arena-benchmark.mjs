// Local, isolated judge only. No credentials, API or job data.
import { readFile } from 'node:fs/promises'
import { arenaCase, verifySandbox, normalize } from '../workers/coding/sandbox.mjs'
import { languages } from '../workers/coding/registry.mjs'
const image = process.env.ARENA_IMAGE
await verifySandbox(image, true)
const [doc] = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8'))
for (const lang of Object.keys(languages)) {
  for (const [i, test] of [doc.samples[0], doc.samples[0], doc.hidden.at(-1)].entries()) {
    const start = performance.now()
    let running, timings
    const result = await arenaCase(
      image,
      { ...doc, lang, source: doc.references[lang] },
      test.input,
      () => (running = performance.now()),
      (sample) => (timings = sample),
    )
    if (result.verdict !== 'ok' || normalize(result.stdout) !== test.expected) throw Error(lang)
    console.log(
      JSON.stringify({
        lang,
        i,
        total: Math.round(performance.now() - start),
        toRun: Math.round(running - start),
        wall: result.wallMs,
        ...timings,
      }),
    )
  }
}
