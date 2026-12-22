import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'

type Recognition = {
  processLocally?: boolean
  continuous: boolean
  lang: string
  start: () => void
  abort: () => void
  onresult: (e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void
  onerror: () => void
}
type Engine = {
  new (): Recognition
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>
}
const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine }
const EngineClass = browser.SpeechRecognition ?? browser.webkitSpeechRecognition

export function Listen({
  sound,
  play,
  disabled,
  count,
  audio,
}: {
  audio?: string
  count: number
  sound?: string
  play: () => void
  disabled: boolean
}) {
  const [fallback, setFallback] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!sound) return
    if (audio) {
      const player = new Audio(audio)
      player.onplaying = () => setPlaying(true)
      player.onended = () => setPlaying(false)
      void player.play().catch(() => {
        setPlaying(false)
        setFallback(true)
      })
      return () => player.pause()
    }
    if (!window.speechSynthesis) return
    const voice = new SpeechSynthesisUtterance(sound)
    voice.lang = 'en-IN'
    const voices = speechSynthesis.getVoices()
    voice.voice = voices.find((v) => v.localService && v.lang.startsWith('en')) ?? null
    let alive = true
    const finish = (failed: boolean) => {
      if (alive) {
        setPlaying(false)
        setFallback(failed)
      }
    }
    voice.onstart = () => {
      if (alive) setPlaying(true)
    }
    voice.onerror = () => finish(true)
    voice.onend = () => {
      clearTimeout(timeout)
      finish(false)
    }
    const timeout = setTimeout(() => finish(true), Math.max(12000, sound.length * 120))
    speechSynthesis.speak(voice)
    return () => {
      alive = false
      clearTimeout(timeout)
      speechSynthesis.cancel()
    }
  }, [sound, count, audio])
  return (
    <div className="space-y-2">
      <Button variant="secondary" disabled={disabled || playing} onClick={play}>
        {playing ? 'Playing…' : sound ? 'Replay audio' : 'Play prompt'}
      </Button>
      {sound && (fallback || !window.speechSynthesis || show) ? (
        <p>Text alternative · {sound}</p>
      ) : (
        sound && (
          <Button variant="ghost" onClick={() => setShow(true)}>
            Audio failed? Show text
          </Button>
        )
      )}
      <p className="text-xs text-muted">The browser may use an online voice for the exercise text.</p>
    </div>
  )
}

