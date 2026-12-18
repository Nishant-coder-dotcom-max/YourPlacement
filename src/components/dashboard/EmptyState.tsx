import type { ReactNode } from 'react'
export function EmptyState({ children }: { children: ReactNode }) { return <p className="rounded-lg bg-slate-50 p-4 text-sm leading-6 text-muted">{children}</p> }
