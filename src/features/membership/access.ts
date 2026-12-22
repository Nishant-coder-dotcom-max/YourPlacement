import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/useAuth'

export type Level = 'disabled' | 'limited' | 'full'
export type Plan = {
  id: string
  revision: string
  title: string
  code: string
  description: string
  recommended: boolean
  price: number
  paise: number
  days: number
  validity: number | null
  features: string[]
  limited: string[]
  eligible: boolean
  reason: string | null
  quotas: Record<string, Record<string, number>>
}
type Module = {
  level: Level
  reason: string | null
  paused: boolean
  remaining: Record<string, number>
  service?: Record<string, number>
  curated: boolean
  minutes: number | null
  done: number
  sample: number
  batches?: { id: string; title: string; progress: number | null }[]
}
export type Membership = {
  insights?: {
    coding?: { lang: string; submissions: number; accepted: number }[]
    tracks?: { feature: string; graded: number; correct: number }[]
  }
  mode: string
  plans: Plan[]
  expired: boolean
  modules: Record<string, Module>
  history: {
    id: string
    title: string
    active: boolean
    expires: string
    source: string
    revoked: string | null
  }[]
}
export const labels: Record<string, string> = {
  aptitude: 'Aptitude',
  programming: 'Programming Logic',
  technical: 'Technical Fundamentals',
  communication: 'Communication Studio',
  arena: 'Coding Arena',
  interview: 'AI Mock Interview',
  company: 'Company Preparation',
  mock: 'Mock Assessments',
  analytics: 'Analytics',
}
export const routes: Record<string, string> = {
  communication: '/studio',
  arena: '/arena',
  interview: '/interviews',
  company: '/companies',
  mock: '/assessments',
}
export const money = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 }).format(
    n / 100,
  )
export const level = (p: Plan, f: string): Level =>
  p.features.includes(f) ? 'full' : p.limited.includes(f) ? 'limited' : 'disabled'

export function useMembership(enabled = true) {
  const { session } = useAuth()
  const [data, set] = useState<Membership>()
  const [error, say] = useState('')
  const [version, reload] = useState(0)
  useEffect(() => {
    if (!enabled || !session?.user.id) return
    const abort = new AbortController()
    void supabase!
      .rpc('my_membership')
      .abortSignal(abort.signal)
      .then((r) => {
        if (abort.signal.aborted) return
        if (r.data?.modules && Array.isArray(r.data.plans)) set(r.data)
        else say(r.error?.message || 'Plan details unavailable. Please retry.')
      })
    return () => abort.abort()
  }, [enabled, session?.user.id, version])
  return {
    data,
    error,
    retry: () => {
      say('')
      reload((v) => v + 1)
    },
  }
}

export function destinationFeature(data: Membership, path: string) {
  const url = new URL(path, 'https://app.invalid')
  const batch = url.pathname.split('/')[2]
  return (
    Object.keys(routes).find((f) => url.pathname === routes[f] || url.pathname.startsWith(routes[f] + '/')) ??
    (url.pathname.startsWith('/batches/')
      ? Object.keys(data.modules).find((f) => data.modules[f].batches?.some((b) => b.id === batch))
      : undefined)
  )
}

export async function resourceAllowed(path: string, feature: string) {
  const url = new URL(path, 'https://app.invalid')
  // Company simulations have their own per-template and per-section server admission.
  if(feature==='mock'&&url.pathname.startsWith('/assessments/company/'))return true
  const id =
    feature === 'arena'
      ? url.searchParams.get('problem')
      : ['company', 'mock'].includes(feature)
        ? url.pathname.split('/')[2]
        : null
  if (!id) return true
  const r = await supabase!.rpc('has_access', { feature_name: feature, resource_id: id })
  return !r.error && r.data === true
}
