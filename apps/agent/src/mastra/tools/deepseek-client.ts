import { z } from 'zod'

import {
  DEEPSEEK_BASE_URL,
  DEEPSEEK_MAX_RETRIES,
  DEEPSEEK_REQUEST_TIMEOUT_MS,
} from '../../config/constants'

const unicodeLength = (value: string) => Array.from(value).length

const unicodeText = (min: number, max: number) =>
  z.string().refine(value => {
    const length = unicodeLength(value)
    return length >= min && length <= max && value.trim().length > 0
  }, `Must contain ${min}-${max} non-whitespace Unicode characters`)

const fetchUrlSchema = z
  .string()
  .max(8192)
  .refine(value => {
    try {
      const url = new URL(value)
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.hostname.length > 0 &&
        url.username.length === 0 &&
        url.password.length === 0
      )
    } catch {
      return false
    }
  }, 'Must be an HTTP(S) URL without credentials')

export const webSearchInputSchema = z.object({
  query: unicodeText(1, 128),
  count: z.number().int().min(1).max(50).default(5),
  oriQuestion: unicodeText(1, 128).optional(),
})

export const webFetchInputSchema = z.object({
  url: fetchUrlSchema,
})

const searchResultSchema = z.object({
  rerank_score: z.number(),
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  summary: z.string(),
  content: z.string().optional(),
  site_name: z.string().nullable(),
  site_icon: z.string().nullable(),
  date: z.string().nullable(),
  authority: z.number(),
})

const searchResponseSchema = z.object({
  results: z.array(searchResultSchema),
})

const fetchResponseSchema = z.object({
  title: z.string(),
  content: z.string(),
})

const errorResponseSchema = z.object({
  error: z.object({
    message: z.string(),
    type: z.string().optional(),
    param: z.string().nullable().optional(),
    code: z.string().optional(),
  }),
})

export type WebSearchInput = z.input<typeof webSearchInputSchema>
export type WebFetchInput = z.infer<typeof webFetchInputSchema>

export type DeepSeekSearchResult = {
  rerankScore: number
  title: string
  url: string
  snippet: string
  summary: string
  siteName: string | null
  siteIcon: string | null
  date: string | null
  authority: number
}

export type DeepSeekClientOptions = {
  /** Server-only key. Runtime configuration must come from the settings store. */
  apiKey: string
  fetchImpl?: typeof fetch
  retryDelayMs?: number
  timeoutMs?: number
}

const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])
const MAX_ERROR_MESSAGE_LENGTH = 500

function boundedMessage(message: string, apiKey: string): string {
  return message
    .split(apiKey)
    .join('[redacted]')
    .slice(0, MAX_ERROR_MESSAGE_LENGTH)
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds))
}

export function createDeepSeekClient(options: DeepSeekClientOptions) {
  const apiKey = options.apiKey
  const fetchImpl = options.fetchImpl ?? fetch
  const retryDelayMs = options.retryDelayMs ?? 250
  const timeoutMs = options.timeoutMs ?? DEEPSEEK_REQUEST_TIMEOUT_MS

  async function request<T>(
    path: string,
    body: unknown,
    responseSchema: z.ZodType<T>,
  ): Promise<T> {
    if (!apiKey) {
      throw new Error('Web search API key is not configured')
    }

    for (let attempt = 0; attempt <= DEEPSEEK_MAX_RETRIES; attempt += 1) {
      let response: Response
      try {
        response = await fetchImpl(`${DEEPSEEK_BASE_URL}${path}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          throw new Error(`DeepSeek request timed out after ${timeoutMs}ms`, {
            cause: error,
          })
        }
        throw error
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        if (response.ok) {
          throw new Error(
            'DeepSeek returned an invalid response: body is not JSON',
          )
        }
        payload = undefined
      }

      if (response.ok) {
        const parsed = responseSchema.safeParse(payload)
        if (!parsed.success) {
          throw new Error(
            'DeepSeek returned an invalid response: unexpected payload',
          )
        }
        return parsed.data
      }

      const parsedError = errorResponseSchema.safeParse(payload)
      const message = parsedError.success
        ? parsedError.data.error.message
        : response.statusText || 'unknown error'

      if (
        RETRYABLE_STATUSES.has(response.status) &&
        attempt < DEEPSEEK_MAX_RETRIES
      ) {
        await delay(retryDelayMs)
        continue
      }

      throw new Error(
        `DeepSeek request failed (${response.status}): ${boundedMessage(message, apiKey)}`,
      )
    }

    throw new Error('DeepSeek request failed after retries')
  }

  return {
    async search(input: WebSearchInput) {
      const parsed = webSearchInputSchema.parse(input)
      const response = await request(
        '/v1/tools/search',
        {
          query: parsed.query,
          count: parsed.count,
          ...(parsed.oriQuestion === undefined
            ? {}
            : { ori_question: parsed.oriQuestion }),
          need_content: false,
        },
        searchResponseSchema,
      )

      return {
        results: response.results.map(result => ({
          rerankScore: result.rerank_score,
          title: result.title,
          url: result.url,
          snippet: result.snippet,
          summary: result.summary,
          siteName: result.site_name,
          siteIcon: result.site_icon,
          date: result.date,
          authority: result.authority,
        })),
      }
    },

    async fetchPage(input: WebFetchInput) {
      const parsed = webFetchInputSchema.parse(input)
      return request(
        '/v1/tools/fetch',
        { url: parsed.url },
        fetchResponseSchema,
      )
    },
  }
}
