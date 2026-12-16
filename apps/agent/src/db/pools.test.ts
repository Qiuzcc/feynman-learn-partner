import { Client } from 'pg'
import { expect, it, vi } from 'vitest'
import { createDatabasePools } from './pools'

const env = {
  DATABASE_URL: 'postgres://app@db/app',
  OBSERVABILITY_DATABASE_URL: 'postgresql://observer@db:5432/traces',
}

it.each([
  { DATABASE_URL: undefined },
  { OBSERVABILITY_DATABASE_URL: ' ' },
  { DATABASE_URL: 'not a URL' },
  { OBSERVABILITY_DATABASE_URL: 'https://db/traces' },
  { DATABASE_URL: 'postgres:///app' },
  { DATABASE_URL: 'postgres://db/' },
  { DATABASE_URL: 'postgres://db/app/extra' },
  { DATABASE_URL: 'postgres://db/%zz' },
])('rejects invalid configuration %j', override => {
  expect(() => createDatabasePools({ ...env, ...override })).toThrow(
    /DATABASE_URL/,
  )
})

it.each([
  'postgresql://observer@DB:5432/%61pp?sslmode=require',
  'postgres://db/traces?database=app',
])(
  'rejects the same database regardless of credentials or options: %s',
  url => {
    expect(() =>
      createDatabasePools({ ...env, OBSERVABILITY_DATABASE_URL: url }),
    ).toThrow(/DATABASE_URL/)
  },
)

it.each(['127.0.0.1', '[::1]'])(
  'rejects localhost aliases for the same database: %s',
  host => {
    expect(() =>
      createDatabasePools({
        DATABASE_URL: 'postgres://app@LOCALHOST/app',
        OBSERVABILITY_DATABASE_URL: `postgres://observer@${host}:5432/app`,
      }),
    ).toThrow(/different databases/)
  },
)

it('preserves loopback hosts when connecting to different ports', ({
  onTestFinished,
}) => {
  const { appPool, observabilityPool, close } = createDatabasePools({
    DATABASE_URL: 'postgres://app@127.0.0.1/app',
    OBSERVABILITY_DATABASE_URL: 'postgres://observer@[::1]:5433/app',
  })
  onTestFinished(close)
  expect(new Client(appPool.options).host).toBe('127.0.0.1')
  expect(new Client(observabilityPool.options).host).toBe('::1')
})

it('ignores PGPORT for omitted and explicit ports', ({ onTestFinished }) => {
  vi.stubEnv('PGPORT', '5433')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const { appPool, observabilityPool, close } = createDatabasePools({
    ...env,
    OBSERVABILITY_DATABASE_URL: 'postgres://observer@db:5434/app',
  })
  onTestFinished(close)
  expect(new Client(appPool.options)).toMatchObject({ port: 5432 })
  expect(new Client(observabilityPool.options)).toMatchObject({ port: 5434 })
})

it('binds Drizzle only to the app pool and closes both lazy bounded pools', async () => {
  const { appPool, observabilityPool, db, close } = createDatabasePools(env)
  expect(db.$client).toBe(appPool)
  expect(appPool).not.toBe(observabilityPool)
  expect(new Client(appPool.options)).toMatchObject({
    user: 'app',
    database: 'app',
  })
  expect(observabilityPool.options.connectionString).toBe(
    env.OBSERVABILITY_DATABASE_URL,
  )
  for (const pool of [appPool, observabilityPool]) {
    expect(pool.totalCount).toBe(0)
    expect(pool.options.max).toBeGreaterThan(0)
    expect(pool.options.max).toBeLessThan(Infinity)
  }
  await close()
  expect(appPool.ended).toBe(true)
  expect(observabilityPool.ended).toBe(true)
})
