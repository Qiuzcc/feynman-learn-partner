export type AccessMode = 'closed' | 'outline' | 'reference'

export type RetellingSegment = {
  id: string
  text: string
  durationMs: number
}

export type KnowledgePoint = {
  id: string
  name: string
  status: 'mastered' | 'partial' | 'misunderstood' | 'unverified'
  reason: string
}

export type Report = {
  id: string
  sessionId: string
  documentId: string
  contentVersion: string
  transcriptVersion: number
  round: number
  createdAt: string
  summary: string
  changes: string
  followUpQuestions: string[]
  knowledgePoints: KnowledgePoint[]
  mastered: number
  total: number
}

export type SessionView = {
  id: string
  documentId: string
  title: string
  markdown: string
  contentVersion: string
  mode: AccessMode
  revision: number
  transcriptVersion: number
  streamState: 'idle' | 'recording' | 'pause' | 'segment' | 'interrupted'
  emptyCurrentSegment?: boolean
  segments: RetellingSegment[]
  reports: Report[]
  status: 'draft' | 'finished'
  finalReportId: string | null
  finishedAt: string | null
  memoryStatus: string | null
}

export type CreateRetellingInput = {
  documentId: string
  mode: AccessMode
}

export type PatchRetellingInput = {
  revision: number
  mode?: AccessMode
  edits?: { segmentId: string; text: string }[]
}

export type SessionDetail = Omit<SessionView, 'reports'> & {
  reports: (Report & { transcript: string[] })[]
}

export type FinishInput = {
  reportId: string
  transcriptVersion: number
}

export type FinishResult = {
  status: 'finished'
  memoryStatus: 'pending' | 'synced'
}

export type SessionSummary = Pick<
  Report,
  | 'documentId'
  | 'transcriptVersion'
  | 'round'
  | 'summary'
  | 'mastered'
  | 'total'
  | 'followUpQuestions'
> & {
  id: string
  title: string
  deleted: boolean
  statusCounts: Record<KnowledgePoint['status'], number>
  finishedAt: string
  finalReportId: string
  memoryStatus: FinishResult['memoryStatus']
}

export type Overview = {
  documents: {
    documentId: string
    title: string
    deleted: boolean
    draftId: string | null
    draftUpdatedAt: string | null
    completedCount: number
    latest: SessionSummary | null
  }[]
  completedDocumentCount: number
  days: { date: string; count: number; sessions: SessionSummary[] }[]
}

export type StreamEvent =
  | { type: 'ready'; epoch: number }
  | { type: 'partial'; text: string }
  | {
      type: 'confirmed'
      segment: RetellingSegment
      revision: number
      transcriptVersion: number
    }
  | { type: 'stopped'; session: SessionView }
  | {
      type: 'error'
      code:
        | 'auth'
        | 'timeout'
        | 'network'
        | 'provider'
        | 'protocol'
        | 'identity_changed'
        | 'authentication_required'
        | 'not_found'
        | 'conflict'
        | 'not_configured'
        | 'unavailable'
    }
