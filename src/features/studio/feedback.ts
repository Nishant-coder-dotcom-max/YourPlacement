const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? []
export function similarity(reference: string, answer: string) {
  const a = words(reference).slice(0, 400),
    b = words(answer).slice(0, 400)
  // Word edit distance with a traceback for omitted words.
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i + j))
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]))
  const missing = []
  let i = a.length,
    j = b.length
  const score = Math.round(100 * (1 - d[i][j] / Math.max(i, j, 1)))
  while (i || j) {
    if (i && j && d[i][j] === d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1])) {
      i--
      j--
    } else if (i && d[i][j] === d[i - 1][j] + 1) missing.unshift(a[--i])
    else j--
  }
  return { score, missing }
}
export function feedback(t: { kind: string; prompt: string; audio: string; answers: string[] }, text: string) {
  const tokens = words(text)
  if (!tokens.length) return 'No text available to evaluate.'
  if (['read', 'repeat', 'jumble'].includes(t.kind)) {
    const targets = t.kind === 'jumble' ? t.answers : [t.kind === 'read' ? t.prompt : t.audio]
    const match = targets
      .filter(Boolean)
      .map((x) => similarity(x, text))
      .sort((a, b) => b.score - a.score)[0]
    return match
      ? 'Word sequence match · ' +
          match.score +
          '%' +
          (match.missing.length ? ' · Possible omissions — ' + match.missing.join(', ') : '') +
          ' · Recognition may miss words. This measures text only.'
      : 'No reference available.'
  }
  const hits = t.answers.filter((a) => tokens.includes(a.toLowerCase()))
  const checks = [
    tokens.length + ' words',
    new Set(tokens).size + ' distinct',
    ...(t.answers.length?[hits.length + ' of ' + t.answers.length + ' keywords']:[]),
  ]
  if (t.kind === 'story')
    checks.push(
      hits.every((a, i) => !i || tokens.indexOf(a) > tokens.indexOf(hits[i - 1]))
        ? 'Check the ending against the model story'
        : 'Review the event order',
    )
  if (t.kind === 'email') {
    if (!/^subject\s*:\s*\S/i.test(text)) checks.push('Add a subject line')
    if (!/\b(please|sorry|thank|apologise|apologize)\b/i.test(text)) checks.push('Consider a polite closing')
    if (!/[.!?]/.test(text)) checks.push('Check sentence punctuation')
  }
  if (t.kind === 'open' && !/because|example|first|finally/i.test(text))
    checks.push('Try connecting your point to a reason or example')
  return 'Heuristic feedback · ' + checks.join(' · ')
}
