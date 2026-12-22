import { useCallback, useEffect, useState, useRef } from 'react'
import { AccessNotice } from '../membership/AccessNotice'
import { Recorder, Listen } from './Audio'
import { feedback } from './feedback'
import { AudioLines, BookOpen, PencilLine, Timer } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Button } from '../../components/ui/Button'
import { PageShell, Loading } from '../../pages/BatchesPage'

const kinds = {
  read: 'Reading aloud',
  repeat: 'Repeat sentences',
  short: 'Short spoken Q&A',
  jumble: 'Jumbled sentences',
  story: 'Story retelling',
  open: 'Open speaking',
  grammar: 'Grammar and error correction',
  reading: 'Reading comprehension',
  listening: 'Listening comprehension',
  situation: 'Situational awareness',
  email: 'Email writing',
}
type Kind = keyof typeof kinds
type Task = {
  asset_id?: string
  kind: Kind
  prompt: string
  passage?: string
  listen: boolean
  choices: string[]
  prep: number
  seconds: number
}
type Review = {
  task: Task & { audio: string; answers: string[]; explanation: string }
  answer: string | null
  correct: boolean | null
}
type Session = {
  id: string
  title: string
  exam: boolean
  version: string
  total: number
  pos: number
  task: Task
  played: number
  plays: number
  sound?: string
  deadline: string
  begins: string
  now: string
  result?: Review[]
}
type Home = {
  full:boolean
  remaining:Record<string,number>
  kinds?:string[]
  presets: { id: string; title: string; source: string; plays: number; sections: string[] }[]
  history: { id: string; title: string; created_at: string; completed: string }[]
}
const panel = 'rounded-3xl border bg-white p-5 shadow-sm sm:p-8'
const field = 'min-w-0 max-w-full rounded-xl border bg-white p-3 text-sm'
const title = (s: string) =>
  s.startsWith('group:') ? 'Comprehension group' : Object.hasOwn(kinds, s) ? kinds[s as Kind] : s
async function rpc<T>(action: string, payload: object = {}): Promise<T> {
  const result = await supabase!.rpc('studio', { action, payload })
  if (result.error) throw new Error(({quota_exhausted:'Your plan limit is reached. Check My Learning for remaining attempts.',package_restricted:'This exercise is outside your current plan. Choose another drill or explore plans.'} as Record<string,string>)[result.error.message]??result.error.message)
  return result.data
}

