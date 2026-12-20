import { z } from 'zod'

export const chatProfilePatchSchema = z.strictObject({
  name: z.string().optional(),
  preferences: z.array(z.string()).optional(),
  learningTopics: z.array(z.string()).optional(),
})

const progressSchema = z.strictObject({
  title: z.string(),
  summary: z.string(),
  reportId: z.string(),
  completedAt: z.string(),
})

const userProfileSchema = chatProfilePatchSchema.extend({
  learningProgress: z.record(z.string(), progressSchema).optional(),
})

export type UserProfile = z.infer<typeof userProfileSchema>

export function parseProfile(raw?: string | null): UserProfile {
  if (!raw?.trim()) return {}
  try {
    return userProfileSchema.parse(JSON.parse(raw))
  } catch {
    // 丢弃解析错误中的原始输入，避免错误上报泄露资料。
    throw new Error('Invalid working memory profile')
  }
}
