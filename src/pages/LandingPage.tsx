import { ArrowDown, ArrowRight, AudioLines, BookOpen, Braces, Building2, Calculator, Check, ClipboardList, MessageSquare, Pause, Play, SquareCode, Terminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BrandTagline } from '../components/layout/Brand'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import './landing.css'

const companyExamples = ['TCS', 'Cognizant', 'Infosys', 'Accenture', 'IBM', 'Capgemini', 'Wipro', 'Deloitte', 'LTIMindtree', 'HCLTech']
const waveform = [8, 14, 21, 13, 29, 37, 23, 44, 29, 19, 33, 24, 13, 21, 10, 7]

const modules = [
  { icon: AudioLines, title: 'AI Live Mock Interview', heading: 'Find your voice before interview day.', description: 'Talk through realistic questions in a live voice conversation and review feedback after the session.', items: ['Resume-informed or custom interviews', 'Company, role and recruitment-round setup', 'Post-interview feedback'], path: '/interviews', action: 'Open AI Interview' },
  { icon: SquareCode, title: 'Advanced Coding Arena', heading: 'Write it. Run it. Get it right.', description: 'Solve problems in a dedicated editor, grade against public and private test cases, and review your submissions.', items: ['C, C++, Java, Python and JavaScript', 'Public sample runs and private grading', 'Submission results and progress'], path: '/arena', action: 'Open Coding Arena' },
]

const tracks = [
  { icon: Building2, title: 'Company preparation', description: 'Explore paths by company, role and hiring round.', to: '/companies' },
  { icon: ClipboardList, title: 'Mock assessments', description: 'Try timed tests and review your results.', to: '/assessments' },
  { icon: BookOpen, title: 'Topic-wise learning', description: 'Build a foundation with structured batches.', to: '/batches' },
  { icon: Calculator, title: 'Aptitude practice', description: 'Work through quantitative, logical and verbal topics.', to: '/batches' },
  { icon: Braces, title: 'Technical fundamentals', description: 'Review core computer science concepts.', to: '/batches' },
  { icon: MessageSquare, title: 'Communication', description: 'Practice grammar and professional communication.', to: '/batches' },
]

function InterviewPreview() {
  return <div className="preview preview-interview">
    <div className="preview-bar"><AudioLines size={17} aria-hidden="true" /><span>AI Live Mock Interview</span><span className="preview-label">Voice</span></div>
    <div className="interview-screen">
      <div className="waveform" aria-hidden="true">{waveform.map((height, i) => <span key={i} style={{ height }} />)}</div>
      <div className="preview-prompt"><span>Example interview question</span><p>Tell me about a project you’re proud of.</p></div>
    </div>
  </div>
}

function ArenaPreview() {
  return <div className="preview preview-arena">
    <div className="preview-bar"><Terminal size={17} aria-hidden="true" /><span>Coding Arena</span><span className="preview-label">Python</span></div>
    <pre aria-label="Example Python solution"><code><span className="code-keyword">def</span>{' '}<span className="code-function">has_duplicate</span>(nums):{'\n'}{'    '}<span className="code-keyword">return</span> len(set(nums)) &lt; len(nums)</code></pre>
    <div className="preview-result"><Check size={14} aria-hidden="true" /> Example run · Public tests passed</div>
  </div>
}

function CompanySection() {
  const { session } = useAuth()
  const userId = session?.user.id
  const [result, setResult] = useState<{ userId: string; names: string[] }>()
  const names = result?.userId === userId ? result?.names : undefined
  const companies = names ?? companyExamples
  const [paused, setPaused] = useState(false)
  const canScroll = companies.length >= 7

  useEffect(() => {
    if (!supabase || !userId) return
    const controller = new AbortController()
    void supabase.from('companies').select('name').eq('is_published', true)
      .order('name').limit(24).abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted && !error) {
          setResult({ userId, names: [...new Set((data ?? []).map(company => company.name))] })
        }
      })
    return () => controller.abort()
  }, [userId])

  return <section id="companies" className="company-strip" aria-labelledby="company-title">
    <div className="site-container">
      <div className="company-heading">
        <div><h2 id="company-title">Company-specific preparation</h2><p>{names ? 'Published company paths' : 'Examples from the preparation catalog'}</p></div>
        <Link to="/companies" className="text-link">Browse companies <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      {companies.length === 0 ? <p className="mt-4 text-sm text-muted">No company preparation paths are published yet.</p> :
        <div className={`company-marquee ${canScroll ? 'can-scroll' : ''} ${paused ? 'is-paused' : ''}`}>
          <div className="company-window">
            <div className="company-track" style={{ animationDuration: `${companies.length * 3.5}s` }}>
              <ul>{companies.map(name => <li key={name}>{name}</li>)}</ul>
              {canScroll && <ul className="company-clone" aria-hidden="true">{companies.map(name => <li key={name}>{name}</li>)}</ul>}
            </div>
          </div>
          {canScroll && <button type="button" className="marquee-toggle" onClick={() => setPaused(!paused)} aria-label={paused ? 'Resume company marquee' : 'Pause company marquee'}>
            {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
          </button>}
        </div>}
    </div>
  </section>
}

