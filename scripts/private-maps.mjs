import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, unlink, glob } from 'node:fs/promises'
import { SourceMap } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const vault = fileURLToPath(new URL('../.private-maps/', import.meta.url))
const digest = data => createHash('sha256').update(data).digest('hex')
export async function archiveMaps(target, release, files, root = vault) {
  if (
    !/^(web|renderer|desktop|agent)$/.test(target) ||
    !/^[-a-z0-9]{1,80}$/.test(release)
  )
    throw Error('Invalid artifact identity')
  const dir = join(root, target, release)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const manifest = { target, release, files: [] }
  for (const file of files) {
    const hash = digest(await readFile(file)),
      map = await readFile(file + '.map')
    const name = basename(file)
    const record = {
      name,
      digest: hash,
      map: hash + '.map',
      mapDigest: digest(map),
    }
    await writeFile(join(dir, record.map), map, { mode: 0o600 })
    await unlink(file + '.map')
    manifest.files.push(record)
  }
  if (!manifest.files.length) throw Error('Missing private maps')
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    { mode: 0o600 },
  )
  return Object.defineProperty(manifest, 'dir', { value: dir })
}
export async function lookup(manifest, input) {
  const { target, release, name, line, column } = input
  if (target !== manifest.target || release !== manifest.release) return null
  const entry = manifest.files.find(
    f => f.name === name && f.digest === input.digest,
  )
  if (!entry || !/^([a-f0-9]{64})\.map$/.test(entry.map)) return null
  const data = await readFile(
    join(manifest.dir ?? join(vault, target, release), entry.map),
  )
  if (digest(data) !== entry.mapDigest) return null
  const result = new SourceMap(JSON.parse(data)).findEntry(line - 1, column - 1)
  return result.originalSource ? result : null
}
export async function collect(target, release, dir) {
  const files = []
  for await (const file of glob('**/*.{js,mjs,cjs}.map', { cwd: dir }))
    files.push(resolve(dir, file.slice(0, -4)))
  return archiveMaps(target, release, files.sort())
}
