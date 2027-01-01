import {
  chromiumExecutable,
  waitFor,
  api,
  identity,
  readOwner,
  login,
  register,
  configure,
  streamText,
  createMessages,
  accountTab,
  signOut,
} from '../helpers/client-helpers.mjs'
import desktopPackage from '../../../desktop/package.json' with { type: 'json' }
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, realpathSync } from 'node:fs'
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createListener } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, _electron } from 'playwright'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { databaseEnv, testContainer } from '../helpers/postgres.ts'
import { createDatabasePools } from '../../src/db/pools.ts'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { startProviders } from '../helpers/providers.ts'

const { productName } = desktopPackage
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const desktopRoot = resolve(root, 'apps/desktop')
const work = await mkdtemp(join(tmpdir(), 'client-smoke-'))
const profile = join(work, 'userData')
let bundle
const runs = resolve(
  root,
  '.superpowers/sdd/2026-12-17-phase-7-postgres-cutover/client-smoke',
)
await mkdir(runs, { recursive: true })
const artifacts = await mkdtemp(join(runs, 'run-'))
console.log('Client smoke evidence', artifacts)
const evidence = {
  startedAt: new Date().toISOString(),
  versions: {},
  scenarios: {},
}
const shell = 'app://mastra-shell'
const databases = []
const serviceEmail = 'client-' + randomUUID() + '@example.com'
const servicePassword = randomUUID()
const blocked = []
const errors = []
let container
let firstService

const children = new Set()
const servers = new Set()
const pages = new Set()
let browser, desktop, providers
const negativeMode = process.env.CLIENT_SMOKE_NEGATIVE === '1'

function log(scenario, result) {
  evidence.scenarios[scenario] = result
  console.log(`${scenario}: ${JSON.stringify(result)}`)
}

function command(bin, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(bin, args, {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...options,
    })
    children.add(child)
    let output = ''
    child.stdout.on('data', chunk => {
      output = (output + chunk).slice(-65536)
    })
    child.stderr.on('data', chunk => {
      output = (output + chunk).slice(-65536)
    })
    child.once('error', reject)
    child.once('exit', code => {
      children.delete(child)
      if (code === 0) resolvePromise(output)
      else reject(new Error(`${bin} exited ${code}: ${output}`))
    })
  })
}

async function serve(directory, host, port, backend) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(
        new URL(request.url, 'http://local').pathname,
      )
      if (pathname === '/favicon.ico') {
        response.writeHead(204)
        response.end()
        return
      }
      if (pathname === '/rum-config.json') {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ enabled: false }))
        return
      }
      if (
        backend &&
        /^\/(auth|guest-sessions|public-services|identity|settings|retellings|knowledge-docs|knowledge-workflow|conversations|chat|context|suggestions)(\/|$)/.test(
          pathname,
        )
      ) {
        const controller = new AbortController()
        request.on('aborted', () => controller.abort())
        response.on('close', () => {
          if (!response.writableEnded) controller.abort()
        })
        const upstream = await fetch(backend + request.url, {
          method: request.method,
          headers: {
            ...request.headers,
            host: new URL(backend).host,
            // 模拟 Caddy 覆盖来源地址。Web 和直连的 Electron 各自使用固定的游客建号额度。
            'x-guest-client-ip': '192.0.2.1',
          },
          body: ['GET', 'HEAD'].includes(request.method)
            ? undefined
            : Readable.toWeb(request),
          duplex: 'half',
          redirect: 'manual',
          signal: controller.signal,
        })
        const headers = Object.fromEntries(upstream.headers)
        delete headers['content-length']
        delete headers['content-encoding']
        delete headers['set-cookie']
        for (const cookie of upstream.headers.getSetCookie())
          response.appendHeader('set-cookie', cookie)
        response.writeHead(upstream.status, headers)
        if (upstream.body) {
          response.flushHeaders()
          await pipeline(Readable.fromWeb(upstream.body), response, {
            signal: controller.signal,
          })
        } else response.end()
        return
      }
      const relative = pathname.replace(/^\/+/, '') || 'index.html'
      const file = resolve(directory, relative)
      if (
        !file.startsWith(resolve(directory) + '/') &&
        file !== resolve(directory, 'index.html')
      )
        throw new Error('path')
      const types = {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2',
        '.png': 'image/png',
      }
      let body
      try {
        body = await readFile(file)
      } catch (error) {
        if (error.code !== 'ENOENT' || extname(file)) throw error
        body = await readFile(resolve(directory, 'index.html'))
        response.setHeader('content-type', 'text/html')
      }
      const payload =
        file.endsWith('.html') || !extname(file)
          ? body.toString().replaceAll('./assets/', '/assets/')
          : body
      response.writeHead(200, {
        'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'text/html',
      })
      response.end(payload)
    } catch (error) {
      if (response.destroyed) return
      if (error.name !== 'AbortError')
        console.error('Proxy', error.name, error.code)
      if (response.headersSent) {
        response.end()
        return
      }
      response.writeHead(404)
      response.end('Not found')
    }
  })
  servers.add(server)
  server.listen(port, host)
  await once(server, 'listening')
  return `http://${host}:${server.address().port}`
}

async function freePort() {
  const listener = createListener().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const port = listener.address().port
  await new Promise((resolve, reject) =>
    listener.close(error => (error ? reject(error) : resolve())),
  )
  return port
}

