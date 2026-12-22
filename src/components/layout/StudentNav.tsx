import { AudioLines, LogOut, Menu, SquareCode, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { Button } from '../ui/Button'
import { Brand } from './Brand'

const links = [
  { label: 'Home', to: '/' },
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Batches', to: '/batches' },
  { label: 'Companies', to: '/companies' },
  { label: 'Assessments', to: '/assessments' },
  { label: 'Coding Arena', to: '/arena', icon: SquareCode },
  { label: 'AI Interview', to: '/interviews', icon: AudioLines },
  { label: 'Profile', to: '/profile' },
]

export function StudentNav() {
  const { signOut, error } = useAuth()
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const close = () => setOpen(false)

  return <header className="site-header student-header border-b border-indigo-100 bg-white">
    <nav aria-label="Student navigation" className="site-container public-nav" onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        close()
        event.currentTarget.querySelector('button')?.focus()
      }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
      <Link to="/" onClick={close}><Brand /></Link>
      <button type="button" className="nav-toggle rounded-lg p-2 text-ink" onClick={() => setOpen(!open)} aria-label="Toggle student navigation" aria-controls={menuId} aria-expanded={open}>
        {open ? <X size={21} /> : <Menu size={21} />}
      </button>
      <div id={menuId} className={`public-menu ${open ? 'is-open' : ''}`}>
        <div className="public-links">
          {links.map(({ label, to, icon: Icon }) => <NavLink key={to} to={to} onClick={close} className="nav-link">
            {Icon && <Icon size={16} aria-hidden="true" />}{label}
          </NavLink>)}
        </div>
        <Button variant="ghost" className="self-start" onClick={() => { close(); void signOut() }}>
          <LogOut size={16} aria-hidden="true" /> Logout
        </Button>
      </div>
    </nav>
    {error && <p role="alert" className="site-container pb-3 text-sm text-red-700">{error}</p>}
  </header>
}
