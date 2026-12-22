import { AudioLines, Menu, SquareCode, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { StudentNav } from './StudentNav'
import { Brand } from './Brand'

const links = [
  { label: 'AI Interview', to: '/interviews', icon: AudioLines },
  { label: 'Coding Arena', to: '/arena', icon: SquareCode },
  { label: 'Companies', to: '/companies' },
  { label: 'Batches', to: '/batches' },
]

export function Header() {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const close = () => setOpen(false)

  if(session)return <StudentNav/>
  return <header className="site-header sticky top-0 z-30 border-b border-indigo-100 bg-white">
    <nav aria-label="Main navigation" className="site-container public-nav" onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        close()
        event.currentTarget.querySelector('button')?.focus()
      }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
      <Link to="/" onClick={close}><Brand /></Link>
      <button type="button" className="nav-toggle rounded-lg p-2 text-ink" onClick={() => setOpen(!open)} aria-label="Toggle navigation" aria-controls={menuId} aria-expanded={open}>
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      <div id={menuId} className={`public-menu ${open ? 'is-open' : ''}`}>
        <div className="public-links">
          {links.map(({ label, to, icon: Icon }) => <NavLink key={to} to={to} onClick={close} className="nav-link">
            {Icon && <Icon size={17} aria-hidden="true" />}{label}
          </NavLink>)}
          <Link to="/#tracks" onClick={close} className="nav-link">Preparation</Link>
        </div>
        <div className="public-actions">
            <Link to="/login" onClick={close} className="nav-link">Log in</Link>
            <Link to="/register" onClick={close} className="site-button site-button-brand">Start preparing</Link>
        </div>
      </div>
    </nav>
  </header>
}
