import { supabase } from '../../lib/supabase'

export type Plan = {
  id: string
  title: string
  version: number
  name: string
  role: string
  roleName: string
  company: string
  allowed: boolean
  pos?: number
  started?: string
  completed?: string
  plan: { title: string; seconds: number; count: number; optional?: boolean }[]
}
export type Item = {
  kind: string
  prompt: string
  options?: string[]
  key?: number
  audio?: string
  marks: number
  penalty?: number
  problem?: string
  ref?: string
  index: number
  flag?: boolean
  answer?: string | { job: string } | null
}
export type Section = {
  title: string
  feature: string
  items: Item[]
  seconds: number
  rapid?: number
  optional?: boolean
  free?: boolean
}
export type Score = {
  title: string
  elapsed: number
  seconds: number
  items: { label: string; status: string; marks: number; max: number; kind: string; response?: string }[]
}
export type Sitting = Section & {
  count: number
  pos: number
  now: string
  deadline: string
  until?: string
  result?: Score[]
}
export async function simulation<T>(op: string, p: object = {}): Promise<T> {
  if (!supabase) throw Error('Database unavailable')
  const { data, error } = await supabase.rpc('simulation', { op, p })
  if (error)
    throw Error(
      error.code === 'PGRST202'
        ? 'Company simulations require the latest database migration.'
        : error.message,
    )
  return data
}
export const action =
  'inline-flex items-center justify-center rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800'
export const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
export const clock = (n: number) => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')

export const pending = ['queued', 'compiling', 'running']
export function totals(rows: Score[]) {
  const all = rows.flatMap((s) => s.items)
  const correct = all.filter((q) => ['correct', 'accepted'].includes(q.status)).length
  const unanswered = all.filter((q) => q.status === 'unanswered').length
  const incorrect = all.filter(
    (q) =>
      q.max > 0 &&
      !['unanswered', 'accepted', 'correct', 'system_error', 'judge_unavailable', ...pending].includes(
        q.status,
      ),
  ).length
  const score = all.reduce((n, q) => n + q.marks, 0)
  const max = all.reduce((n, q) => n + q.max, 0)
  return {
    score,
    max,
    correct,
    unanswered,
    incorrect,
    attempted: all.length - unanswered,
    accuracy: incorrect + correct ? Math.round((100 * correct) / (incorrect + correct)) + '%' : '—',
  }
}
