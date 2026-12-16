export function migrationUrl(value: string | undefined) {
  if (!value?.trim()) throw new Error('Missing DATABASE_URL')
  const url = URL.parse(value.trim())
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    url.pathname !== '/feynman_app' ||
    url.hash ||
    ['host', 'port', 'database', 'dbname', 'connectionString'].some(key =>
      url.searchParams.has(key),
    )
  ) {
    throw new Error('DATABASE_URL must target feynman_app')
  }
  return url.href
}
