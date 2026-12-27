import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
export function verifyEvidence({
  target,
  modules,
  posts,
  events,
  files,
  client,
  parent,
  off,
}) {
  assert.deepEqual(
    modules,
    off ? [] : [target === 'web' ? 'rum-browser' : 'rum-electron'],
  )
  assert.ok(!files.some(file => file.endsWith('.map')))
  assert.ok(!JSON.stringify(events).includes('PRIVATE_TEST_SENTINEL'))
  if (off)
    assert.deepEqual(
      [posts, events.length, client, parent],
      [0, 0, undefined, undefined],
    )
  else {
    assert.ok(posts && events.length && client)
    assert.equal(parent, client)
  }
}
export async function runScenario(target, switches) {
  const { exercise } = await import('../apps/web/scripts/telemetry.browser.mjs')
  const evidence = await exercise(target, switches)
  verifyEvidence(evidence)
  return {
    target,
    off: evidence.off,
    modules: evidence.modules,
    posts: evidence.posts,
    events: evidence.events.length,
    linked: !!evidence.parent,
  }
}
async function verifyBuild(target, dir) {
  const files = await readdir(dir, { recursive: true })
  assert.ok(!files.some(f => f.endsWith('.map')))
  const release = (await readFile(join(dir, 'build-id'), 'utf8')).trim()
  const manifest = JSON.parse(
    await readFile(join('.private-maps', target, release, 'manifest.json')),
  )
  assert.equal(manifest.release, release)
  assert.ok(manifest.files.length)
  if (target === 'web' || target === 'renderer') {
    const content = (
      await Promise.all(
        files
          .filter(f => f.endsWith('.js'))
          .map(f => readFile(join(dir, f), 'utf8')),
      )
    ).join('')
    assert.equal(content.includes('ArmsEventBridge'), target === 'renderer')
    assert.equal(content.includes('uploadBlankImage'), target === 'web')
    assert.ok(!content.includes('ARMS_LICENSE_KEY'))
  }
}
async function smoke() {
  const env = {
    ...process.env,
    VITE_BACKEND_BASE_URL: 'http://127.0.0.1:4111',
    TELEMETRY_ENABLED: 'false',
  }
  const build = (pkg, cmd, overrides = {}) =>
    execFileSync('pnpm', ['--filter', pkg, cmd], {
      env: { ...env, ...overrides },
      stdio: 'pipe',
    })
  for (const target of ['0', '1']) {
    execFileSync(process.execPath, ['scripts/telemetry.dev.mjs'], {
      cwd: 'apps/web',
      env: { ...env, DESKTOP_BUILD: target },
      stdio: ['ignore', 'inherit', 'inherit'],
    })
  }
  build('agent', 'build')
  execFileSync(
    process.execPath,
    ['apps/agent/tests/smoke/apm-native.mjs', 'all'],
    {
      stdio: 'inherit',
      timeout: 120000,
    },
  )
  const { checkBootstrap, checkSampling } =
    await import('../apps/agent/tests/smoke/telemetry.smoke.mjs')
  await checkBootstrap()
  await checkSampling()
  execFileSync(
    process.execPath,
    ['apps/agent/tests/smoke/telemetry-export.mjs'],
    {
      env: {},
      timeout: 10000,
      stdio: 'inherit',
    },
  )
  execFileSync(process.execPath, ['apps/agent/tests/smoke/retelling-apm.mjs'], {
    stdio: 'inherit',
  })
  await verifyBuild('agent', 'apps/agent/dist')
  build('web', 'build', { VITE_BACKEND_BASE_URL: '' })
  await verifyBuild('web', 'apps/web/out')
  for (const off of [true, false])
    console.log(await runScenario('web', { off }))
  for (const fault of [404, 429, 'abort', 'timeout'])
    console.log(fault, await runScenario('web', { mode: 'cloud', fault }))
  build('web', 'build:desktop')
  await verifyBuild('renderer', 'apps/web/out')
  for (const off of [true, false])
    console.log(await runScenario('renderer', { off }))
  build('desktop', 'build:main')
  await verifyBuild('desktop', 'apps/desktop/dist')
  const { checkDesktop } =
    await import('../apps/desktop/scripts/telemetry.smoke.mjs')
  await checkDesktop()
  await checkDesktop(true)
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await smoke()