// 只在经 testContainer 核对的 5433 测试实例中创建本次运行独占的数据库。
async function createService(stage) {
  const name = 'client_' + randomBytes(10).toString('hex')
  await command('docker', [
    'exec',
    container,
    'createdb',
    '-U',
    'postgres',
    '-O',
    'feynman_app',
    name,
  ])
  databases.push(name)
  const url = new URL(databaseEnv.DATABASE_URL)
  url.pathname = '/' + name
  const dbEnv = { ...databaseEnv, DATABASE_URL: url.href }
  const pools = createDatabasePools(dbEnv)
  try {
    await migrate(pools.db, {
      migrationsFolder: join(root, 'apps/agent/drizzle'),
    })
  } finally {
    await pools.close()
  }
  const base = 'http://127.0.0.1:' + (await freePort())
  const webHost = stage === 'S1' ? '127.0.0.1' : 'localhost'
  const port = stage === 'S1' ? 3101 : 3102
  const webBase = 'http://' + webHost + ':' + port
  const env = {
    ...process.env,
    ...dbEnv,
    NODE_ENV: 'test',
    BACKEND_BASE_URL: base,
    BACKEND_ORIGINS: [base, webBase, shell].join(','),
    BACKEND_SECRET: randomBytes(32).toString('hex'),
    BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    BACKEND_REGISTRATION_OPEN: 'true',
    BACKEND_TRUSTED_PROXY: 'caddy',
    BACKEND_DEEPSEEK_BASE_URL: new URL(providers.url).origin,
  }
  const requests = []
  async function start() {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'tests/helpers/client-smoke-server.mjs'],
      {
        cwd: resolve(root, 'apps/agent'),
        env,
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      },
    )
    children.add(child)
    child.on('message', event => {
      if (event.blocked) blocked.push('backend')
      else requests.push(event)
    })
    await waitFor(async () => {
      if (child.exitCode !== null) assert.fail(stage + ' 后端退出')
      try {
        return (await fetch(base + '/identity')).status === 401
      } catch {
        return false
      }
    }, stage + ' 后端就绪')
    return child
  }
  return { base, webBase, webHost, port, dbEnv, requests, start }
}

async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const ended = once(child, 'exit')
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000)
    try {
      await ended
    } finally {
      clearTimeout(timer)
    }
  }
  children.delete(child)
}

async function buildClients(service, stage) {
  const env = { ...process.env, VITE_BACKEND_BASE_URL: service.base }
  await command(
    process.execPath,
    ['apps/desktop/scripts/package-resources.mjs'],
    { env },
  )
  await command('pnpm', ['--filter', 'desktop', 'build:main'], { env })
  const output = join(work, stage)
  await command(
    'pnpm',
    [
      '--filter',
      'desktop',
      'exec',
      'electron-builder',
      '--mac',
      stage === 'S2' ? 'dmg' : 'dir',
      '--publish',
      'never',
      '--config.electronDist=' +
        realpathSync(join(desktopRoot, 'node_modules/electron/dist')),
      '--config.directories.output=' + output,
    ],
    { env },
  )
  bundle = join(output, `mac-arm64/${productName}.app`)
  assert.ok(existsSync(join(bundle, 'Contents/Resources/app.asar')))
  await command('pnpm', ['--filter', 'web', 'build'], {
    env: { ...process.env, VITE_BACKEND_BASE_URL: service.webBase },
  })
  await serve(
    join(root, 'apps/web/out'),
    service.webHost,
    service.port,
    service.base,
  )
}

function monitorPage(page, base) {
  page.setDefaultTimeout(15000)
  pages.add(page)
  page.once('close', () => pages.delete(page))
  page.on('pageerror', error => errors.push(error.name))
  page.on('request', request => {
    const url = new URL(request.url())
    if (['data:', 'blob:', 'about:'].includes(url.protocol)) return
    if (url.protocol === 'app:' && url.hostname === 'mastra-shell') return
    if (
      url.origin !== base ||
      /^\/(api|knowledge-workflow)(\/|$)/.test(url.pathname)
    ) {
      blocked.push('browser')
      void page.close().catch(() => {})
    }
  })
  return page
}

async function position(page, base, userId) {
  return page.evaluate(
    key => localStorage.getItem(key),
    JSON.stringify([base, userId, 'thread']),
  )
}

async function assertGuest(page, base) {
  await page.getByRole('button', { name: '游客', exact: true }).waitFor()
  await page.waitForLoadState('networkidle')
  const owner = await readOwner(page, base)
  assert.equal(owner?.kind, 'anonymous')
  assert.ok(owner.userId)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert.equal(await position(page, base, owner.userId), null)
  return owner.userId
}
async function visibleMessages(page) {
  return page.locator('[data-slot="aui_thread-content"]').innerText()
}

async function desktopLaunch(base) {
  const executablePath = join(bundle, `Contents/MacOS/${productName}`)
  assert.ok(existsSync(executablePath), '缺少真实 Desktop 安装产物')
  desktop = await _electron.launch({
    executablePath,
    args: [`--user-data-dir=${profile}`],
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
    timeout: 30000,
  })
  const page = await desktop.firstWindow({ timeout: 30000 })
  const versions = await desktop.evaluate(() => ({
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
  }))
  evidence.versions.electron = versions.electron
  evidence.versions.electronNode = versions.node
  evidence.versions.macOS = spawnSync('sw_vers', ['-productVersion'], {
    encoding: 'utf8',
  }).stdout.trim()
  evidence.versions.arch = process.arch
  console.log(`ELECTRON ${JSON.stringify({ ...versions, packaged: true })}`)
  assert.equal(await desktop.evaluate(({ app }) => app.isPackaged), true)
  monitorPage(page, base)

  await page.waitForURL('app://mastra-shell/**')
  return page
}

