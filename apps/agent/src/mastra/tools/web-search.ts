import { createTool } from '@mastra/core/tools'
import type { RequestContext } from '@mastra/core/request-context'
import { z } from 'zod'

import { createDeepSeekClient, webSearchInputSchema } from './deepseek-client'

const searchResultSchema = z.object({
  rerankScore: z.number(),
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  summary: z.string(),
  siteName: z.string().nullable(),
  siteIcon: z.string().nullable(),
  date: z.string().nullable(),
  authority: z.number(),
})

const toolInputSchema = z.object({
  query: webSearchInputSchema.shape.query,
  count: webSearchInputSchema.shape.count.optional(),
  oriQuestion: webSearchInputSchema.shape.oriQuestion,
})

export type WebSearchToolOptions = {
  getApiKey: (requestContext?: RequestContext) => Promise<string | null>
  fetchImpl?: typeof fetch
}

export function createWebSearchTool({
  getApiKey,
  fetchImpl,
}: WebSearchToolOptions) {
  return createTool({
    id: 'web-search',
    description:
      'Search the live web with DeepSeek and return structured results with source URLs. Use this for current or external facts.',
    inputSchema: toolInputSchema,
    outputSchema: z.object({
      results: z.array(searchResultSchema),
    }),
    execute: async (input, context) => {
      const apiKey = await getApiKey(context?.requestContext)
      if (!apiKey) throw new Error('Web search API key is not configured')
      return createDeepSeekClient({
        apiKey,
        ...(fetchImpl ? { fetchImpl } : {}),
      }).search({
        ...input,
        count: input.count ?? 5,
      })
    },
  })
}
