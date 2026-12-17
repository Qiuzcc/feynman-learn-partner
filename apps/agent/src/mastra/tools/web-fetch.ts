import { createTool } from '@mastra/core/tools'
import type { RequestContext } from '@mastra/core/request-context'
import { z } from 'zod'

import { WEB_FETCH_MAX_CHARACTERS } from '../../config/constants'
import { createDeepSeekClient, webFetchInputSchema } from './deepseek-client'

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
  getApiKey: (requestContext?: RequestContext) => Promise<string | null>
  fetchImpl?: typeof fetch
}

export function createWebFetchTool({
  getApiKey,
  fetchImpl,
}: WebFetchToolOptions) {
  return createTool({
    id: 'web-fetch',
    description:
      'Read one HTTP(S) page with DeepSeek and return its title and Markdown content.',
    inputSchema: webFetchInputSchema,
    outputSchema: z.object({
      title: z.string(),
      content: z.string(),
      truncated: z.boolean(),
      originalLength: z.number().int().nonnegative(),
    }),
    execute: async (input, context) => {
      const apiKey = await getApiKey(context?.requestContext)
      if (!apiKey) throw new Error('Web search API key is not configured')
      const page = await createDeepSeekClient({
        apiKey,
        ...(fetchImpl ? { fetchImpl } : {}),
      }).fetchPage(input)
      return { title: page.title, ...truncateMarkdown(page.content) }
    },
  })
}
