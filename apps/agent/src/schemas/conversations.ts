import type { UIMessage } from 'ai'
import { z } from 'zod'
import {
  CONTEXT_LIMIT_TIERS,
  REASONING_LEVELS,
} from '@feynman-learn-partner/contracts'
const text = z.string()
const config = z.strictObject({
  modelEntryId: text,
  reasoningLevel: z.enum(REASONING_LEVELS).nullable(),
  contextUsageLimit: z.number().nullable(),
})
export const conversation = z.strictObject({
  id: text,
  resourceId: text,
  title: text,
  titleKind: z.enum(['manual', 'generated', 'preview', 'none']),
  contextUsageLimit: z.number(),
  modelConfig: config.nullable(),
  createdAt: text,
  updatedAt: text,
})
// AI SDK 可以携带工具、数据和自定义元数据。仅检查历史消息包裹与 part 判别字段，保留动态载荷。
const part = z
  .custom<UIMessage['parts'][number]>(
    value =>
      typeof value === 'object' &&
      value !== null &&
      'type' in value &&
      typeof value.type === 'string',
  )
  .meta({
    type: 'object',
    required: ['type'],
    properties: { type: { type: 'string' } },
    additionalProperties: true,
  })
const message = z.looseObject({
  id: text,
  role: z.enum(['user', 'assistant', 'system']),
  metadata: z.unknown().optional(),
  parts: z.array(part),
})
export const page = z.strictObject({
  messages: z.array(message),
  hasMore: z.boolean(),
  nextCursor: text.nullable(),
})
export const forkResult = z.strictObject({
  conversation,
  messages: page.shape.messages,
})
export type ConversationDTO = z.output<typeof conversation>
export type ConversationModelConfig = z.output<typeof config>
export type ConversationMessagesPage = z.output<typeof page>
export type ForkConversationResponse = z.output<typeof forkResult>

export const modelConfigSchema = z
  .object({
    modelEntryId: z.string().min(1),
    reasoningLevel: z.enum(REASONING_LEVELS).optional(),
    contextUsageLimit: z.literal(CONTEXT_LIMIT_TIERS).nullable().optional(),
  })
  .strict()
export const createSchema = z
  .object({ modelConfig: modelConfigSchema.optional() })
  .strict()
export const renameSchema = z.object({ title: z.string() }).strict()
export const forkSchema = z.object({ messageId: z.string().min(1) }).strict()
export const messagesQuerySchema = z.object({
  limit: z.coerce.number<string>().int().min(1).max(200).optional(),
  before: z
    .string()
    .refine(
      value => !Number.isNaN(Date.parse(value)),
      'before must be an ISO timestamp',
    )
    .optional(),
})
