import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { verifyEvidence } from './telemetry-smoke.mjs'
import { archiveMaps, lookup } from './private-maps.mjs'
test('rejects leakage, wrong target, public maps and mismatched spans', () => {
  const good = {
    target: 'web',
    modules: ['rum-browser'],
    posts: 1,
    events: [{}],
    files: ['index.js'],
    client: 'abcd',
    parent: 'abcd',
  }
  verifyEvidence(good)
  for (const change of [
    { modules: ['rum-electron'] },
    { files: ['x.js.map'] },
    { events: [{ nested: 'PRIVATE_TEST_SENTINEL' }] },
    { parent: 'xyz' },
    { off: true },
  ])
    assert.throws(() => verifyEvidence({ ...good, ...change }))
})
test('only resolve versioned local artifacts with matching digest', async t => {
  const root = await mkdtemp(join(tmpdir(), 'private-maps-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'x.js')
  await writeFile(file, 'boom()')
  await writeFile(
    file + '.map',
    JSON.stringify({
      version: 3,
      sources: ['known.ts'],
      names: [],
      mappings: 'AAAA',
    }),
  )
  const manifest = await archiveMaps(
    'web',
    'web-1234',
    [file],
    join(root, 'private'),
  )
  assert.ok(!(await readdir(root)).includes('x.js.map'))
  const entry = manifest.files[0]
  const input = {
    target: 'web',
    release: 'web-1234',
    ...entry,
    line: 1,
    column: 1,
  }
  assert.equal((await lookup(manifest, input)).originalSource, 'known.ts')
  assert.equal(await lookup(manifest, { ...input, release: 'wrong' }), null)
  assert.equal(await lookup(manifest, { ...input, digest: 'wrong' }), null)
})
