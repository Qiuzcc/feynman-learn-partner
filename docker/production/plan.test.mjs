import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { snapshot, plan } from './plan.mjs'

test('按构建输入识别工作区内容，独立记录未发布的另一端', t => {
  const root = mkdtempSync(join(tmpdir(), 'feynman-plan-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(file, value = 'x') {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), value)
  }
  const base = snapshot(root)
  const auto = () => plan('auto', snapshot(root), base)
  assert.throws(() => plan('auto', base, null))
  assert.deepEqual(plan('all', base, null).build, ['agent', 'migrate', 'web'])
  assert.throws(() => plan('web', base, null))
  for (const path of [
    'README.md',
    'docs/page.md',
    'apps/web/.env',
    'apps/web/out/app.js',
    'apps/agent/node_modules/a.js',
    'apps/web/src/.env.local',
  ])
    put(path)
  assert.deepEqual(auto().build, [])
  put('apps/web/src/button.tsx')
  assert.deepEqual(auto().build, ['web'])
  put('apps/agent/src/chat.ts')
  assert.deepEqual(auto().build, ['agent', 'web'])
  const partial = plan('web', snapshot(root), base)
  assert.deepEqual(partial.build, ['web'])
  assert.deepEqual(plan('auto', snapshot(root), partial.inputs).build, [
    'agent',
  ])
  put('apps/agent/drizzle/001.sql')
  assert.deepEqual(plan('agent', snapshot(root), base).build, [
    'agent',
    'migrate',
  ])
  assert.throws(auto, /deploy all/)
  put('packages/contracts/src/type.ts')
  assert.throws(() => plan('web', snapshot(root), base))
  assert.throws(auto, /deploy all/)
  const before = snapshot(root)
  rmSync(join(root, 'apps/web/src/button.tsx'))
  assert.deepEqual(plan('auto', snapshot(root), before).build, ['web'])
})
test('共享契约、部署配置和强制发布', () => {
  const base = {
    common: 'a',
    contracts: 'b',
    agent: 'c',
    web: 'd',
    migrate: 'e',
    config: 'f',
  }
  assert.deepEqual(plan('auto', { ...base, contracts: 'new' }, base).build, [
    'agent',
    'web',
  ])
  for (const mode of ['auto', 'web', 'agent']) {
    assert.throws(
      () => plan(mode, { ...base, common: 'new' }, base),
      /deploy all/,
    )
    assert.throws(() => plan(mode, base, { ...base, config: undefined }))
  }
  assert.deepEqual(plan('auto', { ...base, migrate: 'new' }, base).build, [
    'agent',
    'migrate',
  ])
  const config = plan('auto', { ...base, config: 'new' }, base)
  assert.deepEqual(config.build, [])
  assert.equal(config.configure, true)
  assert.deepEqual(plan('all', base, base).build, ['agent', 'migrate', 'web'])
  assert.deepEqual(plan('agent', base, base).build, ['agent'])
  assert.throws(() => plan('bad', base, base))
})
test('private map script changes rebuild both applications', t => {
  const root = mkdtempSync(join(tmpdir(), 'flp-maps-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const base = snapshot(root)
  mkdirSync(join(root, 'scripts'))
  writeFileSync(join(root, 'scripts/private-maps.mjs'), '// test')
  assert.deepEqual(plan('auto', snapshot(root), base).build, ['agent', 'web'])
})

test('Home 产物和维护说明不参与发布，源码或素材增删只发布 Web', t => {
  const root = mkdtempSync(join(tmpdir(), 'home-plan-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const base = snapshot(root)
  function add(path) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'test')
    return file
  }
  for (const path of [
    'apps/home/dist/index.html',
    'apps/home/CAPTURES.md',
    'apps/home/src/.env.local',
    'apps/home/src/private.key',
  ])
    add(path)
  assert.deepEqual(plan('auto', snapshot(root), base).build, [])
  for (const name of [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'src/release.ts',
    'src/media/report.webp',
  ]) {
    const file = add('apps/home/' + name)
    const now = snapshot(root)
    assert.deepEqual(plan('auto', now, base).build, ['web'], name)
    rmSync(file)
    assert.deepEqual(plan('auto', snapshot(root), now).build, ['web'], name)
  }
  add('.dockerignore')
  assert.throws(() => plan('auto', snapshot(root), base), /deploy all/)
})
