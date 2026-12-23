import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root, settings } from './fixture.mjs'

const entry = 'docker/selfhost/compose.sh'
function fixture(t, fake = true) {
  const cwd = mkdtempSync(join(tmpdir(), 'selfhost entry-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  mkdirSync(join(cwd, 'docker/selfhost'), { recursive: true })
  mkdirSync(join(cwd, 'scripts'))
  for (const file of [
    'scripts/env-init.mjs',
    'compose.yaml',
    'compose.https.yaml',
    'docker/selfhost/.env.example',
    'docker/selfhost/environment.sh',
    entry,
  ]) {
    copyFileSync(join(root, file), join(cwd, file))
  }
  const write = (name, text) =>
    writeFileSync(join(cwd, name), text, { mode: 0o600 })
  // Keep the real commands without triggering dependency installation in the fixture.
  const { scripts, packageManager } = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  )
  write('package.json', JSON.stringify({ scripts, packageManager }))
  const configure = values =>
    write(
      '.env.selfhost',
      Object.entries(values)
        .map(([k, v]) => k + '=' + v)
        .join('\n') + '\n',
    )
  const env = {
    ...process.env,
    ...settings({
      SELFHOST_MODE: '0',
      SELFHOST_ENV_FILE: '.env',
      SELFHOST_DOMAIN: 'dev.invalid',
      COMPOSE_PROJECT_NAME: 'dev',
      COMPOSE_FILE: 'missing.yaml',
      COMPOSE_PATH_SEPARATOR: '!',
      BACKEND_REGISTRATION_OPEN: 'false',
      BACKEND_OBSERVABILITY_ENABLED: 'true',
    }),
  }
  if (fake) {
    const bin = join(cwd, 'bin')
    mkdirSync(bin)
    env.PATH = bin + ':' + env.PATH
    writeFileSync(
      join(bin, 'docker'),
      `#!/bin/sh
printf '%s\\n' "$@" > args
exit "\${FAKE_EXIT:-0}"
`,
      { mode: 0o700 },
    )
  }
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' })
  return { cwd, env, write, configure, run }
}

test('pnpm 自托管命令使用统一文件，保留参数及失败状态', t => {
  const { cwd, run, env } = fixture(t)
  run('pnpm', 'selfhost:init')
  assert.ok(existsSync(join(cwd, '.env.selfhost')))
  assert.ok(!existsSync(join(cwd, '.env')))
  for (const [command, extra, expected] of [
    ['build', [], ['up', '-d', '--build', '--wait']],
    ['up', [], ['up', '-d', '--wait']],
    ['down', [], ['down']],
    ['restart', [], ['restart', 'agent', 'web']],
    ['ps', [], ['ps']],
    ['logs', ['agent'], ['logs', '-f', 'agent']],
    ['compose', ['logs', '--since', '2 hours'], ['logs', '--since', '2 hours']],
  ]) {
    run('pnpm', 'selfhost:' + command, ...extra)
    assert.deepEqual(
      readFileSync(join(cwd, 'args'), 'utf8').trimEnd().split('\n'),
      ['compose', '--env-file', '.env.selfhost', ...expected],
    )
  }
  env.FAKE_EXIT = '23'
  assert.throws(() => run('sh', entry, 'ps'), { status: 23 })
})

test('入口在调用 Docker 前拒绝配置缺失、模式冲突和项目改名', t => {
  const { cwd, run, write } = fixture(t)
  write('.env', 'SELFHOST_MODE=1')
  const fail = () => assert.throws(() => run('sh', entry, 'up'))
  fail()
  for (const value of [
    '',
    'SELFHOST_MODE=0',
    'SELFHOST_MODE=1\nexport SELFHOST_MODE=1',
    'SELFHOST_MODE=1\nCOMPOSE_PROJECT_NAME=dev',
  ]) {
    write('.env.selfhost', value)
    fail()
  }
  assert.ok(!existsSync(join(cwd, 'args')))
  write(
    '.env.selfhost',
    '# SELFHOST_MODE=0\r\nSELFHOST_MODE=1\r\nX=$(touch executed)\r\n',
  )
  run('sh', entry, 'ps')
  assert.ok(!existsSync(join(cwd, 'executed')))
})

test('终端导出的开发变量不能覆盖自托管配置，保留文件内 HTTPS', t => {
  const { run, write, configure } = fixture(t, false)
  write('.env', 'COMPOSE_FILE=missing.yaml\nBACKEND_REGISTRATION_OPEN=false')
  for (const https of [false, true]) {
    const values = settings(
      https
        ? {
            COMPOSE_FILE: 'compose.yaml:compose.https.yaml',
            SELFHOST_DOMAIN: 'learn.example',
          }
        : {},
    )
    configure(values)
    const cfg = JSON.parse(run('sh', entry, 'config', '--format', 'json'))
    const { agent, postgres } = cfg.services
    assert.equal(cfg.name, 'feynman-learn-partner-selfhost')
    for (const key of [
      'POSTGRES_PASSWORD',
      'APP_DB_PASSWORD',
      'OBSERVABILITY_DB_PASSWORD',
    ])
      assert.ok(postgres.environment[key] === values[key])
    for (const key of ['BACKEND_SECRET', 'BACKEND_ENCRYPTION_KEY'])
      assert.ok(agent.environment[key] === values[key])
    assert.ok(
      new URL(agent.environment.DATABASE_URL).password ===
        values.APP_DB_PASSWORD,
    )
    assert.ok(
      new URL(agent.environment.OBSERVABILITY_DATABASE_URL).password ===
        values.OBSERVABILITY_DB_PASSWORD,
    )
    assert.equal(agent.environment.BACKEND_REGISTRATION_OPEN, 'true')
    assert.equal(agent.environment.BACKEND_OBSERVABILITY_ENABLED, 'false')
    assert.equal(
      agent.environment.BACKEND_BASE_URL,
      https ? 'https://learn.example' : 'http://127.0.0.1:8080',
    )
  }
})

test('备份、恢复构建和预检共用选定的文件，预检失败停止恢复', t => {
  for (const override of [undefined, 'backup keys.env']) {
    const { cwd, env, write, run } = fixture(t)
    for (const file of ['database.sh', 'backup.sh', 'restore.sh']) {
      const path = join('docker/selfhost', file)
      copyFileSync(join(root, path), join(cwd, path))
    }
    const selected = override ?? '.env.selfhost'
    if (override) env.SELFHOST_ENV_FILE = override
    else delete env.SELFHOST_ENV_FILE
    write(selected, 'SELFHOST_MODE=1\n')
    const dir = mkdtempSync(join(tmpdir(), 'backup-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const folder = join(dir, 'backup')
    writeFileSync(
      join(cwd, 'bin/docker'),
      `#!/bin/sh
case "$1 $2" in
  "volume inspect") exit 1 ;;
  "compose -p")
    [ -z "$BACKEND_SECRET$COMPOSE_FILE$COMPOSE_PROJECT_NAME" ] || exit 12
    printf '%s\\n' "$5|$7|$8" >> calls
    case "$8" in
      ps) exit 15 ;;
      run) exit 16 ;;
    esac ;;
esac
exit 0
`,
    )
    assert.throws(
      () => run('sh', 'docker/selfhost/backup.sh', 'isolated', folder),
      { status: 15 },
    )
    mkdirSync(folder)
    for (const file of [
      'manifest.json',
      'feynman_app.dump',
      'feynman_observability.dump',
    ])
      writeFileSync(join(folder, file), '{}')
    assert.throws(
      () => run('sh', 'docker/selfhost/restore.sh', 'isolated', folder),
      { status: 16 },
    )
    assert.deepEqual(
      readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n'),
      [
        selected + '|compose.yaml|ps',
        selected + '|compose.yaml|build',
        selected + '|docker/selfhost/preflight.yaml|run',
      ],
    )
  }
})

test('清除宿主机监控参数', t => {
  const { run, configure, env } = fixture(t)
  configure({ SELFHOST_MODE: 1 })
  for (const key of [
    'TELEMETRY_ENABLED',
    'RUM_WEB_ENDPOINT',
    'ARMS_LICENSE_KEY',
    'APM_ROOT_TRACE_PERCENT',
    'DEPLOYMENT_MODE',
  ])
    env[key] = 'fixture'
  const result = run(
    'sh',
    '-c',
    '. docker/selfhost/environment.sh; prepare_selfhost_env .env.selfhost; env',
  )
  assert.doesNotMatch(
    result,
    /^(TELEMETRY_ENABLED|RUM_WEB_ENDPOINT|ARMS_LICENSE_KEY|APM_ROOT_TRACE_PERCENT|DEPLOYMENT_MODE)=/m,
  )
})
