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
import { dirname, join } from 'node:path'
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
    const { services } = render(secure, {
      DATABASE_URL: 'dev',
      ARMS_LICENSE_KEY: 'test-key',
      RUM_WEB_ENDPOINT: 'fixture-web',
      BACKEND_PUBLIC_MODEL_API_KEY: 'synthetic-only',
      BACKEND_PUBLIC_MODEL_WORKSPACE_ID: 'demo-workspace',
      BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS: '0',
    })
    const { agent, web, migrate } = services
    assert.deepEqual(Object.keys(services).sort(), ['agent', 'migrate', 'web'])
    assert.equal(agent.environment.DATABASE_URL, config.RDS_APP_URL)
    assert.equal(
      agent.environment.OBSERVABILITY_DATABASE_URL,
      config.RDS_OBS_URL,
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
    const paused = render(secure, { BACKEND_REGISTRATION_OPEN: 'false' })
    assert.equal(
      paused.services.agent.environment.BACKEND_REGISTRATION_OPEN,
      'false',
    )
    assert.equal(agent.environment.BACKEND_OBSERVABILITY_ENABLED, 'false')
    assert.equal(agent.environment.DEPLOYMENT_MODE, 'cloud')
    assert.equal(web.environment.DEPLOYMENT_MODE, 'cloud')
    assert.equal(agent.environment.ARMS_LICENSE_KEY, 'test-key')
    assert.equal(web.environment.RUM_WEB_ENDPOINT, 'fixture-web')
    assert.ok(!JSON.stringify([web, migrate]).includes('test-key'))
    assert.ok(!JSON.stringify([agent, migrate]).includes('fixture-web'))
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
  const cwd = join(dir, 'repo')
  const { scripts } = JSON.parse(readFileSync(join(cwd, 'package.json')))
  const build = spawnSync('bash', ['-c', scripts['build:docker']], {
    cwd,
    env: { ...env, PATH: dir + ':' + env.PATH },
    encoding: 'utf8',
  })
  assert.equal(build.status, 0, build.stderr)
  assert.notEqual(call('rollback', '../bad').status, 0)
  const events = () => readFileSync(join(dir, 'events'), 'utf8')
  const reset = () => writeFileSync(join(dir, 'events'), '')
  assert.equal(events().split('linux/amd64').length, 4)
  assert.doesNotMatch(events(), /ssh |scp /)
  reset()
  const output = call('all')
  assert.equal(output.status, 0, output.stderr)
  const [tag] = readdirSync(releases)
  const archive = join(releases, tag)
  assert.deepEqual(
    readdirSync(archive).sort(),
    [
      'SHA256SUMS',
      'compose.https.yaml',
      'compose.production.yaml',
      'agent.tar.gz',
      'migrate.tar.gz',
      'web.tar.gz',
      'manifest.json',
      'release.sh',
    ].sort(),
  )
  const manifest = JSON.parse(readFileSync(join(archive, 'manifest.json')))
  assert.equal(manifest.version, tag)
  assert.equal(manifest.images.length, 3)
  assert.match(events(), /docker save /)
  assert.match(events(), /scp .*agent.tar.gz.*migrate.tar.gz.*web.tar.gz/)
  assert.doesNotMatch(events(), /scp .*\.env/)
  reset()
  assert.equal(call('restore', tag).status, 0)
  assert.doesNotMatch(events(), /docker build|docker save/)
  assert.match(events(), /scp .*agent.tar.gz.*web.tar.gz/)
  reset()
  writeFileSync(join(archive, 'web.tar.gz'), 'bad')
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
    'package.json',
    'docker/production/deploy.sh',
    'docker/production/archive.mjs',
    'docker/production/plan.mjs',
    'docker/production/receive.sh',
    'docker/production/retention.py',
  ])
    copyFileSync(join(root, file), join(cwd, file))
  writeFileSync(join(dir, 'git'), '#!/bin/bash\necho abcdef0\n', {
    mode: 0o700,
  })
  const overrides = {}
  const call = (...args) =>
    spawnSync('bash', ['docker/production/deploy.sh', ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...env, ...overrides, PATH: dir + ':' + env.PATH },
    })
  return { dir, releases, call, overrides }
}

function mockTools(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ecs-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const tool of ['docker', 'ssh', 'scp'])
    writeFileSync(
      join(dir, tool),
      `#!/bin/bash
echo "${tool} $* $RELEASE_TAG $RDS_APP_URL" >> "${dir}/events"
if [[ "$*" == *"image inspect"* && -e "${dir}/missing" ]]; then exit 1; fi
if [[ "$*" == *"config --images"* ]]; then echo feynman-web:mock; fi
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

function mockRemote({ dir }) {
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
dest="${server}/releases/$(basename "\${!#}")"
echo "scp $*" >> "${dir}/events"
cp "\${@:1:$#-1}" "$dest/"
if [[ -f "${dir}/corrupt" ]]; then echo invalid >> "$dest/web.tar.gz"; fi
if [[ -f "${dir}/interrupt" ]]; then echo interrupted > "${server}/.pending-release"; fi
`,
  )
  return server
}

