import { useLayoutEffect } from 'react'
import { Link, useLocation, useNavigationType } from 'react-router-dom'
import { ArrowLeft, ChevronRight } from 'lucide-react'

const positions = new Map<string, number>()
export function LearningNav({ title }: { title: string }) {
  const { pathname, search, state } = useLocation()
  const type = useNavigationType()
  const [, area, id, sub] = pathname.split('/')
  const params = new URLSearchParams(search)
  const company = params.get('company'),
    batch = params.get('batch')
  const url = pathname + search
  useLayoutEffect(() => {
    const y = positions.get(url)
    const remember = () => positions.set(url, scrollY)
    const restore = () => {
      if (y) window.scrollTo(0, y)
    }
    const observer = new ResizeObserver(restore)
    if (y && (type === 'POP' || state?.restore)) {
      restore()
      observer.observe(document.body)
    } else if (type === 'PUSH') window.scrollTo(0, 0)
    const stop = () => observer.disconnect()
    const timer = setTimeout(stop, 3000)
    window.addEventListener('scroll', remember)
    window.addEventListener('wheel', stop)
    window.addEventListener('touchstart', stop)
    return () => {
      stop()
      clearTimeout(timer)
      window.removeEventListener('scroll', remember)
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchstart', stop)
    }
  }, [url, state, type])
  const path: [string, string][] = []
  const add = (name: string, to: string) => path.push([name, to])
  const from = (base: string) =>
    typeof state?.parent === 'string' && state.parent.split('?')[0] === base ? state.parent : base
  if (typeof state?.parent === 'string' && /^\/companies\/[a-zA-Z\d-]+$/.test(state.parent)) {
    add('Companies', '/companies')
    add('Company preparation', state.parent)
  } else if (area === 'batches' && id) {
    add('Batches', '/batches?tab=learning')
    if (sub)
      add(
        typeof state?.batchName === 'string' ? state.batchName : 'Batch',
        '/batches/' +
          id +
          (params.has('category') ? '?category=' + encodeURIComponent(params.get('category')!) : ''),
      )
    if (sub && params.has('tab') && params.get('tab') !== 'all') {
      const section = params.get('tab')
      params.delete('tab')
      add(title, pathname + (params.size ? '?' + params : ''))
      title = section === 'lessons' ? 'Lessons' : 'Practice questions'
    }
  } else if (area === 'companies' && id) add('Companies', from('/companies'))
  else if (area === 'arena' && params.has('problem')) {
    params.delete('problem')
    add('Arena library', '/arena' + (params.size ? '?' + params : ''))
  } else if (area === 'assessments' && id) add('Mock assessments', from('/assessments'))
  else if (company && /^[a-z0-9-]+$/i.test(company)) add('Company preparation', '/companies/' + company)
  else if (batch && /^[a-z0-9-]+$/i.test(batch)) add('Batch', '/batches/' + batch)
  else if (['companies', 'assessments', 'studio', 'arena', 'interviews'].includes(area))
    add('My learning', '/batches?tab=learning')
  else if (['batches', 'my-batches', 'plans'].includes(area)) add('Dashboard', '/dashboard')
  if (!path.length) return null
  return (
    <div
      role="group"
      aria-label="Learning breadcrumbs"
      className="mb-5 flex flex-wrap items-center gap-2 text-sm"
    >
      <Link
        className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-2 font-semibold text-brand shadow-sm"
        state={{ restore: true }}
        to={path.at(-1)![1]}
      >
        <ArrowLeft size={16} /> Back
      </Link>
      {path.map(([name, to]) => (
        <span key={to} className="inline-flex items-center gap-2">
          <Link state={{ restore: true }} className="font-medium text-brand hover:underline" to={to}>
            {name}
          </Link>
          <ChevronRight size={14} />
        </span>
      ))}
      <span aria-current="page" className="max-w-60 truncate text-muted">
        {title}
      </span>
    </div>
  )
}
