import { PublicServiceIssueSchema } from '@feynman-learn-partner/contracts'
export function classifyPublicIssue(input: unknown) {
  const result = PublicServiceIssueSchema.safeParse(input)
  if (!result.success) return null
  const { service, code, scope } = result.data
  return {
    service,
    code,
    ...(scope && { scope }),
    outcome:
      code === 'public_service_busy'
        ? ('failed' as const)
        : ('rejected' as const),
  }
}
export type PublicIssue = NonNullable<ReturnType<typeof classifyPublicIssue>>
