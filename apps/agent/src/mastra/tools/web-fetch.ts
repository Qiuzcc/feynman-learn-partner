import { createTool } from '@mastra/core/tools'
import { z } from 'zod'

import { WEB_FETCH_MAX_CHARACTERS } from '../../config'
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

export const webFetchTool = createTool({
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
  execute: async input => {
    const page = await createDeepSeekClient().fetchPage(input)
    return { title: page.title, ...truncateMarkdown(page.content) }
  },
})
