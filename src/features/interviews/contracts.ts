export type Turn = { speaker: 'student' | 'interviewer'; text: string }
export type Feedback = {
  rubric: string
  score: number
  summary: string
  dimensions: { name: string; score: number; evidence: string; improvement: string }[]
  nextSteps: string[]
}
export type Entry = {
  id: string
  started_at: string
  expires_at: string
  context: { role: string; company: string; stage: string; topics: string }
  turns: Turn[]
  status: string
  report: Feedback | null
}
export type Availability = { minutes: number; daily: number; voice: boolean; text: boolean; notice?: string }
export type Setup = Record<string, string | number | boolean> & {
  mode: string
  minutes: number
  role: string
  company: string
  stage: string
  topics: string
  language: string
}
export type EventData = {
  resumeToken?: string
  serverNow?: number
  coding?: boolean
  focus?: string
  started?: boolean
  expires?: string
  stopping?: boolean
  done?: boolean
  message?: string
  report?: Feedback
  thinking?: boolean
  listening?: boolean
  warning?: string
  retry?: string
  interrupt?: boolean
  speaker?: Turn['speaker']
  text?: string
  merge?: boolean
}
