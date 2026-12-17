import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, realpathSync } from 'node:fs'
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, _electron } from 'playwright'
import { databaseEnv, testContainer } from '../db/test-postgres.ts'
import { createDatabasePools } from '../db/pools.ts'
import { prepareBackendDatabase } from './fixture.ts'
import { startProviders } from './providers.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const desktopRoot = resolve(root, 'apps/desktop')
const work = await mkdtemp(join(tmpdir(), 'client-smoke-'))
const profile = join(work, 'userData')
const artifacts = resolve(root, '.superpowers/sdd/2026-12-17-phase-6-client-integration/client-smoke')
await mkdir(artifacts, { recursive: true })
const evidence = { startedAt: new Date().toISOString(), versions: {}, scenarios: {} }
const children = new Set()
const servers = new Set()
const pages = new Set()
let browser, desktop, providers, pools
const accounts = []
const createdThreads = []
let unexpectedProviderCalls = 0
let serviceEmail
let servicePassword
let negativeMode
const focusV5 = process.env.CLIENT_SMOKE_FOCUS === 'v5'
negativeMode = process.env.CLIENT_SMOKE_NEGATIVE === '1'

function log(scenario, result) {
  evidence.scenarios[scenario] = result
  console.log(`${scenario}: ${JSON.stringify(result)}`)
}

function command(bin, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(bin, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], ...options })
    children.add(child)
    let output = ''
    child.stdout.on('data', chunk => { output = (output + chunk).slice(-65536) })
    child.stderr.on('data', chunk => { output = (output + chunk).slice(-65536) })
    child.once('error', reject)
    child.once('exit', code => {
      children.delete(child)
      if (code === 0) resolvePromise(output)
      else reject(new Error(`${bin} exited ${code}: ${output}`))
    })
  })
}

async function chromiumExecutable() {
  if (process.env.CLIENT_SMOKE_CHROMIUM) return process.env.CLIENT_SMOKE_CHROMIUM
  const cache = join(process.env.HOME, 'Library/Caches/ms-playwright')
  for (const revision of ['1259', '1243', '1234']) {
    const candidate = join(cache, `chromium-${revision}`, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
    if (existsSync(candidate)) return candidate
  }
  const entries = await readdir(cache).catch(() => [])
  for (const entry of entries.filter(name => name.startsWith('chromium-')).sort().reverse()) {
    const candidate = join(cache, entry, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

async function serve(directory, host, port, backend) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://local').pathname)
      if (pathname === '/favicon.ico') {
        response.writeHead(204)
        response.end()
        return
      }
      if (backend && /^\/(auth|identity|settings|knowledge-docs|knowledge-workflow|conversations|chat|context|suggestions)(\/|$)/.test(pathname)) {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const upstream = await fetch(backend + request.url, {
          method: request.method,
          headers: { ...request.headers, host: new URL(backend).host },
          body: ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.concat(chunks),
          redirect: 'manual',
        })
        const headers = Object.fromEntries(upstream.headers)
        delete headers['content-length']
        delete headers['content-encoding']
        delete headers['set-cookie']
        for (const cookie of upstream.headers.getSetCookie()) response.appendHeader('set-cookie', cookie)
        response.writeHead(upstream.status, headers)
        response.end(Buffer.from(await upstream.arrayBuffer()))
        return
      }
      const relative = pathname.replace(/^\/+/, '') || 'index.html'
      const file = resolve(directory, relative)
      if (!file.startsWith(resolve(directory) + '/') && file !== resolve(directory, 'index.html')) throw new Error('path')
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' }
      let body
      try {
        body = await readFile(file)
      } catch (error) {
        if (error.code !== 'ENOENT' || extname(file)) throw error
        body = await readFile(resolve(directory, 'index.html'))
        response.setHeader('content-type', 'text/html')
      }
      const payload = file.endsWith('.html') || !extname(file) ? body.toString().replaceAll('./assets/', '/assets/') : body
      response.writeHead(200, { 'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'text/html' })
      response.end(payload)
    } catch (error) {
      console.error(`HTTP ${request.url}: ${error.message}`)
      if (response.headersSent) { response.end(); return }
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
  const origin = await serve(join(work, 'empty'), '127.0.0.1', 0)
  const port = Number(new URL(origin).port)
  for (const server of servers) {
    server.close()
    servers.delete(server)
  }
  return port
}

async function waitFor(predicate, label, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100))
  }
  assert.fail(`等待超时: ${label}`)
}

async function api(page, base, path, { method = 'GET', body, expectedUser, version } = {}) {
  return page.evaluate(async ({ base, path, method, body, expectedUser, version }) => {
    const response = await fetch(base + path, {
      method,
      credentials: 'include',
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(expectedUser ? { 'X-Expected-User-Id': expectedUser } : {}),
        ...(version === undefined ? {} : { 'If-Match': `"${version}"` }),
        Origin: base,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const contentType = response.headers.get('content-type') ?? ''
    return { status: response.status, body: contentType.includes('json') ? await response.json() : await response.text() }
  }, { base, path, method, body, expectedUser, version })
}

async function identity(page, base) {
  const result = await api(page, base, '/identity')
  if (result.status !== 200 && result.status !== 401) console.error(`IDENTITY ${result.status}: ${JSON.stringify(result.body).slice(0, 300)}`)
  if (result.status === 200 && !result.body?.userId) console.error(`IDENTITY SHAPE: ${JSON.stringify(result.body).slice(0, 300)}`)
  return result.status === 200 ? result.body.userId : null
}

async function position(page) {
  return page.evaluate(() => {
    const entries = Object.entries(localStorage)
    const selected = entries.find(([key]) => {
      try { return key.startsWith('[') && JSON.parse(key)[2] === 'thread' } catch { return false }
    })
    return selected ? selected[1] : null
  })
}

async function visibleMessages(page) {
  return page.locator('[data-slot="aui_thread-content"]').innerText()
}

async function login(page, base, email, password, pageBase = base) {
  await waitFor(() => page.getByRole('button', { name: '登录', exact: true }).isVisible(), '登录入口')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByLabel('邮箱').fill(email)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('dialog').getByRole('button', { name: '登录', exact: true }).click()
  await waitFor(async () => await identity(page, base), '登录后身份核验')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.waitForLoadState('networkidle')
}

async function register(page, base, password, pageBase = base, email = `client-${randomUUID()}@example.com`) {
  const account = { email, password, name: '双端验收长昵称-用于检查截断' }
  accounts.push(account)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByRole('button', { name: '立即注册' }).click()
  await page.getByLabel('昵称', { exact: true }).fill(account.name)
  await page.getByLabel('邮箱').fill(email)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('确认密码', { exact: true }).fill(password)
  await page.getByRole('dialog').getByRole('button', { name: '注册', exact: true }).click()
  await page.waitForLoadState('networkidle')
  if (!(await page.getByRole('button', { name: '登录', exact: true }).count())) {
    await waitFor(async () => await identity(page, base), '注册后自动登录')
    return account
  }
  await page.getByRole('dialog').getByLabel('邮箱').fill(email)
  await page.getByRole('dialog').getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('dialog').getByRole('button', { name: '登录', exact: true }).click()
  await waitFor(async () => await identity(page, base), '注册后登录')
  await page.waitForLoadState('networkidle')
  return account
}

async function configure(page, base, userId) {
  const providersUrl = providers.url
  const current = await api(page, base, '/settings', { expectedUser: userId })
  assert.equal(current.status, 200)
  const result = await api(page, base, '/settings/models', {
    method: 'POST', expectedUser: userId, version: current.body.version,
    body: { providerId: 'local', providerName: 'Local Smoke', baseUrl: providersUrl, apiKey: 'smoke-secret-not-exported', models: [{ modelId: 'smoke-model', contextWindow: 200000, reasoningLevels: ['standard'] }] },
  })
  if (result.status !== 200) console.error(`CONFIGURE ${result.status}: ${JSON.stringify(result.body).slice(0, 500)}`)
  assert.equal(result.status, 200)
  const model = result.body.models.find(item => item.modelId === 'smoke-model')
  assert.ok(model)
  const defaults = await api(page, base, '/settings/conversation-defaults', {
    method: 'PUT', expectedUser: userId, version: result.body.version,
    body: { modelEntryId: model.id, contextUsageLimit: 200000 },
  })
  assert.equal(defaults.status, 200)
  return model
}

function streamText(raw) {
  return raw.split('\n').flatMap(line => {
    if (!line.startsWith('data: ')) return []
    try {
      const event = JSON.parse(line.slice(6))
      return event.type === 'text-delta' && typeof event.delta === 'string' ? [event.delta] : []
    } catch { return [] }
  }).join('')
}

async function createMessages(page, base, userId, marker) {
  const threads = []
  for (const label of ['甲', '乙']) {
    const created = await api(page, base, '/conversations', { method: 'POST', expectedUser: userId, body: {} })
    assert.equal(created.status, 201)
    const id = created.body.conversation.id
    createdThreads.push(id)
    const renamed = await api(page, base, `/conversations/${id}`, { method: 'PATCH', expectedUser: userId, body: { title: `${marker}-${label}` } })
    assert.equal(renamed.status, 200)
    const stream = await api(page, base, '/chat/personalAssistant', {
      method: 'POST', expectedUser: userId,
      body: { messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: `${marker}-${label}` }] }], memory: { thread: id } },
    })
    assert.equal(stream.status, 200)
    assert.ok(streamText(stream.body).includes('reply:smoke-model'), `聊天响应缺少替身标记: ${stream.status} ${stream.body.slice(0, 500)}`)
    threads.push(id)
  }
  return threads
}

