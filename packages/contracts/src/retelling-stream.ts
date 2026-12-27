import { z } from 'zod'
const text = z.string()
const count = z.int().nonnegative()
export const AccessModeSchema = z.enum(['closed', 'outline', 'reference'])
export const RetellingSegmentSchema = z.strictObject({
  id: text,
  text,
  durationMs: z.number().nonnegative(),
})
export const KnowledgePointSchema = z.strictObject({
  id: text,
  name: text,
  status: z.enum(['mastered', 'partial', 'misunderstood', 'unverified']),
  reason: text,
})
export const ReportSchema = z.strictObject({
  id: text,
  sessionId: text,
  documentId: text,
  contentVersion: text,
  transcriptVersion: count,
  round: count,
  createdAt: text,
  summary: text,
  changes: text,
  followUpQuestions: z.array(text),
  knowledgePoints: z.array(KnowledgePointSchema),
  mastered: count,
  total: count,
})
export const SessionViewSchema = z.strictObject({
  id: text,
  documentId: text,
  title: text,
  markdown: text,
  contentVersion: text,
  mode: AccessModeSchema,
  revision: count,
  transcriptVersion: count,
  streamState: z.enum(['idle', 'recording', 'pause', 'segment', 'interrupted']),
  emptyCurrentSegment: z.boolean().optional(),
  segments: z.array(RetellingSegmentSchema),
  reports: z.array(ReportSchema),
  status: z.enum(['draft', 'finished']),
  finalReportId: text.nullable(),
  finishedAt: text.nullable(),
  memoryStatus: text.nullable(),
})
export const StreamClientMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('start'),
    expectedUserId: text.min(1),
    revision: count,
    action: z.enum(['new', 'resume']),
  }),
  z.strictObject({
    type: z.literal('stop'),
    reason: z.enum(['pause', 'segment']),
  }),
])
export const StreamEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready'), epoch: count }),
  z.strictObject({ type: z.literal('partial'), text }),
  z.strictObject({
    type: z.literal('confirmed'),
    segment: RetellingSegmentSchema,
    revision: count,
    transcriptVersion: count,
  }),
  z.strictObject({
    type: z.literal('stopped'),
    scope: z.enum(['user', 'global']).optional(),
    reason: z.literal('public_quota_exhausted').optional(),
    session: SessionViewSchema,
  }),
  z.strictObject({
    type: z.literal('error'),
    scope: z.enum(['user', 'global']).optional(),
    code: z.enum([
      'auth',
      'timeout',
      'network',
      'provider',
      'protocol',
      'identity_changed',
      'authentication_required',
      'not_found',
      'conflict',
      'public_service_unavailable',
      'public_quota_exhausted',
      'rate_limited',
      'not_configured',
      'unavailable',
    ]),
  }),
])
export type AccessMode = z.output<typeof AccessModeSchema>
export type RetellingSegment = z.output<typeof RetellingSegmentSchema>
export type KnowledgePoint = z.output<typeof KnowledgePointSchema>
export type Report = z.output<typeof ReportSchema>
export type SessionView = z.output<typeof SessionViewSchema>
export type StreamClientMessage = z.output<typeof StreamClientMessageSchema>
export type StreamEvent = z.output<typeof StreamEventSchema>

export const streamProtocols = ['flp.retelling.v1', 'flp.retelling.v2'] as const
export const MicrophoneStatusSchema = z.enum([
  'granted',
  'denied',
  'restricted',
  'not-determined',
  'unknown',
])
export const ClientSpeechSummarySchema = z.strictObject({
  permissionBefore: MicrophoneStatusSchema,
  permissionAfter: MicrophoneStatusSchema,
  captureResult: z
    .enum([
      'not_started',
      'pending',
      'started',
      'failed',
      'timeout',
      'interrupted',
    ])
    .optional(),
  captureMs: count,
  sentFrames: count,
  sentBytes: count,
  receivedPartial: count,
  receivedFinal: count,
  rendered: z.boolean(),
  firstRenderMs: count.optional(),
})
export type ClientSpeechSummary = z.output<typeof ClientSpeechSummarySchema>
export const StreamClientMessageV2Schema = z.discriminatedUnion('type', [
  StreamClientMessageSchema.options[0],
  StreamClientMessageSchema.options[1].extend({
    diagnostics: z
      .unknown()
      .transform(value => {
        if (value === undefined) return undefined
        try {
          if (new TextEncoder().encode(JSON.stringify(value)).length > 1024)
            return undefined
          return ClientSpeechSummarySchema.safeParse(value).data
        } catch {
          return undefined
        }
      })
      .optional(),
  }),
])
const [, ...restEvents] = StreamEventSchema.options
export const StreamEventV2Schema = z.discriminatedUnion('type', [
  StreamEventSchema.options[0].extend({
    operationId: z.uuidv4().optional().catch(undefined),
  }),
  ...restEvents,
])
