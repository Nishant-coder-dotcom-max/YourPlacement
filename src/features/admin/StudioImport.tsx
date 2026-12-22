import Papa from 'papaparse'
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Button } from '../../components/ui/Button'
const sample = {
  kind: 'grammar',
  prompt: 'We ___ the report yesterday.',
  choices: ['sent', 'send'],
  answers: ['sent'],
  explanation: 'Yesterday indicates past tense.',
  difficulty: 'easy',
  prep: 5,
  seconds: 25,
}
export function StudioImport() {
  const [rows, set] = useState<unknown[]>([])
  const [message, say] = useState('')
  const [busy, wait] = useState(false)
  async function run(items: unknown[], preview: boolean) {
    wait(true)
    const r = await supabase!.rpc('import_studio', { items, preview })
    if (!r.error) set(preview ? items : [])
    say(
      r.error?.message ??
        (preview ? r.data + ' rows validated' : r.data + ' drafts saved. Refresh the list to view.'),
    )
    wait(false)
  }
  return (
    <section className="mt-6 grid gap-4 rounded-xl border bg-white p-5">
      <h2 className="font-bold">Import Studio drafts</h2>
      <div className="flex flex-wrap gap-4">
        {['csv', 'json'].map((ext) => (
          <a
            key={ext}
            className="text-brand underline"
            download={'studio.' + ext}
            href={
              'data:text/plain;charset=utf-8,' +
              encodeURIComponent(
                ext === 'json'
                  ? JSON.stringify([sample])
                  : Papa.unparse([
                      {
                        ...sample,
                        choices: JSON.stringify(sample.choices),
                        answers: JSON.stringify(sample.answers),
                      },
                    ]),
              )
            }
          >
            {ext.toUpperCase()} template
          </a>
        ))}
      </div>
      <input
        className="max-w-full"
        aria-label="Import Studio questions"
        type="file"
        disabled={busy}
        accept=".csv,.json"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          set([])
          if (!file) return
          try {
            if (file.size > 500000) throw Error('File exceeds 500 KB')
            const text = await file.text()
            let items: unknown[]
            if (file.name.endsWith('.json')) items = JSON.parse(text)
            else {
              const result = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true })
              if (result.errors.length) throw Error(result.errors[0].message)
              items = result.data.map((r, i) => {
                try {
                  return { ...r, choices: JSON.parse(r.choices || '[]'), answers: JSON.parse(r.answers || '[]') }
                } catch {
                  throw Error('Invalid JSON in row ' + (i + 1))
                }
              })
            }
            await run(items, true)
          } catch (err) {
            say((err as Error).message)
          }
        }}
      />
      {rows.length > 0 && (
        <>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">
            {JSON.stringify(rows, null, 2)}
          </pre>
          <Button disabled={busy} onClick={() => run(rows, false)}>
            Save as drafts
          </Button>
        </>
      )}
      <h2 className="font-bold">Private Studio media</h2>
      <form
        className="flex flex-wrap gap-3"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget),
            file = data.get('asset') as File
          if (!file.size || file.size > 1048576) return say('Use a PNG or PCM WAV up to 1 MB.')
          wait(true)
          try {
            const bytes = new Uint8Array(await file.arrayBuffer())
            let raw = ''
            for (const b of bytes) raw += String.fromCharCode(b)
            const { error } = await supabase!
              .from('studio_assets')
              .insert({
                title: data.get('alt'),
                mime: file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'audio/wav',
                body: btoa(raw),
              })
            say(error?.message ?? 'Saved. Choose this asset when editing a question.')
          } finally {
            wait(false)
          }
        }}
      >
        <input
          className="min-w-0 rounded border p-2"
          required
          name="alt"
          placeholder="Descriptive title / alt text"
          aria-label="Media title"
        />
        <input
          className="max-w-full"
          name="asset"
          aria-label="PNG or WAV"
          type="file"
          required
          accept=".png,.wav"
        />
        <Button disabled={busy}>Upload media</Button>
      </form>
      <p role="status">{message}</p>
    </section>
  )
}
