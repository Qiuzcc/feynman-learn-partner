import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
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

test('发布生成可校验的归档，重部署直接使用备份，损坏后拒绝上传', t => {
  const { dir, call, releases } = sandbox(t)
  assert.equal(call().status, 0)
  assert.notEqual(call('rollback', '../bad').status, 0)
  const events = () => readFileSync(join(dir, 'events'), 'utf8')
  const reset = () => writeFileSync(join(dir, 'events'), '')
  assert.equal(events().split('linux/amd64').length, 4)
  assert.doesNotMatch(events(), /ssh |scp /)
  reset()
  const output = call('publish')
  assert.equal(output.status, 0, output.stderr)
  const [tag] = readdirSync(releases)
  const archive = join(releases, tag)
  assert.deepEqual(readdirSync(archive).sort(), [
    'SHA256SUMS',
    'compose.https.yaml',
    'compose.production.yaml',
    'images.tar.gz',
    'manifest.json',
    'release.sh',
  ])
  const manifest = JSON.parse(readFileSync(join(archive, 'manifest.json')))
  assert.equal(manifest.version, tag)
  assert.equal(manifest.images.length, 3)
  assert.match(events(), /docker save /)
  assert.match(events(), /scp .*images.tar.gz/)
  assert.doesNotMatch(events(), /scp .*\.env/)
  reset()
  assert.equal(call('restore', tag).status, 0)
  assert.doesNotMatch(events(), /docker build|docker save/)
  assert.match(events(), /sha256sum -c/)
  assert.match(events(), /release.sh publish/)
  reset()
  writeFileSync(join(archive, 'images.tar.gz'), 'bad')
  assert.notEqual(call('restore', tag).status, 0)
  assert.notEqual(call('restore', '../bad').status, 0)
  assert.equal(events(), '')
})

test('只保留最新五个完整归档，忽略无关目录和文件，重复打包不会覆盖', t => {
  const { call, releases } = sandbox(t)
  mkdirSync(join(releases, 'manual'), { recursive: true })
  const tags = Array.from(
    { length: 6 },
    (_, i) => '20261222T02243' + i + 'Z-abcdef0-321',
  )
  for (const tag of tags) assert.equal(call('archive', tag).status, 0)
  assert.deepEqual(readdirSync(releases).sort(), [...tags.slice(1), 'manual'])
  assert.notEqual(call('archive', tags[5]).status, 0)
  assert.equal(call('verify', tags[5]).status, 0)
  assert.equal(call('archive', '20250101T000000Z-abcdef0-10').status, 0)
  assert.equal(
    readdirSync(releases).filter(name => name !== 'manual').length,
    5,
  )
})

function sandbox(t) {
  const dir = mockTools(t)
  const cwd = join(dir, 'repo')
  const releases = join(cwd, 'artifacts/releases')
  mkdirSync(join(cwd, 'docker/production'), { recursive: true })
  for (const file of [
    'compose.production.yaml',
    'compose.https.yaml',
    'docker/production/release.sh',
    'docker/production/deploy.sh',
    'docker/production/archive.mjs',
    'docker/production/retention.py',
  ])
    copyFileSync(join(root, file), join(cwd, file))
  writeFileSync(join(dir, 'git'), '#!/bin/bash\necho abcdef0\n', {
    mode: 0o700,
  })
  const call = (...args) =>
    spawnSync('bash', ['docker/production/deploy.sh', ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...env, PATH: dir + ':' + env.PATH },
    })
  return { dir, releases, call }
}

function mockTools(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ecs-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const tool of ['docker', 'ssh', 'scp'])
    writeFileSync(
      join(dir, tool),
      `#!/bin/bash
echo "${tool} $* $RELEASE_TAG $RDS_APP_URL" >> "${dir}/events"
if [[ "$1" == save ]]; then printf fake-image; fi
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

test('模拟 ECS 首次接收和同版本恢复，传输损坏不会调用 Docker', t => {
  const { dir, call, releases } = sandbox(t)
  const server = join(dir, 'server')
  mkdirSync(join(server, 'releases'), { recursive: true })
  writeFileSync(join(server, '.env.production'), 'PRODUCTION_HTTPS=false\n', {
    mode: 0o600,
  })
  // 将远端命令重定向到临时目录，使用真实的文件传输副本与校验命令。
  writeFileSync(
    join(dir, 'ssh'),
    `#!/bin/bash
set -e
[[ $2 == *"/opt/feynman/"* ]]
cmd=$(printf '%s' "$2" | sed 's|/opt/feynman/|${server}/|g')
bash -c "$cmd"
`,
  )
  writeFileSync(
    join(dir, 'scp'),
    `#!/bin/bash
set -e
dest="${server}/releases/$(basename "$7")"
cp "$1" "$2" "$3" "$4" "$5" "$6" "$dest/"
if [[ -f "${dir}/corrupt" ]]; then echo invalid >> "$dest/images.tar.gz"; fi
`,
  )
  const first = call('publish')
  assert.equal(first.status, 0, first.stderr)
  const [version] = readdirSync(releases)
  const restore = call('restore', version)
  assert.equal(restore.status, 0, restore.stderr)
  assert.match(
    readFileSync(join(dir, 'events'), 'utf8'),
    /docker load -i images.tar.gz[\s\S]* up -d/,
  )
  writeFileSync(join(dir, 'corrupt'), '')
  writeFileSync(join(dir, 'events'), '')
  assert.notEqual(call('restore', version).status, 0)
  assert.equal(readFileSync(join(dir, 'events'), 'utf8'), '')
  assert.deepEqual(readdirSync(join(server, 'releases')), [version])
})

test('保留参数在构建前验证，发布失败不清理，手工归档按配置轮换', t => {
  const { dir, call, releases } = sandbox(t)
  const config = join(dir, 'repo', '.env.production.local')
  writeFileSync(config, 'DEPLOY_LOCAL_KEEP=0\n')
  assert.notEqual(call('publish').status, 0)
  writeFileSync(config, 'DEPLOY_LOCAL_KEEP=1\n')
  for (const tag of [
    '20261222T022431Z-abcdef0-1',
    '20261222T022431Z-abcdef0-2',
  ])
    assert.equal(call('archive', tag).status, 0)
  assert.equal(readdirSync(releases).length, 1)
  writeFileSync(join(dir, 'events'), '')
  writeFileSync(join(dir, 'scp'), '#!/bin/bash\nexit 1\n')
  assert.notEqual(call('publish').status, 0)
  assert.equal(readdirSync(releases).length, 2)
  assert.doesNotMatch(
    readFileSync(join(dir, 'events'), 'utf8'),
    /image rm|python3 - remote/,
  )
})