async function visual(page, name) {
  await page.screenshot({ path: join(artifacts, `${name}.png`), scale: 'css' })
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  )
  assert.equal(overflow, false, `${name} 页面横向溢出`)
}

async function guest(client, service, stage, registerAccount) {
  const { page, base, kind } = client
  const traffic = () =>
    service.requests.filter(r => r.desktop === (kind === 'Desktop'))
  const guestId = await assertGuest(page, base)
  const draft = stage + '-' + kind + '-draft'
  const box = page.getByLabel('消息输入框')
  await box.fill(draft)
  await page.getByRole('button', { name: '游客', exact: true }).click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await box.inputValue(), draft)
  if (kind === 'Web') {
    await page.getByRole('button', { name: '切换到浅色主题' }).click()
    await visual(page, stage + '-guest-light')
    await page.setViewportSize({ width: 960, height: 640 })
    if (
      !(await page.evaluate(() =>
        document.documentElement.classList.contains('dark'),
      ))
    ) {
      await page
        .getByTestId('sidebar-bottom')
        .getByRole('button')
        .nth(1)
        .click()
    }
    await page.waitForFunction(() =>
      document.documentElement.classList.contains('dark'),
    )
    await visual(page, stage + '-guest-dark-narrow')
    await page.getByRole('button', { name: '收起会话栏' }).click()
    await page.getByRole('button', { name: '展开会话栏' }).waitFor()
    await visual(page, stage + '-guest-collapsed')
    await page.getByRole('button', { name: '展开会话栏' }).click()
    await page.setViewportSize({ width: 1200, height: 800 })
  }
  const guestRequests = traffic().length
  assert.ok(guestRequests > 0, '未捕获游客工作区请求')
  assert.ok(
    traffic().every(r => r.owner === guestId),
    '游客请求归属',
  )
  const before = providers.calls.length
  const account = await register(
    page,
    base,
    servicePassword,
    registerAccount ? serviceEmail : undefined,
  )
  const user = await identity(page, base)
  assert.ok(user)
  assert.notEqual(user, guestId)
  await page.getByRole('button', { name: account.name, exact: true }).waitFor()
  assert.equal(await box.inputValue(), '', '游客草稿不得转入会员工作区')
  await waitFor(() => traffic().length > guestRequests, kind + ' 首次会员请求')
  const owners = traffic()
    .slice(guestRequests)
    .map(r => r.owner)
  const expected = negativeMode ? 'isolated-negative-owner' : user
  assert.equal(owners[0], expected, '首个会员请求归属')
  assert.ok(owners.every(owner => owner === user))
  assert.equal(providers.calls.length, before, '登录不得自动发送')
  const footer = page.getByTestId('sidebar-bottom')
  for (const name of [account.name, /切换到.*主题/, '设置']) {
    await footer
      .getByRole('button', { name, exact: true })
      .click({ trial: true })
  }
  await visual(page, stage + '-' + kind + '-long-name')
  log(stage + '-V1-' + kind, {
    guestRequests,
    firstOwnerVerified: true,
    draftKeptOnCancel: true,
    draftClearedOnSwitch: true,
    loginDidNotSend: true,
  })
  return { ...account, user }
}

async function changeAccount(client, account, stage) {
  const { page, base, home, kind } = client
  const name = stage + '-' + kind + '-昵称'
  await accountTab(page, base, home)
  await page.getByLabel('昵称', { exact: true }).fill(name)
  await page.getByRole('button', { name: '保存设置', exact: true }).click()
  await page.getByRole('button', { name, exact: true }).waitFor()
  await page.getByRole('button', { name: '修改密码' }).click()
  await page.getByLabel('当前密码', { exact: true }).fill(account.password)
  await page
    .getByLabel('新密码', { exact: true })
    .fill(account.password + '-new')
  await page
    .getByLabel('确认新密码', { exact: true })
    .fill(account.password + '-new')
  await page.getByRole('button', { name: '确认修改' }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  account.password += '-new'
  account.name = name
  await page.reload()
  await page.getByRole('button', { name, exact: true }).waitFor()
  assert.equal(await identity(page, base), account.user)
  await visual(page, stage + '-' + kind + '-account')
}

async function verifyRevocation(client, account) {
  const { page, base } = client
  assert.equal(await identity(page, base), null, '改密撤销另一端')
  await page.goto(client.home + '/')
  const guestId = await assertGuest(page, base)
  await page.getByRole('button', { name: '游客', exact: true }).click()
  await page.getByLabel('邮箱').fill(account.email)
  await page.getByLabel('密码', { exact: true }).fill('wrong-password')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '登录', exact: true })
    .click()
  await page.getByRole('dialog').getByRole('alert').waitFor()
  assert.equal(await identity(page, base), guestId)
  await page.keyboard.press('Escape')
  await login(page, base, account.email, account.password)
  assert.equal(await identity(page, base), account.user)
}

async function settingsConflict(winner, stale, name) {
  for (const { page, home } of [winner, stale]) {
    await page.goto(home + '/#/settings/models')
    await page.getByRole('button', { name: '编辑 smoke-model' }).click()
    assert.equal(
      await page.getByLabel('API Key', { exact: true }).inputValue(),
      '',
    )
    assert.ok(
      !(await page.locator('body').innerText()).includes(
        'smoke-secret-not-exported',
      ),
    )
  }
  for (const { page } of [winner, stale]) {
    await page
      .getByLabel('模型名称')
      .fill(page === winner.page ? name : 'stale')
    const response = page.waitForResponse(
      res =>
        res.url().includes('/settings/models/') &&
        res.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: '保存', exact: true }).click()
    const result = await response
    assert.match(result.request().headers()['if-match'], /^"\d+"$/)
    assert.equal(result.status(), page === winner.page ? 200 : 409)
    if (page === winner.page)
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  await stale.page.getByRole('alert').waitFor()
  await stale.page.getByRole('button', { name: '重新加载' }).click()
  await stale.page.getByText(name).first().waitFor()
}

