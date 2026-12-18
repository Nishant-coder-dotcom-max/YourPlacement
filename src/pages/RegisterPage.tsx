import { LogIn } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AuthLayout } from '../components/auth/AuthLayout'
import { Button } from '../components/ui/Button'
import { useAuth } from '../features/auth/useAuth'
import { isSupabaseConfigured } from '../lib/supabase'
export function RegisterPage() { const { signInWithGoogle, error } = useAuth(); return <AuthLayout title="Start your preparation" description="Continue with Google to create your PlacementGuide account."><div className="mt-7"><Button className="w-full" onClick={() => void signInWithGoogle()} disabled={!isSupabaseConfigured}><LogIn size={18} /> Continue with Google</Button>{!isSupabaseConfigured && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800">Google sign-in needs Supabase configuration. Copy <code>.env.example</code> to <code>.env.local</code> and follow the README setup.</p>}{error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}</div><p className="mt-7 text-center text-sm text-muted">Already have an account? <Link to="/login" className="font-semibold text-brand hover:text-brand-dark">Log in</Link></p></AuthLayout> }
