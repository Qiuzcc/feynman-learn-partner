import { REASONING_LEVELS } from '@feynman-learn-partner/contracts'
import { createStep, createWorkflow } from '@mastra/core/workflows'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  type ConversationMemory,
} from '../../services/conversation/conversation-service'
import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import type {
  KnowledgeDocGenerator,
  KnowledgeDocGeneratorContext,
} from './knowledge-doc-generator'
import { buildTranscript, firstHeadingTitle } from './knowledge-doc-transcript'

export const KNOWLEDGE_DOC_WORKFLOW_ID = 'knowledge-doc'

const EMPTY_CONVERSATION_ERROR = '会话暂无可生成的内容'

const runtimeConfigSchema = z
  .object({
    modelEntryId: z.string(),
    connectionId: z.string(),
    providerId: z.string(),
    providerName: z.string(),
    baseUrl: z.string(),
    modelId: z.string(),
    reasoningLevel: z.enum(REASONING_LEVELS).optional(),
    contextUsageLimit: z.number().nullable(),
  })
  .transform(config => config as ConversationRuntimeConfig)

const runtimeRefSchema = z.object({
  modelEntryId: z.string().min(1),
  connectionId: z.string().min(1),
})

const extractedSchema = z.object({
  resourceId: z.string(),
  threadId: z.string(),
  threadTitle: z.string(),
  transcript: z.string(),
  runtimeConfig: runtimeConfigSchema.optional(),
  runtimeRef: runtimeRefSchema.optional(),
  messageCount: z.number().optional(),
})

export type SaveKnowledgeDocument = (
  input: {
    runId: string
    resourceId: string
    threadId: string
    title: string
    content: string
  },
  context?: KnowledgeDocGeneratorContext,
) => Promise<{ documentId: string; savedAt: string }>

type KnowledgeDocWorkflowOptions = {
  getMemory: () => Promise<ConversationMemory>
  generator: KnowledgeDocGenerator
  saveDocument: SaveKnowledgeDocument
}

export function createKnowledgeDocWorkflow({
  getMemory,
  generator,
  saveDocument,
}: KnowledgeDocWorkflowOptions) {
  const extractHistory = createStep({
    id: 'extract-history',
    inputSchema: z.object({
      resourceId: z.string(),
      threadId: z.string(),
    }),
    outputSchema: extractedSchema,
    execute: async ({ inputData }) => {
      const memory = await getMemory()
      const thread = await memory.getThreadById({
        threadId: inputData.threadId,
      })
      if (!thread || thread.resourceId !== inputData.resourceId) {
        throw new ConversationNotFoundError()
      }
      const rawRuntimeConfig = thread.metadata?.runtimeConfig
      if (!rawRuntimeConfig) {
        throw new ConversationConfigurationError()
      }
      const runtimeConfig = runtimeConfigSchema.safeParse(rawRuntimeConfig)
      const runtimeRef = runtimeRefSchema.safeParse(rawRuntimeConfig)
      if (!runtimeConfig.success && !runtimeRef.success) {
        throw new ConversationConfigurationError()
      }

      const { messages } = await memory.recall({
        threadId: inputData.threadId,
        perPage: false,
        orderBy: { field: 'createdAt', direction: 'ASC' },
      })
      const ordered = [...messages].sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )
      const { transcript, messageCount } = buildTranscript(
        toAISdkMessages(ordered, { version: 'v7' }),
      )
      if (!messageCount) {
        throw new Error(EMPTY_CONVERSATION_ERROR)
      }

      return {
        resourceId: inputData.resourceId,
        threadId: inputData.threadId,
        threadTitle: thread.title ?? '新会话',
        transcript,
        ...(runtimeConfig.success ? { runtimeConfig: runtimeConfig.data } : {}),
        ...(runtimeRef.success ? { runtimeRef: runtimeRef.data } : {}),
        messageCount,
      }
    },
  })

  const generateOutline = createStep({
    id: 'generate-outline',
    inputSchema: extractedSchema,
    outputSchema: extractedSchema.extend({ outline: z.string() }),
    resumeSchema: z.object({ outline: z.string() }),
    suspendSchema: z.object({ outline: z.string() }),
    execute: async ({
      inputData,
      resumeData,
      suspend,
      requestContext,
      tracingContext,
      abortSignal,
    }) => {
      if (resumeData?.outline) {
        return { ...inputData, outline: resumeData.outline }
      }
      const outline = await generator.generateOutline(inputData, {
        requestContext,
        tracingContext,
        abortSignal,
      })
      return await suspend({ outline })
    },
  })

  const generateDocument = createStep({
    id: 'generate-document',
    inputSchema: extractedSchema.extend({ outline: z.string() }),
    outputSchema: z.object({
      resourceId: z.string(),
      threadId: z.string(),
      document: z.string(),
      title: z.string(),
    }),
    resumeSchema: z.object({ document: z.string() }),
    suspendSchema: z.object({ document: z.string(), title: z.string() }),
    execute: async ({
      inputData,
      resumeData,
      suspend,
      requestContext,
      tracingContext,
      abortSignal,
    }) => {
      const title =
        firstHeadingTitle(inputData.outline) ?? inputData.threadTitle
      if (resumeData?.document) {
        return {
          resourceId: inputData.resourceId,
          threadId: inputData.threadId,
          document: resumeData.document,
          title: firstHeadingTitle(resumeData.document) ?? title,
        }
      }
      const document = await generator.generateDocument(inputData, {
        requestContext,
        tracingContext,
        abortSignal,
      })
      const payload = { document, title }
      await suspend(payload)
      return {
        ...payload,
        resourceId: inputData.resourceId,
        threadId: inputData.threadId,
      }
    },
  })

  const persistDocument = createStep({
    id: 'save-document',
    inputSchema: z.object({
      resourceId: z.string(),
      threadId: z.string(),
      document: z.string(),
      title: z.string(),
    }),
    outputSchema: z.object({ documentId: z.string(), savedAt: z.string() }),
    execute: async ({ inputData, runId, requestContext, abortSignal }) =>
      saveDocument(
        {
          runId,
          resourceId: inputData.resourceId,
          threadId: inputData.threadId,
          title: inputData.title,
          content: inputData.document,
        },
        { requestContext, abortSignal },
      ),
  })

  return createWorkflow({
    id: KNOWLEDGE_DOC_WORKFLOW_ID,
    inputSchema: z.object({
      resourceId: z.string(),
      threadId: z.string(),
      anchorMessageId: z.string().nullish(),
    }),
    outputSchema: z.object({ documentId: z.string(), savedAt: z.string() }),
  })
    .then(extractHistory)
    .then(generateOutline)
    .then(generateDocument)
    .then(persistDocument)
    .commit()
}

export type KnowledgeDocWorkflow = ReturnType<typeof createKnowledgeDocWorkflow>
