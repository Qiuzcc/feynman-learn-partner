import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { root, settings } from './fixture.mjs'

function config(env, files = ['compose.yaml'], name) {
  return JSON.parse(
    execFileSync(
      'docker',
      [
        'compose',
        '--env-file',
        '/dev/null',
        ...files.flatMap(f => ['-f', f]),
        ...(name ? ['-p', name] : []),
        'config',
        '--format',
        'json',
      ],
      {
        cwd: root,
        env: { HOME: process.env.HOME, PATH: process.env.PATH, ...env },
        encoding: 'utf8',
      },
    ),
  )
}
test('仅发布 web、隔离配置和卷', () => {
  const values = settings({
    DATABASE_URL: 'dev',
    ARMS_LICENSE_KEY: 'test-key',
    RUM_WEB_ENDPOINT: 'fixture-web',
    BACKEND_PUBLIC_MODEL_API_KEY: 'synthetic-only',
    BACKEND_PUBLIC_MODEL_WORKSPACE_ID: 'demo-workspace',
    BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS: '0',
    VITE_BACKEND_BASE_URL: 'dev',
    BACKEND_BASE_URL: 'dev',
  })
  assert.throws(() => config({ ...values, BACKEND_SECRET: '' }))
  const https = ['compose.yaml', 'compose.https.yaml']
  assert.throws(() => config(values, https))
  for (const secure of [false, true]) {
    const cfg = secure
      ? config({ ...values, SELFHOST_DOMAIN: 'learn.example' }, https)
      : config(values)
    assert.equal(cfg.name, 'feynman-learn-partner-selfhost')
    const { postgres, migrate, agent, web } = cfg.services
    const origin = secure ? 'https://learn.example' : 'http://127.0.0.1:8080'
    assert.deepEqual(
      Object.keys(cfg.services).filter(s => cfg.services[s].ports?.length),
      ['web'],
    )
    assert.deepEqual(
      web.ports.map(p => p.target).sort(),
      secure ? [443, 80] : [8080],
    )
    if (!secure) assert.equal(web.ports[0].host_ip, '127.0.0.1')
    assert.equal(web.environment.SITE_ADDRESS, origin)
    assert.equal(agent.environment.BACKEND_BASE_URL, origin)
    assert.equal(
      agent.environment.BACKEND_ORIGINS,
      origin + ',app://mastra-shell',
    )
    assert.equal(
      agent.environment.BACKEND_PUBLIC_MODEL_WORKSPACE_ID,
      'demo-workspace',
    )
    assert.equal(agent.environment.BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS, '0')
    assert.equal(
      agent.environment.BACKEND_PUBLIC_MODEL_API_KEY,
      'synthetic-only',
    )
    assert.equal(agent.environment.BACKEND_PUBLIC_SPEECH_API_KEY, '')
    assert.equal(
      Object.keys(agent.environment).filter(k =>
        k.startsWith('BACKEND_PUBLIC_'),
      ).length,
      16,
    )
    assert.ok(
      !JSON.stringify([web, migrate, agent.build]).includes('synthetic-only'),
    )
    assert.equal(agent.environment.BACKEND_REGISTRATION_OPEN, 'true')
    assert.equal(agent.environment.BACKEND_OBSERVABILITY_ENABLED, 'false')
    assert.equal(agent.environment.DEPLOYMENT_MODE, 'selfhost')
    assert.equal(web.environment.DEPLOYMENT_MODE, 'selfhost')
    assert.equal(agent.environment.ARMS_LICENSE_KEY, 'test-key')
    assert.equal(web.environment.RUM_WEB_ENDPOINT, 'fixture-web')
    assert.ok(!JSON.stringify([web, migrate]).includes('test-key'))
    assert.ok(!JSON.stringify([agent, migrate]).includes('fixture-web'))
    assert.equal(migrate.build.target, 'migrate')
    assert.equal(agent.build.target, 'runtime')
    assert.equal(
      agent.depends_on.migrate.condition,
      'service_completed_successfully',
    )
    assert.equal(web.depends_on.agent.condition, 'service_healthy')
    assert.deepEqual(Object.keys(migrate.environment), ['DATABASE_URL'])
    assert.deepEqual(Object.keys(web.environment).sort(), [
      'DECLARED_DEPLOYMENT_MODE',
      'DEPLOYMENT_MODE',
      'RUM_SESSION_PERCENT',
      'RUM_TRACE_PERCENT',
      'RUM_WEB_ENABLED',
      'RUM_WEB_ENDPOINT',
      'SITE_ADDRESS',
      'TELEMETRY_ENABLED',
    ])
    assert.ok(!JSON.stringify(agent).includes(values.POSTGRES_PASSWORD))
    assert.ok(!Object.keys(web.networks).some(n => n in postgres.networks))
    for (const [name, port] of [
      ['feynman-learn-partner', 5432],
      ['feynman-learn-partner-test', 5433],
    ]) {
      const db = config(
        {
          POSTGRES_PORT: String(port),
          POSTGRES_PASSWORD: 'test',
          APP_DB_PASSWORD: 'app',
          OBSERVABILITY_DB_PASSWORD: 'obs',
        },
        ['compose.db.yaml'],
        name,
      )
      assert.equal(db.volumes.pgdata.name, name + '_pgdata')
      assert.notEqual(db.volumes.pgdata.name, cfg.volumes.pgdata.name)
      assert.equal(db.services.postgres.ports[0].published, String(port))
    }
  }
})

test('自托管必须有模式标记和三个正式密码，拒绝旧别名', () => {
  const values = settings()
  assert.throws(() => config({ ...values, SELFHOST_MODE: '' }))
  for (const [key, alias] of [
    ['POSTGRES_PASSWORD', 'SELFHOST_POSTGRES_PASSWORD'],
    ['APP_DB_PASSWORD', 'SELFHOST_APP_PASSWORD'],
    ['OBSERVABILITY_DB_PASSWORD', 'SELFHOST_OBS_PASSWORD'],
  ]) {
    assert.throws(() => config({ ...values, [key]: '', [alias]: values[key] }))
  }
})
