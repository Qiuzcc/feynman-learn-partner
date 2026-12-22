import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  docker,
  root,
  settings,
  withProject,
} from '../selfhost/tests/fixture.mjs'

test('本地 amd64 镜像对临时外部 PostgreSQL 迁移，启动并代理登录请求', t =>
  withProject(t, async ({ files, compose, dir, config, env }) => {
    for (const role of ['web', 'migrate', 'agent']) {
      assert.equal(
        docker(
          'image',
          'inspect',
          '--format',
          '{{.Os}}/{{.Architecture}}',
          'feynman-' + role + ':local-verify',
        ),
        'linux/amd64',
      )
    }
    const values = settings()
    // 仅允许本次 Compose 网络内的测试服务。清除调用终端可能导出的生产变量。
    for (const key of ['RELEASE_TAG', 'RDS_APP_URL', 'RDS_OBS_URL'])
      delete env[key]
    const local = {
      ...values,
      RELEASE_TAG: 'local-verify',
      RDS_APP_URL:
        'postgresql://feynman_app:' +
        values.APP_DB_PASSWORD +
        '@db:5432/feynman_app',
      RDS_OBS_URL:
        'postgresql://feynman_observability:' +
        values.OBSERVABILITY_DB_PASSWORD +
        '@db:5432/feynman_observability',
    }
    writeFileSync(
      config,
      Object.entries(local)
        .map(([k, v]) => k + '=' + v)
        .join('\n') + '\n',
    )
    const override = join(dir, 'smoke.yaml')
    writeFileSync(
      override,
      `services:
  db:
    image: postgres:17
    environment: [POSTGRES_PASSWORD, APP_DB_PASSWORD, OBSERVABILITY_DB_PASSWORD]
    volumes:
      - ./docker/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "feynman_app", "-d", "feynman_app"]
      interval: 2s
      timeout: 3s
      retries: 20
  web:
    ports: !override ["127.0.0.1::8080"]
`,
    )
    files.push(join(root, 'compose.production.yaml'), override)
    compose('up', '-d', '--wait', 'db')
    compose('run', '--rm', '--no-deps', 'migrate')
    compose('up', '-d', '--wait', '--wait-timeout', '120', 'agent', 'web')
    // 用临时标签模拟单端镜像升级，确认另一端容器没有被替换。
    const changed = join(dir, 'changed.json')
    const services = {}
    files.push(changed)
    for (const [role, untouched] of [
      ['web', 'agent'],
      ['agent', 'web'],
    ]) {
      writeFileSync(changed, JSON.stringify({ services }))
      const old = compose('ps', '-q', role)
      const other = compose('ps', '-q', untouched)
      services[role] = { labels: { 'test.revision': 'next' } }
      writeFileSync(changed, JSON.stringify({ services }))
      compose(
        'up',
        '-d',
        '--no-build',
        '--wait',
        '--wait-timeout',
        '120',
        '--no-deps',
        role,
      )
      assert.notEqual(compose('ps', '-q', role), old)
      assert.equal(compose('ps', '-q', untouched), other)
    }
    const base = 'http://' + compose('port', 'web', '8080')
    const page = await fetch(base, { headers: { Accept: 'text/html' } })
    assert.equal(page.status, 200)
    assert.match(await page.text(), /<html/i)
    const status = await fetch(base + '/auth/registration-status')
    assert.equal(status.status, 200)
    assert.deepEqual(await status.json(), { open: true })
    const session = await fetch(base + '/auth/get-session')
    assert.equal(session.status, 200)
    assert.equal(await session.json(), null)
    for (const value of [
      values.APP_DB_PASSWORD,
      values.OBSERVABILITY_DB_PASSWORD,
      values.BACKEND_SECRET,
      values.BACKEND_ENCRYPTION_KEY,
    ])
      assert.ok(!compose('logs', 'agent', 'web').includes(value))
  }))
