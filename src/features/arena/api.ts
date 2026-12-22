import { supabase } from '../../lib/supabase'
import './arena.css'
export type Sample = { input: string; expected: string; explanation?: string }
export type Path = { company: string; role?: string; round?: string }
export type Doc = {
  title: string
  topic: string
  difficulty: string
  statement: string
  input: string
  output: string
  constraints: string
  marks: number
  seconds: number
  memory: number
  tags: string[]
  links: Path[]
  samples: Sample[]
  starters: Record<string, string>
  verified?: boolean
}
export type Private = Doc & { hidden: Sample[]; references: Record<string, string> }
export type Problem<T = Doc> = {
  id: string
  revision: string
  doc: T
  state: string
  attempts: number
  solved: number
}
export type Registry = Record<string, { name: string; starter: string }>
export type Library<T = Doc> = {
  limited?: boolean
  enabled?: boolean
  workerOnline?: boolean
  remaining?: number
  active?: string
  queueFull?: boolean
  workspace?: boolean
  score?: number
  online: boolean
  languages: Registry
  problems: Problem<T>[]
}
export type Job = {
  id: string
  problem: string
  phase?: string
  ahead?: number
  created: string
  mode: string
  lang: string
  status: string
  marks?: number
  source?: string
  maximum: number
  samples?: Sample[]
  result: {
    rows?: { wallMs?: number; stdout: string; stderr: string; verdict: string }[]
    publicTotal: number
    publicPassed: number
    publicDone: number
    hiddenTotal: number
    hiddenPassed: number | null
    hiddenDone: number | null
  }
}
export async function api<T>(action: string, data: object = {}): Promise<T> {
  if (!supabase) throw Error('Database unavailable')
  const r = await supabase.rpc('arena_api', { action, data })
  if (r.error) throw Error(r.error.message)
  return r.data
}
export const pending = (j: Job) => ['running', 'queued', 'compiling'].includes(j.status)
