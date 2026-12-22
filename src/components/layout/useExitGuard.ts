import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
export function useExitGuard(
  dirty: boolean,
  message = 'Leave this page? Unsaved answers may be lost. Timers keep running.',
) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        (currentLocation.search !== nextLocation.search && !currentLocation.pathname.includes('/topics/'))),
  )
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (!dirty || window.confirm(message)) blocker.proceed()
      else blocker.reset()
    }
  }, [blocker, dirty, message])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