async function restart(client) {
  const previous = desktop.process().pid
  await desktop.close()
  client.page = await desktopLaunch(client.base)
  assert.notEqual(desktop.process().pid, previous)
}

async function assertSelected(client, user, id, title) {
  const { page, base } = client
  await waitFor(
    async () => (await position(page, base, user)) === id,
    '当前主体选中位置',
  )
  const nav = page.getByRole('navigation', { name: '会话列表' })
  const selected = nav.locator('[aria-current="page"]')
  await waitFor(
    async () =>
      (await selected.count()) === 1 && (await selected.innerText()) === title,
    '选中会话标题',
  )
  await waitFor(
    async () => (await visibleMessages(page)).includes(title),
    '选中会话消息归属',
  )
  assert.equal(new URL(page.url()).hash, '#/chat/' + id)
}

async function realChat(client, marker) {
  const { page } = client
  const before = providers.searchCalls
  const box = page.getByLabel('消息输入框')
  await box.fill(marker + '-joint-search')
  const finished = page.waitForResponse(
    r =>
      r.url().endsWith('/chat/personalAssistant') &&
      r.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '发送消息' }).click()
  const response = await finished
  assert.equal(response.status(), 200)
  assert.ok(streamText(await response.text()).includes('reply:smoke-model'))
  assert.ok(providers.searchCalls > before, '本轮搜索替身调用')
  await waitFor(
    async () =>
      (await visibleMessages(page))
        .split(marker + '-joint-search')
        .at(1)
        ?.includes('reply:smoke-model'),
    '本轮搜索回复',
  )
}

async function interruptStream(client, logout) {
  const { page, base, home } = client
  const before = providers.abortedStreams
  const started = providers.streamCalls
  providers.setChunkDelay(1800)
  try {
    const marker = randomUUID()
    await page.getByLabel('消息输入框').fill(marker)
    await page.getByRole('button', { name: '发送消息' }).click()
    await waitFor(() => providers.streamCalls > started, '上游收到本轮请求')
    await waitFor(
      async () =>
        (await visibleMessages(page)).split(marker).at(1)?.includes('reply:'),
      '流结束前看到增量',
    )
    assert.ok(providers.active > 0)
    if (logout) await signOut(page, base, home)
    else await page.getByRole('button', { name: /停止生成|取消发送/ }).click()
    await waitFor(() => providers.abortedStreams > before, '上游确认中断', 6000)
    await waitFor(() => providers.active === 0, '流已释放')
  } finally {
    providers.setChunkDelay(0)
  }
}

async function documentFlow(client, user, id) {
  const { page, base } = client
  await page.getByLabel('消息输入框').fill('/')
  await page.getByRole('option', { name: /^生成知识文档/ }).click()
  const confirm = page.getByRole('button', { name: '确认并继续' })
  await confirm.waitFor({ timeout: 30000 })
  const runs = async () =>
    (
      await api(page, base, '/knowledge-docs/runs?threadId=' + id, {
        expectedUser: user,
      })
    ).body.runs
  const [run] = await runs()
  const history = await api(
    page,
    base,
    '/conversations/' + id + '/messages?limit=50',
    { expectedUser: user },
  )
  assert.ok(
    run.hasAnchor &&
      history.body.messages.some(m => m.id === run.anchorMessageId),
  )
  const box = page.getByLabel('消息输入框')
  assert.ok(await box.isEditable())
  await box.fill('/')
  const command = page.getByRole('option', { name: /^生成知识文档/ })
  await command.waitFor()
  assert.ok(await command.isDisabled())
  assert.ok(await page.getByRole('button', { name: '发送消息' }).isDisabled())
  await box.press('Escape')
  await box.clear()
  await page.getByRole('button', { name: '打开大纲' }).click()
  await confirm.click({ trial: true })
  assert.deepEqual(
    (await runs()).map(item => item.runId),
    [run.runId],
  )
  await page.reload()
  await confirm.waitFor()
  assert.equal((await runs())[0].runId, run.runId)
  await confirm.click()
  await page
    .getByRole('button', { name: '保存到知识库' })
    .click({ timeout: 30000 })
  await page.getByRole('link', { name: '在知识库中打开' }).first().waitFor()
  const saved = await runs()
  assert.equal(saved.length, 1)
  assert.equal(saved[0].runId, run.runId)
  assert.equal(saved[0].status, 'success')
  return run.runId
}

