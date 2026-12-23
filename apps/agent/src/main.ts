import { pathToFileURL } from 'node:url'
import { createDatabasePools } from './db/pools'
import { testWebSearchConnection } from './services/settings/model-connection-tester'
import { startBackend, type BackendOptions } from './api/server'

import { ConfigError, readBackendConfig } from './config/env'

function externalFetch(baseUrl: string): typeof fetch {
  const target = URL.parse(baseUrl)
  if (!target || !['http:', 'https:'].includes(target.protocol))
    throw new ConfigError('BACKEND_DEEPSEEK_BASE_URL')
  const prefix = 'https://api.deepseek.com'
  return (input, init) => {
    if (typeof input === 'string' && URL.parse(input)?.origin === prefix)
      return fetch(
        `${target.origin}${target.pathname.replace(/\/$/, '')}${input.slice(prefix.length)}`,
        init,
      )
    if (input instanceof URL && input.origin === prefix) {
      const rewritten = new URL(input)
      rewritten.protocol = target.protocol
      rewritten.host = target.host
      rewritten.pathname = `${target.pathname.replace(/\/$/, '')}${input.pathname}`
      return fetch(rewritten, init)
    }
    if (input instanceof Request && new URL(input.url).origin === prefix) {
      const rewritten = new URL(input.url)
      rewritten.protocol = target.protocol
      rewritten.host = target.host
      rewritten.pathname = `${target.pathname.replace(/\/$/, '')}${rewritten.pathname}`
      return fetch(new Request(rewritten, input), init)
    }
    return fetch(input, init)
  }
}

type StartupOptions = Pick<
  BackendOptions,
  'mountApiDocs' | 'cookiePrefix' | 'telemetry'
>

export async function main(
  env: NodeJS.ProcessEnv,
  options: StartupOptions = {},
): Promise<void> {
  const config = readBackendConfig(env)
  for (const message of config.publicServices.diagnostics) console.warn(message)
  const pools = createDatabasePools(env)
  pools.appPool.on('error', () =>
    console.error('Business database connection lost'),
  )
  let backend: Awaited<ReturnType<typeof startBackend>> | undefined
  try {
    const runtimeFetch = env.BACKEND_DEEPSEEK_BASE_URL?.trim()
      ? externalFetch(env.BACKEND_DEEPSEEK_BASE_URL.trim())
      : undefined
    backend = await startBackend({
      pools,
      ...config,
      ...options,
      ...(runtimeFetch
        ? {
            runtimeFetch,
            webSearchTester: key => testWebSearchConnection(key, runtimeFetch),
          }
        : {}),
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
      try {
        await backend!.close()
      } catch {
        process.exitCode = 1
      } finally {
        await pools.close()
        process.off('SIGINT', onSignal)
        process.off('SIGTERM', onSignal)
        resolve()
      }
    }
    const onSignal = () => {
      void shutdown()
    }
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
  })
}

const invoked =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
export function runBackendCli(options: StartupOptions = {}) {
  return main(process.env, options).catch((error: unknown) => {
    let reason = 'database or runtime initialization'
    if (error instanceof ConfigError)
      reason = 'invalid configuration: ' + error.message
    else if (
      error instanceof Error &&
      /^(Missing|Invalid) (OBSERVABILITY_)?DATABASE_URL$/.test(error.message)
    )
      reason = error.message
    else if (
      error instanceof Error &&
      error.message ===
        'DATABASE_URL and OBSERVABILITY_DATABASE_URL must use different databases'
    )
      reason = error.message
    else if (
      error instanceof Error &&
      'code' in error &&
      ['EADDRINUSE', 'EACCES', 'EADDRNOTAVAIL'].includes(String(error.code))
    )
      reason = process.env.BACKEND_LISTEN_HOST
        ? 'listener: BACKEND_LISTEN_HOST/BACKEND_LISTEN_PORT'
        : 'listener: BACKEND_BASE_URL'
    console.error('Backend startup failed:', reason)
    process.exitCode = 1
  })
}

if (invoked) runBackendCli()
