import { createCredentials } from './credentials'

export class ConfigError extends Error {}

export function readBackendConfig(env: NodeJS.ProcessEnv) {
  function required(key: string) {
    const value = env[key]?.trim()
    if (!value) throw new ConfigError(key)
    return value
  }

  const base = URL.parse(required('BACKEND_BASE_URL'))
  // The listener takes URL.port. URL normalizes default ports to an empty string.
  if (
    !base ||
    !['http:', 'https:'].includes(base.protocol) ||
    !Number(base.port) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  ) {
    throw new ConfigError('BACKEND_BASE_URL')
  }
  const origins = required('BACKEND_ORIGINS')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
  if (
    !origins.length ||
    origins.some(value => {
      const url = URL.parse(value)
      return (
        value !== 'app://mastra-shell' &&
        (!url ||
          !['http:', 'https:'].includes(url.protocol) ||
          url.origin !== value)
      )
    })
  )
    throw new ConfigError('BACKEND_ORIGINS')

  const registration = required('BACKEND_REGISTRATION_OPEN')
  if (!['true', 'false'].includes(registration))
    throw new ConfigError('BACKEND_REGISTRATION_OPEN')
  const encryptionKey = required('BACKEND_ENCRYPTION_KEY')
  try {
    createCredentials(encryptionKey)
  } catch {
    throw new ConfigError('BACKEND_ENCRYPTION_KEY')
  }
  return {
    baseURL: base.origin,
    origins,
    secret: required('BACKEND_SECRET'),
    encryptionKey,
    registrationOpen: registration === 'true',
  }
}
