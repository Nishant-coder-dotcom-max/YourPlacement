import { opening, nextQuestion, nonEnglish, schedule, usableQuestion } from './panel.mjs'
import { interviewer } from './gemini.mjs'

export const quotaMessage =
  'Free Gemini quota exhausted. This service is temporarily disabled. Try again later.'
export function quota(error) {
  return /429|RESOURCE_EXHAUSTED|quota exceeded/i.test(
    [error?.status, error?.message, error?.reason, error?.error?.message].join(' '),
  )
}
export function clean(value, limit = 2000) {
  if (typeof value !== 'string' || value.length > limit) throw Error('Invalid input')
  return value.replace(/\S+@\S+|https?:\/\/\S+|\+?\d[\d ()-]{8,}\d/gi, '[removed]').trim()
}
export function context(body) {
  if (
    body.consent !== true ||
    !['text', 'speech', 'voice'].includes(body.mode) ||
    ![5, 10, 15, 20, 30, 45, 60].includes(body.minutes)
  )
    throw Error('Invalid consent or mode')
  const data = { minutes: body.minutes }
  for (const field of [
    'company',
    'role',
    'stage',
    'topics',
    'format',
    'language',
    'level',
    'style',
    'difficulty',
    'skills',
    'description',
  ]) {
    data[field] = clean(body[field] ?? '', field === 'description' ? 1200 : 300)
  }
  if (!data.role) throw Error('Missing role')
  data.language = 'English'
  return data
}

