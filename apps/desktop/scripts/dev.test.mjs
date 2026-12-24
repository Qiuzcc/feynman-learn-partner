import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import metadata from '../package.json' with { type: 'json' }
import { macDevExecutable } from './dev.mjs'

it.runIf(process.platform === 'darwin')(
  'uses the product name in the macOS development bundle',
  ({ onTestFinished }) => {
    const cache = mkdtempSync(resolve(tmpdir(), 'desktop-dev-'))
    onTestFinished(() => rmSync(cache, { recursive: true, force: true }))
    const executable = macDevExecutable(cache)
    const plist = resolve(executable, '../../Info.plist')
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
      expect(
        execFileSync('plutil', ['-extract', key, 'raw', plist], {
          encoding: 'utf8',
        }).trim(),
      ).toBe(metadata.productName)
    }
  },
)
