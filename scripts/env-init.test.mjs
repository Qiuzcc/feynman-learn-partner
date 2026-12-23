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
  return {
    run,
    path,
    selfhostPath: join(cwd, '.env.selfhost'),
    read: () => readFileSync(path, 'utf8'),
  }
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

for (const first of ['开发', '自托管']) {
  test(first + '先初始化时两份配置独立，重复执行不写盘', t => {
    const { run, path, selfhostPath } = fixture(t)
    const snapshot = file => {
      const { mtimeMs, mode } = statSync(file)
      if (process.platform !== 'win32') assert.equal(mode & 0o777, 0o600)
      return { text: readFileSync(file, 'utf8'), mtimeMs }
    }
    const order = first === '开发' ? [[], ['--selfhost']] : [['--selfhost'], []]
    run(...order[0])
    const initial = first === '开发' ? path : selfhostPath
    const before = snapshot(initial)
    run(...order[1])
    assert.deepEqual(snapshot(initial), before)
    const both = () => [path, selfhostPath].map(snapshot)
    const files = both()
    const [dev, host] = files.map(file => parseEnv(file.text))
    assert.equal(dev.SELFHOST_MODE, undefined)
    assert.equal(host.SELFHOST_MODE, '1')
    assert.equal(host.BACKEND_REGISTRATION_OPEN, undefined)
    assert.equal(host.BACKEND_OBSERVABILITY_ENABLED, 'false')
    assert.ok(!host.DATABASE_URL && !host.VITE_BACKEND_BASE_URL)
    for (const key of [
      'POSTGRES_PASSWORD',
      'APP_DB_PASSWORD',
      'OBSERVABILITY_DB_PASSWORD',
    ]) {
      assert.match(host[key], /^[a-f0-9]{48}$/)
      assert.notEqual(host[key], dev[key])
    }
    assert.match(host.BACKEND_SECRET, /^[a-f0-9]{64}$/)
    assert.equal(Buffer.from(host.BACKEND_ENCRYPTION_KEY, 'base64').length, 32)
    assert.notEqual(host.BACKEND_SECRET, dev.BACKEND_SECRET)
    assert.notEqual(host.BACKEND_ENCRYPTION_KEY, dev.BACKEND_ENCRYPTION_KEY)
    run()
    run('--selfhost')
    assert.throws(() => run('--selfhos'))
    assert.deepEqual(both(), files)
  })
}

test('自托管补齐配置时保留注释、密钥和关闭注册的设置', t => {
  const { run, selfhostPath } = fixture(t)
  const prefix =
    '# SELFHOST_MODE=0\r\nSELFHOST_MODE=1\r\nBACKEND_REGISTRATION_OPEN=false\r\nBACKEND_SECRET=keep\r\n'
  writeFileSync(selfhostPath, prefix)
  run('--selfhost')
  const text = readFileSync(selfhostPath, 'utf8')
  assert.ok(text.startsWith(prefix))
  assert.ok(parseEnv(text).APP_DB_PASSWORD)
  assert.doesNotMatch(text, /(?<!\r)\n/)
})

test('拒绝错误或重复的模式标记，保留文件内容', t => {
  const { run, read, selfhostPath } = fixture(t, 'SELFHOST_MODE=1')
  assert.throws(run)
  assert.equal(read(), 'SELFHOST_MODE=1')
  for (const value of [
    'BACKEND_SECRET=keep',
    'SELFHOST_MODE=0',
    'SELFHOST_MODE=1\nSELFHOST_MODE=1',
    'export SELFHOST_MODE=0\nSELFHOST_MODE=1',
  ]) {
    writeFileSync(selfhostPath, value)
    assert.throws(() => run('--selfhost'))
    assert.equal(readFileSync(selfhostPath, 'utf8'), value)
  }
})

test(
  '拒绝自托管配置链接到开发文件',
  { skip: process.platform === 'win32' },
  t => {
    const { run, read, selfhostPath } = fixture(t, 'BACKEND_SECRET=keep')
    symlinkSync('.env', selfhostPath)
    assert.throws(() => run('--selfhost'))
    assert.equal(read(), 'BACKEND_SECRET=keep')
  },
)

test('旧配置保留公共服务凭据和显式零值，补齐其余字段', t => {
  const { run, read } = fixture(
    t,
    'BACKEND_PUBLIC_MODEL_API_KEY=synthetic-only\nBACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS=0\n',
  )
  assert.doesNotMatch(run(), /synthetic-only/)
  const env = parseEnv(read())
  assert.equal(env.BACKEND_PUBLIC_MODEL_API_KEY, 'synthetic-only')
  assert.equal(env.BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS, '0')
  assert.equal(env.BACKEND_PUBLIC_SPEECH_API_KEY, '')
  assert.equal(
    Object.keys(env).filter(k => k.startsWith('BACKEND_PUBLIC_')).length,
    16,
  )
  const saved = read()
  run()
  assert.equal(read(), saved)
})

for (const selfhost of [false, true]) {
  test(
    (selfhost ? '自托管' : '开发') +
      '升级旧配置与首次初始化的公共服务分组、顺序一致',
    t => {
      const { run, path, selfhostPath } = fixture(t)
      const target = selfhost ? selfhostPath : path
      const args = selfhost ? ['--selfhost'] : []
      run(...args)
      const original = readFileSync(target, 'utf8')
      const lines = original.trimEnd().split(/\r?\n/)
      let start = lines.findIndex(line => line.startsWith('BACKEND_PUBLIC_'))
      while (lines[start - 1]?.startsWith('#')) start--
      writeFileSync(target, lines.slice(0, start - 1).join('\n') + '\n')
      run(...args)
      assert.equal(readFileSync(target, 'utf8'), original)
    },
  )
}