export function Recorder({ onText, active = true }: { onText?: (text: string) => void; active?: boolean }) {
  const [recording, setRecording] = useState(false)
  const [message, setMessage] = useState('')
  const [local, localOnly] = useState(false)
  const [consent, setConsent] = useState(false)
  const [url, setUrl] = useState('')
  const [pace, setPace] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const release = useRef<() => void>(() => {})
  const generation = useRef(0)
  const supported = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  useEffect(() => {
    const clear = () => {
      generation.current++
      release.current()
    }
    window.addEventListener('pagehide', clear)
    return () => {
      clear()
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  useEffect(() => {
    if (!active) {
      generation.current++
      release.current()
    }
  }, [active])
  async function record() {
    release.current()
    const n = ++generation.current
    const current = () => generation.current === n
    setUrl('')
    setPace('')
    setMessage('Allow microphone access to record.')
    let stream: MediaStream | undefined,
      rec: MediaRecorder | undefined,
      ctx: AudioContext | undefined,
      listener: Recognition | undefined,
      frame = 0,
      limit = 0
    let start = 0,
      transcript = ''
    const chunks: Blob[] = []
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(limit)
      cancelAnimationFrame(frame)
      if (rec?.state === 'recording') rec.stop()
      stream?.getTracks().forEach((t) => t.stop())
      if (ctx && ctx.state !== 'closed') void ctx.close()
      listener?.abort()
      if (current()) {
        setRecording(false)
        const elapsed = (performance.now() - start) / 1000
        if (elapsed >= 3 && transcript)
          setPace(
            'Approximate recognised pace · ' +
              Math.round((transcript.trim().split(/\s+/).length * 60) / elapsed) +
              ' words/min',
          )
      }
    }
    release.current = stop
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!current() || stopped) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      rec = new MediaRecorder(stream)
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onstop = () => {
        if (current() && chunks.length) setUrl(URL.createObjectURL(new Blob(chunks, { type: rec?.mimeType })))
      }
      rec.onerror = () => {
        stop()
        setMessage('Recording interrupted. Use text instead.')
      }
      rec.start()
      start = performance.now()
      setRecording(true)
      setMessage('')
      limit = window.setTimeout(stop, onText ? 900000 : 10000)
      if (window.AudioContext) {
        ctx = new AudioContext()
        const meter = ctx.createAnalyser()
        ctx.createMediaStreamSource(stream).connect(meter)
        const values = new Uint8Array(256)
        const draw = () => {
          const c = canvas.current?.getContext('2d')
          if (!c) return
          meter.getByteTimeDomainData(values)
          c.clearRect(0, 0, 256, 48)
          c.strokeStyle = '#67e8f9'
          c.beginPath()
          values.forEach((v, i) => c.lineTo(i, 24 + (v - 128) * 0.6))
          c.stroke()
          frame = requestAnimationFrame(draw)
        }
        draw()
      }
      if ((consent || local) && EngineClass && onText) {
        try {
          listener = new EngineClass()
          if (local) {
            if (
              !('processLocally' in listener) ||
              (await EngineClass.available?.({ langs: ['en-IN'], processLocally: true })) !== 'available'
            )
              throw Error('No installed local recogniser')
            if (!current() || stopped) return
            listener.processLocally = true
          }
          listener.continuous = true
          listener.lang = 'en-IN'
          listener.onresult = (e) => {
            if (!current() || rec?.state !== 'recording') return
            transcript = Array.from(e.results)
              .filter((r) => r.isFinal)
              .map((r) => r[0].transcript)
              .join(' ')
            if (transcript) onText(transcript.slice(0, 4000))
          }
          listener.onerror = () => {
            if (current() && rec?.state === 'recording')
              setMessage('Recognition unavailable. Type your response or review the recording.')
          }
          listener.start()
        } catch {
          setMessage('Transcription unavailable. Use text instead.')
        }
      }
    } catch {
      stop()
      if (current())
        setMessage('Microphone unavailable. Check permissions and your input device, or continue with text.')
    }
  }
  if (!supported) return <p>Recording unavailable in this browser. Use text responses.</p>
  return (
    <div className="grid min-w-0 gap-3 rounded-2xl bg-slate-950 p-4 text-sm text-white">
      <p role="status">{recording ? '● Recording · microphone on' : 'Microphone off'} · Local playback only</p>
      <canvas
        className="w-full"
        hidden={!recording}
        ref={canvas}
        width="256"
        height="48"
        aria-label="Input waveform"
      />
      {onText && EngineClass?.available && (
        <label>
          <input
            type="checkbox"
            checked={local}
            disabled={recording}
            onChange={(e) => {
              localOnly(e.target.checked)
              setConsent(false)
            }}
          />{' '}
          Try installed English (India) dictation only. No cloud fallback.
        </label>
      )}
      {onText &&
        !local &&
        (EngineClass ? (
          <label>
            <input
              type="checkbox"
              checked={consent}
              disabled={recording}
              onChange={(e) => setConsent(e.target.checked)}
            />{' '}
            I agree to optional browser dictation. Audio may go to a third-party speech service. Avoid personal
            data. Recognised text replaces typed text and is submitted with this answer.
          </label>
        ) : (
          <p>Dictation unavailable. Type a transcript for feedback.</p>
        ))}
      <Button disabled={!active} onClick={() => (recording ? release.current() : record())}>
        {recording ? 'Stop recording' : onText ? 'Record response' : 'Test microphone'}
      </Button>
      {url && <audio className="w-full" controls src={url} />}
      {message && <p>{message}</p>}
      {pace && <p>{pace}</p>}
    </div>
  )
}
