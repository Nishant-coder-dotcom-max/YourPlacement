import { Catalogue } from '../features/simulations/Player'
import { action, card, simulation, type Plan } from '../features/simulations/api'
import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { supabase } from '../lib/supabase'
import type { Company, CompanyRole, RecruitmentStage } from '../types/learning'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

type CompanyPath = Company & { eligibility: string | null; placement_pattern: string | null }
type Stage = RecruitmentStage & {
  module?: string
  priority?: string
  question_count?: number
  company_role_id: string
  round_type: string
  recruitment_stage_topics: { batch_id: string; topic_id: string; topics: { title: string } | null }[]
}
type Role = CompanyRole & {
  evidence?: string
  evidence_note?: string
  source_url?: string
  verified_on?: string
  required_skills: string | null
  eligibility: string | null
}

export function CompanyDetailPage() {
  const { companyId } = useParams()
  const [result, setResult] = useState<{
    id?: string
    company: CompanyPath | null
    roles: Role[]
    stages: Stage[]
    catalogue: Plan[]
    mockError?: string
    error?: string
  }>()
  useEffect(() => {
    if (!supabase || !companyId) return
    const client = supabase
    const abort = new AbortController()
    const load = async () => {
      const [company, roles, mocks] = await Promise.all([
        client
          .from('companies')
          .select('id,slug,name,overview,website_url,eligibility,placement_pattern')
          .eq('id', companyId)
          .eq('is_published', true)
          .abortSignal(abort.signal)
          .maybeSingle(),
        client
          .from('company_roles')
          .select(
            'id,title,hiring_year,drive_name,description,required_skills,eligibility,evidence,source_url,evidence_note,verified_on',
          )
          .eq('company_id', companyId)
          .eq('is_published', true)
          .order('hiring_year', { ascending: false })
          .abortSignal(abort.signal),
        simulation<Plan[]>('list', {company: companyId})
          .then(rows => ({rows, error: ''}))
          .catch((e: Error) => ({rows: [], error: e.message})),
      ])
      if (abort.signal.aborted) return
      const ids = (roles.data ?? []).map((role) => role.id)
      const stages = ids.length
        ? await client
            .from('recruitment_stages')
            .select(
              'id,company_role_id,title,description,stage_order,duration_minutes,round_type,module,priority,question_count,recruitment_stage_topics(batch_id,topic_id,batch_topics(topics(title)))',
            )
            .in('company_role_id', ids)
            .order('stage_order')
            .abortSignal(abort.signal)
        : { data: [], error: null }
      if (abort.signal.aborted) return
      type TopicJoin = { topics: { title: string } | null }
      type RawStage = Omit<Stage, 'recruitment_stage_topics'> & {
        recruitment_stage_topics: { batch_id: string; topic_id: string; batch_topics: TopicJoin | null }[]
      }
      const linkedStages = ((stages.data ?? []) as unknown as RawStage[]).map((stage) => ({
        ...stage,
        recruitment_stage_topics: stage.recruitment_stage_topics.map((link) => ({
          ...link,
          topics: link.batch_topics?.topics ?? null,
        })),
      }))
      setResult({
        id: companyId,
        company: company.data,
        roles: roles.data ?? [],
        stages: linkedStages,
        catalogue: Array.isArray(mocks.rows) ? mocks.rows : [],
        mockError: mocks.error,
        error: company.error?.message ?? roles.error?.message ?? stages.error?.message,
      })
    }
    void load()
    return () => abort.abort()
  }, [companyId])

  const company = result?.id === companyId ? result?.company : null
  const website =
    company?.website_url && /^https?:\/\//i.test(company.website_url.trim())
      ? company.website_url.trim()
      : null
  return (
    <PageShell
      eyebrow="COMPANY PREPARATION"
      title={company?.name ?? 'Company'}
      description={company?.overview ?? 'Role-specific preparation by hiring year and drive.'}
    >
      {!result || result.id !== companyId ? (
        <Loading />
      ) : (
        <>
          {result.error && <ErrorMessage message={result.error} />}
          {!company ? (
            <EmptyState>This company path is unavailable.</EmptyState>
          ) : (
            <>
              <div className="mb-6 flex flex-wrap gap-3">
                <Link className={action} to={`/assessments?company=${company.id}`}>
                  Company mock assessments
                </Link>
                <Link className={action} to={`/arena?company=${company.id}`}>
                  Company coding library
                </Link>
                {website && (
                  <a
                    className="flex items-center gap-2 font-medium text-brand"
                    href={website}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Company website <ExternalLink size={15} />
                  </a>
                )}
              </div>
              {result.mockError && <ErrorMessage message={result.mockError} />}
              {!result.roles.length && (
                <EmptyState>
                  Role information awaits confirmation. Check the current recruitment notice.
                </EmptyState>
              )}
              {result.roles.map((role) => {
                const stages = result.stages.filter((s) => s.company_role_id === role.id)
                const hasMock = result.catalogue.some(row => row.role === role.id)
                const source = role.source_url?.startsWith('https://') ? role.source_url : null
                return (
                  <article key={role.id} className="mb-8">
                    <header className="rounded-2xl bg-slate-950 p-6 text-white">
                      <p className="text-sm text-teal-300">
                        {role.drive_name} · {role.hiring_year}
                      </p>
                      <h2 className="my-2 text-2xl font-bold">{role.title}</h2>
                      <p>{role.description}</p>
                      <div className="mt-5 rounded-xl bg-white/10 p-4 text-sm leading-6">
                        <strong>
                          {role.evidence ?? 'Practice only'}{' '}
                          {role.verified_on && ' · Checked ' + role.verified_on.slice(0, 10)}
                        </strong>
                        <p>{role.evidence_note ?? 'Confirm the current round sequence with the employer.'}</p>
                        <p>Evidence applies only to the stated drive. The steps below are YourPlacement practice.</p>
                        {source && (
                          <a
                            className="font-semibold text-teal-200 underline"
                            href={source}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Read source
                          </a>
                        )}
                        {source && role.eligibility && <p>Eligibility · {role.eligibility}</p>}
                      </div>
                    </header>
                    <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_21rem]">
                      <div>
                        <h3 className="mb-4 text-xl font-bold">Recommended practice order</h3>
                        {role.required_skills && <p className="mb-4">{role.required_skills}</p>}
                        <ol className="ml-4 space-y-4 border-l-2 border-blue-200 pl-6">
                          {stages.map((s, i) => {
                            const module =
                              s.module && s.module !== 'auto'
                                ? s.module
                                : ((
                                    {
                                      coding: 'arena',
                                      communication: 'studio',
                                      hr: 'interview',
                                      managerial: 'interview',
                                    } as Record<string, string>
                                  )[s.round_type] ?? 'topic')
                            const links = s.recruitment_stage_topics
                            const missing = module === 'soon' || (module === 'topic' && !links.length) || (module === 'mock' && !hasMock)
                            const mode =
                              s.round_type === 'managerial'
                                ? 'Managerial'
                                : s.round_type === 'technical'
                                  ? 'Technical'
                                  : 'Mixed'
                            return (
                              <li className={card + ' relative'} key={s.id}>
                                <span className="absolute -left-11 top-4 grid size-9 place-items-center rounded-full bg-blue-700 font-bold text-white ring-4 ring-slate-50">
                                  {i + 1}
                                </span>
                                <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                                  {s.priority ?? 'Core'} · {s.round_type}
                                </p>
                                <h4 className="my-2 text-lg font-bold">{s.title}</h4>
                                <p className="text-sm leading-6 text-muted">{s.description}</p>
                                {source && s.duration_minutes && <p>{s.duration_minutes} minutes</p>}
                                {source && s.question_count && <p>{s.question_count} questions</p>}
                                <div className="mt-4 flex flex-wrap gap-2">
                                  {module === 'mock' && !hasMock ? (
                                    <p>Company mock unavailable for this role or plan.</p>
                                  ) : missing ? (
                                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                                      Coming Soon ·{' '}
                                      {module === 'soon'
                                        ? 'Interactive support for this round is unavailable.'
                                        : 'A practice resource has yet to be linked.'}
                                    </p>
                                  ) : (
                                    <>
                                      {links.map((l) => (
                                        <Link
                                          key={l.batch_id + l.topic_id}
                                          className={action}
                                          state={{ parent: location.pathname }}
                                          to={`/batches/${l.batch_id}/topics/${l.topic_id}` + (role.drive_name === 'YourPlacement practice' ? '' : '?round=' + s.id)}
                                        >
                                          Practise {l.topics?.title ?? 'topic'}
                                        </Link>
                                      ))}
                                      {module === 'arena' && (
                                        <Link
                                          className={action}
                                          state={{ parent: location.pathname }}
                                          to="/arena"
                                        >
                                          Open Coding Arena
                                        </Link>
                                      )}
                                      {module === 'studio' && (
                                        <Link
                                          className={action}
                                          state={{ parent: location.pathname }}
                                          to="/studio"
                                        >
                                          Practice communication
                                        </Link>
                                      )}
                                      {module === 'mock' && (
                                        <Link className={action} to={'/assessments?company=' + company.id}>
                                          Start company mock
                                        </Link>
                                      )}
                                      {module === 'interview' && (
                                        <Link
                                          className={action}
                                          to={`/interviews?company=${company.id}&role=${role.id}&round=${s.id}&format=${mode}`}
                                        >
                                          Prepare for interview
                                        </Link>
                                      )}
                                    </>
                                  )}
                                </div>
                              </li>
                            )
                          })}
                        </ol>
                      </div>
                      <aside className="[&_.grid]:!grid-cols-1">
                        <Catalogue company={company.id} role={role.id} catalogue={result.catalogue} />
                      </aside>
                    </div>
                  </article>
                )
              })}
            </>
          )}
        </>
      )}
    </PageShell>
  )
}
