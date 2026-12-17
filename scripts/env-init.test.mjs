import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseEnv } from 'node:util'

function fixture(t, initial) {
  const cwd = mkdtempSync(join(tmpdir(), 'env-init-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  copyFileSync(
    new URL('../.env.example', import.meta.url),
    join(cwd, '.env.example'),
  )
  mkdirSync(join(cwd, 'docker/selfhost'), { recursive: true })
  copyFileSync(
    new URL('../docker/selfhost/.env.example', import.meta.url),
    join(cwd, 'docker/selfhost/.env.example'),
  )
  const path = join(cwd, '.env')
  if (initial !== undefined) writeFileSync(path, initial)
  const run = (...args) =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, 'env-init.mjs'), ...args],
      { cwd, encoding: 'utf8', stdio: 'pipe' },
    )
  return { run, path, read: () => readFileSync(path, 'utf8') }
}

test('首次初始化生成独立密钥和匹配的连接串，重复运行不写文件', t => {
  const { run, path, read } = fixture(t)
  const log = run()
  const text = read()
  const env = parseEnv(text)
  const passwords = [
    env.POSTGRES_PASSWORD,
    env.APP_DB_PASSWORD,
    env.OBSERVABILITY_DB_PASSWORD,
  ]
  assert.equal(new Set(passwords).size, 3)
  for (const password of passwords) assert.match(password, /^[a-f0-9]{48}$/)
  assert.match(env.BACKEND_SECRET, /^[a-f0-9]{64}$/)
  assert.match(env.BACKEND_ENCRYPTION_KEY, /^[A-Za-z0-9+/]{43}=$/)
  for (const secret of [
    ...passwords,
    env.BACKEND_SECRET,
    env.BACKEND_ENCRYPTION_KEY,
  ])
    assert.ok(!log.includes(secret))
  assert.equal(new URL(env.DATABASE_URL).password, env.APP_DB_PASSWORD)
  assert.equal(
    new URL(env.OBSERVABILITY_DATABASE_URL).password,
    env.OBSERVABILITY_DB_PASSWORD,
  )
  const before = statSync(path)
  if (process.platform !== 'win32') assert.equal(before.mode & 0o777, 0o600)
  run()
  assert.equal(read(), text)
  assert.equal(statSync(path).ino, before.ino)
})

test('补齐旧文件，保留注释、非空值和自定义连接地址', t => {
  const prefix =
    '# local\r\nEXTRA=keep\r\nAPP_DB_PASSWORD="p@ss#1"\r\nBACKEND_SECRET=existing'
  const { run, read } = fixture(
    t,
    prefix +
      '\r\nBACKEND_ENCRYPTION_KEY="" # key\r\nPOSTGRES_PASSWORD=  # admin\r\nOBSERVABILITY_DATABASE_URL=postgresql://user:custom@db:5432/obs\r\nPOSTGRES_PORT=5544',
  )
  run()
  const text = read()
  assert.ok(text.startsWith(prefix))
  assert.ok(text.includes('# key') && text.includes('# admin'))
  const env = parseEnv(text)
  assert.ok(
    env.BACKEND_ENCRYPTION_KEY && env.POSTGRES_PASSWORD && env.BACKEND_BASE_URL,
  )
  assert.equal(
    env.OBSERVABILITY_DATABASE_URL,
    'postgresql://user:custom@db:5432/obs',
  )
  assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).password), 'p@ss#1')
  assert.equal(new URL(env.DATABASE_URL).port, '5544')
  run()
  assert.equal(read(), text)
})

test('同名配置重复且末项为空时拒绝覆盖原值', t => {
  const initial = 'BACKEND_SECRET=keep\nBACKEND_SECRET=\n'
  const { run, read } = fixture(t, initial)
  assert.throws(run)
  assert.equal(read(), initial)
})

test('保留引号及连接串中的自定义地址和查询参数', t => {
  const { run, read } = fixture(
    t,
    "APP_DB_PASSWORD='a@b'\nDATABASE_URL='postgresql://app:<replace-app-password>@db/app?sslmode=require' # local\nBACKEND_SECRET='   '",
  )
  run()
  const env = parseEnv(read())
  assert.equal(
    env.DATABASE_URL,
    'postgresql://app:a%40b@db/app?sslmode=require',
  )
  assert.match(env.BACKEND_SECRET, /^[a-f0-9]{64}$/)
})

test(
  '不替换指向其他文件的 .env 符号链接',
  { skip: process.platform === 'win32' },
  t => {
    const { run, path, read } = fixture(t)
    symlinkSync('.env.example', path)
    const before = read()
    assert.throws(run)
    assert.equal(read(), before)
  },
)

test('自托管生成独立配置，重复执行保持不变', t => {
  const { run, read } = fixture(t)
  run('--selfhost')
  const text = read()
  const env = parseEnv(text)
  assert.equal(env.SELFHOST_MODE, '1')
  assert.equal(env.BACKEND_REGISTRATION_OPEN, undefined)
  assert.equal(env.BACKEND_OBSERVABILITY_ENABLED, 'false')
  assert.ok(!env.DATABASE_URL && !env.VITE_BACKEND_BASE_URL)
  for (const key of [
    'POSTGRES_PASSWORD',
    'APP_DB_PASSWORD',
    'OBSERVABILITY_DB_PASSWORD',
  ])
    assert.match(env[key], /^[a-f0-9]{48}$/)
  assert.match(env.BACKEND_SECRET, /^[a-f0-9]{64}$/)
  assert.equal(Buffer.from(env.BACKEND_ENCRYPTION_KEY, 'base64').length, 32)
  run('--selfhost')
  assert.equal(read(), text)
  assert.throws(() => run())
  assert.equal(read(), text)
})

test('自托管拒绝覆盖开发配置，拼错参数也不写文件', t => {
  const { run, read } = fixture(t, 'OPENAI_API_KEY=local')
  assert.throws(() => run('--selfhost'))
  assert.throws(() => run('--selfhos'))
  assert.equal(read(), 'OPENAI_API_KEY=local')
})

test('旧部署原地迁移密码变量，保留密钥和注册设置', t => {
  const { run, read } = fixture(
    t,
    'SELFHOST_POSTGRES_PASSWORD=admin\nSELFHOST_APP_PASSWORD=app\nSELFHOST_OBS_PASSWORD=obs\nBACKEND_REGISTRATION_OPEN=false\nBACKEND_SECRET=keep',
  )
  run('--selfhost')
  const env = parseEnv(read())
  assert.equal(env.POSTGRES_PASSWORD, 'admin')
  assert.equal(env.APP_DB_PASSWORD, 'app')
  assert.equal(env.OBSERVABILITY_DB_PASSWORD, 'obs')
  assert.equal(env.SELFHOST_APP_PASSWORD, undefined)
  assert.equal(env.BACKEND_SECRET, 'keep')
  assert.equal(env.BACKEND_REGISTRATION_OPEN, 'false')
})

test('新旧部署密码发生冲突时不写入', t => {
  const initial = 'SELFHOST_POSTGRES_PASSWORD=old\nPOSTGRES_PASSWORD=new\n'
  const { run, read } = fixture(t, initial)
  assert.throws(() => run('--selfhost'))
  assert.equal(read(), initial)
})
