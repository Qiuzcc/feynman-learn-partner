import { MASTRA_URL } from '@/lib/config'

export class ConversationApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly results?: unknown,
  ) {
    super(message)
    this.name = 'ConversationApiError'
  }
}

const MAX_ERROR_LENGTH = 500

export async function request<T>(
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  const response = await fetchImpl(`${MASTRA_URL}${path}`, { ...init, headers })

  if (!response.ok) {
    let message = `Mastra request failed (${response.status})`
    let results: unknown
    try {
      const payload: unknown = await response.json()
      if (
        typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
      ) {
        message = payload.error.slice(0, MAX_ERROR_LENGTH)
      }
      if (
        typeof payload === 'object' &&
        payload !== null &&
        'results' in payload
      ) {
        results = payload.results
      }
    } catch {
      // Keep the status-based message when the error body is not JSON.
    }
    throw new ConversationApiError(message, response.status, results)
  }

  if (response.status === 204) return undefined as T

  try {
    return (await response.json()) as T
  } catch {
    throw new Error('Mastra returned an invalid response')
  }
}
