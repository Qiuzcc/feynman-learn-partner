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