async function cancelDocumentFlow(client, user, id) {
  const { page, base } = client
  const box = page.getByLabel('消息输入框')
  const send = page.getByRole('button', { name: '发送消息' })
  const card = page.locator('[data-slot="knowledge-doc-exchange"]').last()
  const discard = card.getByRole('button', { name: '放弃生成' })
  for (const edited of [false, true]) {
    await box.fill('/')
    await page.getByRole('option', { name: /^生成知识文档/ }).click()
    await card
      .getByRole('button', { name: '确认并继续' })
      .waitFor({ timeout: 30000 })
    if (edited) {
      const editor = page.locator('aside .ProseMirror[contenteditable="true"]')
      await editor.click()
      assert.equal(
        await page
          .locator('aside')
          .getByRole('button', { name: '放弃生成' })
          .count(),
        0,
      )
      await page.keyboard.insertText('补充大纲')
      // 不等自动保存，立即在卡片上放弃也需要确认。
      await discard.click()
      await page.getByRole('button', { name: '继续编辑' }).click()
      await waitFor(async () => {
        const result = await api(
          page,
          base,
          '/knowledge-docs/runs?threadId=' + id,
          { expectedUser: user },
        )
        return result.body.runs[0].draft?.includes('补充大纲')
      }, '文档编辑已保存')
    }
    await box.fill('待发送的草稿')
    assert.ok(await send.isDisabled())
    await discard.click()
    if (edited) {
      await page.getByRole('button', { name: '继续编辑' }).click()
      await discard.click()
      await page
        .getByRole('dialog')
        .getByRole('button', { name: '放弃生成' })
        .click()
    }
    await waitFor(() => send.isEnabled(), '放弃后恢复发送')
    assert.equal(await box.inputValue(), '待发送的草稿')
    const response = page.waitForResponse(
      r =>
        r.url().endsWith('/chat/personalAssistant') &&
        r.request().method() === 'POST',
    )
    await send.click()
    assert.equal((await response).status(), 200)
    await (await response).finished()
    await page.reload()
    await page
      .getByText(/知识文档 · 已放弃/)
      .first()
      .waitFor()
  }
}

async function delayedTab(web, a) {
  const tab = monitorPage(await browser.newPage(), web.base)
  // 在应用脚本注册处理器之前拦住身份通知，保持旧表单，Cookie 仍由真实站点共享。
  await tab.addInitScript(() => {
    const Native = BroadcastChannel
    window.BroadcastChannel = class extends Native {
      constructor(name) {
        super(name)
        if (name.startsWith('identity:'))
          this.addEventListener('message', event => {
            window.delayed = (window.delayed || 0) + 1
            event.stopImmediatePropagation()
          })
      }
    }
    window.addEventListener(
      'storage',
      e => {
        if (e.key?.startsWith('pending-sign-out:')) e.stopImmediatePropagation()
      },
      true,
    )
    document.addEventListener(
      'visibilitychange',
      e => e.stopImmediatePropagation(),
      true,
    )
  })
  await tab.goto(web.home + '/#/settings/account')
  await tab.getByLabel('昵称', { exact: true }).fill('stale-write')
  assert.equal(await identity(tab, web.base), a.user)
  return async b => {
    await tab.waitForFunction(() => window.delayed > 0)
    const snapshot = async () =>
      (await api(web.page, web.base, '/auth/get-session')).body.user
    const before = await snapshot()
    assert.equal(before.id, b.user)
    const read = await api(tab, web.base, '/settings', { expectedUser: a.user })
    assert.equal(read.status, 409)
    assert.equal(read.body.error, 'identity_changed')
    const response = tab.waitForResponse(r =>
      r.url().endsWith('/auth/update-user'),
    )
    await tab.getByRole('button', { name: '保存设置', exact: true }).click()
    const conflict = await response
    assert.equal(conflict.request().headers()['x-expected-user-id'], a.user)
    assert.equal(conflict.status(), 409)
    assert.equal((await conflict.json()).error, 'identity_changed')
    await tab.getByRole('button', { name: b.name, exact: true }).waitFor()
    assert.deepEqual(await snapshot(), before)
    await tab.close()
  }
}

async function switchUsers(client, a, b, id, title, runId) {
  const { page, base, home } = client
  const checkTab = client.kind === 'Web' ? await delayedTab(client, a) : null
  // 暂存真实的文档列表响应。退出时旧请求应被取消，B 不得接收它。
  const held = Promise.withResolvers()
  const release = Promise.withResolvers()
  const done = Promise.withResolvers()
  const pattern = /\/knowledge-docs(?:\?|$)/
  await page.route(
    pattern,
    async route => {
      const response = await route.fetch()
      held.resolve(response)
      await release.promise
      try {
        await route.fulfill({ response })
      } finally {
        done.resolve()
      }
    },
    { times: 1 },
  )
  let cancelled = false
  const onFailure = request => {
    if (pattern.test(request.url())) cancelled = true
  }
  page.on('requestfailed', onFailure)
  await page.goto(home + '/#/knowledge')
  const list = await Promise.race([
    held.promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('等待文档请求超时')), 7000).unref(),
    ),
  ])
  assert.equal(list.status(), 200)
  assert.ok((await list.json()).documents.length)
  await signOut(page, base, home)
  await waitFor(() => cancelled, '旧文档请求被取消', 5000)
  page.off('requestfailed', onFailure)
  await login(page, base, b.email, b.password)
  assert.equal(await identity(page, base), b.user)
  release.resolve()
  await done.promise
  if (checkTab) await checkTab(b)
  const read = path => api(page, base, path, { expectedUser: b.user })
  assert.deepEqual((await read('/settings')).body.models, [])
  assert.deepEqual((await read('/knowledge-docs')).body.documents, [])
  assert.equal((await read('/knowledge-docs/runs/' + runId)).status, 404)
  assert.equal((await read('/conversations/' + id + '/messages')).status, 404)
  await page.goto(home + '/#/chat/' + id)
  await page.reload()
  await page.waitForURL('**/#/chat/new')
  assert.ok(!(await page.locator('body').innerText()).includes(title))
  assert.notEqual(await position(page, base, b.user), id)
  await signOut(page, base, home)
  await login(page, base, a.email, a.password)
  // 不能通过显式传入旧线程 ID 来证明自动恢复。
  await page.goto(home + '/')
  await page.reload()
  await assertSelected(client, a.user, id, title)
}