async function selectThread(page, base, userId, id, label) {
  await page.goto(`${base}/`)
  const options = page.getByRole('navigation', { name: '会话列表' }).getByRole('button', { name: /^打开 / })
  await options.filter({ hasText: label }).click()
  await waitFor(async () => await position(page) === id, '会话位置持久化')
  await waitFor(async () => (await visibleMessages(page)).includes('reply:smoke-model'), '实际消息可见')
  assert.equal(await page.locator('button[aria-current="page"]').count(), 1)
}

async function accountTab(page, base, pageBase = base) {
  await page.goto(`${pageBase}/#/settings/account`)
  await page.getByRole('heading', { name: '账户设置' }).waitFor()
}

async function signOut(page, base, pageBase = base) {
  await accountTab(page, base, pageBase)
  await page.getByRole('button', { name: '退出登录' }).click()
  await waitFor(async () => await identity(page, base) === null, '退出服务端会话')
  await page.getByRole('button', { name: '登录', exact: true }).waitFor()
}

async function offlineSignOut(page, base, pageBase, email, password) {
  await accountTab(page, base, pageBase)
  await page.context().setOffline(true)
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.getByRole('status').filter({ hasText: '正在退出' }).waitFor()
  await page.getByRole('button', { name: '重试退出' }).waitFor()
  await page.context().setOffline(false)
  await page.getByRole('button', { name: '重试退出' }).click()
  await waitFor(async () => await identity(page, base) === null, '恢复网络后重试退出')
  await login(page, base, email, password, pageBase)
}