export function LandingPage() {
  const { hash } = useLocation()
  const { session } = useAuth()
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (['#how-it-works', '#tracks', '#companies'].includes(hash)) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  useEffect(() => {
    if (!window.IntersectionObserver || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        entry.target.classList.add('revealed')
        observer.unobserve(entry.target)
      }
    }, { threshold: 0.15 })
    main.current?.querySelectorAll('[data-reveal]').forEach(element => observer.observe(element))
    return () => observer.disconnect()
  }, [])

  return <main ref={main} className="landing">
    <section aria-labelledby="hero-title" className="landing-hero brand-backdrop">
      <div className="site-container hero-grid">
        <div className="hero-copy">
          <p className="hero-kicker">The placement prep workspace</p>
          <h1 id="hero-title">Practice today.<br /><span>Get placement-ready.</span></h1>
          <BrandTagline onDark className="hero-tagline" />
          <p className="hero-description">Rehearse your next interview out loud, solve coding challenges, and prepare for the companies you’re targeting.</p>
          <div className="hero-actions">
            <Link to="/interviews" className="site-button site-button-cyan"><AudioLines size={18} aria-hidden="true" /> Start AI Interview <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/arena" className="site-button site-button-outline"><SquareCode size={18} aria-hidden="true" /> Open Coding Arena</Link>
          </div>
          <a href="#tracks" className="hero-jump">Explore Placement Preparation <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
        <figure className="hero-previews">
          <figcaption><span /> Product previews</figcaption>
          <InterviewPreview />
          <ArenaPreview />
        </figure>
      </div>
    </section>
    <CompanySection />
    <section id="how-it-works" className="site-container landing-section" aria-labelledby="modules-title">
      <p className="section-kicker">Interview and coding practice</p>
      <h2 id="modules-title">Practice for the rounds that count.</h2>
      <div className="module-grid">
        {modules.map(({ icon: Icon, title, heading, description, items, path, action }) => <article className="module-card" key={title} data-reveal>
          <p className="module-label"><Icon size={20} aria-hidden="true" />{title}</p>
          <h3>{heading}</h3>
          <p>{description}</p>
          <ul>{items.map(item => <li key={item}><Check size={16} aria-hidden="true" />{item}</li>)}</ul>
          <Link to={path} className="text-link">{action} <ArrowRight size={17} aria-hidden="true" /></Link>
        </article>)}
      </div>
    </section>
    <section id="tracks" className="track-section landing-section" aria-labelledby="tracks-title">
      <div className="site-container">
        <p className="section-kicker">Learning and assessments</p>
        <h2 id="tracks-title">Build the skills behind every round.</h2>
        <div className="track-grid">{tracks.map(({ icon: Icon, title, description, to }) => <Link key={title} to={to} className="track-card" data-reveal>
          <span className="track-icon"><Icon size={21} aria-hidden="true" /></span>
          <div><h3>{title}</h3><p>{description}</p></div>
          <ArrowRight size={17} className="track-arrow" aria-hidden="true" />
        </Link>)}</div>
        <div className="landing-cta brand-backdrop">
          <div><h2>What will you practice today?</h2><p>{session ? 'Pick up where you left off.' : 'Create an account to start your placement preparation.'}</p></div>
          <Link to={session ? '/dashboard' : '/register'} className="site-button site-button-cyan">{session ? 'Go to dashboard' : 'Start preparing'} <ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  </main>
}
