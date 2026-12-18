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
    if (/^VITE_.*(?:SERVICE_ROLE|SECRET|PRIVATE_KEY)/i.test(name)) {
      throw new Error('Remove server credentials from VITE_ environment variables.')
    }
  }

  return { plugins: [react(), tailwindcss()] }
})
