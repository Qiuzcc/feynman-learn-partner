import { createTool } from '@mastra/core/tools'
import type { RequestContext } from '@mastra/core/request-context'
import { z } from 'zod'

import {
  searchResultSchema,
  type SearchClient,
  webSearchInputSchema,
} from './search-client'

const toolInputSchema = z.object({
  query: webSearchInputSchema.shape.query,
  count: webSearchInputSchema.shape.count.optional(),
  oriQuestion: webSearchInputSchema.shape.oriQuestion,
})

export type WebSearchToolOptions = {
  getClient: (requestContext?: RequestContext) => Promise<SearchClient | null>
}

export function createWebSearchTool({ getClient }: WebSearchToolOptions) {
  return createTool({
    id: 'web-search',
    description:
      'Search the live web and return structured results with source URLs. Use this for current or external facts.',
    inputSchema: toolInputSchema,
    outputSchema: z.object({
      results: z.array(searchResultSchema),
    }),
    execute: async (input, context) => {
      const client = await getClient(context?.requestContext)
      if (!client) throw new Error('Web search is not configured')
      return client.search(
        { ...input, count: input.count ?? 5 },
        context?.abortSignal,
      )
    },
  })
}
