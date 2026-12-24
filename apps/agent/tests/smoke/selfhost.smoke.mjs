import desktopPackage from '../../../desktop/package.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  realpathSync,
  readFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { chromium, _electron } from 'playwright'
import {
  api,
  identity,
  register,
  login,
  configure,
  createMessages,
  signOut,
  waitFor,
  chromiumExecutable,
} from '../helpers/client-helpers.mjs'
import {
  root,
  settings,
  withProject,
} from '../../../../docker/selfhost/tests/fixture.mjs'

const { productName } = desktopPackage
const mode = process.env.SELFHOST_SMOKE_MODE ?? 'http'
assert.ok(['http', 'https'].includes(mode))
const secure = mode === 'https'
const domain = process.env.SELFHOST_SMOKE_DOMAIN
const cert = process.env.SELFHOST_SMOKE_CERT
const key = process.env.SELFHOST_SMOKE_KEY
const origin = secure ? 'https://' + domain : 'http://127.0.0.1:8080'
const reports = join(root, '.superpowers/phase8')
mkdirSync(reports, { recursive: true })
const report = mkdtempSync(join(reports, 'run-'))
const evidence = { mode, status: 'failed', checks: [], cleanup: false }
const cleanup = []
function check(label) {
  evidence.checks.push(label)
  console.log(label)
}
function build(dir) {
  const cwd = join(dir, 'source')
  mkdirSync(cwd)
  const archive = join(dir, 'client.tar')
  execFileSync('git', ['archive', '-o', archive, 'HEAD'], { cwd: root })
  execFileSync('tar', ['xf', archive, '-C', cwd])
  const env = { ...process.env, VITE_BACKEND_BASE_URL: origin }
  const exec = (cmd, args) =>
    execFileSync(cmd, args, { cwd, env, stdio: 'inherit' })
  exec('pnpm', [
    'install',
    '--offline',
    '--frozen-lockfile',
    '--ignore-scripts',
  ])
  exec(process.execPath, ['apps/desktop/scripts/package-resources.mjs'])
  exec('pnpm', ['--filter', 'desktop', 'build:main'])
  const out = join(dir, 'package')
  exec('pnpm', [
    '--filter',
    'desktop',
    'exec',
    'electron-builder',
    '--mac',
    'dir',
    '--publish',
    'never',
    '--config.electronDist=' +
      realpathSync(join(root, 'apps/desktop/node_modules/electron/dist')),
    '--config.directories.output=' + out,
  ])
  return join(
    out,
    process.arch === 'arm64' ? 'mac-arm64' : 'mac',
    `${productName}.app/Contents/MacOS/${productName}`,
  )
}
function prepare({ files, config, dir }) {
  const values = settings()
  files.push(
    join(root, 'compose.yaml'),
    join(root, 'docker/selfhost/tests/compose.smoke.yaml'),
  )
  if (secure) {
    values.SELFHOST_DOMAIN = domain
    const override = join(dir, 'tls.yaml')
    const file = join(dir, 'Caddyfile')
    const caddy = readFileSync(join(root, 'docker/selfhost/Caddyfile'), 'utf8')
    writeFileSync(
      file,
      caddy.replace(
        'root * /srv',
        'tls /tls/cert.pem /tls/key.pem\n\troot * /srv',
      ),
    )
    const mounts = [
      file + ':/etc/caddy/Caddyfile:ro',
      realpathSync(cert) + ':/tls/cert.pem:ro',
      realpathSync(key) + ':/tls/key.pem:ro',
    ]
    writeFileSync(
      override,
      'services:\n  web:\n    ports: !override ["127.0.0.1:80:80","127.0.0.1:443:443"]\n    volumes: ' +
        JSON.stringify(mounts) +
        '\n',
    )
    files.push(join(root, 'compose.https.yaml'), override)
  }
  writeFileSync(
    config,
    Object.entries(values)
      .map(([k, v]) => k + '=' + v)
      .join('\n') + '\n',
  )
}
async function document(page, user, threadId) {
  const send = async (path, body, status) => {
    const result = await api(page, origin, '/knowledge-docs/runs' + path, {
      method: body ? 'POST' : 'GET',
      body,
      expectedUser: user,
    })
    assert.equal(result.status, status)
    return result.body
  }
  const { runId } = await send('', { threadId }, 201)
  for (const stage of ['outline', 'document', 'saved']) {
    await waitFor(async () => {
      const { run } = await send('/' + runId, null, 200)
      return (
        run.stage === stage &&
        run.status === (stage === 'saved' ? 'success' : 'suspended')
      )
    }, stage)
    if (stage !== 'saved')
      await send(
        '/' + runId + '/resume',
        { [stage]: 'Phase 8 synthetic ' + stage },
        202,
      )
  }
}
async function cancel(page, user, id, compose) {
  const stats = () =>
    JSON.parse(
      compose(
        'exec',
        '-T',
        'provider',
        'node',
        '-e',
        "fetch('http://127.0.0.1:4113').then(r=>r.text()).then(console.log)",
      ),
    )
  const before = stats().aborted
  await page.evaluate(
    async ({ origin, user, id }) => {
      const response = await fetch(origin + '/chat/personalAssistant', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Expected-User-Id': user,
        },
        body: JSON.stringify({
          messages: [
            {
              id: crypto.randomUUID(),
              role: 'user',
              parts: [{ type: 'text', text: 'cancel' }],
            },
          ],
          memory: { thread: id },
        }),
      })
      if (!response.ok) throw Error('stream status ' + response.status)
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader()
      let data = ''
      while (!data.includes('text-delta')) {
        const chunk = await reader.read()
        if (chunk.done) throw Error('no chunk')
        data += chunk.value
      }
      await reader.cancel()
    },
    { origin, user, id },
  )
  await waitFor(() => stats().aborted > before, 'SSE cancellation', 10000)
  await waitFor(async () => {
    const result = await api(page, origin, '/chat/personalAssistant', {
      method: 'POST',
      expectedUser: user,
      body: {
        messages: [
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: 'again' }],
          },
        ],
        memory: { thread: id },
      },
    })
    if (result.status === 409) return false
    assert.equal(result.status, 200)
    return result.body.includes('text-delta')
  }, 'released thread')
}
async function smoke(p) {
  prepare(p)
  const { compose, dir } = p
  const executablePath = build(dir)
  compose('up', '--build', '-d', '--wait')
  const browser = await chromium.launch({
    executablePath: await chromiumExecutable(),
  })
  evidence.chromium = browser.version()
  let desktop
  const launch = async () => {
    desktop = await _electron.launch({
      executablePath,
      args: ['--user-data-dir=' + join(dir, 'profile')],
    })
    const page = await desktop.firstWindow()
    assert.ok(await desktop.evaluate(({ app }) => app.isPackaged))
    evidence.electron = await desktop.evaluate(() => process.versions.electron)
    await page.waitForURL('app://mastra-shell/**')
    return page
  }
  try {
    const web = await browser.newPage()
    await web.goto(origin)
    assert.equal(new URL(web.url()).origin, origin)
    if (secure) {
      assert.equal(new URL(origin).port, '')
      const redirect = await web.request.get('http://' + domain, {
        maxRedirects: 0,
      })
      assert.equal(redirect.status(), 308)
      assert.equal(new URL(redirect.headers().location).origin, origin)
    }
    for (const path of ['/studio', '/readyz', '/admin'])
      assert.equal((await web.request.get(origin + path)).status(), 404)
    assert.equal(
      (
        await web.request.get(origin + '/identity', {
          headers: { Origin: 'https://untrusted.invalid' },
        })
      ).status(),
      403,
    )
    const account = await register(web, origin, randomUUID())
    const user = await identity(web, origin)
    assert.ok(user)
    const cookies = await web.context().cookies(origin)
    assert.ok(
      cookies.some(c => c.secure && c.httpOnly && c.sameSite === 'None'),
    )
    await web.reload()
    assert.equal(await identity(web, origin), user)
    check('Web login and cookie')
    let desk = await launch()
    desk.on('response', response => {
      const { pathname } = new URL(response.url())
      if (pathname.startsWith('/auth/'))
        console.log('Desktop', pathname, response.status())
    })
    desk.on('requestfailed', request => {
      if (request.url().startsWith(origin + '/auth/'))
        console.log('Desktop auth request failed', request.failure()?.errorText)
    })
    await login(desk, origin, account.email, account.password)
    assert.equal(await identity(desk, origin), user)
    await desk.reload()
    assert.equal(await identity(desk, origin), user)
    check('Desktop login and reload')
    await configure(web, origin, user, 'http://provider:4112/v1')
    const [id, other] = await createMessages(web, origin, user, 'selfhost')
    await document(web, user, id)
    await cancel(desk, user, other, compose)
    check('Web chat, document, Desktop SSE cancellation and reuse')
    const second = await browser.newPage()
    await second.goto(origin)
    await register(second, origin, randomUUID())
    const denied = await api(
      second,
      origin,
      '/conversations/' + id + '/messages?limit=10',
      { expectedUser: await identity(second, origin) },
    )
    assert.ok([403, 404].includes(denied.status))
    await second.close()
    await desktop.close()
    desktop = undefined
    compose('stop', 'agent')
    desk = await launch()
    await desk.getByRole('main').getByRole('alert').waitFor()
    compose('up', '-d', '--wait')
    await desk.getByRole('button', { name: '重新连接' }).click()
    await desk
      .getByRole('button', { name: account.name, exact: true })
      .waitFor()
    assert.equal(await identity(desk, origin), user)
    assert.equal(await identity(web, origin), user)
    await signOut(desk, origin, 'app://mastra-shell')
    await signOut(web, origin)
    check('Isolation, reconnect and logout')
  } finally {
    await desktop?.close()
    await browser.close()
  }
}
console.log('Report', report)
try {
  if (secure && !(domain && cert && key)) {
    evidence.status = 'unverified'
    evidence.reason = 'Requires trusted local DNS and certificate'
    process.exitCode = 2
  } else {
    if (secure) {
      assert.match(domain, /^[a-zA-Z0-9.-]+$/)
      assert.ok(
        (await lookup(domain, { all: true })).every(
          a => a.address === '127.0.0.1',
        ),
      )
    }
    evidence.origin = origin
    await withProject({ after: fn => cleanup.push(fn) }, smoke)
    evidence.status = 'passed'
  }
} finally {
  try {
    for (const fn of cleanup.reverse()) await fn()
    evidence.cleanup = true
  } finally {
    writeFileSync(
      join(report, 'result.json'),
      JSON.stringify(evidence, null, 2),
    )
  }
}
