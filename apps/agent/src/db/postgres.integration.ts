import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { createDatabasePools } from './pools'

const project = 'feynman-learn-partner-test'
const volume = `${project}_pgdata`
const databaseEnv = {
  DATABASE_URL: 'postgresql://feynman_app:test_app@127.0.0.1:5433/feynman_app',
  OBSERVABILITY_DATABASE_URL:
    'postgresql://feynman_observability:test_observability@127.0.0.1:5433/feynman_observability',
}

function run(...args: string[]) {
  return execFileSync('pnpm', ['-s', ...args], {
    encoding: 'utf8',
    cwd: new URL('../../', import.meta.url),
    env: {
      ...process.env,
      ...databaseEnv,
      POSTGRES_PORT: undefined,
      POSTGRES_PASSWORD: 'placeholder',
      APP_DB_PASSWORD: 'placeholder',
      OBSERVABILITY_DB_PASSWORD: 'placeholder',
    },
  }).trim()
}

function testContainer() {
  const id = run('-w', 'db:test:compose', 'ps', '-q', 'postgres')
  assert.match(id, /^[a-f0-9]{64}$/)
  const [container] = JSON.parse(
    execFileSync('docker', ['inspect', id], { encoding: 'utf8' }),
  )
  assert.equal(container.Config.Labels['com.docker.compose.project'], project)
  assert.deepEqual(container.NetworkSettings.Ports['5432/tcp'], [
    { HostIp: '127.0.0.1', HostPort: '5433' },
  ])
  const data = container.Mounts.find(
    (mount: { Destination: string }) =>
      mount.Destination === '/var/lib/postgresql/data',
  )
  assert.equal(data.Name, volume)
  return id
}

async function checkAccess(pool: Pool, url: string, otherDb: string) {
  const { rows } = await pool.query(
    'SELECT current_database() AS db, current_user AS role',
  )
  const target = new URL(url)
  assert.deepEqual(rows, [
    { db: target.pathname.slice(1), role: target.username },
  ])
  target.pathname = otherDb
  const denied = new Pool({ connectionString: target.href })
  try {
    await assert.rejects(denied.query('SELECT 1'), { code: '42501' })
  } finally {
    await denied.end()
  }
}

test('测试项目双库权限隔离，重复迁移和容器重建保留数据', async () => {
  const config = JSON.parse(
    run('-w', 'db:test:compose', 'config', '--format', 'json'),
  )
  assert.equal(config.name, project)
  assert.equal(config.volumes.pgdata.name, volume)
  const dev = JSON.parse(
    run(
      '-w',
      'db:compose',
      '--env-file',
      '/dev/null',
      'config',
      '--format',
      'json',
    ),
  )
  assert.notEqual(dev.name, config.name)
  assert.notEqual(dev.volumes.pgdata.name, config.volumes.pgdata.name)
  const publishedPort = (ports: { target: number; published: string }[]) => {
    const postgres = ports.filter(port => port.target === 5432)
    assert.equal(postgres.length, 1)
    const port = Number(postgres[0]?.published)
    assert.ok(Number.isInteger(port) && port > 0)
    return port
  }
  assert.notEqual(
    publishedPort(dev.services.postgres.ports),
    publishedPort(config.services.postgres.ports),
  )
  run('-w', 'db:test:up')
  const before = testContainer()
  let pools = createDatabasePools(databaseEnv)
  const table = `app.probe_${randomUUID().replaceAll('-', '')}`
  const marker = randomUUID()
  const checkData = async () => {
    const { rows } = await pools.appPool.query(`SELECT marker FROM ${table}`)
    assert.deepEqual(rows, [{ marker }])
  }
  let created = false
  try {
    await checkAccess(
      pools.appPool,
      databaseEnv.DATABASE_URL,
      'feynman_observability',
    )
    await checkAccess(
      pools.observabilityPool,
      databaseEnv.OBSERVABILITY_DATABASE_URL,
      'feynman_app',
    )
    run('db:migrate')
    const { rows } = await pools.appPool.query(
      "SELECT nspname FROM pg_namespace WHERE nspname IN ('app', 'auth') ORDER BY nspname",
    )
    assert.deepEqual(rows, [{ nspname: 'app' }, { nspname: 'auth' }])
    await pools.appPool.query(`CREATE TABLE ${table} (marker uuid NOT NULL)`)
    created = true
    await pools.appPool.query(`INSERT INTO ${table} VALUES ($1)`, [marker])
    run('db:migrate')
    await checkData()
    await pools.close()
    pools = createDatabasePools(databaseEnv)
    run(
      '-w',
      'db:test:compose',
      'up',
      '-d',
      '--wait',
      '--force-recreate',
      'postgres',
    )
    assert.notEqual(testContainer(), before)
    await checkData()
  } finally {
    try {
      if (created) {
        testContainer()
        await pools.appPool.query(`DROP TABLE ${table}`)
      }
    } finally {
      await pools.close()
    }
  }
})
