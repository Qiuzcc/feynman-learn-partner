import { pathToFileURL } from 'node:url'
import { createDatabasePools } from '../db/pools'
import { testWebSearchConnection } from '../server/model-connection-tester'
import { startBackend } from './server'

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

function externalFetch(baseUrl: string): typeof fetch {
  const target = new URL(baseUrl)
  if (!['http:', 'https:'].includes(target.protocol)) throw new Error('Invalid BACKEND_DEEPSEEK_BASE_URL')
  const prefix = 'https://api.deepseek.com'
  return (input, init) => {
    if (typeof input === 'string' && input.startsWith(prefix)) return fetch(`${target.origin}${target.pathname.replace(/\/$/, '')}${input.slice(prefix.length)}`, init)
    if (input instanceof URL && input.origin === prefix) {
      const rewritten = new URL(input)
      rewritten.protocol = target.protocol
      rewritten.host = target.host
      rewritten.pathname = `${target.pathname.replace(/\/$/, '')}${input.pathname}`
      return fetch(rewritten, init)
    }
    if (input instanceof Request && input.url.startsWith(prefix)) {
      const rewritten = new URL(input.url)
      rewritten.protocol = target.protocol
      rewritten.host = target.host
      rewritten.pathname = `${target.pathname.replace(/\/$/, '')}${rewritten.pathname}`
      return fetch(new Request(rewritten, input), init)
    }
    return fetch(input, init)
  }
}

export async function main(env: NodeJS.ProcessEnv): Promise<void> {
  const baseURL = required(env, 'BACKEND_BASE_URL')
  const origins = required(env, 'BACKEND_ORIGINS').split(',').map(origin => origin.trim()).filter(Boolean)
  if (!origins.length) throw new Error('Missing BACKEND_ORIGINS')
  const registration = required(env, 'BACKEND_REGISTRATION_OPEN')
  if (!['true', 'false'].includes(registration)) throw new Error('Invalid BACKEND_REGISTRATION_OPEN')
  const pools = createDatabasePools(env)
  let backend: Awaited<ReturnType<typeof startBackend>> | undefined
  try {
    const runtimeFetch = env.BACKEND_DEEPSEEK_BASE_URL?.trim() ? externalFetch(env.BACKEND_DEEPSEEK_BASE_URL.trim()) : undefined
    backend = await startBackend({
      pools,
      baseURL,
      origins,
      secret: required(env, 'BACKEND_SECRET'),
      encryptionKey: required(env, 'BACKEND_ENCRYPTION_KEY'),
      registrationOpen: registration === 'true',
      ...(runtimeFetch ? { runtimeFetch, webSearchTester: key => testWebSearchConnection(key, runtimeFetch) } : {}),
    })
  } catch (error) {
    await pools.close()
    throw error
  }

  await new Promise<void>(resolve => {
    let closing = false
    const shutdown = async () => {
      if (closing) return
      closing = true
      try { await backend!.close() } catch { process.exitCode = 1 } finally {
        await pools.close()
        process.off('SIGINT', onSignal)
        process.off('SIGTERM', onSignal)
        resolve()
      }
    }
    const onSignal = () => { void shutdown() }
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
  })
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invoked) {
  main(process.env).catch(() => {
    console.error('Backend startup failed')
    process.exitCode = 1
  })
}
