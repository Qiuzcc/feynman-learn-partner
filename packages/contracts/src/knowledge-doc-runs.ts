import type { ReasoningLevel } from './settings'

export type KnowledgeDocGenerationModel = {
  name: string
  // null 表示模型不支持调节。旧任务未记录强度时省略此字段。
  reasoningLevel?: ReasoningLevel | null
}

export type KnowledgeDocStepStatus =
  'pending' | 'running' | 'waiting_user' | 'done' | 'failed'

export type KnowledgeDocStep = {
  id:
    | 'extract-history'
    | 'generate-outline'
    | 'review-outline'
    | 'generate-document'
    | 'review-document'
    | 'save-document'
  status: KnowledgeDocStepStatus
}

export type KnowledgeDocRun = {
  runId: string
  threadId: string
  status:
    'running' | 'suspended' | 'cancelling' | 'cancelled' | 'success' | 'failed'
  stage: 'outline' | 'document' | 'saved' | null
  outline: string | null
  document: string | null
  title: string | null
  draft: string | null
  result: { documentId: string } | null
  error: string | null
  anchorMessageId: string | null
  // false 表示该 run 早于锚点方案创建（payload 中没有 anchor 字段），对话区不应渲染。
  hasAnchor: boolean
  steps: KnowledgeDocStep[]
  generationModels?: Partial<
    Record<'outline' | 'document', KnowledgeDocGenerationModel>
  >
  stats: { messageCount: number | null }
}

export type KnowledgeDocResumePayload = {
  outline?: string
  document?: string
}
