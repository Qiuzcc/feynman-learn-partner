import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { findProjectRoot, resolveStorageUrl } from './storage-url'

const directories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'mastra-storage-url-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map(directory => rm(directory, { recursive: true, force: true })),
  )
})

describe('findProjectRoot', () => {
  it('finds the pnpm workspace root from a nested runtime directory', async () => {
    const root = await temporaryDirectory()
    await writeFile(
      join(root, 'pnpm-workspace.yaml'),
      'packages:\n  - apps/*\n',
    )
    const nested = join(root, 'apps', 'agent', '.mastra', 'output')
    await mkdir(nested, { recursive: true })

    expect(findProjectRoot(nested)).toBe(root)
  })
})

describe('resolveStorageUrl', () => {
  it('resolves a relative file URL from the project root and creates its parent', async () => {
    const root = await temporaryDirectory()

    const resolved = resolveStorageUrl('file:./data/mastra.db', root)

    expect(resolved).toBe(`file:${join(root, 'data', 'mastra.db')}`)
    expect(existsSync(join(root, 'data'))).toBe(true)
  })

  it('keeps an absolute file URL and creates its parent', async () => {
    const root = await temporaryDirectory()
    const database = join(root, 'nested', 'mastra.db')

    expect(resolveStorageUrl(`file:${database}`, root)).toBe(`file:${database}`)
    expect(existsSync(join(root, 'nested'))).toBe(true)
  })

  it.each([':memory:', 'libsql://example.turso.io'])(
    'leaves %s unchanged',
    raw => {
      expect(resolveStorageUrl(raw, '/unused')).toBe(raw)
    },
  )
})
