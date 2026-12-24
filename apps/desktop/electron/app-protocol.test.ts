import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { resolveStaticFile } from './app-protocol'

const root = join(tmpdir(), 'webroot')

describe('resolveStaticFile', () => {
  it('maps the root to index.html', () => {
    expect(resolveStaticFile(root, '/')).toBe(join(root, 'index.html'))
  })

  it('maps nested assets as-is', () => {
    expect(resolveStaticFile(root, '/_next/static/chunks/a.js')).toBe(
      join(root, '_next/static/chunks/a.js'),
    )
  })

  it('ignores query strings', () => {
    expect(resolveStaticFile(root, '/_next/static/chunks/a.js?v=1')).toBe(
      join(root, '_next/static/chunks/a.js'),
    )
  })

  it('decodes spaces and non-ascii file names', () => {
    expect(
      resolveStaticFile(root, '/%E7%AC%94%E8%AE%B0/%E6%96%87%E6%A1%A3.md'),
    ).toBe(join(root, '笔记/文档.md'))
  })

  it('falls back to index.html for extension-less paths', () => {
    expect(resolveStaticFile(root, '/some/route')).toBe(
      join(root, 'index.html'),
    )
  })

  it('rejects traversal attempts', () => {
    expect(resolveStaticFile(root, '/../secret.txt')).toBeNull()
    expect(resolveStaticFile(root, '/%2e%2e/secret.txt')).toBeNull()
    expect(resolveStaticFile(root, '/a/../../secret.txt')).toBeNull()
  })
})
