import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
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
import { pattern, roles, snapshot, plan } from './plan.mjs'

const root = 'artifacts/releases'
const configs = ['compose.production.yaml', 'compose.https.yaml', 'release.sh']
const [action, version, option, baseline] = process.argv.slice(2)
const target = join(root, version || '')
const legacy = 'feynman-release-v1'
const format = 'feynman-release-v2'
const image = (role, tag) => 'feynman-' + role + ':' + tag
const tar = role => role + '.tar.gz'

function files(meta) {
  const archives = meta.format === legacy ? ['images.tar.gz'] : roles.map(tar)
  return [...archives, ...configs, 'manifest.json']
}

async function sums(dir, meta) {
  const lines = []
  for (const file of files(meta)) {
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
  const meta = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  if (
    ![legacy, format].includes(meta.format) ||
    meta.version !== tag ||
    meta.platform !== 'linux/amd64' ||
    !Number.isFinite(Date.parse(meta.createdAt)) ||
    !Array.isArray(meta.images) ||
    meta.images.length !== roles.length ||
    !roles.every((role, i) => {
      const ref = meta.images[i]
      if (typeof ref !== 'string') return false
      const source = ref.split(':')[1]
      return (
        pattern.test(source) &&
        ref === image(role, source) &&
        (meta.format !== legacy || source === tag)
      )
    })
  )
    throw Error('归档版本或镜像不匹配')
  if (
    (await readdir(dir)).length !== files(meta).length + 1 ||
    !(await lstat(join(dir, 'SHA256SUMS'))).isFile() ||
    (await readFile(join(dir, 'SHA256SUMS'), 'utf8')) !==
      (await sums(dir, meta))
  )
    throw Error('归档校验失败 ' + tag)
  return meta
}

function build(role, tag) {
  const web = role === 'web'
  execFileSync(
    'docker',
    [
      'buildx',
      'build',
      '--load',
      '--platform',
      'linux/amd64',
      '-t',
      image(role, tag),
      '-f',
      'docker/selfhost/' + (web ? 'web' : 'agent') + '.Dockerfile',
      ...(web ? [] : ['--target', role === 'agent' ? 'runtime' : 'migrate']),
      '.',
    ],
    { stdio: ['ignore', 2, 2] },
  )
}

function save(dir, file, refs) {
  execFileSync(
    'bash',
    [
      '-o',
      'pipefail',
      '-c',
      'docker save "$@" | gzip -1 > "$0"',
      file,
      ...refs,
    ],
    { cwd: dir, stdio: ['ignore', 2, 2] },
  )
}

async function create(meta, changed, previous) {
  await mkdir(root, { recursive: true })
  if ((await readdir(root)).includes(version))
    throw Error('归档已存在，拒绝覆盖')
  const tmp = await mkdtemp(join(root, '.packing-'))
  try {
    for (const file of configs)
      await copyFile(
        file === 'release.sh' ? 'docker/production/release.sh' : file,
        join(tmp, file),
      )
    if (meta.format === legacy) save(tmp, 'images.tar.gz', meta.images)
    else {
      // 固化完整镜像引用，回退时不需要解析旧版本之间的链式依赖。
      const path = join(tmp, configs[0])
      let yaml = await readFile(path, 'utf8')
      for (const [i, role] of roles.entries()) {
        const marker = image(role, '${RELEASE_TAG:?Set RELEASE_TAG}')
        if (!yaml.includes(marker))
          throw Error('生产 Compose 缺少镜像占位符 ' + role)
        yaml = yaml.replace(marker, meta.images[i])
        if (changed.includes(role)) save(tmp, tar(role), [meta.images[i]])
        else
          await copyFile(
            join(previous, tar(role)),
            join(tmp, tar(role)),
            constants.COPYFILE_FICLONE,
          )
      }
      await writeFile(path, yaml)
    }
    await writeFile(
      join(tmp, 'manifest.json'),
      JSON.stringify(meta, null, 2) + '\n',
    )
    await writeFile(join(tmp, 'SHA256SUMS'), await sums(tmp, meta))
    await rename(tmp, target)
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

function manifest() {
  return {
    format: legacy,
    version,
    createdAt: new Date().toISOString(),
    platform: 'linux/amd64',
    images: roles.map(role => image(role, version)),
  }
}

async function loadBaseline(tag, inputs) {
  if (!tag)
    throw Error('服务器没有成功发布基准，首次发布请执行 pnpm run deploy all。')
  if (!pattern.test(tag)) throw Error('无效服务器基准')
  const dir = join(root, tag)
  let meta
  try {
    meta = await verify(dir, tag)
  } catch (error) {
    const reason = error.code === 'ENOENT' ? '归档或文件缺失' : '归档校验失败'
    throw Error(
      `服务器版本 ${tag} 的本地${reason}。请从备份恢复 ${dir} 后重试，或确认后执行 pnpm run deploy all。`,
    )
  }
  if (
    meta.format !== format ||
    !Object.keys(inputs).every(key => /^[a-f0-9]{64}$/.test(meta.inputs?.[key]))
  )
    throw Error(
      `版本 ${tag} 的归档没有有效的构建输入，无法增量发布。请执行 pnpm run deploy all 建立新基准。`,
    )
  return meta
}

// stdout 是 deploy.sh 的传输清单，构建日志只写 stderr。
async function publish() {
  const before = snapshot()
  const base = option === 'all' ? null : await loadBaseline(baseline, before)
  if (base) {
    const changes = Object.keys(before).filter(
      k => before[k] !== base.inputs[k],
    )
    console.error(`基准版本 ${baseline}，变更组 ${changes.join('、') || '无'}`)
  }
  const {
    build: changed,
    inputs,
    configure,
  } = plan(option, before, base?.inputs)
  if (!changed.length && !configure) return
  const services = changed.filter(r => r !== 'migrate')
  const scope = !configure && services.length === 1 ? services[0] : 'both'
  console.error(
    `构建镜像 ${changed.join('、') || '无'}，应用范围 ${scope === 'both' ? 'agent、web' : scope}，数据库迁移${changed.includes('migrate') ? '执行' : '跳过'}`,
  )
  for (const role of changed) build(role, version)
  if (JSON.stringify(snapshot()) !== JSON.stringify(before))
    throw Error('构建过程中输入已变化，请重试')
  const meta = {
    ...manifest(),
    format,
    inputs,
    images: roles.map((r, i) =>
      changed.includes(r) ? image(r, version) : base.images[i],
    ),
  }
  await create(meta, changed, base && join(root, base.version))
  await verify(target, version)
  console.log([scope, ...changed.map(tar)].join(' '))
}
async function prune(keep) {
  const previous = []
  for (const tag of await readdir(root)) {
    if (!pattern.test(tag) || tag === version) continue
    const path = join(root, tag)
    try {
      previous.push({
        path,
        time: Date.parse((await verify(path, tag)).createdAt),
      })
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

async function main() {
  if (action === 'build') {
    for (const role of roles) build(role, 'local-verify')
    return
  }
  if (!pattern.test(version || '')) throw Error('请指定完整的发布版本号')
  if (action === 'publish') return publish()
  if (action === 'create') await create(manifest())
  else if (!['restore', 'verify', 'prune'].includes(action))
    throw Error('未知归档操作')
  const meta = await verify(target, version)
  if (action === 'restore') {
    console.log(
      'both ' +
        (meta.format === legacy ? 'images.tar.gz' : roles.map(tar).join(' ')),
    )
    return
  }
  console.log('归档校验通过 ' + target)
  if (action === 'prune') {
    if (!/^[1-9][0-9]{0,5}$/.test(option)) throw Error('无效的归档保留数量')
    await prune(Number(option))
  }
}
try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