async function deletePair(client, user, ids, marker) {
  const { page, home } = client
  for (const [i, id] of ids.entries()) {
    await page.goto(home + '/#/chat/' + id)
    await page.reload()
    const title = marker + (i === 0 ? '-甲' : '-乙')
    await assertSelected(client, user, id, title)
    const deleted = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        r.url().endsWith('/conversations/' + id),
    )
    await page
      .getByRole('button', { name: '打开 ' + title, exact: true })
      .hover()
    await page
      .getByRole('button', { name: '会话操作 ' + title, exact: true })
      .click()
    await page.getByRole('menuitem', { name: '删除', exact: true }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: '删除' })
      .click()
    assert.equal((await deleted).status(), 204)
    if (i === 0) await assertSelected(client, user, ids[1], marker + '-乙')
  }
  await page.waitForURL('**/#/chat/new')
  assert.equal(await page.getByRole('button', { name: /^打开 / }).count(), 0)
  assert.ok(!(await page.locator('body').innerText()).includes(marker + '-乙'))
}

async function verifyOldService(client, a) {
  const { page, base, home } = client
  assert.notEqual(a.user, firstService.user)
  assert.equal(await position(page, base, a.user), null)
  const read = path => api(page, base, path, { expectedUser: a.user })
  assert.deepEqual((await read('/settings')).body.models, [])
  assert.deepEqual((await read('/knowledge-docs')).body.documents, [])
  assert.deepEqual((await read('/conversations')).body.conversations, [])
  assert.equal(
    (await read('/conversations/' + firstService.id + '/messages')).status,
    404,
  )
  await page.goto(home + '/#/chat/' + firstService.id)
  await page.reload()
  await page.waitForURL('**/#/chat/new')
  assert.notEqual(await position(page, base, a.user), firstService.id)
  assert.ok(!(await page.locator('body').innerText()).includes('S1-retain'))
}

async function pendingLogout(client, account, b) {
  const { page, base, home, kind } = client
  const peer =
    kind === 'Web' ? monitorPage(await browser.newPage(), base) : null
  if (peer) {
    await peer.goto(home + '/')
    await peer
      .getByRole('button', { name: account.name, exact: true })
      .waitFor()
  }
  await accountTab(page, base, home)
  await page.context().setOffline(true)
  await page.getByRole('button', { name: '退出登录' }).click()
  const locked = async p => {
    await p.getByRole('button', { name: '重试退出' }).waitFor()
    assert.equal(
      await p.getByRole('button', { name: account.name, exact: true }).count(),
      0,
    )
    assert.equal(
      await p.getByRole('navigation', { name: '会话列表' }).count(),
      0,
    )
  }
  await locked(page)
  if (peer) await locked(peer)
  await page.context().setOffline(false)
  if (peer) await page.reload()
  else await restart(client)
  await locked(client.page)
  if (peer) {
    const replacement = await api(peer, base, '/auth/sign-in/email', {
      method: 'POST',
      body: { email: b.email, password: b.password },
    })
    assert.equal(replacement.status, 200)
    assert.equal(await identity(peer, base), b.user)
  }
  const posted =
    !peer &&
    client.page.waitForResponse(
      r =>
        r.url().endsWith('/auth/sign-out') && r.request().method() === 'POST',
    )
  await client.page.getByRole('button', { name: '重试退出' }).click()
  if (posted) assert.ok((await posted).ok())
  if (peer) {
    await client.page
      .getByRole('button', { name: b.name, exact: true })
      .waitFor()
    assert.equal(await identity(client.page, base), b.user)
    await peer.close()
    await signOut(client.page, base, home)
  }
  await client.page.getByRole('button', { name: '游客', exact: true }).waitFor()
  assert.equal((await readOwner(client.page, base))?.kind, 'anonymous')
  await client.page
    .getByRole('status')
    .filter({ hasText: '正在退出' })
    .waitFor({ state: 'hidden' })
  await login(client.page, base, account.email, account.password)
}

async function inspectDesktopProcesses(base) {
  const pid = desktop.process().pid
  const result = spawnSync('ps', ['-Ao', 'pid=,ppid=,comm='], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 0)
  const rows = result.stdout.split('\n').flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)
    return match
      ? [
          {
            pid: Number(match[1]),
            parent: Number(match[2]),
            executable: match[3],
          },
        ]
      : []
  })
  assert.ok(rows.some(row => row.pid === pid))
  const tree = new Set([pid])
  for (const parent of tree)
    for (const row of rows) if (row.parent === parent) tree.add(row.pid)
  assert.ok(tree.size > 1, '未捕获 Electron 子进程')
  const descendants = rows.filter(row => row.pid !== pid && tree.has(row.pid))
  assert.equal(
    descendants.filter(row =>
      /(^|\/)(node|agent|mastra)(\s|$)/i.test(row.executable),
    ).length,
    0,
  )
  const ports = spawnSync(
    'lsof',
    ['-nP', '-a', '-p', [...tree].join(','), '-iTCP', '-sTCP:LISTEN', '-Fpn'],
    { encoding: 'utf8' },
  )
  assert.ok(ports.status === 0 || (ports.status === 1 && !ports.stderr))
  const records = ports.stdout.trim().split('\n').filter(Boolean)
  const listeners = records.filter(value => value.startsWith('n'))
  assert.ok(
    records
      .filter(value => value.startsWith('p'))
      .every(value => value === 'p' + pid),
  )
  assert.ok(
    listeners.length <= 2 &&
      listeners.every(
        line =>
          /^n127\.0\.0\.1:\d+$/.test(line) &&
          !line.endsWith(':' + new URL(base).port),
      ),
  )
  return {
    descendants: descendants.length,
    agentChildren: 0,
    mainLoopbackListeners: listeners.length,
  }
}