test('模拟 ECS 首次接收和同版本恢复，传输损坏不会调用 Docker', t => {
  const ctx = sandbox(t)
  const { dir, call, releases } = ctx
  const server = mockRemote(ctx)
  const first = call('all')
  assert.equal(first.status, 0, first.stderr)
  const [version] = readdirSync(releases)
  const restore = call('restore', version)
  assert.equal(restore.status, 0, restore.stderr)
  assert.match(
    readFileSync(join(dir, 'events'), 'utf8'),
    /docker load -i agent.tar.gz[\s\S]* up -d/,
  )
  writeFileSync(join(dir, 'corrupt'), '')
  writeFileSync(join(dir, 'events'), '')
  assert.notEqual(call('restore', version).status, 0)
  assert.doesNotMatch(
    readFileSync(join(dir, 'events'), 'utf8'),
    /docker load| up -d/,
  )
  assert.deepEqual(readdirSync(join(server, 'releases')), [version])
})

test('保留参数在构建前验证，发布失败不清理，手工归档按配置轮换', t => {
  const { dir, call, releases, overrides } = sandbox(t)
  const config = join(dir, 'repo', '.env.production.local')
  writeFileSync(config, 'DEPLOY_REMOTE_KEEP=0\n')
  overrides.DEPLOY_LOCAL_KEEP = '0'
  assert.notEqual(call('all').status, 0)
  overrides.DEPLOY_LOCAL_KEEP = '1'
  for (const tag of [
    '20261222T022431Z-abcdef0-1',
    '20261222T022431Z-abcdef0-2',
  ])
    assert.equal(call('archive', tag).status, 0)
  assert.equal(readdirSync(releases).length, 1)
  writeFileSync(join(dir, 'events'), '')
  writeFileSync(join(dir, 'scp'), '#!/bin/bash\nexit 1\n')
  assert.notEqual(call('all').status, 0)
  assert.equal(readdirSync(releases).length, 2)
  assert.doesNotMatch(
    readFileSync(join(dir, 'events'), 'utf8'),
    /image rm|python3 - remote/,
  )
})

test('增量发布按成功基准选择服务，支持独立恢复和回退', t => {
  const ctx = sandbox(t)
  const { dir, call, releases } = ctx
  const server = mockRemote(ctx)
  const active = () =>
    readFileSync(join(server, '.current-release'), 'utf8').trim()
  const meta = tag =>
    JSON.parse(readFileSync(join(releases, tag, 'manifest.json')))
  const put = name => {
    const file = join(dir, 'repo', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'new')
  }
  function run(...args) {
    writeFileSync(join(dir, 'events'), '')
    const r = call(...args)
    assert.equal(r.status, 0, r.stderr)
    return readFileSync(join(dir, 'events'), 'utf8')
  }
  run('all')
  const first = active()
  put('README.md')
  assert.doesNotMatch(run(), /buildx|scp | up /)
  put('apps/web/src/app.tsx')
  const web = run()
  assert.match(web, /buildx .*feynman-web:/)
  assert.match(web, /scp .*web.tar.gz/)
  assert.match(web, / up .*--no-deps web/)
  assert.doesNotMatch(
    web,
    /buildx .*feynman-agent|scp .*agent.tar.gz| run .*migrate/,
  )
  const second = active()
  assert.equal(meta(second).images[0], meta(first).images[0])
  put('apps/agent/src/handler.ts')
  const agent = run()
  assert.match(agent, / up .*--no-deps agent/)
  assert.doesNotMatch(
    agent,
    /buildx .*feynman-web|scp .*web.tar.gz| run .*migrate/,
  )
  const third = active()
  assert.equal(meta(third).images[2], meta(second).images[2])
  put('apps/agent/drizzle/002.sql')
  writeFileSync(join(dir, 'fail'), '')
  assert.notEqual(call().status, 0)
  rmSync(join(dir, 'fail'))
  writeFileSync(join(dir, 'events'), '')
  assert.notEqual(call().status, 0)
  assert.equal(readFileSync(join(dir, 'events'), 'utf8'), '')
  assert.match(run('all'), / run .*migrate/)
  run('rollback', second)
  assert.equal(active(), second)
  assert.match(
    run('restore', third),
    /scp .*agent.tar.gz.*migrate.tar.gz.*web.tar.gz/,
  )
  assert.equal(active(), third)
  assert.match(run('all'), /buildx .*feynman-web/)
})

