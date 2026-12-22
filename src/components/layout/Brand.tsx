import './brand.css'

export const brandName = 'yourrPlacement'

export function Brand({ onDark = false }: { onDark?: boolean }) {
  return <span className={`inline-flex shrink-0 items-center gap-2.5 ${onDark ? 'text-white' : 'text-ink'}`}>
    <img src="/favicon.svg" alt="" width="34" height="34" />
    <span className="text-[1.125rem] font-extrabold tracking-tight">{brandName}</span>
  </span>
}

export function BrandTagline({ onDark = false, className = '' }: { onDark?: boolean; className?: string }) {
  return <p className={`brand-tagline ${onDark ? 'brand-tagline-on-dark' : ''} ${className}`}>
    <span className="brand-tagline-pair">
      <span className="brand-tagline-phrase">P for Practice ·</span>{' '}
      <span className="brand-tagline-phrase">P for Patience ·</span>
    </span>{' '}
    <span className="brand-tagline-pair">
      <span className="brand-tagline-phrase">P for Placement ·</span>{' '}
      <span className="brand-tagline-phrase">P for <span className="brand-tagline-gold">Paisa</span></span>
    </span>
  </p>
}
