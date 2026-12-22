export function Prompt({ text }: { text: string }) {
  const plain = <p className="whitespace-pre-wrap">{text}</p>
  if (!text.startsWith('studio:')) return plain
  let doc: unknown
  try {
    doc = JSON.parse(text.slice(7))
  } catch {
    return plain
  }
  if (!doc || typeof doc !== 'object') return plain
  const { code, passage, figures, bars, table, pie: docPie, diagram, line } = doc as Record<string, unknown>
  const rows = (x: unknown): x is (string | number)[][] =>
    Array.isArray(x) &&
    x.length > 0 &&
    x.length <= 100 &&
    x.every((r) => Array.isArray(r) && r.every((v) => typeof v === 'string' || typeof v === 'number'))
  return (
    <div className="grid min-w-0 gap-4 text-ink">
      {typeof passage === 'string' && (
        <blockquote className="border-l-4 border-indigo-300 pl-4">{passage}</blockquote>
      )}
      {typeof code === 'string' && (
        <pre className="overflow-auto rounded-xl bg-slate-950 p-4 text-white">
          <code>
            {code
              .split(
                /(\b(?:if|else|return|for|in|while|def|print|range|class|int|let|const|function|public|static|void|new|true|false|\d+)\b)/g,
              )
              .map((s, i) => (
                <span key={i} className={i % 2 ? 'text-cyan-300' : ''}>
                  {s}
                </span>
              ))}
          </code>
        </pre>
      )}
      {typeof docPie === 'number' && docPie >= 0 && docPie <= 100 && (
        <svg
          className="mx-auto w-40"
          viewBox="0 0 100 100"
          role="img"
          aria-label={'Shaded sector covers ' + docPie + ' percent'}
        >
          <circle cx="50" cy="50" r="50" fill="#c7d2fe" />
          <circle
            cx="50"
            cy="50"
            r="25"
            fill="none"
            pathLength="100"
            stroke="#4338ca"
            strokeWidth="50"
            strokeDasharray={docPie + ' 100'}
            transform="rotate(-90 50 50)"
          />
        </svg>
      )}
      {diagram === 'triangle' && (
        <svg
          role="img"
          aria-label="Triangle inside a square"
          className="mx-auto w-36"
          viewBox="0 0 100 100"
          fill="none"
          stroke="#4338ca"
          strokeWidth="3"
        >
          <rect x="4" y="4" width="92" height="92" />
          <path d="M50 18 L82 76 H18 Z" />
        </svg>
      )}
      {Array.isArray(line) &&
        line.length >= 2 &&
        line.length <= 20 &&
        line.every((x) => typeof x === 'number' && x >= 0) && (
          <svg
            viewBox="0 0 320 156"
            className="w-full max-w-lg"
            role="img"
            aria-label={'Daily totals ' + line.join(', ')}
          >
            <path d="M24 10 V128 H308" stroke="#777" fill="none" />
            {line.map((v, i) => {
              const x = 36 + (252 * i) / (line.length - 1),
                y = 120 - (92 * v) / Math.max(1, ...line)
              return (
                <g key={i}>
                  {i > 0 && (
                    <line
                      x1={x - 252 / (line.length - 1)}
                      y1={120 - (92 * line[i - 1]) / Math.max(1, ...line)}
                      x2={x}
                      y2={y}
                      stroke="#4338ca"
                      strokeWidth="3"
                    />
                  )}
                  <circle cx={x} cy={y} r="4" fill="#4338ca" />
                  <text x={x} y={y - 8} textAnchor="middle">
                    {v}
                  </text>
                  <text x={x} y={148} textAnchor="middle">
                    Day {i + 1}
                  </text>
                </g>
              )
            })}
          </svg>
        )}
      {Array.isArray(figures) && (
        <div className="flex flex-wrap gap-2 text-3xl text-indigo-700">
          {figures.map((f, i) => (
            <span key={i} className="rounded border bg-white p-3">
              {String(f)}
            </span>
          ))}
        </div>
      )}
      {rows(table) && (
        <div className="overflow-auto">
          <table>
            {table.map((row, i) => (
              <tbody key={i}>
                <tr>
                  {row.map((v, j) =>
                    i ? (
                      <td className="border p-2" key={j}>
                        {v}
                      </td>
                    ) : (
                      <th className="border p-2" key={j}>
                        {v}
                      </th>
                    ),
                  )}
                </tr>
              </tbody>
            ))}
          </table>
        </div>
      )}
      {rows(bars) &&
        bars.map(([label, v], i) => (
          <div key={i}>
            {label} · {v}
            <div
              className="h-4 rounded-r bg-indigo-600"
              style={{ width: (100 * Number(v)) / Math.max(1, ...bars.map((r) => Number(r[1]))) + '%' }}
            />
          </div>
        ))}
    </div>
  )
}
