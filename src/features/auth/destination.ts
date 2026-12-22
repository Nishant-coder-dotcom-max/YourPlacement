export function studentDestination(value: unknown) {
  if (typeof value !== 'string' || !/^\/(dashboard|interviews|interview-history|studio-history|studio|plans|membership|arena|profile|companies|batches|my-batches|coding-solved|assessments)(?:[/?#]|$)/.test(value)) {
    return '/dashboard'
  }

  if (value.includes('\\') || [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return '/dashboard'
  const url = new URL(value, 'https://app.invalid')
  if (!/^\/(dashboard|interviews|interview-history|studio-history|studio|plans|membership|arena|profile|companies|batches|my-batches|coding-solved|assessments)(?:\/|$)/.test(url.pathname)) return '/dashboard'
  return url.pathname + url.search + url.hash
}
