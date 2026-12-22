import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

function isBrowserKey(key: string) {
  if (key.startsWith('sb_publishable_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: string }
    return claims.role === 'anon'
  } catch {
    return false
  }
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), 'VITE_')
  const key = process.env.VITE_SUPABASE_ANON_KEY ?? environment.VITE_SUPABASE_ANON_KEY
  if (key && !isBrowserKey(key)) {
    throw new Error('VITE_SUPABASE_ANON_KEY must contain a Supabase publishable or legacy anon key.')
  }

  // Vite exposes every VITE_ variable to client code.
  for (const name of new Set([...Object.keys(environment), ...Object.keys(process.env)])) {
    if (/^VITE_.*(?:GEMINI|INTERVIEW_SERVICE|SERVICE_ROLE|SECRET|PRIVATE_KEY|DATABASE_URL|JUDGE|CODING_|ARENA_)/i.test(name)) {
      throw new Error('Remove server credentials from VITE_ environment variables.')
    }
  }

  return {
    // Keep the Supabase SDK cacheable across UI-only releases.
    build: {
      rolldownOptions: {
        output: { codeSplitting: { groups: [{ name: 'supabase', test: /[\\/]node_modules[\\/]@supabase[\\/]/ }] } },
      },
    },
    worker: { format: 'es' }, server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/supabase/seeds/**', '**/supabase/migrations/**', '**/tests/**', '**/.arena-accepted'] }, proxy: { '/interview-api': { target: 'http://127.0.0.1:8787', ws: true } } }, plugins: [react(), tailwindcss()] }
})
