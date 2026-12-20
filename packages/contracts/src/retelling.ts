export type AccessMode = 'closed' | 'outline' | 'reference'

export type RetellingSegment = {
  id: string
  text: string
  durationMs: number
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
  segments: RetellingSegment[]
  reports: never[]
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