export default function Studio({reportsOnly=false}:{reportsOnly?:boolean}) {
  const [home, setHome] = useState<Home>()
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [level, setLevel] = useState('any')
  const [exam, setExam] = useState('')
  const [preset, setPreset] = useState('')
  const version = useRef(0)
  const load=useCallback(async (action = 'home', payload: object = {}) => {
    const request = ++version.current
    setPending(true)
    setError('')
    try {
      if (action === 'delete') {
        await rpc('delete', payload)
        action = 'home'
      }
      const data = await rpc<Session & Home>(action, payload)
      if (request !== version.current) return
      if (action === 'home') {
        setHome(data)
        setSession(undefined)
      } else setSession(data)
      if(!reportsOnly)history.replaceState(null, '', action === 'home' ? '/studio' : '/studio?id=' + data.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      if (request === version.current) setPending(false)
    }
  },[reportsOnly])
  useEffect(() => {
    const id = reportsOnly?null:new URLSearchParams(location.search).get('id')
    const timer = setTimeout(() => void load(id ? 'resume' : 'home', { id }), 0)
    return () => clearTimeout(timer)
  }, [load,reportsOnly])
  const chosen = home?.presets.find((p) => p.id === preset) ?? home?.presets[0]
  return (
    <PageShell
      eyebrow="SPEAK · LISTEN · WRITE"
      title={reportsOnly?'Studio reports':'Communication Studio'}
      description="Build confidence in English with short drills or a timed campus simulation. Your results are for practice only."
    >
      {!reportsOnly && !session && <AccessNotice feature="communication"/>}
      {error && (
        <div role="alert" className="mb-4 rounded-xl bg-rose-50 p-4">
          {error}{' '}
          <Button variant="secondary" onClick={() => load()}>
            Reload Studio
          </Button>
        </div>
      )}
      {session ? (
        <div className="mx-auto max-w-3xl space-y-4">
          <Button variant="ghost" onClick={() => load()}>
            ← Studio & history
          </Button>
          {session.result ? (
            <>
              <Report items={session.result} />
              {!reportsOnly && !session.exam && (
                <Button disabled={pending} onClick={() => load('start', { kind: session.title, level: 'any' })}>
                  Practice this section again
                </Button>
              )}
            </>
          ) : (
            <Step key={session.id + session.pos} session={session} pending={pending} error={error} load={load} />
          )}
        </div>
      ) : !home ? (
        <Loading />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[2fr_1fr]">
          {!reportsOnly&&<section className="space-y-5">
            <div className="flex flex-wrap gap-2 rounded-2xl bg-indigo-100 p-1.5">
              {(home.full?['Practice', 'Assessment']:['Practice']).map((m, i) => (
                <button
                  key={m}
                  aria-pressed={Boolean(exam) === Boolean(i)}
                  onClick={() => setExam(i ? 'exam' : '')}
                  className="flex-1 rounded-xl p-3 font-semibold text-indigo-800 aria-pressed:bg-white aria-pressed:shadow-sm"
                >
                  {m}
                </button>
              ))}
            </div>
            {!exam ? (
              <>
                <label className="flex items-center justify-between font-semibold">
                  Difficulty
                  <select className={field} value={level} onChange={(e) => setLevel(e.target.value)}>
                    {['any', 'easy', 'medium', 'hard'].map((x) => (
                      <option key={x} value={x}>
                        {x === 'any' ? 'Any level' : x}
                      </option>
                    ))}
                  </select>
                </label>
                {Object.entries(home.remaining??{}).map(([unit,left])=><p key={unit} className="text-sm font-medium">{left} starts left {unit==='attempts'?'overall':'this '+unit+' (UTC)'}</p>)}
                <div className="grid gap-3 sm:grid-cols-2">
                  {Object.entries(kinds).filter(([kind])=>!home.kinds||home.kinds.includes(kind)).map(([kind, name], i) => {
                    const Icon = i < 6 ? AudioLines : i === 10 ? PencilLine : BookOpen
                    return (
                      <button
                        disabled={pending||Object.values(home.remaining??{}).includes(0)}
                        key={kind}
                        onClick={() => load('start', { kind, level })}
                        className="group flex items-center gap-4 rounded-2xl border bg-white p-5 text-left font-semibold text-ink transition hover:border-indigo-400 hover:shadow-md"
                      >
                        <span className="rounded-xl bg-indigo-50 p-3 text-indigo-700 group-hover:bg-indigo-100">
                          <Icon />
                        </span>
                        {name}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : chosen ? (
              <div className={panel + ' grid gap-5'}>
                <label>
                  Assessment preset
                  <select
                    className={field + ' mt-2 block w-full'}
                    value={chosen.id}
                    onChange={(e) => setPreset(e.target.value)}
                  >
                    {home.presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
                </label>
                {chosen.source ? (
                  <a className="text-brand underline" href={chosen.source}>
                    Review recruitment source
                  </a>
                ) : (
                  <strong>Illustrative simulation · no company endorsement</strong>
                )}
                <ol className="list-inside list-decimal">
                  {chosen.sections.map((s, i) => (
                    <li key={i}>{title(s)}</li>
                  ))}
                </ol>
                <p>
                  Move forward only. Each audio prompt allows {chosen.plays} play(s). The timer continues after
                  refresh. Late answers are marked unanswered.
                </p>
                <Recorder />
                <p>Check that you can hear your test recording, or continue using text.</p>
                <Button disabled={pending} onClick={() => load('start', { preset: chosen.id })}>
                  Start assessment
                </Button>
              </div>
            ) : (
              <p>No assessments published.</p>
            )}
          </section>}
          <aside className={panel + ' space-y-4'}>
            <h2 className="text-xl font-bold">My sessions</h2>
            <p className="text-sm text-muted">
              Submitted text and feedback are saved to your account. Leave out personal details.
            </p>
            {!home.history.some(h=>!reportsOnly||h.completed) && <p>Complete a drill to see your first report.</p>}
            {home.history.filter(h=>!reportsOnly||h.completed).map((h) => (
              <div className="border-t pt-3" key={h.id}>
                <strong>{title(h.title)}</strong>
                <p className="text-sm">{new Date(h.created_at).toLocaleString()}</p>
                <Button disabled={pending} variant="ghost" onClick={() => load('resume', { id: h.id })}>
                  {h.completed ? 'Report' : 'Resume'}
                </Button>
                <Button
                  disabled={pending}
                  variant="ghost"
                  onClick={() => confirm('Delete this session and its answers?') && load('delete', { id: h.id })}
                >
                  Delete
                </Button>
              </div>
            ))}
          </aside>
        </div>
      )}
    </PageShell>
  )
}

function Step({
  session: s,
  pending,
  error,
  load,
}: {
  session: Session
  pending: boolean
  error: string
  load: (action: string, payload: object) => Promise<void>
}) {
  const t = s.task
  const [assetReady, ready] = useState(!t.asset_id)
  const [asset, setAsset] = useState<{ mime: string; body: string; alt: string }>()
  useEffect(() => {
    if (!t.asset_id) return
    const abort = new AbortController()
    void supabase!
      .rpc('studio_asset', { session_id: s.id, step: s.pos })
      .abortSignal(abort.signal)
      .then(({ data }) => {
        if (data) setAsset(data)
        if (!abort.signal.aborted) ready(true)
      })
    return () => abort.abort()
  }, [t.asset_id, s.id, s.pos, s.played])
  const media = asset ? 'data:' + asset.mime + ';base64,' + asset.body : undefined
  const [answer, setAnswer] = useState('')
  const [now, setNow] = useState(() => Date.parse(s.now))
  const base = { id: s.id, pos: s.pos }
  const prep = Math.ceil((Date.parse(s.begins) - now) / 1000)
  const left = Math.ceil((Date.parse(s.deadline) - now) / 1000)
  const active = !!s.deadline && prep <= 0 && left > 0
  const submit = () => load('answer', { ...base, answer })
  const sent = useRef(false)
  useEffect(() => {
    const start = performance.now()
    const tick = () => setNow(Date.parse(s.now) + performance.now() - start)
    tick()
    const timer = setInterval(tick, 200)
    return () => clearInterval(timer)
  }, [s.now])
  useEffect(() => {
    if (left <= 0 && !pending && !error && !sent.current) {
      sent.current = true
      void submit()
    }
  })
  return (
    <section className={panel + ' space-y-5'}>
      <div className="flex flex-wrap justify-between gap-2 font-semibold text-brand">
        <span>
          {s.exam ? 'Assessment' : 'Practice'} · {s.pos + 1} of {s.total}
        </span>
        <span className="flex gap-2">
          <Timer size={20} />
          {!s.deadline
            ? t.seconds + 's response'
            : prep > 0
              ? 'Prepare ' + prep + 's'
              : Math.max(left, 0) + 's left'}
        </span>
      </div>
      <progress
        aria-label="Session progress"
        className="w-full accent-indigo-600"
        max={s.total}
        value={s.pos + 1}
      />
      <h2 className="text-2xl font-bold" aria-live="polite">
        {title(t.kind)}
      </h2>
      {t.passage && <blockquote className="rounded-xl bg-indigo-50 p-5">{t.passage}</blockquote>}
      {asset?.mime === 'image/png' && <img src={media} alt={asset.alt} className="mx-auto max-h-64" />}
      <p className="text-lg">{t.prompt}</p>
      {!s.deadline && (
        <>
          <p>
            You have {t.prep}s to prepare, then {t.seconds}s to{' '}
            {t.choices.length
              ? 'choose one answer'
              : t.kind === 'email'
                ? 'compose an email'
                : 'respond aloud or type'}
            . Your answer submits automatically.
          </p>
          {t.listen && s.exam && s.played >= s.plays && !s.sound && (
            <p>Playback limit reached. You may continue or return to Studio to start again.</p>
          )}
          {t.listen && (
            <Listen
              count={s.played}
              audio={asset?.mime === 'audio/wav' ? media : undefined}
              sound={assetReady ? s.sound : undefined}
              disabled={pending || (s.exam && s.played >= s.plays)}
              play={() => {
                if (t.asset_id) ready(false)
                void load('play', base)
              }}
            />
          )}
          {!t.choices.length && t.kind !== 'email' && <Recorder />}
          <Button disabled={pending || (t.listen && s.played === 0)} onClick={() => load('begin', base)}>
            Begin countdown
          </Button>
        </>
      )}
      {s.deadline && (
        <>
          {!t.choices.length && t.kind !== 'email' && <Recorder active={active && !pending} onText={setAnswer} />}
          {t.choices.length ? (
            t.choices.map((c) => (
              <label className="flex gap-3 rounded-xl border p-4" key={c}>
                <input
                  type="radio"
                  name="response"
                  disabled={!active || pending}
                  checked={answer === c}
                  onChange={() => setAnswer(c)}
                />
                {c}
              </label>
            ))
          ) : (
            <textarea
              className={field + ' block min-h-40 w-full'}
              aria-label="Response"
              maxLength={4000}
              disabled={!active || pending}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Type your response here"
            />
          )}
          <Button disabled={pending || prep > 0} onClick={submit}>
            {pending ? 'Saving…' : error ? 'Retry submission' : 'Submit and continue'}
          </Button>
        </>
      )}
    </section>
  )
}

function Report({ items }: { items: Review[] }) {
  const scored = items.filter((r) => r.correct !== null)
  return (
    <section className={panel + ' space-y-5'}>
      <h2 className="text-2xl font-bold">Session report</h2>
      {scored.length > 0 && (
        <p>
          Server-scored questions · {scored.filter((r) => r.correct).length} of {scored.length} correct
        </p>
      )}
      {items.map(({ task, answer, correct }, i) => (
        <article key={i} className="space-y-2 border-t pt-4">
          <h3 className="font-bold">
            {title(task.kind)} · {correct === null ? 'Self review' : correct ? 'Correct' : 'Incorrect'}
          </h3>
          <p>{task.prompt}</p>
          {task.audio && <p>{task.audio}</p>}
          <p className="whitespace-pre-wrap wrap-anywhere text-muted">{answer || 'No saved response'}</p>
          {correct === null && answer && <p>{feedback(task, answer)}</p>}
          {correct !== null && <p>Answer · {task.answers[0]}</p>}
          <p className="rounded-xl bg-indigo-50 p-4">{task.explanation}</p>
        </article>
      ))}
    </section>
  )
}
