import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadPrompt } from './load-prompt'

const localFixture = fileURLToPath(
  new URL('./__test-local__.md', import.meta.url),
)
const tempDirs: string[] = []

afterEach(() => {
  rmSync(localFixture, { force: true })
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('loadPrompt', () => {
  it('reads markdown next to the module and trims trailing whitespace', () => {
    writeFileSync(localFixture, 'prompt body\n\n')

    expect(loadPrompt('__test-local__')).toBe('prompt body')
  })

  it('falls back to cwd/src/mastra/prompts when module-relative file is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prompts-'))
    tempDirs.push(dir)
    mkdirSync(join(dir, 'src/mastra/prompts'), { recursive: true })
    writeFileSync(join(dir, 'src/mastra/prompts/__test-cwd__.md'), 'from cwd')
    vi.spyOn(process, 'cwd').mockReturnValue(dir)

    expect(loadPrompt('__test-cwd__')).toBe('from cwd')
  })

  it('throws with the prompt name and candidate paths when nothing is found', () => {
    expect(() => loadPrompt('__missing__')).toThrow(/__missing__/)
    expect(() => loadPrompt('__missing__')).toThrow(/src\/mastra\/prompts/)
  })
})