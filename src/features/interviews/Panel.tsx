import { useEffect, useRef } from 'react'
import type { Setup, Turn } from './contracts'
import './panel.css'

function Wave({ level }: { level: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.drawImage(ctx.canvas, -5, 0)
    ctx.clearRect(295, 0, 5, 54)
    ctx.fillStyle = '#67e8d2'
    const height = Math.max(2, level * 54)
    ctx.fillRect(295, 27 - height / 2, 3, height)
  }, [level])
  return (
    <canvas
      aria-label="Current audio amplitude"
      className="mx-auto mt-3 h-10 w-52 max-w-full"
      width={300}
      height={54}
      ref={ref}
    />
  )
}

export function Panel({
  setup,
  turns,
  state,
  level,
  focus,
}: {
  setup: Setup
  turns: Turn[]
  state: string
  level: number
  focus: string
}) {
  const questions = turns.filter((t) => t.speaker === 'interviewer')
  const pulse =
    state === 'Interviewer speaking'
      ? 'speaking'
      : state === 'Listening'
        ? 'listening'
        : state === 'thinking'
          ? 'thinking'
          : 'idle'
  return (
    <div className="yp-panel" data-pulse={pulse}>
      <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-teal-200">
        <span>{String(setup.format)} interview · English</span>
        <span>
          {focus} · Question {questions.length}
        </span>
      </div>
      <div className="yp-voice" aria-hidden="true">
        <i />
        <i />
        <i />
        <b>YP</b>
      </div>
      <p className="text-center text-sm font-semibold text-teal-200" role="status">
        {state}
      </p>
      {setup.mode === 'voice' && <Wave level={pulse === 'speaking' || pulse === 'listening' ? level : 0} />}
      <p className="mx-auto mt-5 max-w-3xl text-center text-lg font-medium leading-relaxed sm:text-2xl">
        {questions.at(-1)?.text ?? 'Preparing the interview…'}
      </p>
    </div>
  )
}
