import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createDatabasePools } from '../../src/db/pools'

export const project = 'feynman-learn-partner-test'
export const volume = `${project}_pgdata`
export const databaseEnv = {
  DATABASE_URL: 'postgresql://feynman_app:test_app@127.0.0.1:5433/feynman_app',
  OBSERVABILITY_DATABASE_URL:
    'postgresql://feynman_observability:test_observability@127.0.0.1:5433/feynman_observability',
}

export function run(...args: string[]) {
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

export function testContainer() {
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

export async function prepareIdentityDatabase() {
  testContainer()
  run('db:migrate')
  return createDatabasePools(databaseEnv)
}