async function deleteThreads(page, base, userId, threads, marker, pageBase = base, expectEmpty = true) {
  for (const [index, id] of threads.entries()) {
    await page.goto(`${pageBase}/#/chat/${id}`)
    await page.reload()
    await waitFor(async () => (await visibleMessages(page)).includes(`${marker}-${index === 0 ? '甲' : '乙'}`), '删除前消息归属')
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: `删除 ${marker}-${index === 0 ? '甲' : '乙'}` }).click({ force: true })
    await waitFor(async () => !(await page.getByRole('button', { name: `打开 ${marker}-${index === 0 ? '甲' : '乙'}` }).count()), '删除会话')
    if (index === 0) await waitFor(async () => (await visibleMessages(page)).includes(`${marker}-乙`), '删除后回退消息归属')
  }
  if (!expectEmpty) return
  await waitFor(async () => page.url().endsWith('/chat/new'), '空列表进入草稿')
  assert.equal(await page.locator('button[aria-current="page"]').count(), 0)
  assert.equal((await visibleMessages(page)).includes(`${marker}-甲`), false)
  assert.equal((await visibleMessages(page)).includes(`${marker}-乙`), false)
}

async function inspectDesktopProcesses(backendUrl) {
  const pid = await desktop.evaluate(() => process.pid)
  const processTree = spawnSync('ps', ['-Ao', 'pid,ppid,command'], { encoding: 'utf8' }).stdout
    .split('\n').filter(line => /Feynman Learn Partner|Electron Helper/.test(line))
  const listeners = spawnSync('lsof', ['-nP', '-a', '-p', String(pid), '-i'], { encoding: 'utf8' })
  const listenLines = listeners.stdout.split('\n').filter(line => line.includes('(LISTEN)'))
  const backendPort = new URL(backendUrl).port
  assert.equal(listenLines.some(line => line.includes(`:${backendPort} `)), false, 'Desktop 不得监听后端端口')
  assert.ok(listenLines.length <= 2, `仅允许 Playwright 检查端口: ${listeners.stdout}`)
  const localAgentChildren = processTree.filter(line => /src\/backend\/main|apps\/agent/.test(line)).length
  assert.equal(localAgentChildren, 0)
  return { pid, processTree, instrumentationListeners: listenLines.map(line => line.trim()), backendPort, agentChildren: localAgentChildren }
}

