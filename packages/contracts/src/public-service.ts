import { z } from 'zod'
export const PublicServiceSchema = z.enum(['model', 'search', 'speech'])
export const PublicServiceIssueSchema = z.strictObject({
  error: z.string(),
  code: z.enum([
    'public_service_unavailable',
    'public_quota_exhausted',
    'rate_limited',
    'public_service_busy',
  ]),
  service: PublicServiceSchema,
  scope: z.enum(['global', 'user']).optional(),
})
export type PublicServiceIssue = z.infer<typeof PublicServiceIssueSchema>
export type PublicService = z.infer<typeof PublicServiceSchema>
