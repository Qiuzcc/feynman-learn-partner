import { z } from 'zod'
import type { ModelTestResult, ProviderPreset } from '../../schemas/settings'
import { createDeepSeekClient } from '../../mastra/tools/deepseek-client'

export type ModelTestInput = {
  signal?: AbortSignal
  validateCompletion?: boolean
  apiKey: string
  models: Array<Pick<ProviderPreset, 'baseUrl'> & { modelId: string }>
}

const completion = z.object({
  error: z.null().optional(),
  choices: z.array(z.object({ message: z.object({}) })).min(1),
})
const MAX_ERROR_MESSAGE_LENGTH = 500

function redact(message: string, apiKey: string): string {
  if (!apiKey) return message
  return message
    .split(apiKey)
    .join('[redacted]')
    .slice(0, MAX_ERROR_MESSAGE_LENGTH)
}

function errorMessage(error: unknown, apiKey: string): string {
  const message = error instanceof Error ? error.message : String(error)
  return redact(message, apiKey)
}

async function readErrorMessage(response: Response): Promise<string> {
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return response.statusText || 'unknown error'
  }

  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    typeof payload.error === 'object' &&
    payload.error !== null &&
    'message' in payload.error &&
    typeof payload.error.message === 'string'
  ) {
    return payload.error.message
  }
  return response.statusText || 'unknown error'
}

export async function testModelConnections(
  input: ModelTestInput,
  fetchImpl: typeof fetch = fetch,
): Promise<ModelTestResult[]> {
  return Promise.all(
    input.models.map(async ({ modelId, baseUrl }): Promise<ModelTestResult> => {
      try {
        const response = await fetchImpl(
          `${baseUrl.replace(/\/$/, '')}/chat/completions`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${input.apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model: modelId,
              messages: [{ role: 'user', content: 'ping' }],
              max_tokens: 1,
            }),
            signal: input.signal
              ? AbortSignal.any([input.signal, AbortSignal.timeout(30_000)])
              : AbortSignal.timeout(30_000),
            redirect: 'error',
          },
        )

        if (!response.ok) {
          const message = await readErrorMessage(response)
          throw new Error(
            `Model request failed (${response.status}): ${redact(message, input.apiKey)}`,
          )
        }

        if (
          input.validateCompletion &&
          !completion.safeParse(await response.json().catch(() => null)).success
        )
          throw new Error('Invalid model response')
        return { modelId, success: true }
      } catch (error) {
        return {
          modelId,
          success: false,
          error: errorMessage(error, input.apiKey),
        }
      }
    }),
  )
}

export async function testWebSearchConnection(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  try {
    await createDeepSeekClient({ apiKey, fetchImpl }).search({
      query: 'connection test',
      count: 1,
    })
  } catch (error) {
    throw new Error(errorMessage(error, apiKey))
  }
}

import {
  SearchError,
  type SearchClient,
} from '../../mastra/tools/search-client'
export type ProbeResult =
  { ok: true } | { ok: false; errorCode: SearchError['code'] | 'skipped' }
export async function probeSearch(
  client: SearchClient,
  signal: AbortSignal,
): Promise<{ search: ProbeResult; fetch: ProbeResult }> {
  let search: ProbeResult = { ok: false, errorCode: 'skipped' }
  try {
    signal.throwIfAborted()
    const result = await client.search({ query: 'W3C', count: 1 }, signal)
    if (!result.results.length) throw new SearchError('format')
    search = { ok: true }
    const page = await client.fetchPage({ url: 'https://www.w3.org/' }, signal)
    if (!page.content.trim()) throw new SearchError('format')
    return { search, fetch: { ok: true } }
  } catch (e) {
    const failed: ProbeResult = {
      ok: false,
      errorCode: signal.aborted
        ? 'cancelled'
        : e instanceof SearchError
          ? e.code
          : 'unavailable',
    }
    return search.ok
      ? { search, fetch: failed }
      : { search: failed, fetch: { ok: false, errorCode: 'skipped' } }
  }
}
