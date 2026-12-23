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
for (const [key, value] of Object.entries(defaults)) {
  if (/^BACKEND_PUBLIC_.*_API_KEY$/.test(key) && value)
    throw new Error('请保持模板中的公共服务密钥为空')
}
const target = selfhost ? '.env.selfhost' : '.env'
const file = lstatSync(target, { throwIfNoEntry: false })
if (file && !file.isFile())
  throw new Error(target + ' 不是普通文件，已停止初始化')
const original = file ? readFileSync(target, 'utf8') : undefined
const source = original?.trim() ? original : template
const env = parseEnv(source)
const markers = source
  .split(/\r?\n/)
  .filter(line => /^[ \t]*(?:export[ \t]+)?SELFHOST_MODE[ \t]*[=:]/.test(line))
if (
  selfhost
    ? markers.length !== 1 ||
      markers[0].trim() !== 'SELFHOST_MODE=1' ||
      env.SELFHOST_MODE !== '1'
    : 'SELFHOST_MODE' in env
) {
  throw new Error(target + ' 与初始化模式不符，请检查 SELFHOST_MODE')
}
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

if (!selfhost) {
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
// parseEnv 的键遍历顺序不保证与模板一致。按原文顺序补充缺失项。
for (const [, key] of template.matchAll(/^(\w+)=/gm)) {
  if (!(key in env)) fill(key, defaults[key])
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
for (const [key, value] of pending) {
  // 文件末尾可能有其他配置的注释，避免将它们归到新增的公共变量。
  if (
    key.startsWith('BACKEND_PUBLIC_') &&
    /(?:^|\n)[ \t]*#[^\n]*\n$/.test(output)
  )
    output += newline
  output += key + '=' + value + newline
}

// 将注释和赋值行作为一个整体。只整理连续的公共服务配置，不跨越其他变量。
function syncPublicServices(text) {
  // 注释掉的其他配置（如 # BACKEND_LISTEN_PORT=...）也划分区块。
  const fields =
    /^((?:[ \t]*#(?![ \t]*\w+[ \t]*=)[^\r\n]*\r?\n)*)([ \t]*(?:export[ \t]+)?(BACKEND_PUBLIC_\w+)[ \t]*=[^\r\n]*)/gm
  const schema = new Map()
  for (const match of template.matchAll(fields)) {
    const [, notes, , key] = match
    schema.set(key, {
      comments: notes.trimEnd().split(/\r?\n/).filter(Boolean),
      startsGroup: /\n\r?\n$/.test(template.slice(0, match.index)),
    })
  }

  const entries = [...text.matchAll(fields)].filter(m => schema.has(m[3]))
  // 重复定义和跨行值不适合按行移动，保持原有解析语义。
  const seen = new Set()
  for (const [, , line, key] of entries) {
    if (seen.has(key) || parseEnv(line)[key] !== env[key]) return text
    seen.add(key)
  }

  let result = ''
  let cursor = 0
  const block = new Map()
  for (const [i, match] of entries.entries()) {
    const [raw, notes, line, key] = match
    if (!block.size) result += text.slice(cursor, match.index)
    block.set(key, { notes, line })
    cursor = match.index + raw.length
    const next = entries[i + 1]
    if (next && !text.slice(cursor, next.index).trim()) continue

    for (const [name, { comments, startsGroup }] of schema) {
      const field = block.get(name)
      if (!field) continue
      const existing = new Set(field.notes.split(/\r?\n/).map(s => s.trim()))
      const missing = comments.filter(note => !existing.has(note))
      if (result && !result.endsWith('\n')) result += newline
      if (startsGroup && result && !result.endsWith(newline + newline))
        result += newline
      result += field.notes
      if (missing.length) result += missing.join(newline) + newline
      result += field.line
    }
    block.clear()
  }
  return result + text.slice(cursor)
}

const ordered = syncPublicServices(output)
const updatedPublic = ordered !== output
output = ordered

if (output !== original) {
  const parsed = parseEnv(output)
  for (const [key, value] of Object.entries(env)) {
    if (parsed[key] !== value)
      throw new Error('无法安全更新 ' + target + '，请检查变量 ' + key)
  }
  const temp = target + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, output, { mode: 0o600, flag: 'wx' })
    renameSync(temp, target)
  } finally {
    rmSync(temp, { force: true })
  }
  if (changes.size)
    console.log(target + ' 已初始化，已补齐 ' + changes.size + ' 项配置。')
  if (updatedPublic) console.log(target + ' 已按模板整理公共服务配置及注释。')
} else {
  console.log(target + ' 无需更新。')
}
