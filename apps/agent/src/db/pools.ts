import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

type DatabaseEnv = {
  DATABASE_URL?: string | undefined
  OBSERVABILITY_DATABASE_URL?: string | undefined
}

function databaseUrl(env: DatabaseEnv, key: keyof DatabaseEnv) {
  const value = env[key]?.trim()
  if (!value) throw new Error(`Missing ${key}`)

  try {
    const url = new URL(value)
    const name = decodeURIComponent(url.pathname.slice(1))
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !name.trim() ||
      name.includes('/') ||
      url.hash ||
      ['host', 'port', 'database', 'dbname'].some(param =>
        url.searchParams.has(param),
      )
    )
      throw new Error()
    url.port ||= '5432'
    const hostname = url.hostname.toLowerCase()
    const host = ['127.0.0.1', '[::1]'].includes(hostname)
      ? 'localhost'
      : hostname
    return {
      value: url.href,
      target: `${host}:${url.port}/${name}`,
    }
  } catch {
    throw new Error(`Invalid ${key}`)
  }
}

export function createDatabasePools(env: DatabaseEnv) {
  const app = databaseUrl(env, 'DATABASE_URL')
  const observability = databaseUrl(env, 'OBSERVABILITY_DATABASE_URL')
  if (app.target === observability.target) {
    throw new Error(
      'DATABASE_URL and OBSERVABILITY_DATABASE_URL must use different databases',
    )
  }

  const appPool = new Pool({
    connectionString: app.value,
    max: 10,
    connectionTimeoutMillis: 2000,
  })
  const observabilityPool = new Pool({
    connectionString: observability.value,
    max: 5,
  })
  return {
    appPool,
    observabilityPool,
    db: drizzle(appPool),
    async close() {
      await Promise.all([appPool.end(), observabilityPool.end()])
    },
  }
}

export type BackendPools = ReturnType<typeof createDatabasePools>