test('修复按字母排序的公共服务块，赋值和备注随变量移动，块外内容保持原样', t => {
  const { run, path, read } = fixture(t)
  run()
  const assignment =
    'export BACKEND_PUBLIC_SPEECH_API_KEY = "key#local" # inline'
  const expected =
    read()
      .replace('BACKEND_PUBLIC_SPEECH_API_KEY=', '# local note\n' + assignment)
      .replace(
        'BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS=5',
        'BACKEND_PUBLIC_SEARCH_USER_DAILY_CALLS=0',
      ) + '\n# keep\nEXTRA=keep\n'
  const blocks = [
    ...expected.matchAll(
      /^((?:#.*\n)+)(?:export )?(BACKEND_PUBLIC_\w+) *=[^\n]*/gm,
    ),
  ]
  assert.equal(blocks.length, 16)
  const shuffled = blocks.slice().sort((a, b) => a[2].localeCompare(b[2]))
  const legacy =
    expected.slice(0, blocks[0].index) +
    '# optional\n# EXTRA_PORT=4000\n' +
    shuffled.map(b => b[0]).join('\n') +
    expected.slice(blocks.at(-1).index + blocks.at(-1)[0].length)
  writeFileSync(path, legacy.replaceAll('\n', '\r\n'))
  run()
  const fixed =
    expected.slice(0, blocks[0].index) +
    '# optional\n# EXTRA_PORT=4000\n\n' +
    expected.slice(blocks[0].index)
  assert.equal(read(), fixed.replaceAll('\n', '\r\n'))
  const before = statSync(path)
  run()
  assert.equal(statSync(path).ino, before.ino)
})

test('保留分散配置之间的其他变量，重复定义或跨行值不自动重排', t => {
  const { run, path, read } = fixture(t)
  run()
  const original = read()
  const credential = 'BACKEND_PUBLIC_MODEL_API_KEY='
  for (const value of [
    credential + 'first\n' + credential + 'last',
    credential + '"line1\nline2"',
  ]) {
    const edited = original.replace(credential, value)
    writeFileSync(path, edited)
    run()
    assert.equal(read(), edited)
  }

  const left = 'BACKEND_PUBLIC_SPEECH_PROVIDER=volcengine'
  const right = 'BACKEND_PUBLIC_MODEL_PROVIDER=deepseek'
  writeFileSync(path, [left, 'EXTRA=keep', right].join('\n'))
  run()
  const output = read()
  assert.ok(output.includes(left + '\nEXTRA=keep\n'))
  assert.ok(output.indexOf(right) > output.indexOf('EXTRA=keep'))
})

test('配置已齐全时仅恢复公共服务注释，保留其余自定义配置', t => {
  const { run, path, read } = fixture(t)
  run()
  const original = read()
  const lines = original.split(/\r?\n/)
  const first = lines.findIndex(line => line.startsWith('BACKEND_PUBLIC_'))
  let start = first
  while (lines[start - 1]?.startsWith('#')) start--
  const publicLines = lines
    .slice(start)
    .filter(line => line.startsWith('BACKEND_PUBLIC_'))
  const custom = '# local\nEXTRA=keep\n'
  writeFileSync(
    path,
    custom + [...lines.slice(0, start), ...publicLines, ''].join('\n'),
  )
  run()
  assert.equal(read(), custom + original)
})

for (const selfhost of [false, true]) {
  test(
    (selfhost ? '自托管' : '开发') +
      '按模板补齐已有和新增公共变量的注释，重复运行不改写',
    t => {
      const { run, path, selfhostPath } = fixture(t)
      const target = selfhost ? selfhostPath : path
      const args = selfhost ? ['--selfhost'] : []
      run(...args)
      const generated = readFileSync(target, 'utf8').split(/\r?\n/)
      const provider = generated.indexOf('BACKEND_PUBLIC_MODEL_PROVIDER=')
      const credential = generated.indexOf('BACKEND_PUBLIC_MODEL_API_KEY=')
      const limit = generated.indexOf(
        'BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS=30',
      )
      const assignment =
        'export BACKEND_PUBLIC_MODEL_API_KEY = "test#value" # inline'
      writeFileSync(
        target,
        [
          ...(selfhost ? ['SELFHOST_MODE=1'] : []),
          '# local note',
          assignment,
          generated[limit - 1],
          'BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS=0',
        ].join('\r\n'),
      )
      run(...args)
      const output = readFileSync(target, 'utf8')
      const lines = output.split('\r\n')
      assert.ok(
        output.includes(
          generated.slice(provider - 2, provider + 1).join('\r\n'),
        ),
      )
      assert.ok(lines.includes(assignment))
      assert.ok(lines.includes('# local note'))
      const note = lines.indexOf(generated[credential - 1])
      assert.ok(note >= 0 && note < lines.indexOf(assignment))
      assert.equal(
        lines.filter(line => line === generated[limit - 1]).length,
        1,
      )
      assert.equal(parseEnv(output).BACKEND_PUBLIC_MODEL_USER_DAILY_CALLS, '0')
      assert.doesNotMatch(output, /(?<!\r)\n/)
      const before = statSync(target)
      run(...args)
      assert.equal(readFileSync(target, 'utf8'), output)
      assert.equal(statSync(target).ino, before.ino)
    },
  )
}
