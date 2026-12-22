import { Component, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { supabase } from '../../lib/supabase'
import type { Availability, Setup } from './contracts'
import { Dictation } from './audio'

type Company = { id: string; name: string }
type Role = { id: string; company_id: string; title: string; hiring_year: number }
type Stage = {
  id: string
  title: string
  company_role_id: string
  recruitment_stage_topics: { batch_topics: { topics: { title: string } } }[]
}
const field = 'mt-1 block w-full min-w-0 rounded-lg border bg-white p-2.5 font-normal'
function choices(label: string, key: string, values: string[], initial?: string) {
  return (
    <label>
      {label}
      <select className={field} name={key} defaultValue={initial}>
        {values.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </label>
  )
}
export function SetupForm({
  availability,
  start,
  busy,
}: {
  availability?: Availability
  start: (data: Setup) => void
  busy: boolean
}) {
  const [companies, setCompanies] = useState<Company[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [stages, setStages] = useState<Stage[]>([])
  const [params] = useSearchParams()
  const [company, choose] = useState(params.get('company') ?? '')
  const [role, pick] = useState(params.get('role') ?? '')
  const [mode, change] = useState(availability?.voice ? 'voice' : 'text')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [tags, update] = useState('')
  const [fileStatus, describe] = useState('')
  const [notice, say] = useState('')
  const worker = useRef<Worker | null>(null)
  useEffect(() => {
    if (!supabase) return
    void Promise.all([
      supabase.from('companies').select('id,name').eq('is_published', true).order('name'),
      supabase
        .from('company_roles')
        .select('id,company_id,title,hiring_year')
        .eq('is_published', true)
        .order('title'),
      supabase
        .from('recruitment_stages')
        .select('id,title,company_role_id,recruitment_stage_topics(batch_topics(topics(title)))')
        .eq('is_published', true)
        .order('stage_order'),
    ]).then(([a, b, c]) => {
      if (a.error || b.error || c.error)
        say('Some company paths are unavailable. You can still enter a custom role.')
      if (!a.data?.some((c) => c.id === params.get('company'))) choose('')
      if (!b.data?.some((r) => r.id === params.get('role') && r.company_id === params.get('company')))
        pick('')
      setCompanies(a.data ?? [])
      setRoles(b.data ?? [])
      setStages((c.data ?? []) as unknown as Stage[])
    })
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((d) => setDevices(d.filter((x) => x.kind === 'audioinput')))
      .catch(() => setDevices([]))
    return () => worker.current?.terminate()
  }, [params])
  const [file, retry] = useState<File>()
  const [progress, move] = useState(0)
  function parse(file?: File) {
    retry(file)
    move(0)
    worker.current?.terminate()
    worker.current = null
    update('')
    describe('')
    if (!file) return
    if (!file.size) return describe('This file is empty.')
    if (file.size > 2_000_000) return describe('File exceeds 2 MB.')
    if (!/\.(pdf|docx)$/i.test(file.name)) return describe('Choose a PDF or DOCX file.')
    move(10)
    describe('Reading locally…')
    try {
      const reader = new Worker(new URL('./resume.worker.ts', import.meta.url), { type: 'module' })
      worker.current = reader
      const timeout = setTimeout(() => finish('Processing timed out. Try a smaller file.'), 15000)
      function finish(message: string, value = '') {
        clearTimeout(timeout)
        if (worker.current !== reader) return
        reader.terminate()
        worker.current = null
        update(value)
        move(0)
        describe(message)
      }
      reader.onmessage = ({ data }) => {
        // PDF.js also posts its own ready envelope on this worker channel.
        if (worker.current !== reader) return
        if (data?.kind === 'resume-progress') {
          move(40)
          describe('Extracting skills on this device…')
        }
        if (data?.kind === 'resume-error' && typeof data.reason === 'string') finish(data.reason)
        if (data?.kind === 'resume-result' && typeof data.tags === 'string')
          finish(
            data.tags
              ? 'Resume processed. Review the keywords before consenting.'
              : 'Document read. No matching skills found. Enter skills manually.',
            data.tags,
          )
      }
      reader.onerror = reader.onmessageerror = () =>
        finish('Local reader unavailable. Retry or enter skills manually.')
      reader.postMessage(file)
    } catch {
      worker.current?.terminate()
      worker.current = null
      move(0)
      describe('Reader unavailable. Enter skills manually.')
    }
  }
  const selected = roles.find((r) => r.id === role && r.company_id === company)
  const voice = mode === 'voice'
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const value = (k: string) => String(form.get(k) ?? '').trim()
        const stage = stages.find((s) => s.id === value('round'))
        const topics =
          stage?.recruitment_stage_topics
            ?.map((t) => t.batch_topics?.topics?.title)
            .filter(Boolean)
            .slice(0, 5)
            .join(', ')
            .slice(0, 300) ?? ''
        start({
          mode,
          company: companies.find((c) => c.id === company)?.name ?? value('company'),
          role: selected?.title ?? value('role'),
          stage: stage?.title ?? '',
          topics,
          minutes: Number(value('minutes')),
          language: 'English',
          format: value('format'),
          difficulty: value('difficulty'),
          style: value('style'),
          level: value('level'),
          skills: [value('skills'), tags].filter(Boolean).join(', ').slice(0, 300),
          description: value('description'),
          device: value('device'),
          consent: form.has('consent'),
        })
      }}
    >
      <fieldset
        disabled={busy}
        className="grid min-w-0 gap-5 text-sm sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
      >
        <section className="grid min-w-0 gap-4 rounded-2xl border bg-white p-5 font-medium sm:col-span-2 sm:grid-cols-2 lg:col-span-1">
          <h2 className="text-lg font-bold sm:col-span-2">Design your session</h2>
          {notice && <p className="sm:col-span-2">{notice}</p>}
          <label>
            Company
            <select
              className={field}
              value={company}
              onChange={(e) => {
                choose(e.target.value)
                pick('')
              }}
            >
              <option value="">Any or custom</option>
              {companies.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {!company && (
            <label>
              Custom company (optional)
              <input className={field} name="company" maxLength={100} />
            </label>
          )}
          {company && (
            <label>
              Job role
              <select className={field} value={role} onChange={(e) => pick(e.target.value)}>
                <option value="">Custom role</option>
                {roles
                  .filter((r) => r.company_id === company)
                  .map((r) => (
                    <option value={r.id} key={r.id}>
                      {r.title} · {r.hiring_year}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!selected ? (
            <label>
              Target role
              <input className={field} name="role" maxLength={100} required pattern=".*\S.*" />
            </label>
          ) : (
            <label>
              Round
              <select className={field} key={role} name="round" defaultValue={params.get('round') ?? ''}>
                <option value="">General</option>
                {stages
                  .filter((s) => s.company_role_id === role)
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.title}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {choices(
            'Interview type',
            'format',
            [
              'Mixed',
              'Technical',
              'HR',
              'Behavioral',
              'Managerial',
              'Coding discussion',
              'Project',
              'Resume skills',
              'System design',
            ],
            params.get('format') ?? 'Mixed',
          )}
          {choices('Level', 'level', ['Fresher', 'Experienced'])}
          {choices('Difficulty', 'difficulty', ['Adaptive', 'Easy', 'Medium', 'Hard'])}
          {choices('Style', 'style', ['Realistic', 'Coaching'])}
          <label>
            Relevant skills
            <input className={field} name="skills" maxLength={150} />
          </label>
          <label className="sm:col-span-2">
            Public job requirements (optional)
            <textarea className={field} name="description" maxLength={1200} />
          </label>
          <div className="space-y-2 rounded-xl bg-slate-50 p-4 sm:col-span-2">
            <label>
              Optional resume · processed on this device
              <input
                className={field}
                type="file"
                accept=".pdf,.docx"
                onChange={(e) => {
                  parse(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            <p className="font-normal text-muted">
              PDF up to 8 pages or DOCX · 2 MB. Only approved keywords join your skills. No file upload.
            </p>
            {fileStatus && (
              <>
                <p role="status">{fileStatus}</p>
                {progress > 0 ? (
                  <progress aria-label="Local processing" max={2} value={progress === 40 ? 1 : 0} />
                ) : (
                  file &&
                  !tags && (
                    <button type="button" className="mr-4 text-brand underline" onClick={() => parse(file)}>
                      Retry extraction
                    </button>
                  )
                )}
                {tags && (
                  <>
                    <p>{tags}</p>
                    <label>
                      Keep keywords
                      <input
                        className={field}
                        value={tags}
                        maxLength={150}
                        onChange={(e) => update(e.target.value)}
                      />
                    </label>
                  </>
                )}
                <button type="button" className="text-brand underline" onClick={() => parse()}>
                  Remove resume context
                </button>
              </>
            )}
          </div>
        </section>
        <section className="min-w-0 space-y-4 self-start rounded-2xl border bg-white p-5 sm:col-span-2 lg:col-span-1">
          <h2 className="text-lg font-bold">Conversation</h2>
          {(['voice', 'text', 'speech'] as const).map((key, i) => {
            const disabled =
              key === 'voice'
                ? !availability?.voice
                : !availability?.text || (key === 'speech' && (!Dictation || !window.speechSynthesis))
            return (
              <label
                key={key}
                className={
                  'block rounded-xl border p-3 ' +
                  (disabled ? 'text-muted' : mode === key ? 'border-brand bg-blue-50' : '')
                }
              >
                <input
                  type="radio"
                  name="mode"
                  checked={key === mode}
                  onChange={() => change(key)}
                  disabled={disabled}
                />{' '}
                {
                  ['Gemini Live · two-way audio', 'Text · adaptive questions', 'Browser speech · turn-based'][
                    i
                  ]
                }
                {disabled ? ' (unavailable)' : ''}
              </label>
            )
          })}
          {voice && (
            <label className="block">
              Microphone
              <select className={field} name="device">
                <option value="">System default</option>
                {devices
                  .filter((d) => d.deviceId)
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || 'Input ' + (i + 1)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="block">
            Duration
            <select className={field} name="minutes">
              {[5, 10, 15, 20, 30, 45, 60]
                .filter((n) => n <= (availability?.minutes ?? 5) && (!voice || n <= 10))
                .map((n) => (
                  <option key={n} value={n}>
                    {n} minutes
                  </option>
                ))}
            </select>
          </label>
          {availability && (
            <p>
              Up to {availability.daily} starts per UTC day. Disconnects count. The timer continues during
              pauses.
            </p>
          )}
          <div className="space-y-2 rounded-lg bg-amber-50 p-4 leading-relaxed">
            <p>
              Use fictional, non-identifying examples only. No personal, confidential or sensitive details.
              Google may train on inputs and outputs and use human reviewers.
            </p>
            <p>
              Gemini receives the setup, skills, responses and transcript for questions and feedback.
              yourrPlacement saves the transcript and report privately for seven days, without raw audio.
            </p>
            {voice && (
              <p>Microphone audio streams to Google for conversation and transcription. Use headphones.</p>
            )}
            {mode === 'speech' && (
              <p>
                Browser dictation and playback may use external services. Review dictated text before sending
                to Gemini.
              </p>
            )}
            <label key={mode + tags} className="block font-semibold">
              <input name="consent" type="checkbox" required /> I am 18+, in India and consent to this
              processing{tags ? ' including the keywords above' : ''}
              {mode !== 'text' ? ', microphone and transcription' : ''}.
            </label>
          </div>
          <Button
            className="w-full"
            disabled={busy || !!progress || !(voice ? availability?.voice : availability?.text)}
          >
            {busy ? 'Connecting…' : 'Start interview'}
          </Button>
        </section>
      </fieldset>
    </form>
  )
}
export class SetupBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="rounded-xl border p-5">
        Setup could not be displayed.{' '}
        <button className="underline" onClick={() => this.setState({ failed: false })}>
          Reset setup
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
