import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

import { findProjectRoot } from '../storage-url'

const FALLBACK_SLUG = 'knowledge-doc'
const MAX_SLUG_CHARACTERS = 80
const DEFAULT_DOCS_DIR = './data/knowledge-docs'

export function slugifyTitle(title: string): string {
  const cleaned = title
    .replace(/[\u0000-\u001f/\\:*?"<>|]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')

  const slug = Array.from(cleaned).slice(0, MAX_SLUG_CHARACTERS).join('')
  return slug.length > 0 ? slug : FALLBACK_SLUG
}

export function writeKnowledgeDoc(
  dir: string,
  title: string,
  document: string,
): { filePath: string; fileName: string } {
  mkdirSync(dir, { recursive: true })

  const slug = slugifyTitle(title)
  let fileName = `${slug}.md`
  let suffix = 2
  while (existsSync(join(dir, fileName))) {
    fileName = `${slug}-${suffix}.md`
    suffix += 1
  }

  const filePath = join(dir, fileName)
  writeFileSync(filePath, document, 'utf8')
  return { filePath, fileName }
}

export function resolveKnowledgeDocsDir(
  raw?: string,
  projectRoot: string = findProjectRoot(),
): string {
  const value = raw ?? DEFAULT_DOCS_DIR
  return isAbsolute(value) ? value : resolve(projectRoot, value)
}
