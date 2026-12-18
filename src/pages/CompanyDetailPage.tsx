import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { supabase } from '../lib/supabase'
import type { Company, CompanyRole, RecruitmentStage } from '../types/learning'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

type CompanyPath = Company & { eligibility: string | null; placement_pattern: string | null }
type Stage = RecruitmentStage & { company_role_id: string }

export function CompanyDetailPage() {
  const { companyId } = useParams()
  const [result, setResult] = useState<{ id?: string; company: CompanyPath | null; roles: CompanyRole[]; stages: Stage[]; error?: string }>()
  useEffect(() => {
    if (!supabase || !companyId) return
    const client = supabase
    const abort = new AbortController()
    const load = async () => {
      const [company, roles] = await Promise.all([
        client.from('companies').select('id,slug,name,overview,website_url,eligibility,placement_pattern')
          .eq('id', companyId).eq('is_published', true).abortSignal(abort.signal).maybeSingle(),
        client.from('company_roles').select('id,title,hiring_year,drive_name,description')
          .eq('company_id', companyId).eq('is_published', true).order('hiring_year', { ascending: false }).abortSignal(abort.signal),
      ])
      if (abort.signal.aborted) return
      const ids = (roles.data ?? []).map((role) => role.id)
      const stages = ids.length
        ? await client.from('recruitment_stages').select('id,company_role_id,title,description,stage_order,duration_minutes')
          .in('company_role_id', ids).order('stage_order').abortSignal(abort.signal)
        : { data: [], error: null }
      if (abort.signal.aborted) return
      setResult({ id: companyId, company: company.data, roles: roles.data ?? [], stages: stages.data ?? [], error: company.error?.message ?? roles.error?.message ?? stages.error?.message })
    }
    void load()
    return () => abort.abort()
  }, [companyId])

  const company = result?.id === companyId ? result?.company : null
  const website = company?.website_url && /^https?:\/\//i.test(company.website_url.trim()) ? company.website_url.trim() : null
  return <PageShell eyebrow="COMPANY PREPARATION" title={company?.name ?? 'Company'} description={company?.overview ?? 'Role-specific preparation by hiring year and drive.'}>
    <Link to="/companies" className="mb-4 inline-block text-sm font-semibold text-brand underline">All companies</Link>
    {!result || result.id !== companyId ? <Loading /> : <>
      {result.error && <ErrorMessage message={result.error} />}
      {!company ? <EmptyState>This company path is unavailable.</EmptyState> : <>
        <div className="mb-5 flex flex-wrap gap-4">
          <Link className="text-sm font-semibold text-brand underline" to={`/assessments?company=${company.id}`}>Company mock assessments</Link>
          {website && <a className="text-sm font-semibold text-brand underline" href={website} target="_blank" rel="noreferrer">Company website <ExternalLink className="inline" size={15} /></a>}
        </div>
        {(company.eligibility || company.placement_pattern) && <div className="mb-5 grid gap-4 sm:grid-cols-2">
          {company.eligibility && <section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Eligibility</h2><p className="mt-2 whitespace-pre-line text-sm">{company.eligibility}</p></section>}
          {company.placement_pattern && <section className="rounded-xl border bg-white p-5"><h2 className="font-semibold">Placement pattern</h2><p className="mt-2 whitespace-pre-line text-sm">{company.placement_pattern}</p></section>}
        </div>}
        <section className="rounded-xl border bg-white p-5">
          <h2 className="mb-4 font-semibold">Roles and recruitment rounds</h2>
          {result.roles.length === 0 ? <EmptyState>No roles are published for this company.</EmptyState> : <div className="grid gap-4 lg:grid-cols-2">
            {result.roles.map((role) => {
              const stages = result.stages.filter((stage) => stage.company_role_id === role.id)
              return <article key={role.id} className="rounded-lg bg-slate-50 p-4">
                <h3 className="font-semibold">{role.title} · {role.hiring_year}</h3>
                {role.drive_name && <p className="mt-1 text-sm text-muted">{role.drive_name}</p>}
                {role.description && <p className="mt-2 whitespace-pre-line text-sm text-muted">{role.description}</p>}
                {stages.length > 0 && <ol className="mt-4 space-y-3">
                  {stages.map((stage) => <li key={stage.id} className="border-l-2 border-blue-200 pl-3">
                    <p className="font-medium">{stage.stage_order}. {stage.title}</p>
                    {stage.description && <p className="whitespace-pre-line text-sm">{stage.description}</p>}
                    {stage.duration_minutes && <p className="text-sm text-muted">{stage.duration_minutes} minutes</p>}
                  </li>)}
                </ol>}
              </article>
            })}
          </div>}
        </section>
      </>}
    </>}
  </PageShell>
}
