import { z } from 'zod'
import {
  AccessModeSchema as mode,
  KnowledgePointSchema,
  ReportSchema,
  SessionViewSchema,
} from '@feynman-learn-partner/contracts'
const text = z.string()
const count = z.int().nonnegative()
export const detail = SessionViewSchema.extend({
  reports: z.array(ReportSchema.extend({ transcript: z.array(text) })),
})
export const finishResult = z.strictObject({
  status: z.literal('finished'),
  memoryStatus: z.enum(['pending', 'synced']),
})
export const summary = ReportSchema.pick({
  documentId: true,
  transcriptVersion: true,
  round: true,
  summary: true,
  mastered: true,
  total: true,
  followUpQuestions: true,
}).extend({
  id: text,
  title: text,
  deleted: z.boolean(),
  statusCounts: z.strictObject({
    mastered: count,
    partial: count,
    misunderstood: count,
    unverified: count,
  }) satisfies z.ZodType<
    Record<z.output<typeof KnowledgePointSchema>['status'], number>
  >,
  finishedAt: text,
  finalReportId: text,
  memoryStatus: finishResult.shape.memoryStatus,
})
export const overview = z.strictObject({
  documents: z.array(
    z.strictObject({
      documentId: text,
      title: text,
      deleted: z.boolean(),
      draftId: text.nullable(),
      draftUpdatedAt: text.nullable(),
      completedCount: count,
      latest: summary.nullable(),
    }),
  ),
  completedDocumentCount: count,
  days: z.array(
    z.strictObject({ date: text, count, sessions: z.array(summary) }),
  ),
})
export type Overview = z.output<typeof overview>
export type SessionSummary = z.output<typeof summary>
export type SessionDetail = z.output<typeof detail>
export type FinishResult = z.output<typeof finishResult>
export type FinishInput = z.output<typeof finishSchema>
export type PatchRetellingInput = z.output<typeof patchSchema>
export type CreateRetellingInput = z.output<typeof createSchema>
export const createSchema = z.strictObject({ documentId: z.uuid(), mode })
export const patchSchema = z
  .strictObject({
    revision: z.int().nonnegative(),
    mode: mode.optional(),
    edits: z
      .array(
        z.strictObject({
          segmentId: z.uuid(),
          text: z.string().refine(value => !/[\0\p{Cs}]/u.test(value)),
        }),
      )
      .min(1)
      .optional(),
  })
  .refine(body => body.mode !== undefined || body.edits !== undefined)

export const submitSchema = z.strictObject({
  transcriptVersion: z.int().nonnegative(),
})
export const finishSchema = submitSchema.extend({ reportId: z.uuid() })
export const overviewSchema = z.strictObject({
  date: z.iso.date(),
  timeZone: z.string().min(1).max(100),
})
export const historySchema = z.strictObject({ documentId: z.uuid() })
