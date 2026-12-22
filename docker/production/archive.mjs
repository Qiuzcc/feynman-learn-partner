import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'

const root = 'artifacts/releases'
const pattern = /^\d{8}T\d{6}Z-[0-9a-f]{7,64}-\d+$/
const files = [
  'images.tar.gz',
  'compose.production.yaml',
  'compose.https.yaml',
  'release.sh',
  'manifest.json',
]
const [action, version] = process.argv.slice(2)
const target = join(root, version || '')
const images = imageNames(version)
const format = 'feynman-release-v1'

async function sums(dir) {
  const lines = []
  for (const file of files) {
    const path = join(dir, file)
    if (!(await lstat(path)).isFile()) throw Error('无效归档文件 ' + file)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    lines.push(hash.digest('hex') + '  ' + file + '\n')
  }
  return lines.join('')
}

async function verify(dir, tag) {
  if (!(await lstat(dir)).isDirectory()) throw Error('无效归档目录')
  const list = await readdir(dir)
  if (
    list.length !== files.length + 1 ||
    !(await lstat(join(dir, 'SHA256SUMS'))).isFile() ||
    (await readFile(join(dir, 'SHA256SUMS'), 'utf8')) !== (await sums(dir))
  )
    throw Error('归档校验失败 ' + tag)
  const meta = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  if (
    !Number.isFinite(Date.parse(meta.createdAt)) ||
    meta.format !== format ||
    meta.version !== tag ||
    meta.platform !== 'linux/amd64' ||
    JSON.stringify(meta.images) !== JSON.stringify(imageNames(tag))
  )
    throw Error('归档版本或镜像不匹配')
  return Date.parse(meta.createdAt)
}

function imageNames(tag) {
  return ['agent', 'migrate', 'web'].map(role => 'feynman-' + role + ':' + tag)
}

async function create() {
  await mkdir(root, { recursive: true })
  if ((await readdir(root)).includes(version))
    throw Error('归档已存在，拒绝覆盖')
  const tmp = await mkdtemp(join(root, '.packing-'))
  try {
    for (const file of files.slice(1, 4)) {
      await copyFile(
        file === 'release.sh' ? 'docker/production/release.sh' : file,
        join(tmp, file),
      )
    }
    execFileSync(
      'bash',
      [
        '-o',
        'pipefail',
        '-c',
        'docker save "$@" | gzip -1 > images.tar.gz',
        'save',
        ...images,
      ],
      { cwd: tmp, stdio: 'inherit' },
    )
    const meta = {
      format,
      version,
      createdAt: new Date().toISOString(),
      platform: 'linux/amd64',
      images,
    }
    await writeFile(
      join(tmp, 'manifest.json'),
      JSON.stringify(meta, null, 2) + '\n',
    )
    await writeFile(join(tmp, 'SHA256SUMS'), await sums(tmp))
    await rename(tmp, target)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

async function prune(keep) {
  const previous = []
  for (const tag of await readdir(root)) {
    if (!pattern.test(tag) || tag === version) continue
    const path = join(root, tag)
    try {
      previous.push({ path, time: await verify(path, tag) })
    } catch {
      console.warn('跳过未通过校验的目录 ' + path)
    }
  }
  // 补档旧版时按归档时间排序，保留本次及最近的完整归档。
  previous.sort((a, b) => b.time - a.time)
  for (const { path } of previous.slice(keep - 1)) {
    await rm(path, { recursive: true })
    console.log('已清理旧归档 ' + path)
  }
}

try {
  if (!pattern.test(version || '')) throw Error('请指定完整的发布版本号')
  if (action === 'create') await create()
  else if (!['verify', 'prune'].includes(action)) throw Error('未知归档操作')
  await verify(target, version)
  console.log('归档校验通过 ' + target)
  if (action === 'prune') {
    const count = process.argv[4]
    if (!/^[1-9][0-9]{0,5}$/.test(count)) throw Error('无效的归档保留数量')
    await prune(Number(count))
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
