import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  resolveKnowledgeDocsDir,
  slugifyTitle,
  writeKnowledgeDoc,
} from './knowledge-doc-file'

describe('slugifyTitle', () => {
  it('keeps CJK and alphanumerics, strips illegal characters, folds whitespace', () => {
    expect(slugifyTitle('你好 世界/Deep\\Seek:?*')).toBe('你好-世界DeepSeek')
  })

  it('falls back to knowledge-doc for empty or fully illegal titles', () => {
    expect(slugifyTitle('')).toBe('knowledge-doc')
    expect(slugifyTitle('///')).toBe('knowledge-doc')
    expect(slugifyTitle('   ')).toBe('knowledge-doc')
  })

  it('truncates to 80 characters', () => {
    expect(slugifyTitle('长'.repeat(100))).toBe('长'.repeat(80))
  })
})

describe('writeKnowledgeDoc', () => {
  it('writes the document and returns absolute path inside dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kd-'))
    const { filePath, fileName } = writeKnowledgeDoc(
      dir,
      '标题',
      '# 标题\n正文',
    )

    expect(fileName).toBe('标题.md')
    expect(isAbsolute(filePath)).toBe(true)
    expect(dirname(filePath)).toBe(dir)
    expect(readFileSync(filePath, 'utf8')).toBe('# 标题\n正文')
  })

  it('increments suffix on name collisions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kd-'))
    writeKnowledgeDoc(dir, '标题', 'a')
    const second = writeKnowledgeDoc(dir, '标题', 'b')
    const third = writeKnowledgeDoc(dir, '标题', 'c')

    expect(second.fileName).toBe('标题-2.md')
    expect(third.fileName).toBe('标题-3.md')
    expect(readFileSync(second.filePath, 'utf8')).toBe('b')
  })

  it('creates missing directories recursively', () => {
    const base = mkdtempSync(join(tmpdir(), 'kd-'))
    const dir = join(base, 'nested', 'docs')
    const { filePath } = writeKnowledgeDoc(dir, '标题', 'x')

    expect(existsSync(filePath)).toBe(true)
  })

  it('never escapes the target dir for hostile titles', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kd-'))
    const { filePath, fileName } = writeKnowledgeDoc(
      dir,
      '../../etc/passwd',
      'x',
    )

    expect(dirname(filePath)).toBe(dir)
    expect(fileName).not.toContain('/')
    expect(fileName).not.toContain('..')
  })
})

describe('resolveKnowledgeDocsDir', () => {
  it('defaults to data/knowledge-docs under project root', () => {
    expect(resolveKnowledgeDocsDir(undefined, '/root')).toBe(
      '/root/data/knowledge-docs',
    )
  })

  it('keeps absolute paths untouched', () => {
    expect(resolveKnowledgeDocsDir('/abs/docs')).toBe('/abs/docs')
  })

  it('resolves relative paths against project root', () => {
    expect(resolveKnowledgeDocsDir('./x', '/root')).toBe('/root/x')
  })
})
