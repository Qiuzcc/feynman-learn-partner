import { createStep, createWorkflow } from '@mastra/core/workflows'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import { z } from 'zod'

import {
  ConversationConfigurationError,
  ConversationNotFoundError,
  type ConversationMemory,
} from '../../server/conversation-service'
import type { ConversationRuntimeConfig } from '../../server/settings-types'
import type { KnowledgeDocGenerator } from './knowledge-doc-generator'
import {
  buildTranscript,
  firstHeadingTitle,
  type DocSource,
} from './knowledge-doc-transcript'

export const KNOWLEDGE_DOC_WORKFLOW_ID = 'knowledge-doc'

const EMPTY_CONVERSATION_ERROR = '会话暂无可生成的内容'

const sourceSchema = z.object({
  title: z.string().optional(),
  url: z.string(),
})

const runtimeConfigSchema = z
  .object({
    modelEntryId: z.string(),
    connectionId: z.string(),
    providerId: z.string(),
    providerName: z.string(),
    baseUrl: z.string(),
    modelId: z.string(),
    reasoningLevel: z.enum(['off', 'standard', 'deep']).optional(),
    contextUsageLimit: z.number().nullable(),
  })
  .transform(config => config as ConversationRuntimeConfig)

const extractedSchema = z.object({
  resourceId: z.string(),
  threadId: z.string(),
  threadTitle: z.string(),
  transcript: z.string(),
  sources: z.array(sourceSchema),
  runtimeConfig: runtimeConfigSchema,
  messageCount: z.number().optional(),
})

export type SaveKnowledgeDocument = (input: {
  runId: string
  resourceId: string
  threadId: string
  title: string
  content: string
}) => Promise<{ documentId: string; savedAt: string }>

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
      if (!thread.metadata?.runtimeConfig) {
        throw new ConversationConfigurationError()
      }
      const runtimeConfig = runtimeConfigSchema.parse(
        thread.metadata.runtimeConfig,
      ) as ConversationRuntimeConfig

      const { messages } = await memory.recall({
        threadId: inputData.threadId,
        perPage: false,
        orderBy: { field: 'createdAt', direction: 'ASC' },
      })
      const ordered = [...messages].sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )
      const { transcript, sources, messageCount } = buildTranscript(
        toAISdkMessages(ordered, { version: 'v7' }),
      )
      if (!transcript.trim()) {
        throw new Error(EMPTY_CONVERSATION_ERROR)
      }

      return {
        resourceId: inputData.resourceId,
        threadId: inputData.threadId,
        threadTitle: thread.title ?? '新会话',
        transcript,
        sources,
        runtimeConfig,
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
    execute: async ({ inputData, resumeData, suspend }) => {
      if (resumeData?.outline) {
        return { ...inputData, outline: resumeData.outline }
      }
      const outline = await generator.generateOutline(inputData)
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
    execute: async ({ inputData, resumeData, suspend }) => {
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
      const document = await generator.generateDocument(inputData)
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
    execute: async ({ inputData, runId }) =>
      saveDocument({
        runId,
        resourceId: inputData.resourceId,
        threadId: inputData.threadId,
        title: inputData.title,
        content: inputData.document,
      }),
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

export type { DocSource }