async function verifyPackage() {
  const resources = 'Contents/Resources/'
  const builder = createRequire(
    realpathSync(
      join(desktopRoot, 'node_modules/electron-builder/package.json'),
    ),
  )
  const asar = createRequire(builder.resolve('app-builder-lib'))(
    '@electron/asar',
  )
  const images = (await readdir(join(work, 'S2'))).filter(name =>
    name.endsWith('.dmg'),
  )
  assert.equal(images.length, 1)
  const dmg = join(work, 'S2', images[0])
  const volume = join(work, 'volume')
  await command('hdiutil', [
    'attach',
    '-nobrowse',
    '-readonly',
    '-mountpoint',
    volume,
    dmg,
  ])
  const installed = join(volume, `${productName}.app`)
  try {
    const digest = async path =>
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex')
    const webFiles = await readdir(join(bundle, resources, 'web'), {
      recursive: true,
      withFileTypes: true,
    })
    const files = [
      `Contents/MacOS/${productName}`,
      resources + 'app.asar',
      ...webFiles
        .filter(f => f.isFile())
        .map(f => join(f.parentPath, f.name).slice(bundle.length + 1)),
    ]
    assert.ok(files.includes(resources + 'web/index.html'))
    for (const file of files)
      assert.equal(
        await digest(join(installed, file)),
        await digest(join(bundle, file)),
      )
    const entries = asar.listPackage(join(installed, resources, 'app.asar'))
    const required = [
      '/package.json',
      '/dist',
      '/dist/build-id',
      '/dist/main.cjs',
      '/dist/preload.cjs',
      '/node_modules',
      '/node_modules/@arms',
    ]
    for (const entry of required) assert.ok(entries.includes(entry), entry)
    // 主进程外置的 RUM SDK 和它的核心库是仅有的运行时依赖。
    const unexpected = entries.filter(
      entry =>
        !required.includes(entry) &&
        !/^\/node_modules\/@arms\/rum-(core|electron)(\/|$)/.test(entry),
    )
    assert.deepEqual(unexpected, [], '安装包包含非预期文件')
    assert.ok(
      entries.includes('/node_modules/@arms/rum-electron/dist/index.cjs'),
    )
    assert.ok(entries.includes('/node_modules/@arms/rum-core/package.json'))
    assert.ok(!entries.some(entry => entry.endsWith('.map')))
    const extras = await readdir(join(installed, resources))
    assert.ok(
      !extras.some(file =>
        /agent|mastra|postgres|libsql|\.db$|node_modules/i.test(file),
      ),
    )
    log('V6-package', {
      dmgHash: await digest(dmg),
      compared: files.length,
      archiveEntries: entries.length,
      agentBundled: false,
    })
  } finally {
    await command('hdiutil', ['detach', volume])
  }
}

async function verifyDelivery(desk, service, backend, a) {
  await desktop.close()
  desktop = undefined
  await stop(backend)
  desk.page = await desktopLaunch(desk.base)
  const page = desk.page
  const offlinePage = page.getByRole('main')
  await offlinePage.getByRole('alert').waitFor()
  await visual(page, 'S2-V6-offline')
  const offline = await inspectDesktopProcesses(desk.base)
  const restarted = await service.start()
  await offlinePage.getByRole('button', { name: '重新连接' }).click()
  await page.getByRole('button', { name: a.name, exact: true }).waitFor()
  assert.equal(await identity(page, desk.base), a.user)
  const online = await inspectDesktopProcesses(desk.base)
  log('V6-runtime', { offline, online, retryRestored: true })
  await stop(restarted)
  await verifyPackage()
}

