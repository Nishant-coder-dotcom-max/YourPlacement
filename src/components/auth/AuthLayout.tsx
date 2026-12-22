import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Brand, BrandTagline } from '../layout/Brand'

type AuthLayoutProps = { title: string; description?: string; children: ReactNode }

export function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return <main className="grid min-h-screen bg-slate-50 lg:grid-cols-2">
    <section className="brand-backdrop hidden flex-col p-12 text-white lg:flex xl:p-16">
      <Link to="/" className="self-start"><Brand onDark /></Link>
      <div className="my-auto max-w-lg py-12">
        <p className="text-sm font-semibold text-cyan-200">Placement preparation</p>
        <p className="mt-4 text-5xl leading-tight font-extrabold tracking-tight">Make practice your advantage.</p>
        <BrandTagline onDark className="mt-5 text-indigo-100" />
      </div>
    </section>
    <section className="flex items-center justify-center px-4 py-10 sm:px-8">
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-indigo-100 bg-white p-5 shadow-lg shadow-indigo-950/5 sm:p-9">
          <Link to="/" className="inline-flex lg:hidden"><Brand /></Link>
          <h1 className="mt-7 text-3xl font-bold tracking-tight text-ink lg:mt-0">{title}</h1>
          {description && <p className="mt-2 text-sm leading-6 text-muted">{description}</p>}
          {children}
        </div>
      </div>
    </section>
  </main>
}
