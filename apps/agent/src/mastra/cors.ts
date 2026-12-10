const DEFAULT_CORS_ORIGINS = ['http://localhost:3000']

export function resolveCorsOrigins(raw: string | undefined): string[] {
  const origins = (raw ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
  return origins.length > 0 ? origins : DEFAULT_CORS_ORIGINS
}
