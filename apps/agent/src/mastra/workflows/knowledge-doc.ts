import { createStep, createWorkflow } from '@mastra/core/workflows'
import { toAISdkMessages } from '@mastra/ai-sdk/ui'
import { z } from 'zod'

import {
  ConversationNotFoundError,
  type ConversationMemory,
} from '../../server/conversation-service'
import { writeKnowledgeDoc } from './knowledge-doc-file'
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

const extractedSchema = z.object({
  threadTitle: z.string(),
  transcript: z.string(),
  sources: z.array(sourceSchema),
  messageCount: z.number().optional(),
})

type KnowledgeDocWorkflowOptions = {
  getMemory: () => Promise<ConversationMemory>
  generator: KnowledgeDocGenerator
  docsDir: string
}

export function createKnowledgeDocWorkflow({
  getMemory,
  generator,
  docsDir,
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
        threadTitle: thread.title ?? '新会话',
        transcript,
        sources,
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
    outputSchema: z.object({ document: z.string(), title: z.string() }),
    resumeSchema: z.object({ document: z.string() }),
    suspendSchema: z.object({ document: z.string(), title: z.string() }),
    execute: async ({ inputData, resumeData, suspend }) => {
      const title =
        firstHeadingTitle(inputData.outline) ?? inputData.threadTitle
      if (resumeData?.document) {
        return {
          document: resumeData.document,
          title: firstHeadingTitle(resumeData.document) ?? title,
        }
      }
      const document = await generator.generateDocument(inputData)
      return await suspend({ document, title })
    },
  })

  const saveDocument = createStep({
    id: 'save-document',
    inputSchema: z.object({ document: z.string(), title: z.string() }),
    outputSchema: z.object({
      filePath: z.string(),
      fileName: z.string(),
      savedAt: z.string(),
    }),
    execute: async ({ inputData }) => {
      const { filePath, fileName } = writeKnowledgeDoc(
        docsDir,
        inputData.title,
        inputData.document,
      )
      return { filePath, fileName, savedAt: new Date().toISOString() }
    },
  })

  return createWorkflow({
    id: KNOWLEDGE_DOC_WORKFLOW_ID,
    inputSchema: z.object({
      resourceId: z.string(),
      threadId: z.string(),
      anchorMessageId: z.string().optional(),
    }),
    outputSchema: z.object({
      filePath: z.string(),
      fileName: z.string(),
      savedAt: z.string(),
    }),
  })
    .then(extractHistory)
    .then(generateOutline)
    .then(generateDocument)
    .then(saveDocument)
    .commit()
}

export type KnowledgeDocWorkflow = ReturnType<typeof createKnowledgeDocWorkflow>

export type { DocSource }
