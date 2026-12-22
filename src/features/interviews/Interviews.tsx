import { useExitGuard } from '../../components/layout/useExitGuard'
import { Challenge } from '../simulations/Challenge'
import { Panel } from './Panel'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { PageShell } from '../../pages/BatchesPage'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../auth/useAuth'
import { SetupForm, SetupBoundary } from './Setup'
import { History, Report, Transcript } from './History'
import { Dictation, microphone, type Mic } from './audio'
import type { Availability, EventData, Feedback, Setup, Turn } from './contracts'

async function api(path: string, token: string, data?: object) {
  const res = await fetch('/interview-api/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(data ?? {}),
    signal: AbortSignal.timeout(20000),
  }).catch((error) => {
    if (error.name === 'TimeoutError')
      throw Error('Interview ' + path + ' request timed out. Check the relay connection and retry.')
    throw error
  })
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'Interview setup required.')
  return result
}
const pendingStatus = new Map<string, Promise<Availability>>()
function interviewStatus(token: string) {
  const pending = pendingStatus.get(token)
  if (pending) return pending
  const request = api('status', token).finally(() => pendingStatus.delete(token))
  pendingStatus.set(token, request)
  return request
}
export default function Interviews() {
  const { session } = useAuth()
  return session ? <Practice key={session.user.id} token={session.access_token} /> : null
}
function Practice({ token }: { token: string }) {
  const [access, show] = useState<boolean>()
  useEffect(() => {
    void supabase?.rpc('has_access', { feature_name: 'interview' }).then(({ data }) => {
      if (typeof data === 'boolean') show(data)
    })
  }, [])
  const [availability, set] = useState<Availability>()
  const [setup, configure] = useState<Setup>()
  const [notice, say] = useState('')
  const [state, status] = useState('setup')
  const [turns, update] = useState<Turn[]>([])
  const [report, result] = useState<Feedback>()
  const [coding, setCoding] = useState(false)
  const [focus, topic] = useState('Introduction')
  const [expanded, expand] = useState(false)
  const [answer, write] = useState('')
  const [paused, pause] = useState(false)
  const [micLost, setMicLost] = useState(false)
  const [talking, setTalking] = useState(false)
  const [muted, mute] = useState(false)
  const [speaking, speak] = useState(false)
  const [level, meter] = useState(0)
  const [seconds, tick] = useState(0)
  const [dictating, record] = useState(false)
  const [refresh, reload] = useState(0)
  const [completedCheck, setCompletedCheck] = useState<{ token: string; refresh: number }>()
  const checking = completedCheck?.token !== token || completedCheck?.refresh !== refresh
  const mic = useRef<Mic | null>(null)
  const recognizer = useRef<InstanceType<NonNullable<typeof Dictation>> | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const expiry = useRef(0),
    generation = useRef(0)
  const hold = useRef(false),
    listening = useRef(false)
  const transcript = useRef<HTMLDivElement>(null)
  function stopMedia() {
    listening.current = false
    mic.current?.close()
    mic.current = null
    recognizer.current?.abort()
    recognizer.current = null
    window.speechSynthesis?.cancel()
  }
  useEffect(() => {
    let active = true
    interviewStatus(token)
      .then((info) => {
        if (!active) return
        set(info)
        say(
          info.notice ||
            (!info.voice && !info.text ? 'No eligible free models available. Check provider setup.' : ''),
        )
      })
      .catch((error) => {
        if (active) {
          set(undefined)
          say(
            error instanceof SyntaxError || error instanceof TypeError
              ? 'Interview setup required. The free service is offline.'
              : error.message,
          )
        }
      })
      .finally(() => {
        if (active) setCompletedCheck({ token, refresh })
      })
    return () => {
      active = false
    }
  }, [token, refresh])
  useEffect(() => {
    const timer = setInterval(() => tick(Math.max(0, Math.ceil((expiry.current - Date.now()) / 1000))), 500)
    const close = () => {
      generation.current++
      stopMedia()
      socket.current?.close()
    }
    window.addEventListener('pagehide', close)
    return () => {
      clearInterval(timer)
      close()
      window.removeEventListener('pagehide', close)
    }
  }, [])
  useEffect(() => {
    const box = transcript.current
    if (box) box.scrollTop = box.scrollHeight
  }, [turns])
  async function start(data: Setup) {
    const attempt = ++generation.current
    const current = () => generation.current === attempt
    setCoding(false)
    topic('Introduction')
    expand(false)
    speak(false)
    status('connecting')
    say('')
    update([])
    result(undefined)
    mute(false)
    setMicLost(false)
    setTalking(false)
    pause(false)
    hold.current = false
    write('')
    try {
      if (data.mode === 'voice') {
        const audio = await microphone(
          String(data.device),
          (frame) => {
            const ws = socket.current
            if (listening.current && ws?.readyState === 1 && ws.bufferedAmount < 32000) ws.send(frame)
          },
          (value, out) => {
            meter(value)
            speak(out)
          },
          () => {
            if (!current()) return
            setMicLost(true)
            setTalking(false)
            mute(true)
            send({ mute: true })
            say('Microphone disconnected. Continue with typed answers.')
          },
        )
        if (!current()) return audio.close()
        mic.current = audio
      }
      const { ticket } = await api('start', token, { ...data, device: undefined })
      if (!current()) return
      let completed = false,
        resumeToken = '',
        retries = 0
      const connect = (credential: string) => {
        if (!current()) return
        const ws = new WebSocket(
          (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/interview-api/live',
        )
        socket.current = ws
        ws.binaryType = 'arraybuffer'
        const timeout = setTimeout(() => ws.close(), 20000)
        ws.onopen = () => ws.send(credential)
        ws.onclose = () => {
          clearTimeout(timeout)
          if (!current() || completed) return
          if (resumeToken && retries < 3 && Date.now() < expiry.current) {
            listening.current = false
            mic.current?.clear()
            mic.current?.mute(true)
            status('reconnecting')
            say('Reconnecting to the same interview. Your timer continues.')
            setTimeout(() => connect(resumeToken), 1200 * ++retries)
            return
          }
          stopMedia()
          status('done')
          say('Connection lost. Check saved history before starting another session.')
        }
        ws.onmessage = ({ data: message }) => {
          if (!current()) return
          if (message instanceof ArrayBuffer) {
            if (!hold.current) mic.current?.play(message)
            return
          }
          const event: EventData = JSON.parse(message)
          if (event.resumeToken) {
            clearTimeout(timeout)
            resumeToken = event.resumeToken
            if (retries) {
              retries = 0
              listening.current = data.mode === 'voice'
              mic.current?.mute(true)
              mute(true)
              status('ready')
              say(
                data.mode === 'voice'
                  ? 'Reconnected. Unmute when ready.'
                  : 'Reconnected. Review the last turn before continuing.',
              )
            }
          }
          if (event.coding !== undefined) setCoding(event.coding)
          if (event.focus) topic(event.focus)
          if (event.started) {
            clearTimeout(timeout)
            configure(data)
            expiry.current = Date.now() + Date.parse(event.expires!) - (event.serverNow ?? Date.now())
            tick(Math.max(0, Math.ceil((expiry.current - Date.now()) / 1000)))
            status('preparing')
          }
          if (event.listening) {
            listening.current = true
            status('ready')
          }
          if (event.thinking !== undefined) status(event.thinking ? 'thinking' : 'ready')
          if (event.interrupt) mic.current?.clear()
          if (event.warning) say(event.warning)
          if (event.retry) write(event.retry)
          if (event.speaker && event.text) {
            const turn = { speaker: event.speaker, text: event.text }
            update((previous) => {
              const tail = previous.at(-1)
              return event.merge && tail?.speaker === turn.speaker
                ? [...previous.slice(0, -1), { ...tail, text: tail.text + turn.text }]
                : [...previous, turn]
            })
            if (data.mode === 'speech' && turn.speaker === 'interviewer' && !hold.current) {
              const utterance = new SpeechSynthesisUtterance(turn.text)
              utterance.lang = 'en-IN'
              utterance.onstart = () => speak(true)
              utterance.onend = utterance.onerror = () => speak(false)
              window.speechSynthesis.speak(utterance)
            }
          }
          if (event.stopping) {
            status('evaluating')
            stopMedia()
          }
          if (event.done) {
            completed = true
            clearTimeout(timeout)
            stopMedia()
            status('done')
            result(event.report)
            say(event.message ?? '')
            if (event.message?.includes('quota')) set(undefined)
          }
        }
      }
      connect(ticket)
    } catch (error) {
      if (!current()) return
      stopMedia()
      status('setup')
      say(
        error instanceof DOMException || error instanceof TypeError
          ? 'Microphone or connection unavailable. Check permissions and network, or select text.'
          : error instanceof Error
            ? error.message
            : 'Could not start.',
      )
    }
  }
  function send(payload: object) {
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify(payload))
  }
  function toggle(value: boolean) {
    setTalking(false)
    mute(value)
    mic.current?.mute(value)
    if (value) send({ mute: true })
  }
  function dictate() {
    if (!Dictation || !setup) return
    if (dictating) return recognizer.current?.abort()
    window.speechSynthesis.cancel()
    const r = new Dictation()
    recognizer.current = r
    r.lang = 'en-IN'
    r.onresult = (e) => write(e.results[0][0].transcript.slice(0, 2000))
    r.onerror = () => say('Dictation unavailable. You can type instead.')
    r.onend = () => record(false)
    try {
      r.start()
      record(true)
    } catch {
      record(false)
      say('Dictation unavailable. You can type instead.')
    }
  }
  const done = state === 'done',
    voice = setup?.mode === 'voice',
    running = setup && !done && state !== 'evaluating'
  useExitGuard(
    !!running,
    'Leave this interview? The session timer will keep running and the start counts towards your allowance.',
  )
  const activity = paused
    ? 'Paused · timer running'
    : state !== 'ready'
      ? state
      : speaking
        ? 'Interviewer speaking'
        : voice
          ? micLost
            ? 'Microphone disconnected'
            : muted && !talking
            ? 'Mic muted'
            : 'Listening'
          : dictating
            ? 'Dictating'
            : 'Your turn'
  return (
    <PageShell
      eyebrow="INTERVIEW STUDIO"
      title="AI interview practice"
      description="Company simulations for practice only. No hiring decisions."
    >
      <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
        {notice && (
          <p className="rounded-lg bg-amber-50 p-4 text-amber-950" role="alert">
            {notice}
          </p>
        )}
        {!setup && !done && notice && (
          <Button
            variant="secondary"
            disabled={checking || state === 'connecting'}
            onClick={() => reload((value) => value + 1)}
          >
            Retry availability
          </Button>
        )}
        {!setup && access !== undefined && (
          <p className="mb-4 text-sm">
            {access ? (
              'Plan access included. Pilot approval and daily service quotas still apply.'
            ) : (
              <Link to="/plans" className="underline">
                Limited to available trials · View Placement Elite
              </Link>
            )}
          </p>
        )}
        {!setup && !done && (
          <SetupBoundary>
            <SetupForm
              key={String(availability?.voice)}
              availability={availability}
              start={start}
              busy={state === 'connecting'}
            />
          </SetupBoundary>
        )}
        {(setup || done) && (
          <section className="space-y-4 rounded-2xl border bg-white p-5">
            <header className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-xl font-bold">
                {done
                  ? 'Session ended'
                  : [setup?.company, setup?.role, setup?.stage].filter(Boolean).join(' · ')}
              </h2>
              {!done && (
                <strong className="tabular-nums">
                  {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </strong>
              )}
            </header>
            {running && (
              <>
                <progress
                  aria-label="Time remaining"
                  className="h-1.5 w-full accent-blue-700"
                  value={seconds}
                  max={setup.minutes * 60}
                />
                <Panel state={activity} setup={setup} turns={turns} level={level} focus={focus} />
                {voice && (
                  <label>
                    Speaker{' '}
                    <input
                      aria-label="Speaker volume"
                      type="range"
                      defaultValue={1}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={(e) => mic.current?.volume(Number(e.target.value))}
                    />
                  </label>
                )}
                {coding && (
                  <Challenge
                    disabled={paused || state !== 'ready'}
                    discuss={(text) => send({ answer: text })}
                  />
                )}
              </>
            )}
            <button
              className="block font-semibold text-brand"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? 'Hide' : 'Show'} transcript ({turns.length})
            </button>
            {expanded && (
              <div
                ref={transcript}
                className="max-h-[44vh] overflow-y-auto"
                tabIndex={0}
                aria-label="Transcript"
              >
                <Transcript turns={turns} />
              </div>
            )}
            {running && (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (answer.trim() && !paused && state === 'ready') {
                      send({ answer })
                      write('')
                      say('')
                    }
                  }}
                >
                  <label>
                    {voice ? 'Type instead or share code' : 'Your response or code'}
                    <textarea
                      maxLength={2000}
                      rows={setup.format === 'Coding discussion' ? 8 : 3}
                      className="mt-1 block w-full rounded-lg border p-3 font-mono"
                      value={answer}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button disabled={paused || !answer.trim() || state !== 'ready'}>Send answer</Button>
                    {setup.mode === 'speech' && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={paused || state !== 'ready'}
                        onClick={dictate}
                      >
                        {dictating ? 'Stop dictation' : 'Dictate answer'}
                      </Button>
                    )}
                    {voice && !micLost && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={paused}
                        onClick={() => toggle(!muted)}
                      >
                        {muted ? 'Unmute' : 'Mute'}
                      </Button>
                    )}
                    {voice && muted && !micLost && (
                      <button
                        type="button"
                        disabled={paused}
                        className="touch-none rounded-lg border px-4"
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId)
                          setTalking(true)
                          mic.current?.mute(false)
                        }}
                        onLostPointerCapture={() => toggle(true)}
                        onKeyDown={(e) => {
                          if (e.key === ' ') {
                            setTalking(true)
                            mic.current?.mute(false)
                          }
                        }}
                        onKeyUp={() => toggle(true)}
                        onBlur={() => toggle(true)}
                      >
                        Hold to talk
                      </button>
                    )}
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() => {
                        setTalking(false)
                        hold.current = !paused
                        pause(!paused)
                        send({ pause: !paused })
                        mic.current?.mute(!paused || muted)
                        if (!paused) {
                          mic.current?.clear()
                          recognizer.current?.abort()
                          window.speechSynthesis?.cancel()
                        }
                      }}
                    >
                      {paused ? 'Resume' : 'Pause'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        if (socket.current?.readyState === 1) {
                          send({ end: true })
                          status('evaluating')
                        } else {
                          generation.current++
                          status('done')
                          say('Disconnected. The relay will close the interrupted session.')
                        }
                        stopMedia()
                      }}
                    >
                      End interview
                    </Button>
                  </div>
                </form>
              </>
            )}
            {state === 'evaluating' && <p role="status">Saving transcript and checking feedback…</p>}
            {done && (
              <>
                <Report report={report} turns={turns} />
                <Button
                  onClick={() => {
                    configure(undefined)
                    status('setup')
                    reload(refresh + 1)
                  }}
                >
                  Back to setup and history
                </Button>
              </>
            )}
          </section>
        )}
        {!setup && !done && <History />}
      </div>
    </PageShell>
  )
}
