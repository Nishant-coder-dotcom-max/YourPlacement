// Local operator utility. Do not expose these drafts through a public web root.
import {readFile, writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const seed = new URL('../../supabase/seeds/arena.json', import.meta.url)
export async function reviewDrafts() {
  const originals = JSON.parse(await readFile(seed, 'utf8'))
  const titles = new Set(originals.map(d=>d.title.toLowerCase()))
  assert.equal(titles.size,15)
  return originals.map(doc=>{
    const title = doc.title + ' (Practice v2)'
    assert.ok(!titles.has(title.toLowerCase()))
    assert.equal(doc.samples.length,3)
    assert.equal(doc.hidden.length,7)
    assert.equal(Object.keys(doc.references).length,5)
    return {...doc,title}
  })
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const drafts = await reviewDrafts()
  await writeFile(new URL('arena-review-v2.json',seed),JSON.stringify(drafts,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('Created 15 private drafts in supabase/seeds/arena-review-v2.json. No database connection.')
}
