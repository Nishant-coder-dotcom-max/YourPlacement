import { useEffect, useState } from 'react'
import { Building2, ChevronRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/TextField'
import { supabase } from '../lib/supabase'
import type { Company } from '../types/learning'
import { AccessNotice } from '../features/membership/AccessNotice'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'

const pageSize = 24

export function CompaniesPage() {
  const [params, update] = useSearchParams()
  const search = params.get('q') ?? '',
    page = Math.max(0, parseInt(params.get('page') ?? '') || 0)

  const setPage = (n: number) => update({ q: search, page: String(n) })
  const [result, setResult] = useState<{ key: string; rows: Company[]; count: number; error?: string }>()
  const key = JSON.stringify([page, search])
  const loading = result?.key !== key

  useEffect(() => {
    if (!supabase) return
    const abort = new AbortController()
    let query = supabase
      .from('companies')
      .select('id,slug,name,overview,website_url', { count: 'exact' })
      .eq('is_published', true)
    if (search) query = query.ilike('name', '%' + search.replace(/[\\%_]/g, '\\$&') + '%')
    void query
      .order('name')
      .order('id')
      .range(page * pageSize, (page + 1) * pageSize - 1)
      .abortSignal(abort.signal)
      .then(({ data, count, error }) => {
        if (!abort.signal.aborted)
          setResult({ key, rows: data ?? [], count: count ?? 0, error: error?.message })
      })
    return () => abort.abort()
  }, [key, page, search])

  return (
    <PageShell
      eyebrow="COMPANIES"
      title="Company preparation paths"
      description="Explore preparation by company and hiring drive."
    >
      <AccessNotice feature="company" />
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          const term = String(new FormData(event.currentTarget).get('q') ?? '').trim()
          update(term ? { q: term } : {})
        }}
      >
        <TextField label="Search company name" key={search} name="q" defaultValue={search} maxLength={200} />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {loading ? (
        <Loading />
      ) : result.error ? (
        <ErrorMessage message={result.error} />
      ) : result.rows.length === 0 ? (
        <EmptyState>
          {search ? 'No companies match this search.' : 'No company preparation paths are published yet.'}
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.rows.map((company) => (
              <Link
                key={company.id}
                state={{ parent: location.pathname + location.search }}
                to={`/companies/${company.id}`}
                className="rounded-xl border bg-white p-5 transition hover:border-blue-200 hover:shadow-sm"
              >
                <Building2 className="text-brand" size={22} />
                <h2 className="mt-4 font-semibold text-ink">{company.name}</h2>
                <p className="mt-2 line-clamp-3 text-sm leading-6 text-muted">
                  {company.overview || 'Role-specific preparation content.'}
                </p>
                <p className="mt-4 text-sm font-semibold text-brand">
                  View preparation path <ChevronRight className="inline" size={15} />
                </p>
              </Link>
            ))}
          </div>
          {result.count > pageSize && (
            <nav className="mt-4 flex gap-3" aria-label="Company pages">
              <Button variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={(page + 1) * pageSize >= result.count}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </nav>
          )}
        </>
      )}
    </PageShell>
  )
}
