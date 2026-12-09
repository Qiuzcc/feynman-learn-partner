import { createTool } from '@mastra/core/tools'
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

export const webSearchTool = createTool({
  id: 'web-search',
  description:
    'Search the live web with DeepSeek and return structured results with source URLs. Use this for current or external facts.',
  inputSchema: toolInputSchema,
  outputSchema: z.object({
    results: z.array(searchResultSchema),
  }),
  execute: async input =>
    createDeepSeekClient().search({
      ...input,
      count: input.count ?? 5,
    }),
})