async function runStage(stage) {
  const service = await createService(stage)
  const { base, webBase } = service
  console.log(stage, 'build')
  await buildClients(service, stage)
  const backend = await service.start()
  if (!browser) {
    browser = await chromium.launchPersistentContext(join(work, 'webProfile'), {
      headless: false,
      executablePath: await chromiumExecutable(),
      viewport: { width: 1200, height: 800 },
    })
    evidence.versions.chromium = browser.browser()?.version()
  }
  const web = {
    kind: 'Web',
    home: webBase,
    base: webBase,
    page: monitorPage(await browser.newPage(), webBase),
  }
  await web.page.goto(webBase)
  const a = await guest(web, service, stage, true)
  const desk = {
    kind: 'Desktop',
    home: shell,
    base,
    page: await desktopLaunch(base),
  }
  const b = await guest(desk, service, stage, false)
  assert.notEqual(a.user, b.user)
  await signOut(desk.page, base, shell)
  await login(desk.page, base, a.email, a.password)
  await changeAccount(web, a, stage)
  await verifyRevocation(desk, a)
  await changeAccount(desk, a, stage)
  await verifyRevocation(web, a)
  log(stage + '-V2', {
    bothClients: true,
    wrongPasswordRejected: true,
    revokeOther: true,
  })
  if (stage === 'S2')
    for (const client of [web, desk]) await verifyOldService(client, a)
  await configure(web.page, webBase, a.user, providers.url)
  await settingsConflict(web, desk, stage + '-web-model')
  await settingsConflict(desk, web, stage + '-desktop-model')

  log(stage + '-settings', { conflictReload: ['Web', 'Desktop'] })
  for (const client of [web, desk]) {
    const { home, kind } = client
    const marker = stage + '-' + kind
    const ids = await createMessages(client.page, client.base, a.user, marker)
    await client.page.goto(home + '/')
    await client.page.reload()
    const options = client.page
      .getByRole('navigation', { name: '会话列表' })
      .getByRole('button', { name: /^打开 / })
    await options.nth(1).waitFor()
    const title = marker + '-甲'
    assert.equal(await options.nth(1).innerText(), title, '必须选择非首项')
    await options.nth(1).click()
    await assertSelected(client, a.user, ids[0], title)
    await client.page.reload()
    await assertSelected(client, a.user, ids[0], title)
    await client.page.goto(home + '/')
    await client.page.reload()
    await assertSelected(client, a.user, ids[0], title)
    if (kind === 'Desktop') {
      await restart(client)
      await assertSelected(client, a.user, ids[0], title)
    }
    await accountTab(client.page, client.base, home)
    await client.page.goBack()
    await assertSelected(client, a.user, ids[0], title)
    console.log(marker, 'V4 refresh, root, back OK')
    await client.page
      .getByRole('button', { name: '打开 ' + marker + '-乙', exact: true })
      .click()
    await assertSelected(client, a.user, ids[1], marker + '-乙')
    await realChat(client, marker)
    await realChat(client, marker + '-repeat')
    await interruptStream(client, false)
    const runId = await documentFlow(client, a.user, ids[1])
    log(marker + '-V5', {
      incrementalStop: true,
      search: true,
      restoredAndSaved: true,
    })
    await client.page.goto(home + '/#/chat/' + ids[0])
    await client.page.reload()
    await assertSelected(client, a.user, ids[0], title)
    await cancelDocumentFlow(client, a.user, ids[0])
    await switchUsers(client, a, b, ids[0], title, runId)
    console.log(marker, 'A-B-A OK')
    await interruptStream(client, true)
    await login(client.page, client.base, a.email, a.password)
    await deletePair(client, a.user, ids, marker)
    log(marker + '-V3-V4', {
      selectedNonFirst: true,
      restored: ['refresh', 'root', 'back', 'ABA'],
      restarted: kind === 'Desktop',
      staleTab: kind === 'Web',
      lateRequestCancelled: true,
      streamExit: true,
      deleteFallback: true,
      emptyDraft: true,
    })
  }

  if (stage === 'S1') {
    const [id] = await createMessages(web.page, webBase, a.user, 'S1-retain')
    for (const client of [web, desk]) {
      await client.page.goto(client.home + '/#/chat/' + id)
      await client.page.reload()
      await assertSelected(client, a.user, id, 'S1-retain-甲')
    }
    firstService = { id, user: a.user, dbEnv: service.dbEnv }
  } else {
    const old = createDatabasePools(firstService.dbEnv)
    try {
      const retained = await old.appPool.query(
        'SELECT id FROM mastra.mastra_threads WHERE id = $1',
        [firstService.id],
      )
      assert.equal(retained.rowCount, 1)
    } finally {
      await old.close()
    }
    log('S2-isolation', {
      sameEmail: true,
      distinctUsers: true,
      retainedS1: true,
      oldDeepLinkRejected: true,
    })
    for (const client of [web, desk]) {
      await pendingLogout(client, a, b)
      log('S2-lock-' + client.kind, {
        lockedAcrossReopen: true,
        retry:
          client.kind === 'Web'
            ? 'preserved-other-user'
            : 'signed-out-original-user',
      })
    }
    await verifyDelivery(desk, service, backend, a)
  }
  log(stage + '-network', {
    web: webBase,
    desktop: shell,
    backend: base,
    provider: providers.url,
    streams: providers.streamCalls,
    aborted: providers.abortedStreams,
    searches: providers.searchCalls,
    blocked: blocked.length,
    unexpected: providers.fallbackCalls,
  })

  await desktop?.close()
  desktop = undefined
  await web.page.close()
  for (const server of servers) server.close()
  servers.clear()
  await stop(backend)
  assert.equal(blocked.length, 0, '意外网络请求')
  assert.equal(errors.length, 0, '客户端运行时错误')
  assert.equal(providers.fallbackCalls, 0)
}

try {
  container = testContainer()
  assert.match(databaseEnv.DATABASE_URL, /127\.0\.0\.1:5433\/feynman_app$/)
  providers = await startProviders()
  evidence.versions.node = process.version
  for (const stage of ['S1', 'S2']) await runStage(stage)
  evidence.completedAt = new Date().toISOString()
  evidence.status = 'passed'
  console.log('V1–V6 passed (loopback only)')
} catch (error) {
  const frame = error.stack
    ?.split('\n')
    .filter(line => line.includes('client.smoke.mjs:'))
    .map(line => line.split('client.smoke.mjs:')[1])
  evidence.error = { name: error.name, frame }
  console.error(
    'FAIL',
    error.name,
    frame,
    error instanceof assert.AssertionError && !error.generatedMessage
      ? error.message.split('\n')[0]
      : '',
  )
  for (const [index, page] of [...pages].entries()) {
    if (!page.isClosed())
      await page
        .screenshot({
          path: join(artifacts, 'failure-' + index + '.png'),
          timeout: 3000,
        })
        .catch(() => {})
  }
  process.exitCode = 1
} finally {
  if (desktop) await desktop.close().catch(() => {})
  if (browser) await browser.close().catch(() => {})
  for (const child of children) await stop(child)
  for (const server of servers) server.close()
  await providers?.close()
  for (const db of databases)
    await command('docker', ['exec', container, 'dropdb', '-U', 'postgres', db])
  await rm(work, { recursive: true, force: true })
  await writeFile(
    join(artifacts, negativeMode ? 'negative-result.json' : 'result.json'),
    JSON.stringify(evidence, null, 2),
  )
}
