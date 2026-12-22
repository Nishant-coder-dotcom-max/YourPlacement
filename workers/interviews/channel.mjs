import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'

// Short-lived, rotating resume capabilities. They stay in memory on both sides.
// A reconnect reattaches to the same reservation, provider stream and deadline.
const waiting = new Map()
export function reconnect(key, ws) {
  const channel = waiting.get(key)
  if (!channel) return false
  channel.attach(ws)
  return true
}
export class InterviewChannel extends EventEmitter {
  #socket
  #token
  #timer
  #events = []
  #closed = false
  get readyState() {
    return this.#closed ? 3 : 1
  }
  get bufferedAmount() {
    return this.#socket?.bufferedAmount ?? 0
  }
  attach(ws) {
    if (this.#closed || this.#socket) throw Error('Session unavailable')
    clearTimeout(this.#timer)
    waiting.delete(this.#token)
    this.#token = randomBytes(32).toString('hex')
    this.#socket = ws
    ws.send(JSON.stringify({ resumeToken: this.#token }))
    for (const event of this.#events) ws.send(event)
    this.#events = []
    ws.on('message', (data, binary) => {
      if (ws === this.#socket) this.emit('message', data, binary)
    })
    ws.once('close', () => {
      if (this.#closed || ws !== this.#socket) return
      this.#socket = undefined
      waiting.set(this.#token, this)
      this.#timer = setTimeout(() => this.close(), 18000)
    })
  }
  send(data) {
    if (this.#socket?.readyState === 1) this.#socket.send(data)
    else if (!Buffer.isBuffer(data) && this.#events.length < 150) this.#events.push(data)
  }
  close() {
    if (this.#closed) return
    this.#closed = true
    waiting.delete(this.#token)
    clearTimeout(this.#timer)
    this.#events = []
    this.#socket?.close()
    this.emit('close')
  }
}
