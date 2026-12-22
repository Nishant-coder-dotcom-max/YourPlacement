import type { Private, Problem } from './api'

type Item = Problem<Private>
export type Check = {
  problem: string
  revision: string
  lang: string
  status: string
  compiler?: string
  hidden_passed?: number
  hidden_total?: number
}
export const target = ({ id, revision }: Item) => ({ id, revision })
export const active = (v: Check) => ['waiting', 'queued', 'compiling', 'running'].includes(v.status)
export const eligible = (v: Check) =>
  !active(v) && !['accepted', 'unavailable', 'source_too_large'].includes(v.status)
export const ready = (checks: Check[]) => checks.some((v) => v.status === 'accepted') && !checks.some(active)
