import {
  PublicServiceIssueSchema,
  type PublicServiceIssue,
} from '@feynman-learn-partner/contracts'
import { MASTRA_URL } from '@/lib/config'

import { requestId } from '../request-id'
export function readRequestId(response: Response) {
  return requestId(response.headers.get('X-Request-Id'))
}
export class ConversationApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly results?: unknown,
    readonly code?: string,
    readonly issue?: PublicServiceIssue,
    readonly requestId?: string,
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
  origin = MASTRA_URL,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  headers.delete('X-Expected-User-Id')
  const response = await fetchImpl(`${origin}${path}`, {
    ...init,
    headers,
    credentials: 'include',
    redirect: 'error',
  })

  if (!response.ok) return throwApiError(response)

  if (response.status === 204) return undefined as T

  try {
    return (await response.json()) as T
  } catch {
    throw new Error('Mastra returned an invalid response')
  }
}

export async function throwApiError(
  response: Response,
  signal?: AbortSignal,
): Promise<never> {
  signal?.throwIfAborted()
  let message = `Mastra request failed (${response.status})`
  let issue: PublicServiceIssue | undefined
  let results: unknown
  let code: string | undefined
  try {
    const payload = await response.json()
    if (typeof payload?.error === 'string') {
      message = payload.error.slice(0, MAX_ERROR_LENGTH)
      code = message
    }
    if (typeof payload?.code === 'string') code = payload.code
    issue = PublicServiceIssueSchema.safeParse(payload).data
    results = payload?.results
  } catch {
    // Keep the status-based message when the error body is not JSON.
  }
  signal?.throwIfAborted()
  throw new ConversationApiError(
    message,
    response.status,
    results,
    code,
    issue,
    readRequestId(response),
  )
}
