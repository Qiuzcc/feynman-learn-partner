import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, _electron } from 'playwright'
import { credentials, startFixture } from './fixture.ts'

const script = fileURLToPath(
  new URL('../../../desktop/scripts/identity.smoke.cjs', import.meta.url),
)
const profile = await mkdtemp(join(tmpdir(), 'identity-'))
const pageServer = createServer((_, res) => res.end('<!doctype html>')).listen(
  0,
  '127.0.0.1',
)
await once(pageServer, 'listening')
const origin = `http://127.0.0.1:${pageServer.address().port}`
let f, browser, desktop
async function action(page, path, body) {
  return page.evaluate(
    async ({ api, path, body }) => {
      const r = await fetch(api + path, {
        credentials: 'include',
        signal: AbortSignal.timeout(10000),
        ...(body && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      })
      if (path === '/identity-stream' && r.ok)
        return {
          status: r.status,
          stream: r.headers
            .get('content-type')
            ?.startsWith('text/event-stream'),
          events: await r.text(),
        }
      if (path === '/identity' && r.ok)
        return { status: r.status, ...(await r.json()) }
      return { status: r.status }
    },
    { api: f.url, path, body },
  )
}
async function check(page, status, id) {
  const result = await action(page, '/identity')
  const stream = await action(page, '/identity-stream')
  assert.equal(result.status, status)
  assert.equal(stream.status, status)
  if (status === 200) {
    assert.ok(id && result.userId === id && result.resourceId === id)
    assert.ok(
      stream.stream && stream.events === `data: ${id}\n\ndata: done\n\n`,
    )
  }
}
try {
  f = await startFixture(true, [origin, 'app://mastra-shell'])
  browser = await chromium.launch({
    channel: process.env.IDENTITY_BROWSER_CHANNEL,
  })
  const web = await browser.newPage()
  await web.goto(origin)
  desktop = await _electron.launch({
    executablePath: createRequire(script)('electron'),
    args: [script, `--user-data-dir=${profile}`],
    timeout: 20000,
  })
  const app = await desktop.firstWindow({ timeout: 15000 })
  await app.waitForURL('app://mastra-shell/index.html')
  console.log(
    'Chromium',
    browser.version(),
    'Electron',
    await desktop.evaluate(() => process.versions.electron),
  )
  for (const source of [
    origin,
    'app://mastra-shell',
    'https://untrusted.invalid',
  ]) {
    const response = await fetch(f.url + '/auth/sign-up/email', {
      method: 'OPTIONS',
      headers: {
        Origin: source,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    })
    const trusted = source !== 'https://untrusted.invalid'
    assert.equal(
      response.headers.get('access-control-allow-origin'),
      trusted ? source : null,
    )
    if (trusted)
      assert.equal(
        response.headers.get('access-control-allow-credentials'),
        'true',
      )
  }
  const input = credentials()
  f.emails.add(input.email)
  const denied = await fetch(f.url + '/auth/sign-up/email', {
    method: 'POST',
    headers: {
      Origin: 'https://untrusted.invalid',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  })
  assert.equal(denied.status, 403)
  for (const page of [web, app]) await check(page, 401)
  assert.equal((await action(web, '/auth/sign-up/email', input)).status, 200)
  assert.equal((await action(app, '/auth/sign-in/email', input)).status, 200)
  const { userId } = await action(web, '/identity')
  const rows = await f.pools.appPool.query(
    'select id from auth.session where user_id=$1',
    [userId],
  )
  assert.equal(rows.rowCount, 2)
  for (const page of [web, app]) {
    const cookies = await page.context().cookies(f.url)
    assert.ok(
      cookies.some(
        c =>
          c.name.endsWith('session_token') &&
          c.httpOnly &&
          c.secure &&
          c.sameSite === 'None',
      ),
    )
    await page.reload()
    await check(page, 200, userId)
  }
  await f.restart()
  await check(web, 200, userId)
  await check(app, 200, userId)
  assert.equal(
    (await action(web, '/auth/revoke-other-sessions', {})).status,
    200,
  )
  await check(app, 401)
  await check(web, 200, userId)
  assert.equal((await action(web, '/auth/sign-out', {})).status, 200)
  await check(web, 401)
  console.log('两端预检、独立会话、刷新、重启、HTTP/SSE、撤销和退出通过')
} finally {
  pageServer.close()
  await Promise.allSettled([desktop?.close(), browser?.close()])
  await f?.close()
  await rm(profile, { recursive: true, force: true })
}
