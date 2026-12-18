export const explain = (error: unknown) => error && typeof error === 'object' && 'message' in error
  ? String(error.message) : 'The request failed. Try again.'