async function verifyOfflineRecovery(backend, backendUrl, webBase, account, userId) {
  await desktop?.close()
  desktop = undefined
  await backend.kill('SIGTERM')
  await once(backend, 'exit')
  children.delete(backend)
  for (const server of servers) server.close()
  servers.clear()
  const offline = await desktopLaunch()
  await offline.getByRole('alert').filter({ hasText: '服务不可用' }).waitFor({ timeout: 20000 })
  assert.equal(await offline.getByRole('button', { name: '重试' }).count(), 1)
  evidence.scenarios['S2-V6-offline'] = { shellAvailable: true, retryAvailable: true }
  await offline.screenshot({ path: join(artifacts, 'S2-V6-offline.png') })
  const processEvidence = await inspectDesktopProcesses(backendUrl)
  const recovered = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "import { main } from './src/backend/main.ts'; main(process.env).catch(error => { console.error(error); process.exitCode = 1 })"], {
    cwd: resolve(root, 'apps/agent'),
    env: { ...process.env,
      NODE_ENV: 'test', DATABASE_URL: databaseEnv.DATABASE_URL, OBSERVABILITY_DATABASE_URL: databaseEnv.OBSERVABILITY_DATABASE_URL,
      BACKEND_BASE_URL: backendUrl, BACKEND_ORIGINS: [backendUrl, 'http://127.0.0.1:3101', 'http://localhost:3102', 'app://mastra-shell'].join(','),
      BACKEND_SECRET: 'client-smoke-test-secret-at-least-32-characters', BACKEND_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      BACKEND_REGISTRATION_OPEN: 'true', BACKEND_DEEPSEEK_BASE_URL: providers.url.replace(/\/v1$/, ''),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.add(recovered)
  await waitFor(async () => {
    if (recovered.exitCode !== null) assert.fail('恢复后端退出')
    try { return (await fetch(`${backendUrl}/identity`)).status === 401 } catch { return false }
  }, '后端恢复')
  await offline.getByRole('button', { name: '重试' }).click()
  await waitFor(async () => await identity(offline, backendUrl) === userId, '离线恢复后重试身份')
  const restoredProcessEvidence = await inspectDesktopProcesses(backendUrl)
  evidence.scenarios['S2-V6'] = { ...processEvidence, recoveredProcessTree: restoredProcessEvidence.processTree, recoveredInstrumentationListeners: restoredProcessEvidence.instrumentationListeners, retryRestoredIdentity: true, protocol: 'app://mastra-shell', remoteHttps: 'not-covered' }
  await recovered.kill('SIGTERM')
  await once(recovered, 'exit')
  children.delete(recovered)
  await desktop.close()
  desktop = undefined
}

async function refreshPackagedApp() {
  const bundle = resolve(desktopRoot, 'release/mac-arm64/Feynman Learn Partner.app')
  const resources = join(bundle, 'Contents/Resources')
  assert.ok(existsSync(join(resources, 'app.asar')), '缺少 Desktop 安装模板，请先运行 pnpm package:desktop')
  const builderRequire = createRequire(realpathSync(join(desktopRoot, 'node_modules/electron-builder/package.json')))
  const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
  const unpacked = join(work, 'app')
  await rm(unpacked, { recursive: true, force: true })
  await mkdir(unpacked, { recursive: true })
  await asar.extractAll(join(resources, 'app.asar'), unpacked)
  await cp(join(desktopRoot, 'dist'), join(unpacked, 'dist'), { recursive: true })
  await rm(join(resources, 'app.asar'))
  await asar.createPackage(unpacked, join(resources, 'app.asar'))
  await rm(join(resources, 'web'), { recursive: true, force: true })
  await cp(join(desktopRoot, 'resources/web'), join(resources, 'web'), { recursive: true })
  await rm(unpacked, { recursive: true, force: true })
}

async function desktopLaunch() {
  const executablePath = resolve(desktopRoot, 'release/mac-arm64/Feynman Learn Partner.app/Contents/MacOS/Feynman Learn Partner')
  assert.ok(existsSync(executablePath), '缺少真实 Desktop 安装产物')
  desktop = await _electron.launch({
    executablePath,
    args: [`--user-data-dir=${profile}`],
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
    timeout: 30000,
  })
  const page = await desktop.firstWindow({ timeout: 30000 })
  console.error(`ELECTRON ${JSON.stringify(await desktop.evaluate(({ app }) => ({ path: app.getAppPath(), resources: process.resourcesPath, packaged: app.isPackaged })))}`)
  pages.add(page)
  page.on('close', () => pages.delete(page))
  await page.waitForURL('app://mastra-shell/**')
  return page
}

async function inspectV5Anchors(page, base, userId, threadId) {
  const runs = await api(page, base, `/knowledge-docs/runs?threadId=${threadId}`, { expectedUser: userId })
  const messages = await api(page, base, `/conversations/${threadId}/messages?limit=50`, { expectedUser: userId })
  assert.equal(runs.status, 200)
  assert.equal(messages.status, 200)
  const runIds = new Set((messages.body.messages ?? []).map(message => message.id))
  const summary = {
    runs: (runs.body.runs ?? []).map(run => ({
      runId: run.runId,
      status: run.status,
      stage: run.stage,
      anchorMessageId: run.anchorMessageId,
      hasAnchor: run.hasAnchor,
      anchorPresentInMessages: run.anchorMessageId !== null && runIds.has(run.anchorMessageId),
    })),
    messages: (messages.body.messages ?? []).map(message => ({ id: message.id, role: message.role })),
    exchangeCards: await page.locator('[data-slot="knowledge-doc-exchange"]').count(),
    panel: (await page.locator('body').innerText()).includes('等待确认大纲'),
  }
  evidence.v5Diagnostics = summary
  console.log(`V5-ANCHORS: ${JSON.stringify(summary)}`)
  return summary
}

async function visual(page, name) {
  await page.screenshot({ path: join(artifacts, `${name}.png`) })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  assert.equal(overflow, false, `${name} 页面横向溢出`)
}

try {
  testContainer()
  assert.match(databaseEnv.DATABASE_URL, /127\.0\.0\.1:5433\/feynman_app$/)
  providers = await startProviders()
  unexpectedProviderCalls = providers.fallbackCalls
  evidence.providerOrigin = providers.url
  pools = await prepareBackendDatabase()
  const empty = join(work, 'empty')
  await mkdir(empty, { recursive: true })

  for (const stage of ['S1', 'S2']) {
    const webOut = resolve(root, 'apps/web/out')
  await mkdir(webOut, { recursive: true })
  await writeFile(join(empty, 'index.html'), '<!doctype html><title>test</title>')
    const backendUrl = `http://127.0.0.1:${await freePort()}`
    const encryptionKey = randomBytes(32).toString('base64')
    const backend = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', "import { main } from './src/backend/main.ts'; main(process.env).catch(error => { console.error(error); process.exitCode = 1 })"], {
      cwd: resolve(root, 'apps/agent'),
      env: { ...process.env,
        NODE_ENV: 'test', DATABASE_URL: databaseEnv.DATABASE_URL, OBSERVABILITY_DATABASE_URL: databaseEnv.OBSERVABILITY_DATABASE_URL,
        BACKEND_BASE_URL: backendUrl, BACKEND_ORIGINS: [backendUrl, 'http://127.0.0.1:3101', 'http://localhost:3102', 'app://mastra-shell'].join(','),
        BACKEND_SECRET: 'client-smoke-test-secret-at-least-32-characters', BACKEND_ENCRYPTION_KEY: encryptionKey,
        BACKEND_REGISTRATION_OPEN: 'true', BACKEND_DEEPSEEK_BASE_URL: providers.url.replace(/\/v1$/, ''),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    children.add(backend)
    let backendOutput = ''
    backend.stdout.on('data', chunk => { backendOutput = (backendOutput + chunk).slice(-16384) })
    backend.stderr.on('data', chunk => { backendOutput = (backendOutput + chunk).slice(-16384) })
    await waitFor(async () => {
      if (backend.exitCode !== null) assert.fail(`S${stage.at(-1)} 后端退出: ${backendOutput}`)
      try { return (await fetch(`${backendUrl}/identity`)).status === 401 } catch { return false }
    }, `${stage} 后端就绪`)
    const webHost = stage === 'S1' ? '127.0.0.1' : 'localhost'
    const webAddress = `http://${webHost}:${stage === 'S1' ? 3101 : 3102}`
    await command(process.execPath, ['apps/desktop/scripts/package-resources.mjs'], { env: { ...process.env, VITE_BACKEND_BASE_URL: backendUrl } })
    await command('pnpm', ['--filter', 'desktop', 'build:main'], { env: { ...process.env, VITE_BACKEND_BASE_URL: backendUrl } })
    await refreshPackagedApp()
    await command('pnpm', ['--filter', 'web', 'build'], { env: { ...process.env, VITE_BACKEND_BASE_URL: webAddress } })
    const webBase = await serve(webOut, webHost, stage === 'S1' ? 3101 : 3102, backendUrl)
    if (!browser) {
      browser = await chromium.launchPersistentContext(join(work, 'webProfile'), { headless: false, executablePath: await chromiumExecutable(), viewport: { width: 1200, height: 800 }, ...(process.env.CLIENT_SMOKE_BROWSER_CHANNEL ? { channel: process.env.CLIENT_SMOKE_BROWSER_CHANNEL } : {}) })
      evidence.versions.chromium = browser.browser()?.version()
      evidence.versions.chromiumPath = await chromiumExecutable()
    }
    const context = browser
    const web = await context.newPage()
    pages.add(web)
    web.on('close', () => pages.delete(web))
    const pageErrors = []
    web.on('pageerror', error => { pageErrors.push(error.message); console.error(`PAGEERROR: ${error.message}`) })
    web.on('requestfailed', request => console.error(`REQUESTFAILED: ${request.url()} ${request.failure()?.errorText}`))
    web.on('console', message => { if (message.type() === 'error') console.error(`CONSOLE: ${message.text()}`) })
    web.on('response', async response => { if (response.url().includes('/auth/') && !response.ok()) console.error(`AUTH ${response.status()}: ${(await response.text()).slice(0, 300)}`) })
    const password = stage === 'S1' ? randomUUID() : servicePassword
    if (stage === 'S1') {
      servicePassword = password
      await web.goto(webBase)
      await web.getByRole('button', { name: '登录', exact: true }).waitFor()
      assert.equal(await web.getByRole('dialog').count(), 0)
      assert.equal(await position(web), null, 'S1 首次进入无选中位置')
    } else {
      await web.goto(webBase)
      await web.getByRole('button', { name: '登录', exact: true }).waitFor()
      assert.equal(await identity(web, webBase), null, 'S2 独立站点不得恢复 S1 会话')
      assert.equal(await position(web), null, 'S2 独立站点不得继承 S1 位置')
      log('S2-isolation', { sessionRestored: false, positionRestored: false, independentSite: true })
    }
    const privateRequests = []
    const privateOwners = []
    web.on('request', request => {
      const url = new URL(request.url())
      if (/\/(conversations|settings|identity)(\/|$)/.test(url.pathname) && url.origin === webBase) {
        privateRequests.push(request.url())
        const owner = request.headers()['x-expected-user-id']
        if (owner) privateOwners.push(owner)
      }
    })
    let firstThread, secondThread, currentUserId, account, desktopPage
    if (!focusV5) {
    await web.getByLabel('消息输入框').fill('V1 游客草稿')
    await web.getByRole('button', { name: '发送', exact: true }).click()
    await web.getByRole('dialog').waitFor()
    assert.equal(await web.getByLabel('消息输入框').inputValue(), 'V1 游客草稿')
    assert.equal(privateRequests.length, 0)
    await web.keyboard.press('Escape')
    assert.equal(await web.getByLabel('消息输入框').inputValue(), 'V1 游客草稿')
    await visual(web, `${stage}-guest-light`)
    await web.goto(`${webBase}/#/settings/appearance`)
    await web.getByRole('heading', { name: '外观' }).waitFor()
    await web.setViewportSize({ width: 960, height: 640 })
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await web.evaluate(() => document.documentElement.classList.contains('dark'))) break
      await web.getByTestId('sidebar-bottom').getByRole('button').nth(1).click()
    }
    assert.equal(await web.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await visual(web, `${stage}-guest-dark-narrow`)
    await web.getByRole('button', { name: '收起会话栏' }).click()
    await web.getByRole('button', { name: '展开会话栏' }).waitFor()
    await visual(web, `${stage}-guest-collapsed`)
    await web.getByRole('button', { name: '展开会话栏' }).click()
    await web.setViewportSize({ width: 1200, height: 800 })
    const callsBeforeAuthentication = providers.calls.length
    serviceEmail ||= `client-${randomUUID()}@example.com`
    account = await register(web, webBase, password, webBase, serviceEmail)
    serviceEmail = account.email
    currentUserId = await identity(web, webBase)
    assert.ok(currentUserId)
    assert.equal(providers.calls.length, callsBeforeAuthentication)
    await configure(web, webBase, currentUserId)
    const firstPrivatePaintOwner = privateOwners[0]
    const expectedOwner = negativeMode ? 'isolated-negative-owner' : currentUserId
    assert.equal(firstPrivatePaintOwner, expectedOwner)
    await web.goto(webBase)
    assert.equal(pageErrors.length, 0)
    log(`${stage}-V1`, { publicShell: true, guestDraftPreserved: true, guestPrivateRequests: 0, loginDidNotSend: true, privateOwner: 'verified', visualArtifacts: 3, darkTheme: true, narrowViewport: true, collapsedSidebar: true, keyboard: ['Escape', 'Enter'] })

    await accountTab(web, webBase)
    await web.getByLabel('昵称', { exact: true }).fill(`验收昵称-${stage}`)
    await web.getByRole('button', { name: '保存', exact: true }).click()
    await waitFor(async () => (await api(web, webBase, '/auth/get-session')).body?.user?.name === `验收昵称-${stage}`, '昵称保存')
    await web.getByRole('button', { name: '修改密码' }).click()
    await web.getByLabel('当前密码', { exact: true }).fill(password)
    await web.getByLabel('新密码', { exact: true }).fill(password + '-new')
    await web.getByLabel('确认新密码', { exact: true }).fill(password + '-new')
    await web.getByRole('button', { name: '确认修改' }).click()
    await web.getByRole('dialog').waitFor({ state: 'hidden' })
    account.password += '-new'
    await web.reload()
    await waitFor(async () => await identity(web, webBase), '改密后当前端刷新')
    desktopPage = await desktopLaunch()
    assert.equal(await identity(desktopPage, backendUrl), null, 'Desktop 首次进入为游客')
    assert.equal(await position(desktopPage), null, 'Desktop 首次进入无位置')
    await desktopPage.getByLabel('消息输入框').fill(`${stage}-Desktop游客草稿`)
    await desktopPage.getByRole('button', { name: '发送', exact: true }).click()
    await desktopPage.getByRole('dialog').waitFor()
    assert.equal(await desktopPage.getByLabel('消息输入框').inputValue(), `${stage}-Desktop游客草稿`)
    await desktopPage.keyboard.press('Escape')
    assert.equal(await desktopPage.getByLabel('消息输入框').inputValue(), `${stage}-Desktop游客草稿`)
    log(`${stage}-V1-desktop`, { publicShell: true, guestDraftPreserved: true })
    if (stage === 'S1') {
      await register(desktopPage, backendUrl, randomUUID(), 'app://mastra-shell')
      await signOut(desktopPage, backendUrl, 'app://mastra-shell')
      log('S1-V2-desktop-register', { registered: true, signedOut: true })
    }
    await desktopPage.goto('app://mastra-shell/')
    await login(desktopPage, backendUrl, account.email, account.password, 'app://mastra-shell')
    await desktopPage.reload()
    await waitFor(async () => await identity(desktopPage, backendUrl), 'Desktop 刷新后登录保持')
    await desktopPage.goto('app://mastra-shell/#/settings/account')
    await desktopPage.getByRole('heading', { name: '账户设置' }).waitFor()
    await desktopPage.getByRole('button', { name: '修改密码' }).click()
    await desktopPage.getByLabel('当前密码', { exact: true }).fill(account.password)
    await desktopPage.getByLabel('新密码', { exact: true }).fill(account.password + '-x')
    await desktopPage.getByLabel('确认新密码', { exact: true }).fill(account.password + '-x')
    await desktopPage.getByRole('button', { name: '确认修改' }).click()
    await desktopPage.getByRole('dialog').waitFor({ state: 'hidden' })
    account.password += '-x'
    await waitFor(async () => await identity(web, webBase) === null, '另一端改密撤销')
    await web.reload()
    await login(web, webBase, account.email, account.password)
    await visual(web, `${stage}-account-long-name`)
    await visual(desktopPage, `${stage}-electron-account`)
    log(`${stage}-V2`, { register: true, refresh: true, rename: true, changePasswordRevocation: true, currentClientRetained: true })

    ;[firstThread, secondThread] = await createMessages(web, webBase, currentUserId, stage)
    await selectThread(web, webBase, currentUserId, secondThread, `${stage}-乙`)
    const restoredThread = await position(web)
    assert.equal(restoredThread, secondThread)
    await web.goto(webBase)
    await waitFor(async () => await position(web) === secondThread, '根路径恢复非首项')
    await waitFor(async () => (await visibleMessages(web)).includes(`${stage}-乙`), '恢复消息归属')
    await web.goto(`${webBase}/#/chat/${secondThread}`)
    await web.reload()
    await waitFor(async () => (await visibleMessages(web)).includes(`${stage}-乙`), '刷新恢复消息')
    await desktopPage.goto('app://mastra-shell/')
    if (stage === 'S2') assert.equal((await desktopPage.locator('body').innerText()).includes('S1-乙'), false)
    const desktopOptions = desktopPage.getByRole('navigation', { name: '会话列表' }).getByRole('button', { name: /^打开 / })
    await desktopOptions.filter({ hasText: `${stage}-甲` }).click()
    await waitFor(async () => (await visibleMessages(desktopPage)).includes(`${stage}-甲`), 'Desktop 首项消息归属')
    await desktopOptions.filter({ hasText: `${stage}-乙` }).click()
    await waitFor(async () => await position(desktopPage) === secondThread, 'Desktop 选中非首项')
    await waitFor(async () => (await visibleMessages(desktopPage)).includes(`${stage}-乙`), 'Desktop 恢复消息')
    await desktopPage.reload()
    await waitFor(async () => (await visibleMessages(desktopPage)).includes(`${stage}-乙`), 'Desktop 刷新消息归属')
    await desktop.close()
    desktop = undefined
    desktopPage = await desktopLaunch()
    await desktopPage.goto(`app://mastra-shell/`)
    await waitFor(async () => await position(desktopPage) === secondThread, 'Desktop 重启恢复位置')
    await waitFor(async () => (await visibleMessages(desktopPage)).includes(`${stage}-乙`), 'Desktop 重启消息归属')
    await signOut(desktopPage, backendUrl, 'app://mastra-shell')
    await desktopPage.goto('app://mastra-shell/')
    await login(desktopPage, backendUrl, account.email, account.password, 'app://mastra-shell')
    await desktopPage.goto('app://mastra-shell/')
    await waitFor(async () => await position(desktopPage) === secondThread, 'Desktop 换户返回位置')
    await waitFor(async () => (await visibleMessages(desktopPage)).includes(`${stage}-乙`), 'Desktop 换户返回消息归属')
    await signOut(web, webBase)
    await login(web, webBase, account.email, account.password)
    await web.goto(webBase)
    await waitFor(async () => await position(web) === secondThread, '换户返回恢复')
    await waitFor(async () => (await visibleMessages(web)).includes(`${stage}-乙`), '换户返回消息归属')
    log(`${stage}-V4`, { nonEmptyThreads: 2, selectedSecond: true, refresh: true, rootReopen: true, desktopRestart: true, signOutReturn: true, actualMessageOwner: true })
    } else {
      account = await register(web, webBase, password)
      currentUserId = await identity(web, webBase)
      assert.ok(currentUserId)
      await configure(web, webBase, currentUserId)
      firstThread = (await createMessages(web, webBase, currentUserId, 'V5-focus'))[0]
      secondThread = firstThread
      await selectThread(web, webBase, currentUserId, firstThread, 'V5-focus-甲')
      log('V5-focus-setup', { freshAccount: true, configuredModel: true, nonEmptyThread: true, skippedCompletedMatrix: true })
    }

    const beforeChat = providers.calls.length
    await web.getByLabel('消息输入框').fill(`${stage}-流中退出`)
    await web.getByLabel('消息输入框').press('Enter')
    await waitFor(() => providers.calls.length > beforeChat, '真实聊天流')
    await waitFor(async () => (await visibleMessages(web)).includes(`reply:smoke-model`), '聊天响应')
    await accountTab(web, webBase)
    await web.getByRole('button', { name: '退出登录' }).click()
    await waitFor(async () => await identity(web, webBase) === null, '聊天后退出')
    await login(web, webBase, account.email, account.password)
    await web.goto(`${webBase}/#/settings/models`)
    await web.getByRole('heading', { name: '模型管理' }).waitFor()
    await web.getByText('smoke-model', { exact: true }).waitFor()
    assert.ok((await web.locator('body').innerText()).includes('smoke-model'))
    assert.equal((await web.locator('body').innerText()).includes('smoke-secret-not-exported'), false)
    await web.goto(`${webBase}/#/chat/${firstThread}`)
    await waitFor(async () => (await visibleMessages(web)).includes(focusV5 ? 'V5-focus-甲' : `${stage}-甲`), '停止场景线程归属')
    await web.getByRole('button', { name: '停止生成' }).waitFor({ state: 'hidden' })
    const beforeStop = providers.calls.length
    providers.setChunkDelay(300)
    await web.getByLabel('消息输入框').fill(`${stage}-停止`)
    await web.getByLabel('消息输入框').press('Enter')
    await web.getByRole('button', { name: '停止生成' }).click()
    providers.setChunkDelay(0)
    await waitFor(() => providers.calls.length > beforeStop, '停止场景供应商调用')
    const conflictPage = await context.newPage()
    for (const page of [web, conflictPage]) {
      await page.goto(`${webBase}/#/settings/models`)
      await page.getByRole('button', { name: '编辑 smoke-model' }).click()
    }
    await web.getByLabel('模型名称').fill('模型-先保存')
    await web.getByRole('button', { name: '保存', exact: true }).click()
    await web.getByRole('dialog').waitFor({ state: 'hidden' })
    await conflictPage.getByLabel('模型名称').fill('模型-迟到保存')
    await conflictPage.getByRole('button', { name: '保存', exact: true }).click()
    await conflictPage.getByRole('alert').waitFor()
    await conflictPage.getByRole('button', { name: '重新加载' }).click()
    await waitFor(async () => (await conflictPage.locator('body').innerText()).includes('模型-先保存'), '冲突后重新读取')
    await conflictPage.close()
    await web.goto(`${webBase}/#/chat/${firstThread}`)
    await web.getByLabel('消息输入框').fill('/')
    await web.getByText('生成知识文档', { exact: true }).click()
    await web.getByText('等待确认大纲', { exact: true }).waitFor({ timeout: 60000 })
    await inspectV5Anchors(web, webBase, currentUserId, firstThread)
    await web.getByRole('button', { name: '确认并继续' }).waitFor({ timeout: focusV5 ? 10000 : 60000 })
    await web.getByRole('button', { name: '确认并继续' }).click()
    await web.getByRole('button', { name: '保存到知识库' }).waitFor({ timeout: 60000 })
    await web.getByRole('button', { name: '保存到知识库' }).click()
    await web.getByText('文档已保存', { exact: true }).waitFor({ timeout: 60000 })
    if (!focusV5) {
    const desktopThreads = await createMessages(desktopPage, backendUrl, currentUserId, `${stage}-D`)
    await deleteThreads(desktopPage, backendUrl, currentUserId, desktopThreads, `${stage}-D`, 'app://mastra-shell', false)
    log(`${stage}-V4-desktop-delete`, { twoNonEmptyThreads: true, deleteFallback: true, actualMessageOwner: true })
    await deleteThreads(web, webBase, currentUserId, [firstThread, secondThread], stage)
    await visual(web, `${stage}-business`)
    log(`${stage}-V4-empty`, { twoNonEmptyThreads: true, selectedSecond: true, refresh: true, rootReopen: true, desktopRestart: true, signOutReturn: true, deleteFallback: true, emptySelectionCleared: true, actualMessageOwner: true })
    const desktopEmptyThreads = await createMessages(desktopPage, backendUrl, currentUserId, `${stage}-E`)
    await deleteThreads(desktopPage, backendUrl, currentUserId, desktopEmptyThreads, `${stage}-E`, 'app://mastra-shell')
    log(`${stage}-V4-desktop-empty`, { twoNonEmptyThreads: true, deleteFallback: true, emptySelectionCleared: true, actualMessageOwner: true })
    }
    log(`${stage}-V5`, { modelConfig: true, chatStream: true, stop: true, secretNotRendered: true, settingsConflict: true, conflictReload: true, documentGeneration: true, documentSaved: true })
    if (focusV5) break

    if (stage === 'S2') {
      await offlineSignOut(web, webBase, webBase, account.email, account.password)
      log('S2-V2-offline-signout', { failedSignoutLocked: true, retrySucceeded: true })
      await offlineSignOut(desktopPage, backendUrl, 'app://mastra-shell', account.email, account.password)
      log('S2-V2-desktop-offline-signout', { failedSignoutLocked: true, retrySucceeded: true })
    }
    const [v3First, v3Second] = await createMessages(web, webBase, currentUserId, `V3-${stage}`)
    await selectThread(web, webBase, currentUserId, v3Second, `V3-${stage}-乙`)
    await web.goto(`${webBase}/#/settings/account`)
    await web.goBack()
    await waitFor(async () => await position(web) === v3Second, '后退恢复选中会话')
    await waitFor(async () => (await visibleMessages(web)).includes(`V3-${stage}-乙`), '后退消息归属')
    if (stage === 'S2') {
      await web.goto(`${webBase}/#/chat/${firstThread}`)
      await web.waitForLoadState('networkidle')
      assert.equal((await visibleMessages(web)).includes('S1-乙'), false, 'S1 深链不得加载 S2 私人历史')
      assert.notEqual(await position(web), firstThread, 'S1 深链不得成为 S2 选中项')
      log('S2-V3-cross-service', { sameEmail: true, oldDeepLinkRejected: true, noS1History: true, backNavigation: true })
    }

    const second = await context.newPage()
    await second.goto(webBase)
    const ownerA = await identity(second, webBase)
    assert.equal(ownerA, currentUserId)
    await second.evaluate(() => { window.addEventListener('storage', event => { if (event.key?.includes('auth')) event.stopImmediatePropagation() }, true) })
    let releaseLateResponse
    const lateGate = new Promise(resolve => { releaseLateResponse = resolve })
    await second.route(/\/conversations(?:\?|$)/, async route => {
      await lateGate
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'late workspace response' }) })
    })
    await second.goto(webBase)
    await signOut(web, webBase)
    const accountB = await register(web, webBase, randomUUID())
    accountB.userId = await identity(web, webBase)
    releaseLateResponse()
    await second.waitForTimeout(500)
    await second.reload()
    const ownerB = await identity(second, webBase)
    assert.equal(ownerB, accountB.userId)
    assert.equal((await second.locator('body').innerText()).includes(`V3-${stage}-乙`), false)
    await second.close()
    await signOut(web, webBase)
    await login(web, webBase, account.email, account.password)
    await web.goto(`${webBase}/#/chat/${v3Second}`)
    await waitFor(async () => (await visibleMessages(web)).includes(`V3-${stage}-乙`), 'A/B/A 返回消息归属')

    let releaseChat
    const chatGate = new Promise(resolve => { releaseChat = resolve })
    const failedChatRequests = []
    web.on('requestfailed', request => { if (request.url().includes('/chat/')) failedChatRequests.push(request.url()) })
    providers.setChatGate(chatGate)
    const beforeExit = providers.calls.length
    await web.getByLabel('消息输入框').fill(`${stage}-流中退出`)
    await web.getByLabel('消息输入框').press('Enter')
    await waitFor(() => providers.calls.length > beforeExit, '流中退出来源请求')
    await signOut(web, webBase)
    releaseChat()
    providers.setChatGate(undefined)
    await waitFor(() => providers.active === 0, '退出后供应商流关闭')
    assert.ok(failedChatRequests.length > 0, '退出必须取消聊天流')
    await login(web, webBase, account.email, account.password)
    log(`${stage}-V3`, { abAccounts: true, delayedBroadcast: true, lateResponseDiscarded: true, backNavigation: true, streamExitAborted: true, restart: stage === 'S1', crossService: stage === 'S2' })

    if (stage === 'S2') await verifyOfflineRecovery(backend, backendUrl, webBase, account, currentUserId)
    if (desktop) { await desktop.close(); desktop = undefined }
    await web.close()
    for (const server of servers) server.close()
    servers.clear()
    if (backend.exitCode === null) {
      backend.kill('SIGTERM')
      await once(backend, 'exit')
    }
    children.delete(backend)
    servicePassword = account.password
    if (stage === 'S1') {
      pools = await prepareBackendDatabase()
      await pools.appPool.query('TRUNCATE auth."user" CASCADE')
      await pools.appPool.query('TRUNCATE mastra.mastra_threads CASCADE')
      await pools.close()
      pools = undefined
    }
    accounts.length = 0
  }
  if (focusV5) {
    unexpectedProviderCalls = providers.fallbackCalls
    assert.equal(unexpectedProviderCalls, 0)
    console.log(`VERSIONS chromium=${evidence.versions.chromium} node=${process.version}`)
  } else {
  unexpectedProviderCalls = providers.fallbackCalls
  assert.equal(unexpectedProviderCalls, 0)
  const inspect = spawnSync('bash', ['-lc', `find "${desktopRoot}/release" -maxdepth 3 -type f | head -40`], { encoding: 'utf8' })
  evidence.packageFiles = inspect.stdout.trim().split('\n').filter(Boolean)
  const builderRequire = createRequire(realpathSync(join(desktopRoot, 'node_modules/electron-builder/package.json')))
  const asar = createRequire(builderRequire.resolve('app-builder-lib'))('@electron/asar')
  const archiveEntries = asar.listPackage(resolve(desktopRoot, 'release/mac-arm64/Feynman Learn Partner.app/Contents/Resources/app.asar'))
  assert.equal(archiveEntries.some(entry => /(^|\/)(agent|node_modules\/pg|mastra)(\/|$)/.test(entry)), false)
  assert.ok(evidence.packageFiles.some(file => file.endsWith('.dmg')))
  evidence.packageArchive = { entries: archiveEntries, agentBundled: false, dmgPresent: true }
  assert.equal(unexpectedProviderCalls, 0)
  evidence.completedAt = new Date().toISOString()
  evidence.status = 'passed'
  console.log(`VERSIONS chromium=${evidence.versions.chromium} node=${process.version}`)
  console.log('RESULT: V1-V6 passed; remote HTTPS not covered')
  }
} catch (error) {
  evidence.error = error instanceof Error ? error.message : String(error)
  evidence.failurePages = []
  for (const [index, page] of [...pages.entries()]) {
    if (!page.isClosed()) {
      evidence.failurePages.push({ index, url: page.url(), resources: await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name).filter(name => /127\.0\.0\.1|localhost/.test(name)).slice(-10)), text: (await page.locator('body').innerText().catch(() => '')).slice(0, 2000) })
      await page.screenshot({ path: join(artifacts, `failure-${index}.png`) }).catch(() => {})
    }
  }
  console.error(`FAIL: ${evidence.error}`)
  process.exitCode = 1
} finally {
  await writeFile(join(artifacts, 'result.json'), JSON.stringify(evidence, null, 2))
  if (desktop) await desktop.close().catch(() => {})
  if (browser) await browser.close().catch(() => {})
  for (const child of children) child.kill('SIGTERM')
  for (const server of servers) server.close()
  await providers?.close()
  await pools?.close()
  if (process.env.CLIENT_SMOKE_KEEP_PROFILE !== '1') await rm(work, { recursive: true, force: true })
}
