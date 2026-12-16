import { expect, it } from 'vitest'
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

it('binds Drizzle only to the app pool and closes both lazy bounded pools', async () => {
  const { appPool, observabilityPool, db, close } = createDatabasePools(env)
  expect(db.$client).toBe(appPool)
  expect(appPool).not.toBe(observabilityPool)
  expect(appPool.options.connectionString).toBe(env.DATABASE_URL)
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
