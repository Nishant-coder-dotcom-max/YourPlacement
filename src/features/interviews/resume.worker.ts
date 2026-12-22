import { unzipSync, strFromU8 } from 'fflate'
import { extractText, getDocumentProxy } from 'unpdf'

// Only dictionary terms can leave this disposable worker.
const vocabulary = [
  'JavaScript',
  'TypeScript',
  'Python',
  'C++',
  'Java',
  'Rust',
  'Kotlin',
  'SQL',
  'PostgreSQL',
  'MongoDB',
  'React',
  'Angular',
  'Node.js',
  'Django',
  'Docker',
  'Linux',
  'Git',
  'AWS',
  'Azure',
  'HTML',
  'CSS',
  'Spring Boot',
  'machine learning',
  'data structures',
  'algorithms',
  'networks',
  'Power BI',
  'Excel',
  'communication',
  'project management',
  'internship',
  'certification',
  'research',
  'hackathon',
]
self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    if (file.size > 2_000_000) throw Error()
    const bytes = new Uint8Array(await file.arrayBuffer())
    self.postMessage({ kind: 'resume-progress' })
    let text = ''
    if (/\.pdf$/i.test(file.name) && strFromU8(bytes.slice(0, 5)) === '%PDF-') {
      const pdf = await getDocumentProxy(bytes)
      if (pdf.numPages > 8) throw Error('pages')
      text = (await extractText(pdf, { mergePages: true })).text
    } else if (/\.docx$/i.test(file.name) && bytes[0] === 80 && bytes[1] === 75) {
      const doc = unzipSync(bytes, {
        filter: (f) => f.name === 'word/document.xml' && f.originalSize <= 1_000_000,
      })['word/document.xml']
      if (!doc || !doc.length || doc.length > 1_000_000) throw Error()
      text = strFromU8(doc).replace(/<[^>]+>/g, ' ')
    } else throw Error()
    if (!text.trim()) throw Error('empty')
    const words = ' ' + text.toLowerCase().replace(/[^a-z0-9+.]+/g, ' ') + ' '
    const tags = vocabulary.filter((v) => words.includes(' ' + v.toLowerCase() + ' ')).join(', ')
    self.postMessage({ kind: 'resume-result', tags })
  } catch (error) {
    self.postMessage({
      kind: 'resume-error',
      reason:
        error instanceof Error && error.message === 'pages'
          ? 'PDF exceeds eight pages.'
          : error instanceof Error && error.message === 'empty'
            ? 'No readable text. Try a text PDF.'
            : 'Cannot read this document. Try an unlocked PDF or a valid DOCX.',
    })
  }
}
