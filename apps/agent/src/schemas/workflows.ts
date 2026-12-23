import { z } from 'zod'
import { REASONING_LEVELS } from '@feynman-learn-partner/contracts'
export const contentSchema = z
  .string()
  .refine(
    value =>
      Array.from(value).length >= 1 && Array.from(value).length <= 200000,
    'Invalid content length',
  )
export const resumeSchema = z.union([
  z.strictObject({ outline: contentSchema }),
  z.strictObject({ document: contentSchema }),
])
const generationModel = z.strictObject({
  name: z.string(),
  reasoningLevel: z.enum(REASONING_LEVELS).nullable().optional(),
})
const step = z.strictObject({
  id: z.enum([
    'extract-history',
    'generate-outline',
    'review-outline',
    'generate-document',
    'review-document',
    'save-document',
  ]),
  status: z.enum(['pending', 'running', 'waiting_user', 'done', 'failed']),
})
const nullableText = z.string().nullable()
import { PublicServiceIssueSchema } from '@feynman-learn-partner/contracts'
export const run = z.strictObject({
  blocked: z
    .strictObject({
      stage: z.enum(['outline', 'document']),
      issue: PublicServiceIssueSchema,
    })
    .optional(),
  runId: z.string(),
  threadId: z.string(),
  status: z.enum([
    'running',
    'suspended',
    'cancelling',
    'cancelled',
    'success',
    'failed',
  ]),
  stage: z.enum(['outline', 'document', 'saved']).nullable(),
  outline: nullableText,
  document: nullableText,
  title: nullableText,
  draft: nullableText,
  result: z.strictObject({ documentId: z.string() }).nullable(),
  error: nullableText,
  anchorMessageId: nullableText,
  hasAnchor: z.boolean(),
  steps: z.array(step),
  generationModels: z
    .strictObject({
      outline: generationModel.optional(),
      document: generationModel.optional(),
    })
    .optional(),
  stats: z.strictObject({ messageCount: z.number().nullable() }),
})
export type KnowledgeDocRun = z.output<typeof run>
export type KnowledgeDocStep = z.output<typeof step>
export type KnowledgeDocStepStatus = KnowledgeDocStep['status']
export type KnowledgeDocResumePayload = z.output<typeof resumeSchema>
