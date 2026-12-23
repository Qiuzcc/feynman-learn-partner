import type { Service } from '../../config/public-services'
export type PublicCode =
  | 'public_quota_exhausted'
  | 'public_service_unavailable'
  | 'rate_limited'
  | 'public_service_busy'
export class PublicServiceError extends Error {
  readonly status: number
  constructor(
    readonly service: Service,
    readonly code: PublicCode = 'public_service_unavailable',
    readonly scope?: 'global' | 'user',
  ) {
    super(code)
    this.status =
      code === 'public_service_unavailable'
        ? 403
        : code === 'public_service_busy'
          ? 503
          : 429
  }
  payload() {
    return {
      error: this.code,
      code: this.code,
      service: this.service,
      ...(this.scope && { scope: this.scope }),
    }
  }
}
export function publicError(error: unknown): PublicServiceError | undefined {
  for (let i = 0; error instanceof Error && i < 8; i++, error = error.cause) {
    if (error instanceof PublicServiceError) return error
  }
}
export function toPublicIssue(error: unknown) {
  return publicError(error)?.payload() ?? null
}
