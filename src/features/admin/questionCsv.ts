const columns = [
  'statement', 'question_type', 'difficulty', 'verification_status', 'is_published',
  'topic_id', 'company_id', 'recruitment_stage_id', 'marks', 'instructions',
  'fill_blank_template', 'explanation', 'options', 'answer_config',
] as const

type QuestionRow = Record<string, unknown>

export function readQuestionCsv(input: string) {
  const records: string[][] = []
  let row: string[] = []
  let value = ''
  let state: 'plain' | 'quoted' | 'closed' = 'plain'
  const body = input.replace(/^\uFEFF/, '')
  for (let index = 0; index < body.length; index++) {
    const char = body[index]
    if (state === 'quoted') {
      if (char === '"' && body[index + 1] === '"') { value += '"'; index++ }
      else if (char === '"') state = 'closed'
      else value += char
    } else if (char === ',' || char === '\r' || char === '\n') {
      row.push(value)
      value = ''
      state = 'plain'
      if (char !== ',') {
        if (row.some(Boolean)) records.push(row)
        row = []
        if (char === '\r' && body[index + 1] === '\n') index++
      }
    } else if (char === '"' && state === 'plain' && value === '') {
      state = 'quoted'
    } else {
      if (state === 'closed' || char === '"') throw new Error('Invalid CSV quoting.')
      value += char
    }
  }
  if (state === 'quoted') throw new Error('An open quote was found in the CSV.')
  if (row.length || value) records.push([...row, value])

  const header = records.shift() ?? []
  if (header.join(',') !== columns.join(',')) throw new Error('Use the columns in the exported CSV template.')
  if (records.length < 1 || records.length > 200) throw new Error('Select a CSV with 1 to 200 questions.')
  const seen = new Set<string>()
  return records.map((values, index) => {
    try {
      if (values.length !== columns.length) throw new Error('incorrect column count')
      const item: QuestionRow = Object.fromEntries(columns.map((key, position) => {
        const raw = values[position]
        // Remove the spreadsheet formula escape inserted by the exporter.
        return [key, /^'[=+\-@\t\r\n]/.test(raw) ? raw.slice(1) : raw]
      }))
      if (!String(item.statement).trim()) throw new Error('question is required')
      if (!['mcq', 'multiple_select', 'numerical', 'fill_in_blank', 'coding', 'essay', 'email', 'reading_comprehension'].includes(String(item.question_type))) throw new Error('invalid question type')
      if (!['easy', 'medium', 'hard'].includes(String(item.difficulty))) throw new Error('invalid difficulty')
      if (!['draft', 'verified', 'archived'].includes(String(item.verification_status))) throw new Error('invalid status')
      if (!['true', 'false'].includes(String(item.is_published))) throw new Error('published must be true or false')
      item.is_published = item.is_published === 'true'
      item.marks = Number(item.marks)
      if (!Number.isFinite(item.marks) || Number(item.marks) <= 0) throw new Error('marks must be positive')
      item.options = item.options ? JSON.parse(String(item.options)) : []
      item.answer_config = item.answer_config ? JSON.parse(String(item.answer_config)) : null
      if (!Array.isArray(item.options)) throw new Error('options must be an array')
      if (item.answer_config !== null && (typeof item.answer_config !== 'object' || Array.isArray(item.answer_config))) throw new Error('answer key must be an object')
      const key = JSON.stringify([String(item.statement).trim().toLowerCase(), String(item.topic_id).toLowerCase()])
      if (seen.has(key)) throw new Error('duplicate question in the selected topic')
      seen.add(key)
      return item
    } catch (error) {
      throw new Error(`CSV record ${index + 2}: ${error instanceof Error ? error.message : 'invalid data'}`)
    }
  })
}

export function writeQuestionCsv(rows: QuestionRow[]) {
  const quote = (raw: unknown) => {
    let value = raw === null || raw === undefined ? '' : typeof raw === 'object' ? JSON.stringify(raw) : String(raw)
    if (/^[=+\-@\t\r\n]/.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }
  return [columns.join(','), ...rows.map((row) => columns.map((column) => quote(row[column])).join(','))].join('\r\n')
}
