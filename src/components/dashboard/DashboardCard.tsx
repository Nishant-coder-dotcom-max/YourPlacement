import type { ReactNode } from 'react'
type DashboardCardProps = { title: string; action?: ReactNode; children: ReactNode; className?: string }
export function DashboardCard({ title, action, children, className = '' }: DashboardCardProps) { return <section className={`rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm shadow-indigo-950/5 ${className}`}><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-ink">{title}</h2>{action}</div><div className="mt-5">{children}</div></section> }
