import { readPublicServices } from './public-services'
import { createCredentials } from '../services/settings/credentials'

export class ConfigError extends Error {}

export function readBackendConfig(env: NodeJS.ProcessEnv) {
  function required(key: string) {
    const value = env[key]?.trim()
    if (!value) throw new ConfigError(key)
    return value
  }

  const explicit =
    env.BACKEND_LISTEN_HOST !== undefined ||
    env.BACKEND_LISTEN_PORT !== undefined
  const raw = required('BACKEND_BASE_URL')
  const base = URL.parse(raw)
  if (
    !base ||
    !['http:', 'https:'].includes(base.protocol) ||
    !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(raw) ||
    base.port === '0' ||
    (!explicit && !Number(base.port)) ||
    (explicit &&
      base.protocol === 'http:' &&
      !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  ) {
    throw new ConfigError('BACKEND_BASE_URL')
  }
  const host = explicit ? required('BACKEND_LISTEN_HOST') : '127.0.0.1'
  if (host !== '127.0.0.1' && host !== '0.0.0.0')
    throw new ConfigError('BACKEND_LISTEN_HOST')
  const port = explicit ? required('BACKEND_LISTEN_PORT') : base.port
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535)
    throw new ConfigError('BACKEND_LISTEN_PORT')
  const listen: { host: '127.0.0.1' | '0.0.0.0'; port: number } = {
    host,
    port: Number(port),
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

  const observability = env.BACKEND_OBSERVABILITY_ENABLED ?? 'true'
  if (!['true', 'false'].includes(observability))
    throw new ConfigError('BACKEND_OBSERVABILITY_ENABLED')
  const secret = required('BACKEND_SECRET')
  if (explicit && !/^[a-f0-9]{64}$/i.test(secret))
    throw new ConfigError('BACKEND_SECRET')
  const registration = env.BACKEND_REGISTRATION_OPEN ?? 'true'
  if (!['true', 'false'].includes(registration))
    throw new ConfigError('BACKEND_REGISTRATION_OPEN')
  const encryptionKey = required('BACKEND_ENCRYPTION_KEY')
  try {
    createCredentials(encryptionKey)
  } catch {
    throw new ConfigError('BACKEND_ENCRYPTION_KEY')
  }
  return {
    publicServices: readPublicServices(env),
    listen,
    baseURL: base.origin,
    origins,
    secret,
    encryptionKey,
    observabilityEnabled: observability === 'true',
    registrationOpen: registration === 'true',
  }
}