export async function runSession(socket, { row, guidance, ai, save, throttle, blocked }) {
  const live = row.mode === 'voice',
    turns = [],
    prompt = interviewer(row.context, guidance)
  const covered = []
  const remaining = () => Math.max(0, Date.parse(row.expires_at) - Date.now())
  let ended = false,
    busy = false,
    upstream,
    ready = false,
    requests = 0,
    paused = false
  let bytes = 0,
    frames = 0,
    windowStart = Date.now(),
    lastRequest = 0
  let writes = Promise.resolve(),
    dirty = false
  const send = (value) => {
    if (socket.readyState === 1) socket.send(Buffer.isBuffer(value) ? value : JSON.stringify(value))
  }
  const persist = (status = 'active', report = null) => {
    dirty = false
    const snapshot = { turns: structuredClone(turns), status, report, requests }
    writes = writes.then(() => save(snapshot))
    return writes
  }
  const add = (speaker, text, merge = false) => {
    if (!text || ended) return
    const tail = turns.at(-1)
    if (merge && tail?.speaker === speaker) tail.text += text
    else turns.push({ speaker, text })
    dirty = true
    if (turns.length > 120 || JSON.stringify(turns).length > 48000)
      return void finish(true, 'Transcript limit reached.')
    send({ speaker, text, merge })
  }
  async function finish(interrupted = false, message = '') {
    if (ended) return
    if (!interrupted) add('interviewer', 'Thank you for your time. This concludes the interview.')
    ended = true
    clearInterval(clock)
    clearTimeout(deadline)
    upstream?.close()
    send({ stopping: true })
    let report = null
    const answers = turns.filter((t) => t.speaker === 'student' && t.text.trim().length >= 10 && !nonEnglish(t.text))
    if (!interrupted && answers.length >= 2 && turns.filter((t) => t.speaker === 'interviewer').length >= 2) {
      if (blocked('text')) message = quotaMessage
      else
        try {
          requests++
          report = await ai.evaluate(row.context, turns)
        } catch (error) {
          if (quota(error)) throttle('text')
          message = quota(error) ? quotaMessage : 'Feedback could not be validated. No score was assigned.'
        }
    } else
      message ||=
        'Incomplete interview. Two substantive answers and a finished exchange are needed for feedback.'
    try {
      await persist(interrupted ? 'interrupted' : 'completed', report)
    } catch {
      message = 'History could not be saved. Download this session before leaving.'
    }
    send({ done: true, report, message })
    socket.close()
  }
  function fail(error) {
    if (ended) return
    if (quota(error)) throttle(live ? 'voice' : 'text')
    void finish(
      true,
      quota(error) ? quotaMessage : 'Interview connection interrupted. Check provider access and network.',
    )
  }
  const deadline = setTimeout(() => void finish(), remaining())
  const clock = setInterval(() => {
    if (!remaining()) void finish()
    else if (socket.bufferedAmount > 500000) void finish(true, 'Network too slow for audio.')
    else if (dirty) void persist().catch(fail)
  }, 2000)
  socket.on('close', () => void finish(true))
  socket.on('error', fail)
  async function ask() {
    const seconds = Math.ceil(remaining() / 1000)
    const plan = nextQuestion(row.context, turns, covered, seconds)
    if (plan.area) covered.push(plan.area)
    if (blocked('text')) return finish(true, quotaMessage)
    busy = true
    send({ thinking: true })
    let text = plan.text
    if (!text && requests < 16 && seconds >= 40) {
      requests++
      text = await ai.ask(prompt, turns, seconds, {
        focus: plan.review
          ? 'Static code review. Probe one concrete issue in the submitted algorithm, complexity, readability or edge cases. Ask for a justification. Do not claim execution.'
          : plan.area,
        memory: plan.facts,
        example: plan.fallback,
      })
      if (!usableQuestion(text, turns)) text = plan.fallback
    }
    text ||= plan.fallback
    if (ended) return
    send({ coding: !!plan.coding, focus: plan.area })
    add('interviewer', text)
    busy = false
    send({ thinking: false })
  }
  socket.on('message', async (frame, binary) => {
    if (ended || !remaining()) return
    try {
      const now = Date.now()
      if (now - windowStart >= 1000) {
        bytes = frames = 0
        windowStart = now
      }
      if (++frames > 80 || (bytes += frame.length) > 65000) return finish(true, 'Input rate exceeded.')
      if (binary) {
        if (!live || !ready || paused || frame.length % 2) return
        upstream.sendRealtimeInput({
          audio: { data: frame.toString('base64'), mimeType: 'audio/pcm;rate=16000' },
        })
        return
      }
      const command = JSON.parse(frame.toString())
      if (command.end) return finish()
      if (!ready) return
      if (typeof command.pause === 'boolean') {
        paused = command.pause
        if (paused && live) upstream.sendRealtimeInput({ audioStreamEnd: true })
        return
      }
      if (command.mute && live) return upstream.sendRealtimeInput({ audioStreamEnd: true })
      const text = clean(command.answer)
      if (!text) return
      if (paused || busy) return send({ warning: 'Wait for the interviewer before sending again.', retry: text })
      if (now - lastRequest < 1500)
        return send({ warning: 'Wait a moment before sending again.', retry: text })
      lastRequest = now
      add('student', text)
      if (ended) return
      if (live) upstream.sendRealtimeInput({ text })
      else await ask()
    } catch (error) {
      fail(error)
    }
  })
  try {
    send({ started: true, expires: row.expires_at, serverNow: Date.now() })
    if (!live) {
      ready = true
      add('interviewer', opening)
      send({ thinking: false })
      return
    }
    requests++
    const start = () => {
      if (upstream && !ready && !ended) {
        ready = true
        upstream.sendRealtimeInput({
          text:
            'Begin verbatim with this introduction. ' +
            opening +
            ' Then wait. Follow this repeating coverage order: ' +
            schedule(row.context).join(', ') +
            '.',
        })
        send({ listening: true })
      }
    }
    let setup = false
    upstream = await ai.connect(prompt, {
      onerror: fail,
      onclose: fail,
      onmessage(event) {
        if (ended) return
        if (event.setupComplete) {
          setup = true
          start()
        }
        const c = event.serverContent
        if (!c) return
        if (c.interrupted) send({ interrupt: true })
        if (c.inputTranscription?.text) {
          add('student', c.inputTranscription.text, true)
        }
        if (c.outputTranscription?.text) add('interviewer', c.outputTranscription.text, true)
        if (!paused && !c.interrupted)
          for (const p of c.modelTurn?.parts ?? []) {
            if (p.inlineData?.mimeType?.startsWith('audio/pcm'))
              send(Buffer.from(p.inlineData.data, 'base64'))
          }
        if (c.turnComplete) {
          const tail = turns.at(-1)
          send({
            turnComplete: true,
            coding: tail?.speaker === 'interviewer' && /reserve battery/i.test(tail.text),
          })
        }
      },
    })
    if (ended) upstream.close()
    else if (setup) start()
  } catch (error) {
    fail(error)
  }
}
