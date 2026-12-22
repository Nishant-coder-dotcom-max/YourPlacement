import { Link } from 'react-router-dom'
import { Brand, BrandTagline } from './Brand'

function profileUrl(value: string | undefined, ...domains: string[]) {
  if (!value?.trim()) return undefined
  try {
    const url = new URL(value.trim())
    const matchesPlatform = domains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
    if (url.protocol === 'https:' && !url.username && !url.password && matchesPlatform && /[^/]/.test(url.pathname)) {
      return url.href
    }
  } catch {
    return undefined
  }
}

const email = import.meta.env.VITE_SOCIAL_EMAIL?.trim()
const socialLinks = [
  { icon: 'instagram', label: 'Instagram', href: profileUrl(import.meta.env.VITE_SOCIAL_INSTAGRAM_URL, 'instagram.com') },
  { icon: 'x', label: 'X', href: profileUrl(import.meta.env.VITE_SOCIAL_X_URL, 'x.com', 'twitter.com') },
  { icon: 'threads', label: 'Threads', href: profileUrl(import.meta.env.VITE_SOCIAL_THREADS_URL, 'threads.com', 'threads.net') },
  { icon: 'linkedin', label: 'LinkedIn', href: profileUrl(import.meta.env.VITE_SOCIAL_LINKEDIN_URL, 'linkedin.com') },
  {
    icon: 'gmail',
    label: 'Email yourrPlacement in Gmail',
    href: email && /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(email)
      ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}`
      : undefined,
  },
].filter(link => link.href)

export function Footer() {
  return <footer className="border-t border-indigo-100 bg-white">
    <div className="site-container flex flex-col gap-4 py-7 sm:flex-row sm:items-center sm:justify-between">
      <Link to="/"><Brand /></Link>
      <div className="grid gap-2 sm:justify-items-end">
        <BrandTagline className="text-muted" />
        {socialLinks.length > 0 && <nav aria-label="Social media and contact" className="flex flex-wrap items-center gap-1">
          {socialLinks.map(({ icon, label, href }) =>
            <a key={icon} href={href}
              aria-label={`${label} (opens in a new tab)`}
              target="_blank"
              rel="noopener noreferrer"
              className="grid size-11 place-items-center rounded-lg text-muted hover:bg-indigo-50 hover:text-brand motion-safe:transition motion-safe:hover:-translate-y-0.5">
              <svg width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false">
                <use href={`/brand/footer-social.svg#${icon}`} />
              </svg>
            </a>)}
        </nav>}
      </div>
    </div>
  </footer>
}
