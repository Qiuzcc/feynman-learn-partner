import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { checkDependencies } from './dependency-graph'

function scan(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'web-graph-'))
  try {
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          moduleResolution: 'bundler',
          paths: { '@/*': ['./src/*'] },
        },
      }),
    )
    for (const [file, contents] of Object.entries(files)) {
      const path = join(root, 'src', file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, contents)
    }
    return checkDependencies(root).join('\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

it('traces type imports, re-exports and dynamic imports through index files', () => {
  const result = scan({
    'lib/a.ts': "import type { B } from '@/lib/b'",
    'lib/b/index.ts': "export type { B } from '../c'",
    'lib/c.ts': "export type B = typeof import('./d')",
    'lib/d.ts': "\nvoid import('./a')",
  })
  expect(result).toContain('文件循环')
  expect(result).toContain('lib/d.ts:2')
  expect(result).toContain('lib/b/index.ts')
})

it('detects a feature cycle even if no individual file is cyclic', () => {
  const result = scan({
    'features/a/view.ts': "import '../b/data'",
    'features/b/view.ts': "import '../c/data'",
    'features/c/view.ts': "import '../a/data'",
    'features/a/data.ts': '',
    'features/b/data.ts': '',
    'features/c/data.ts': '',
  })
  expect(result).toContain('模块循环')
  expect(result).toContain('features/b/view.ts:1')
  expect(result).not.toContain('文件循环')
})

it('reports the chat cycle and the offending direction separately', () => {
  const result = scan({
    'features/chat/components/view.tsx': "import '../messages/history'",
    'features/chat/messages/history.ts':
      "import type { Page } from '../components/paging'",
    'features/chat/components/paging.ts': '',
  })
  expect(result).toContain('chat 目录循环')
  expect(result).toContain('禁止')
  expect(result).toContain('messages/history.ts:1')
})

it.each([
  ['lib/api', 'features/chat/messages/model'],
  ['components/ui', 'features/settings/model'],
  ['components/assistant-ui/elements/thread', 'features/chat/messages/model'],
  [
    'components/assistant-ui/elements/composer',
    'features/settings/models/use-model-options',
  ],
  ['features/settings/model', 'features/chat/messages/model'],
  ['features/knowledge-doc/api', 'features/chat/messages/model'],
  ['features/chat/components/view', 'app/shell'],
  ['features/chat/messages/model', 'features/chat/conversations/api'],
  ['features/chat/runtime/slot', 'features/chat/new-folder/model'],
])('rejects a single forbidden edge from %s to %s', (from, to) => {
  expect(
    scan({ [from + '.ts']: "export * from '@/" + to + "'", [to + '.ts']: '' }),
  ).toContain('禁止')
})

it('ignores test imports and treats routing as composition while checking real file cycles', () => {
  const files = {
    'app/router.ts': "import '../routeTree.gen'",
    'routeTree.gen.ts': "import './routes/home'",
    'routes/home.ts': "import '../app/shell'",
    'app/shell.tsx': "import '../features/chat/pages/view'",
    'features/chat/pages/view.tsx': "import '../runtime/slot'",
    'features/chat/runtime/slot.ts': "import '@/lib/utils'",
    'lib/utils.ts': '',
    'lib/utils.test.ts': "import '../app/router'",
    'test/router.ts': "import '../app/router'",
  }
  expect(scan(files)).toBe('')
  expect(scan({ ...files, 'app/shell.tsx': "import './router'" })).toContain(
    '文件循环',
  )
})

it('does not silently drop unresolved local code or mistake assets for code', () => {
  expect(scan({ 'lib/a.ts': "import './styles.css'" })).toBe('')
  expect(scan({ 'lib/a.ts': "import '@/missing'" })).toContain('lib/a.ts:1')
})

it('follows JavaScript implementations even when declarations exist next to them', () => {
  expect(
    scan({
      'lib/entry.ts': "import './origin.mjs'",
      'lib/origin.d.mts': 'export declare const origin: string',
      'lib/origin.mjs': "import './entry'",
    }),
  ).toContain('文件循环')
})

it('prevents test helpers from becoming a production dependency', () => {
  expect(
    scan({
      'lib/a.ts': "import '@/test/router'",
      'test/router.ts': '',
    }),
  ).toContain('禁止引用测试')
})
