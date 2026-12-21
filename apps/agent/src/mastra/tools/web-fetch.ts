import { createTool } from '@mastra/core/tools'
import type { RequestContext } from '@mastra/core/request-context'
import { z } from 'zod'

import { WEB_FETCH_MAX_CHARACTERS } from '../../config/constants'
import { type SearchClient, webFetchInputSchema } from './search-client'

export function truncateMarkdown(
  content: string,
  maxCharacters = WEB_FETCH_MAX_CHARACTERS,
) {
  const characters = Array.from(content)
  const truncated = characters.length > maxCharacters

  return {
    content: truncated ? characters.slice(0, maxCharacters).join('') : content,
    truncated,
    originalLength: characters.length,
  }
}

export type WebFetchToolOptions = {
  getClient: (requestContext?: RequestContext) => Promise<SearchClient | null>
}

export function createWebFetchTool({ getClient }: WebFetchToolOptions) {
  return createTool({
    id: 'web-fetch',
    description: 'Read one HTTP(S) page and return its title and text content.',
    inputSchema: webFetchInputSchema,
    outputSchema: z.object({
      title: z.string(),
      content: z.string(),
      truncated: z.boolean(),
      originalLength: z.number().int().nonnegative(),
    }),
    execute: async (input, context) => {
      const client = await getClient(context?.requestContext)
      if (!client) throw new Error('Web search is not configured')
      const page = await client.fetchPage(input, context?.abortSignal)
      return { title: page.title, ...truncateMarkdown(page.content) }
    },
  })
}
