import { existsSync, mkdirSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export function findProjectRoot(start: string = process.cwd()): string {
  let current = resolve(start)

  while (true) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current
    const parent = dirname(current)
    if (parent === current) return resolve(start)
    current = parent
  }
}

export function resolveStorageUrl(
  rawUrl: string,
  projectRoot: string = findProjectRoot(),
): string {
  if (!rawUrl.startsWith('file:')) return rawUrl

  const filePath = rawUrl.slice('file:'.length)
  const absolutePath = isAbsolute(filePath)
    ? filePath
    : resolve(projectRoot, filePath)

  mkdirSync(dirname(absolutePath), { recursive: true })
  return `file:${absolutePath}`
}
