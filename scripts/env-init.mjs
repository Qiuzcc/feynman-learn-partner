import { randomBytes, randomUUID } from 'node:crypto'
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { parseEnv } from 'node:util'

const args = process.argv.slice(2)
if (args.length && (args.length !== 1 || args[0] !== '--selfhost'))
  throw new Error('用法：pnpm env:init [--selfhost]')
const selfhost = args.length === 1
const template = readFileSync(
  selfhost ? 'docker/selfhost/.env.example' : '.env.example',
  'utf8',
)
const defaults = parseEnv(template)
const file = lstatSync('.env', { throwIfNoEntry: false })
if (file && !file.isFile()) throw new Error('.env 不是普通文件，已停止初始化')
const original = file ? readFileSync('.env', 'utf8') : undefined
const legacy = {
  SELFHOST_POSTGRES_PASSWORD: 'POSTGRES_PASSWORD',
  SELFHOST_APP_PASSWORD: 'APP_DB_PASSWORD',
  SELFHOST_OBS_PASSWORD: 'OBSERVABILITY_DB_PASSWORD',
}

function migrate(source) {
  const current = parseEnv(source)
  const oldKeys = Object.keys(legacy).filter(key => key in current)
  const deployment = 'SELFHOST_MODE' in current || oldKeys.length > 0
  if (deployment !== selfhost && Object.keys(current).length)
    throw new Error(
      '当前 .env 与初始化模式不符，请在独立部署目录使用 --selfhost',
    )
  if (!selfhost) return source
  if (current.SELFHOST_MODE && current.SELFHOST_MODE !== '1')
    throw new Error('请检查 SELFHOST_MODE，应为 1')
  for (const key of oldKeys) {
    if (legacy[key] in current)
      throw new Error('新旧变量同时存在，请检查 ' + key)
    source = source.replace(
      new RegExp('^([ \\t]*(?:export[ \\t]+)?)' + key + '(?=[ \\t]*=)', 'gm'),
      '$1' + legacy[key],
    )
  }
  return source
}

const source =
  original === undefined || !original.trim() ? template : migrate(original)
const env = parseEnv(source)
const changes = new Map()

function fill(key, value) {
  changes.set(key, value)
  env[key] = value
}

for (const key of [
  'POSTGRES_PASSWORD',
  'APP_DB_PASSWORD',
  'OBSERVABILITY_DB_PASSWORD',
]) {
  if (!env[key]?.trim() || env[key] === defaults[key])
    fill(key, randomBytes(24).toString('hex'))
}
if (!env.BACKEND_SECRET?.trim())
  fill('BACKEND_SECRET', randomBytes(32).toString('hex'))
if (!env.BACKEND_ENCRYPTION_KEY?.trim())
  fill('BACKEND_ENCRYPTION_KEY', randomBytes(32).toString('base64'))

if (selfhost) {
  if (!env.SELFHOST_MODE) fill('SELFHOST_MODE', '1')
} else {
  for (const [key, password] of [
    ['DATABASE_URL', 'APP_DB_PASSWORD'],
    ['OBSERVABILITY_DATABASE_URL', 'OBSERVABILITY_DB_PASSWORD'],
  ]) {
    const url =
      env[key]?.trim() ||
      defaults[key].replace(':5432/', ':' + (env.POSTGRES_PORT || '5432') + '/')
    const updated = url.replace(
      defaults[password],
      encodeURIComponent(env[password]),
    )
    if (updated !== url || !env[key]?.trim()) fill(key, updated)
  }
}
for (const [key, value] of Object.entries(defaults)) {
  if (!(key in env)) fill(key, value)
}

// 只修改需要补值的赋值行，保留引号、行尾注释和原换行符。
const pending = new Map(changes)
let output = source.replace(
  /^([ \t]*(?:export[ \t]+)?(\w+)[ \t]*=[ \t]*)(.*)$/gm,
  (line, prefix, key, tail) => {
    if (!pending.has(key)) return line
    const value = pending.get(key)
    pending.delete(key)
    const match = tail.match(/^(["'`]?)(.*?)\1([ \t]*(?:#.*)?)$/)
    const [, quote, , comment] = match
    return (
      prefix +
      quote +
      value +
      quote +
      (comment.startsWith('#') ? ' ' : '') +
      comment
    )
  },
)
const newline = source.includes('\r\n') ? '\r\n' : '\n'
if (pending.size && output && !output.endsWith('\n')) output += newline
for (const [key, value] of pending) output += key + '=' + value + newline

if (output !== original) {
  const parsed = parseEnv(output)
  for (const [key, value] of Object.entries(env)) {
    if (parsed[key] !== value)
      throw new Error('无法安全更新 .env，请检查变量 ' + key)
  }
  const temp = '.env.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, output, { mode: 0o600, flag: 'wx' })
    renameSync(temp, '.env')
  } finally {
    rmSync(temp, { force: true })
  }
  console.log('.env 已初始化，已补齐 ' + changes.size + ' 项配置。')
} else {
  console.log('.env 无需更新。')
}