test('仅改配置不传镜像，旧归档可恢复但无法增量，未完成切换时停止', t => {
  const ctx = sandbox(t)
  const server = mockRemote(ctx)
  const { dir, call } = ctx
  function run(...args) {
    writeFileSync(join(dir, 'events'), '')
    const result = call(...args)
    assert.equal(result.status, 0, result.stderr)
    return readFileSync(join(dir, 'events'), 'utf8')
  }
  const legacy = '20250101T000000Z-abcdef0-10'
  run('archive', legacy)
  assert.match(run('restore', legacy), /docker load -i images.tar.gz/)
  const blocked = call()
  assert.notEqual(blocked.status, 0)
  assert.match(blocked.stderr, /deploy all/)
  assert.match(run('all'), /scp .*agent.tar.gz.*migrate.tar.gz.*web.tar.gz/)
  writeFileSync(join(dir, 'repo', 'compose.https.yaml'), 'services: {}\n')
  const config = run()
  assert.match(config, / up .*agent web/)
  assert.doesNotMatch(config, /buildx|scp .*tar.gz| run .*migrate/)
  writeFileSync(join(server, '.pending-release'), 'interrupted')
  writeFileSync(join(dir, 'events'), '')
  for (const args of [[], ['web'], ['agent']]) {
    const stopped = call(...args)
    assert.notEqual(stopped.status, 0)
    assert.match(stopped.stderr, /pending-release/)
  }
  assert.equal(readFileSync(join(dir, 'events'), 'utf8'), '')
})

test('手动发布仅选一端，缺少依赖镜像时拒绝切换', t => {
  const ctx = sandbox(t)
  const { dir, call } = ctx
  const server = mockRemote(ctx)
  assert.notEqual(call('agent').status, 0)
  assert.notEqual(call('typo').status, 0)
  assert.equal(call('all').status, 0)
  assert.equal(call('web').status, 0)
  const current = () => readFileSync(join(server, '.current-release'), 'utf8')
  const before = current()
  writeFileSync(join(dir, 'missing'), '')
  assert.notEqual(call('agent').status, 0)
  assert.equal(current(), before)
})

test('默认增量，首次、缺失、损坏及公共输入变更在构建和上传前停止', t => {
  const ctx = sandbox(t)
  const { dir, call, releases } = ctx
  const server = mockRemote(ctx)
  const events = join(dir, 'events')
  function blocked(args, reason) {
    writeFileSync(events, '')
    const result = call(...args)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, reason)
    assert.match(result.stderr, /pnpm run deploy all/)
    assert.equal(readFileSync(events, 'utf8'), '')
  }
  blocked([], /基准/)
  for (const args of [
    ['publish'],
    ['publish', 'all'],
    ['build'],
    ['web', 'all'],
    ['all', 'extra'],
    [''],
  ]) {
    assert.equal(call(...args).status, 2)
  }
  const initial = call('all')
  assert.equal(initial.status, 0, initial.stderr)
  const current = join(server, '.current-release')
  const version = readFileSync(current, 'utf8').trim()
  const root = join(dir, 'repo')
  const pkg = join(root, 'package.json')
  const original = readFileSync(pkg)
  writeFileSync(pkg, '{}')
  blocked([], /公共/)
  writeFileSync(pkg, original)
  writeFileSync(join(releases, version, 'web.tar.gz'), 'bad')
  blocked([], /校验/)
  rmSync(join(releases, version), { recursive: true })
  for (const args of [[], ['web'], ['agent']])
    blocked(args, new RegExp(version))
  assert.equal(readFileSync(current, 'utf8').trim(), version)
})

test('部署摘要区分检测到的变更、实际构建和迁移', t => {
  const ctx = sandbox(t)
  mockRemote(ctx)
  const { dir, call } = ctx
  assert.equal(call('all').status, 0)
  mkdirSync(join(dir, 'repo/apps/agent/drizzle'), { recursive: true })
  writeFileSync(join(dir, 'repo/apps/agent/drizzle/1.sql'), 'select 1')
  const web = call('web')
  assert.equal(web.status, 0, web.stderr)
  assert.match(web.stderr, /migrate/)
  assert.match(web.stderr, /web/)
  const next = call()
  assert.equal(next.status, 0, next.stderr)
  assert.match(next.stderr, /agent/)
  assert.match(next.stderr, /migrate/)
  assert.match(readFileSync(join(dir, 'events'), 'utf8'), / run .*migrate/)
})

test('首次全量构建期间出现未完成的发布，接收端在加载镜像前拒绝切换', t => {
  const ctx = sandbox(t)
  const server = mockRemote(ctx)
  writeFileSync(join(ctx.dir, 'interrupt'), '')
  const result = ctx.call('all')
  assert.notEqual(result.status, 0)
  const events = readFileSync(join(ctx.dir, 'events'), 'utf8')
  assert.match(events, /scp /)
  assert.doesNotMatch(events, /docker load| up -d| run .*migrate/)
  assert.deepEqual(readdirSync(join(server, 'releases')), [])
})
