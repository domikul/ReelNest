export class CleanupApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CleanupApiError'
  }
}

export async function clearLibraryData(): Promise<void> {
  let response: Response
  try {
    response = await fetch('/api/library', { method: 'DELETE' })
  } catch {
    throw new CleanupApiError('Could not connect to ReelNest. Check your connection and retry.')
  }

  if (!response.ok) {
    throw new CleanupApiError('Your data could not be cleaned up. Please try again.')
  }
}
