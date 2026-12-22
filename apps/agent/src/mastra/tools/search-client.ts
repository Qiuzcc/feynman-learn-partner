import { PublicServiceError } from '../../services/guest/errors'
import { z } from 'zod'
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

export type WebSearchInput = z.input<typeof webSearchInputSchema>
export type WebFetchInput = z.infer<typeof webFetchInputSchema>

export const searchResultSchema = z.object({
  rerankScore: z.number().nullish(),
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  summary: z.string(),
  siteName: z.string().nullish(),
  siteIcon: z.string().nullish(),
  date: z.string().nullish(),
  authority: z.number().nullish(),
})

export type SearchResult = z.infer<typeof searchResultSchema>
export interface SearchClient {
  search(
    input: WebSearchInput,
    signal?: AbortSignal,
  ): Promise<{ results: SearchResult[] }>
  fetchPage(
    input: WebFetchInput,
    signal?: AbortSignal,
  ): Promise<{ title: string; content: string }>
}

export class SearchError extends Error {
  constructor(
    readonly code:
      | 'authentication'
      | 'permission'
      | 'rate_limit'
      | 'timeout'
      | 'format'
      | 'unavailable'
      | 'cancelled',
  ) {
    super(code)
  }
}
export async function searchRequest(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(20000)
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    if (!response.ok)
      throw new SearchError(
        response.status === 401
          ? 'authentication'
          : response.status === 403
            ? 'permission'
            : response.status === 429
              ? 'rate_limit'
              : 'unavailable',
      )
    return await response.json()
  } catch (e) {
    if (e instanceof PublicServiceError || e instanceof SearchError) throw e
    throw new SearchError(
      signal?.aborted
        ? 'cancelled'
        : timeout.aborted
          ? 'timeout'
          : e instanceof SyntaxError
            ? 'format'
            : 'unavailable',
    )
  }
}

export function isPublicUrl(value: string) {
  try {
    const { hostname, username, password, protocol } = new URL(value)
    const host = hostname.toLowerCase().replace(/\.$/, '')
    if (
      !['https:', 'http:'].includes(protocol) ||
      username ||
      password ||
      !host.includes('.') ||
      host.startsWith('[') ||
      /\.(local|localhost|internal|lan|home|invalid)$/.test(host)
    )
      return false
    // Only send DNS names to remote readers. Reject literal addresses including normalized numeric variants.
    return !/^\d+\.\d+\.\d+\.\d+$/.test(host)
  } catch {
    return false
  }
}

export const objectValue = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {}
export const stringValue = (...args: unknown[]) =>
  args.find((v): v is string => typeof v === 'string' && !!v.trim())?.trim() ??
  ''
export function normalizeResults(values: unknown, count: number) {
  if (!Array.isArray(values)) throw new SearchError('format')
  const results = values
    .flatMap(value => {
      const r = objectValue(value)
      const url = stringValue(r.url, r.link, r.Url, r.URL)
      if (!isPublicUrl(url)) return []
      return [
        {
          url,
          title: stringValue(r.title, r.Title, url),
          snippet: stringValue(
            r.snippet,
            r.Snippet,
            r.description,
            r.content,
            r.Summary,
          ),
          summary: stringValue(r.summary, r.Summary),
          siteName: stringValue(r.site_name, r.SiteName, r.siteName) || null,
          siteIcon: stringValue(r.site_icon, r.LogoUrl) || null,
          date: stringValue(r.date, r.publish_time, r.PublishTime) || null,
        },
      ]
    })
    .slice(0, count)
  if (values.length && !results.length) throw new SearchError('format')
  return { results }
}
