import { LearningNav } from '../components/layout/LearningNav'
import { StudentNav } from '../components/layout/StudentNav'

export function PageShell({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <main className="min-h-screen bg-slate-50">
      <StudentNav />
      <section className="mx-auto max-w-7xl px-5 py-6 lg:px-8">
        <LearningNav title={title} />
        <p className="text-sm font-semibold text-brand">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">{title}</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">{description}</p>
        <div className="mt-8">{children}</div>
      </section>
    </main>
  )
}
export function Loading() {
  return (
    <p role="status" className="text-sm text-muted">
      Loading learning content…
    </p>
  )
}
export function ErrorMessage({ message }: { message: string }) {
  return (
    <p role="alert" className="mb-6 rounded-lg bg-red-50 p-4 text-sm text-red-700">
      Unable to load learning content: {message}
    </p>
  )
}
