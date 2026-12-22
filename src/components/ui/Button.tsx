import type { ButtonHTMLAttributes, ReactNode } from 'react'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost' }
const styles = { primary: 'bg-brand text-white hover:bg-brand-dark shadow-sm shadow-indigo-200', secondary: 'border border-slate-200 bg-white text-ink hover:border-indigo-200 hover:bg-indigo-50', ghost: 'text-muted hover:bg-slate-50 hover:text-ink' }
export function Button({ children, className = '', variant = 'primary', ...props }: ButtonProps) { return <button className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`} {...props}>{children}</button> }
