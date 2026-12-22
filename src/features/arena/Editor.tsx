import { useEffect, useRef, useState } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView } from '@codemirror/view'
import { oneDark } from '@codemirror/theme-one-dark'
import { indentWithTab } from '@codemirror/commands'
import { keymap } from '@codemirror/view'
async function syntax(lang: string) {
  switch (lang) {
    case 'c':
    case 'cpp':
      return (await import('@codemirror/lang-cpp')).cpp()
    case 'java':
      return (await import('@codemirror/lang-java')).java()
    case 'python':
      return (await import('@codemirror/lang-python')).python()
    default:
      return (await import('@codemirror/lang-javascript')).javascript()
  }
}
export default function Editor({
  lang,
  code,
  change,
  dark,
}: {
  lang: string
  code: string
  change: (v: string) => void
  dark: boolean
}) {
  const node = useRef<HTMLDivElement>(null),
    latest = useRef({ code, change })
  const [fallback, set] = useState(false)
  useEffect(() => {
    latest.current = { code, change }
  })
  useEffect(() => {
    let dead = false,
      view: EditorView | undefined
    syntax(lang)
      .then((language) => {
        if (!dead)
          view = new EditorView({
            parent: node.current!,
            doc: latest.current.code,
            extensions: [
              basicSetup,
              keymap.of([indentWithTab]),
              language,
              EditorView.lineWrapping,
              EditorView.contentAttributes.of({ 'aria-label': 'Source code' }),
              dark ? oneDark : [],
              EditorView.updateListener.of((u) => {
                if (u.docChanged) latest.current.change(u.state.doc.toString())
              }),
            ],
          })
      })
      .catch(() => set(true))
    return () => {
      dead = true
      view?.destroy()
    }
  }, [lang, dark])
  return fallback ? (
    <textarea aria-label="Source code" rows={18} value={code} onChange={(e) => change(e.target.value)} />
  ) : (
    <div ref={node} />
  )
}
