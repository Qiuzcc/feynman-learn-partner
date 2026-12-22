import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { root, settings } from '../selfhost/tests/fixture.mjs'

const env = { HOME: process.env.HOME, PATH: process.env.PATH }
const config = {
  ...settings(),
  RELEASE_TAG: 'local-verify',
  RDS_APP_URL: 'postgresql://app:example@db/feynman_app',
  RDS_OBS_URL: 'postgresql://obs:example@db/feynman_observability',
  SELFHOST_DOMAIN: 'learn.example.org',
}
test('生产配置强制使用独立凭据，仅 Web 发布端口，HTTPS 与后端同源', () => {
  const render = (https, extra = {}) =>
    JSON.parse(
      execFileSync(
        'docker',
        [
          'compose',
          '--profile',
          'migration',
          '--env-file',
          '/dev/null',
          '-f',
          'compose.production.yaml',
          ...(https ? ['-f', 'compose.https.yaml'] : []),
          'config',
          '--format',
          'json',
        ],
        {
          cwd: root,
          env: { ...env, ...config, ...extra },
          encoding: 'utf8',
          stdio: 'pipe',
        },
      ),
    )
  for (const secure of [false, true]) {
    const { services } = render(secure, { DATABASE_URL: 'dev' })
    const { agent, web, migrate } = services
    assert.deepEqual(Object.keys(services).sort(), ['agent', 'migrate', 'web'])
    assert.equal(agent.environment.DATABASE_URL, config.RDS_APP_URL)
    assert.equal(
      agent.environment.OBSERVABILITY_DATABASE_URL,
      config.RDS_OBS_URL,
    )
    assert.equal(agent.environment.BACKEND_REGISTRATION_OPEN, 'true')
    const paused = render(secure, { BACKEND_REGISTRATION_OPEN: 'false' })
    assert.equal(
      paused.services.agent.environment.BACKEND_REGISTRATION_OPEN,
      'false',
    )
    assert.equal(agent.environment.BACKEND_OBSERVABILITY_ENABLED, 'false')
    assert.deepEqual(migrate.environment, { DATABASE_URL: config.RDS_APP_URL })
    assert.equal(agent.ports, undefined)
    assert.equal(migrate.ports, undefined)
    assert.equal(
      web.environment.SITE_ADDRESS,
      secure ? 'https://learn.example.org' : 'http://127.0.0.1:8080',
    )
    assert.equal(
      agent.environment.BACKEND_BASE_URL,
      web.environment.SITE_ADDRESS,
    )
    assert.deepEqual(
      web.ports.map(p => p.target).sort(),
      secure ? [443, 80] : [8080],
    )
    if (!secure) assert.equal(web.ports[0].host_ip, '127.0.0.1')
  }
  for (const key of [
    'RDS_APP_URL',
    'RDS_OBS_URL',
    'BACKEND_SECRET',
    'BACKEND_ENCRYPTION_KEY',
    'RELEASE_TAG',
  ])
    assert.throws(() => render(false, { [key]: '' }))
})

test('默认只构建三份 amd64 镜像，拒绝无效回退版本', t => {
  const dir = mockTools(t)
  const call = (...args) =>
    spawnSync('bash', ['docker/production/deploy.sh', ...args], {
      cwd: root,
      env: { ...env, PATH: dir + ':' + env.PATH },
    })
  assert.equal(call().status, 0)
  assert.notEqual(call('rollback', '../bad').status, 0)
  const lines = readFileSync(join(dir, 'events'), 'utf8').trim().split('\n')
  assert.equal(lines.filter(line => line.includes('linux/amd64')).length, 3)
  assert.ok(lines.every(line => line.startsWith('docker ')))
  writeFileSync(join(dir, 'events'), '')
  assert.equal(call('publish').status, 0)
  const sent = readFileSync(join(dir, 'events'), 'utf8')
  const tag = sent.match(/feynman-agent:([\w.-]+)/)[1]
  assert.ok(
    sent.includes(
      'docker save feynman-agent:' +
        tag +
        ' feynman-migrate:' +
        tag +
        ' feynman-web:' +
        tag,
    ),
  )
  assert.match(
    sent,
    /scp compose.production.yaml compose.https.yaml docker\/production\/release.sh /,
  )
  assert.ok(sent.includes('/releases/' + tag + '/release.sh publish'))
  assert.doesNotMatch(sent, /scp .*\.env/)
})

function mockTools(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ecs-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const tool of ['docker', 'ssh', 'scp'])
    writeFileSync(
      join(dir, tool),
      `#!/bin/bash
echo "${tool} $* $RELEASE_TAG $RDS_APP_URL" >> "${dir}/events"
if [[ "$*" == *"docker load"* ]]; then cat >/dev/null; fi
if [[ "$*" == *"run "* && -e "${dir}/fail" ]]; then exit 42; fi
`,
      { mode: 0o700 },
    )
  writeFileSync(join(dir, 'flock'), '#!/bin/bash\nexit 0\n', { mode: 0o700 })
  return dir
}

test('发布不继承本地配置，迁移失败停止，回退只切换镜像', t => {
  const dir = mockTools(t)
  const release = join(dir, 'releases', 'test-v1')
  mkdirSync(release, { recursive: true })
  for (const file of [
    'compose.production.yaml',
    'compose.https.yaml',
    'docker/production/release.sh',
  ])
    copyFileSync(join(root, file), join(release, file.split('/').pop()))
  const run = action =>
    spawnSync('bash', ['release.sh', action], {
      cwd: release,
      env: {
        ...env,
        PATH: dir + ':' + env.PATH,
        RDS_APP_URL: 'dev-secret',
        RELEASE_TAG: 'wrong',
      },
    })
  assert.notEqual(run('publish').status, 0)
  writeFileSync(join(dir, '.env.production'), 'PRODUCTION_HTTPS=true\n', {
    mode: 0o600,
  })
  writeFileSync(join(dir, 'fail'), '')
  assert.equal(run('publish').status, 42)
  const events = () => readFileSync(join(dir, 'events'), 'utf8')
  assert.doesNotMatch(events(), / up |dev-secret|wrong/)
  assert.match(events(), /compose.https.yaml.*run .*migrate.*test-v1/)
  writeFileSync(join(dir, 'events'), '')
  assert.equal(run('rollback').status, 0)
  assert.doesNotMatch(events(), / run |dev-secret|wrong/)
  assert.match(events(), / up .*--wait.*test-v1/)
  writeFileSync(join(dir, 'events'), '')
  assert.equal(run('apply').status, 0)
  assert.doesNotMatch(events(), / run /)
  assert.match(events(), / up .*--wait/)
  rmSync(join(dir, 'fail'))
  writeFileSync(join(dir, 'events'), '')
  assert.equal(run('publish').status, 0)
  assert.match(events(), / run .*migrate.*\n.* up .*--wait/)
})
