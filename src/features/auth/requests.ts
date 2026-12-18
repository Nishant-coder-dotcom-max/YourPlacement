export const sessionStartupTimeout = 10_000
export const callbackTimeout = 18_000
const authRequestTimeout = 8_000

export function fetchSupabaseRequest(projectUrl: string): typeof fetch {
  const authPrefix = new URL('auth/v1/', projectUrl.replace(/\/$/, '') + '/')
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, authPrefix)
    if (url.origin !== authPrefix.origin || !url.pathname.startsWith(authPrefix.pathname)) {
      return fetch(input, init)
    }
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const timeout = AbortSignal.timeout(authRequestTimeout)
    return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  }
}

export function authErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback
  if (error.name === 'AuthRetryableFetchError' || error.name === 'TimeoutError' || error.name === 'AbortError') {
    return 'Could not reach the sign-in service in time. Check your connection and try again.'
  }
  return error.message || fallback
}
