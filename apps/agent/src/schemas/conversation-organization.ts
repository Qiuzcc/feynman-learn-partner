import { z } from '@hono/zod-openapi'
import { conversation } from './conversations'
export const folderSummary = z.strictObject({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  count: z.number().int(),
  totalCount: z.number().int(),
})
export const sidebarRow = z.strictObject({
  conversation,
  folderId: z.string().nullable(),
  pinnedAt: z.string().nullable(),
})
export const sidebarPage = z.strictObject({
  items: z.array(sidebarRow),
  nextCursor: z.string().nullable(),
})
export const sidebarSnapshot = z.strictObject({
  pinned: z.array(sidebarRow),
  folders: z.array(folderSummary),
  ungrouped: sidebarPage,
  latestThreadId: z.string().nullable(),
})
export const organizationChange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('pin'), pinned: z.boolean() }),
  z.strictObject({
    action: z.literal('move'),
    folderId: z.string().min(1).nullable(),
  }),
])
export type SidebarRow = z.output<typeof sidebarRow>
export type SidebarSnapshot = z.output<typeof sidebarSnapshot>
export type SidebarPage = z.output<typeof sidebarPage>
export type FolderSummary = z.output<typeof folderSummary>
export type OrganizationChange = z.output<typeof organizationChange>
export const folderInput = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .refine(value => [...value].length <= 40 && !value.includes('\0')),
})
export const pageQuery = z.strictObject({
  folderId: z.string().min(1).optional(),
  limit: z.coerce.number<string>().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(4096).optional(),
})
