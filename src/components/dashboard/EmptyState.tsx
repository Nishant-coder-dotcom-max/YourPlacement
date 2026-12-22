import type { ReactNode } from 'react'
export function EmptyState({ children }: { children: ReactNode }) { return <p className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/50 p-4 text-sm leading-6 text-muted">{children}</p> }
