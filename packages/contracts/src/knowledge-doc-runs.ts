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
  status: 'running' | 'suspended' | 'cancelling' | 'cancelled' | 'success' | 'failed'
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
  stats: { messageCount: number | null; sourceCount: number }
}

export type KnowledgeDocResumePayload = {
  outline?: string
  document?: string
}
