import { lazy, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowUpRight,
  BookOpen,
  Braces,
  Building2,
  Calculator,
  ClipboardCheck,
  MessageSquare,
  Mic,
  SquareCode,
  Sparkles,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { PageShell, Loading } from '../../pages/BatchesPage'
import { Button } from '../../components/ui/Button'
import { studentDestination } from '../auth/destination'
import {
  destinationFeature,
  resourceAllowed,
  labels,
  level,
  money,
  routes,
  useMembership,
  type Membership,
  type Plan,
} from './access'
import Payments from './Payments'

const ActivityHistory = lazy(() => import('./ActivityHistory'))
const card = 'min-w-0 rounded-3xl border bg-white p-5 shadow-sm'
const link = 'inline-flex items-center gap-1 font-semibold text-brand hover:underline'
const icons = [Calculator, Braces, BookOpen, MessageSquare, SquareCode, Mic, Building2, ClipboardCheck]
const date = (s: string) =>
  s === 'infinity'
    ? 'Permanent'
    : new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
function access(p: Plan, f: string) {
  if (level(p, f) === 'full') return 'Full'
  if (level(p, f) === 'disabled') return 'Off'
  if (p.features.includes('arena') && ['company', 'mock', 'analytics'].includes(f)) return 'Basic + coding'
  return f === 'analytics' ? 'Basic' : 'Limited'
}
function Modules({ data }: { data: Membership }) {
  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Object.keys(labels)
        .filter((f) => f !== 'analytics')
        .map((f, index) => {
          const m = data.modules[f]
          if (!m) return null
          const Icon = icons[index]
          const exhausted = m.reason === 'quota_exhausted'
          const locked = m.level === 'disabled'
          const unavailable = m.reason === 'service_unavailable'
          const soon = m.reason === 'coming_soon'
          const upgrade = data.plans
            .filter((p) => p.features.includes(f) && p.eligible)
            .map((p) => p.title)
            .join(' or ')
          const unit =
            f === 'communication' || f === 'interview'
              ? 'sessions'
              : f === 'mock'
                ? 'assessments'
                : f === 'arena'
                  ? 'problems'
                  : 'questions'
          return (
            <article key={f} className={card + ' flex flex-col gap-3'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-xl bg-indigo-50 p-2.5 text-brand">
                  <Icon size={21} />
                </span>
                <span
                  className={
                    'rounded-full px-3 py-1 text-xs font-bold ' +
                    (m.level === 'full' && !m.reason
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-amber-50 text-amber-900')
                  }
                >
                  {locked
                    ? 'Upgrade Required'
                    : unavailable
                      ? 'Service Unavailable'
                      : soon
                        ? 'Coming Soon'
                        : m.level === 'full'
                          ? 'Full Access'
                          : 'Limited Access'}
                </span>
              </div>
              <h2 className="text-lg font-bold">{labels[f]}</h2>
              <p className="text-sm text-muted">
                {m.done} {unit} completed{m.minutes ? ' · ' + m.minutes + ' min per session' : ''}
              </p>
              {f === 'arena' &&
                data.insights?.coding?.map((row) => (
                  <p className="text-sm" key={row.lang}>
                    {row.lang} · {row.accepted} of {row.submissions} submissions accepted
                  </p>
                ))}
              {data.insights?.tracks
                ?.filter((row) => row.feature === f)
                .map((row) => (
                  <p className="text-sm" key={row.feature}>
                    {row.correct} of {row.graded} graded attempts correct
                  </p>
                ))}
              {m.level === 'limited' &&
                ['aptitude', 'technical', 'programming', 'company', 'arena', 'mock'].includes(f) && (
                  <p className="text-sm text-muted">
                    {m.curated
                      ? 'Selected content'
                      : f === 'company' || f === 'mock'
                        ? 'Selected practice'
                        : f === 'arena'
                          ? 'Up to ' + m.sample + ' introductory problems'
                          : 'Up to ' + m.sample + ' questions per topic'}
                  </p>
                )}
              {Object.entries(m.service ?? {}).map(([period, left]) => (
                <p className="text-sm" key={period}>
                  Service limit · {left} left this {period}
                </p>
              ))}
              {Object.entries(m.remaining).map(([period, left]) => (
                <p className="text-sm" key={period}>
                  {left} attempts left {period === 'attempts' ? 'overall' : 'this ' + period + ' (UTC)'}
                </p>
              ))}
              {exhausted && <p className="text-sm font-semibold">Plan quota exhausted.</p>}
              <div className="mt-auto space-y-2 text-sm">
                {!locked && !m.paused && !soon && (
                  <>
                    {routes[f] && (
                      <Link className={link} to={routes[f]}>
                        {f === 'communication'
                          ? 'Open Communication Studio'
                          : unavailable || exhausted
                            ? 'Check availability & history'
                            : 'Continue learning'}{' '}
                        <ArrowUpRight size={16} />
                      </Link>
                    )}
                    {m.batches?.map((b) => (
                      <div key={b.id}>
                        <Link className={link} to={'/batches/' + b.id}>
                          {m.batches?.length === 1
                            ? f === 'communication'
                              ? 'Communication lessons'
                              : b.progress == null
                                ? 'Start practice'
                                : 'Continue practice'
                            : b.title}{' '}
                          <ArrowUpRight size={16} />
                        </Link>
                        {b.progress != null && (
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            <progress
                              aria-label={b.title + ' lesson progress'}
                              className="h-2 w-full accent-indigo-600"
                              max="100"
                              value={Number(b.progress)}
                            />
                            {Math.round(b.progress)}%
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}
                {upgrade && (locked || exhausted || m.level === 'limited') && (
                  <Link className="block text-xs text-muted underline" to="/plans">
                    More access with {upgrade}
                  </Link>
                )}
              </div>
            </article>
          )
        })}
    </section>
  )
}
export default function Plans() {
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { data, error, retry } = useMembership()
  const [busy, wait] = useState(false)
  const [notice, say] = useState('')
  const next = params.get('next')
  const targetQuery = next ? '?next=' + encodeURIComponent(studentDestination(next)) : ''
  const personal = pathname === '/membership'
  const active = data?.history.filter((h) => h.active) ?? []
  const explore = pathname === '/plans' || (!active.length && params.get('tab') !== 'learning')
  const free = data?.mode === 'free_launch'
  const paused = data?.mode === 'maintenance'
  async function activate(p?: Plan, code?: string) {
    if (busy) return
    wait(true)
    say('')
    try {
      const r = p
        ? await supabase!.rpc('enroll_plan', { plan: p.id, expected_revision: p.revision })
        : await supabase!.rpc('my_membership', { coupon_code: code })
      if (r.error) throw r.error
      const fresh = p ? await supabase!.rpc('my_membership') : r
      if (fresh.error) throw fresh.error
      const membership = fresh.data as Membership
      const target = studentDestination(next)
      const feature = destinationFeature(membership, target)
      const module = feature && membership.modules[feature]
      const allowed =
        module && module.level !== 'disabled' && !module.paused && (await resourceAllowed(target, feature!))
      navigate(allowed ? target : '/batches', { replace: true })
      retry()
    } catch (e) {
      say((e as { message: string }).message + ' · Refresh plans and try again.')
    } finally {
      wait(false)
    }
  }
  return (
    <PageShell
      eyebrow={personal ? 'PROFILE' : 'BATCHES'}
      title={personal ? 'My membership' : 'Your learning space'}
      description="Choose a plan or continue your preparation. Your history stays with your account."
    >
      <div className="space-y-6">
        {!personal && (
          <nav
            className="flex flex-wrap gap-1 rounded-2xl bg-indigo-100 p-1.5 text-sm font-bold sm:w-fit"
            aria-label="Learning"
          >
            {[
              ['My Learning', active.length ? '/batches' : '/batches?tab=learning'],
              ['Explore Plans', '/plans' + targetQuery],
            ].map(([label, to], i) => (
              <Link
                key={to}
                to={to}
                aria-current={explore === Boolean(i) ? 'page' : undefined}
                className="flex-1 whitespace-nowrap rounded-xl px-3 py-2.5 text-center text-indigo-900 aria-[current=page]:bg-white aria-[current=page]:shadow-sm sm:px-6"
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        {!data && !error && <Loading />}
        {data && (
          <>
            <section className="flex flex-wrap items-center justify-between gap-5 rounded-3xl bg-linear-to-br from-indigo-950 to-indigo-700 p-6 text-white">
              <div>
                <p className="text-sm font-semibold text-cyan-200">
                  {free ? 'Free Launch' : paused ? 'Maintenance' : 'Membership'}
                </p>
                <h2 className="mt-2 text-2xl font-bold">
                  {active.length
                    ? active.map((h) => h.title).join(' + ')
                    : data.expired
                      ? 'Your plan expired'
                      : 'Choose your first plan'}
                </h2>
                {active.map((h) => (
                  <p key={h.id} className="mt-1 text-sm">
                    {active.length > 1 ? h.title + ' · ' : ''}
                    {h.expires === 'infinity' ? 'Permanent' : 'Ends ' + date(h.expires)}
                  </p>
                ))}
                <p className="mt-3 max-w-xl text-sm">
                  {paused ? 'New starts are paused. ' : 'No automatic renewal or billing. '}Service limits,
                  interview approval and provider availability apply.
                </p>
              </div>
              <Link
                className="rounded-xl bg-white px-4 py-3 text-sm font-bold text-indigo-900"
                to={(personal ? '/plans' : '/membership') + targetQuery}
              >
                {personal ? 'Explore Plans' : 'My membership'}
              </Link>
            </section>
            {personal ? (
              <>
                <section className={card}>
                  <h2 className="text-xl font-bold">Access history</h2>
                  {data.history.map((h) => (
                    <p key={h.id} className="mt-3 border-t pt-3">
                      {h.title} · {h.source} ·{' '}
                      {h.revoked
                        ? 'Revoked'
                        : h.active
                          ? h.expires === 'infinity'
                            ? ''
                            : 'Expires'
                          : 'Expired'}{' '}
                      {date(h.revoked || h.expires)}
                    </p>
                  ))}
                  {!data.history.length && <p>No plan enrollments yet.</p>}
                  <div className="mt-4 flex flex-wrap gap-4 text-sm">
                    <Link className={link} to="/dashboard">
                      Scores & progress
                    </Link>
                    <Link className={link} to="/coding-solved">
                      Coding solved
                    </Link>
                    <Link className={link} to="/interview-history">
                      Interview reports
                    </Link>
                    <Link className={link} to="/studio-history">
                      Studio reports
                    </Link>
                  </div>
                </section>
                <ActivityHistory />
                <Payments />
                {!free && !paused && (
                  <form
                    className={card + ' flex flex-wrap gap-3'}
                    onSubmit={(e) => {
                      e.preventDefault()
                      void activate(undefined, String(new FormData(e.currentTarget).get('code')).trim())
                    }}
                  >
                    <input
                      className="min-w-0 rounded-lg border p-3"
                      name="code"
                      aria-label="Promotion code"
                      placeholder="Promotion code"
                      required
                    />
                    <Button disabled={busy}>Redeem access</Button>
                  </form>
                )}
              </>
            ) : explore ? (
              <>
                <div className="grid gap-x-4 gap-y-6 pt-2 md:grid-cols-2 xl:grid-cols-4">
                  {data.plans.map((p) => (
                    <article
                      key={p.id}
                      className={
                        card +
                        ' relative flex flex-col gap-3 md:row-span-6 md:grid md:grid-rows-subgrid ' +
                        (p.recommended ? 'ring-2 ring-indigo-500' : '')
                      }
                    >
                      {p.recommended && (
                        <span className="absolute -top-3 left-5 flex items-center gap-1 rounded-full bg-indigo-700 px-3 py-1 text-xs font-bold text-white">
                          <Sparkles size={15} /> RECOMMENDED
                        </span>
                      )}
                      <h2 className="text-xl font-bold">{p.title}</h2>
                      <p className="text-sm text-muted">{p.description}</p>
                      <p>
                        <strong className="text-3xl font-bold">{money(p.price)}</strong> ·{' '}
                        {p.validity ? p.validity + ' days' : 'Permanent'}
                      </p>
                      <p className="text-xs font-semibold text-brand">
                        {p.code === 'starter'
                          ? 'Always free'
                          : 'Planned future price ' + money(p.paise) + ' / ' + p.days + ' days'}
                      </p>
                      <ul className="mb-2 flex-1 text-sm">
                        {Object.entries(labels).map(([f, name]) => (
                          <li
                            key={f}
                            className="flex min-h-11 items-center justify-between gap-2 border-t py-1.5"
                          >
                            {name}
                            <span className="text-right font-semibold text-indigo-800">{access(p, f)}</span>
                          </li>
                        ))}
                      </ul>
                      <Button disabled={busy || !p.eligible || p.price > 0} onClick={() => activate(p)}>
                        {paused
                          ? 'Paused'
                          : !p.eligible
                            ? p.reason?.replaceAll('_', ' ')
                            : p.price
                              ? 'Checkout disabled'
                              : active.length && p.code !== 'starter'
                                ? 'Upgrade to ' + p.title
                                : 'Enroll in ' + p.title}
                      </Button>
                    </article>
                  ))}
                </div>
                <p className="text-sm text-muted">
                  Limited access includes selected content or trial sessions. Coding Pro includes
                  coding-linked companies, coding mocks and coding performance. Full interview access supports
                  text, voice and resume practice where available.
                </p>
              </>
            ) : active.length ? (
              <Modules data={data} />
            ) : (
              <section className={card}>
                <h2 className="text-lg font-bold">Your learning plan will appear here</h2>
                <p className="my-3">
                  Enroll in Free Starter or choose a premium plan to begin. You can always review past
                  results.
                </p>
                <div className="flex flex-wrap gap-4">
                  <Link className={link} to="/plans">
                    Explore Plans
                  </Link>
                  <Link className={link} to="/dashboard">
                    Review progress
                  </Link>
                </div>
              </section>
            )}
          </>
        )}
        {(error || notice) && (
          <div role="alert" className="sticky bottom-3 rounded-xl border bg-white p-3 text-red-800">
            {error || notice}{' '}
            <Button
              onClick={() => {
                say('')
                retry()
              }}
            >
              Refresh plans
            </Button>
          </div>
        )}
      </div>
    </PageShell>
  )
}
