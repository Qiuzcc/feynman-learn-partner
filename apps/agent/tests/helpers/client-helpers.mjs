import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

async function chromiumExecutable() {
  if (process.env.CLIENT_SMOKE_CHROMIUM)
    return process.env.CLIENT_SMOKE_CHROMIUM
  const installed = chromium.executablePath()
  if (existsSync(installed)) return installed
  const cache = join(process.env.HOME, 'Library/Caches/ms-playwright')
  const entries = await readdir(cache).catch(() => [])
  for (const entry of entries
    .filter(name => /^chromium-\d+$/.test(name))
    .sort()
    .reverse()) {
    const path = join(
      cache,
      entry,
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    )
    if (existsSync(path)) return path
  }
  throw new Error('请先安装 Playwright Chromium，或设置 CLIENT_SMOKE_CHROMIUM')
}

async function waitFor(predicate, label, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100))
  }
  assert.fail(`等待超时: ${label}`)
}

async function api(
  page,
  base,
  path,
  { method = 'GET', body, expectedUser, version } = {},
) {
  return page.evaluate(
    async ({ base, path, method, body, expectedUser, version }) => {
      const response = await fetch(base + path, {
        method,
        credentials: 'include',
        headers: {
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(expectedUser ? { 'X-Expected-User-Id': expectedUser } : {}),
          ...(version === undefined ? {} : { 'If-Match': `"${version}"` }),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const contentType = response.headers.get('content-type') ?? ''
      return {
        status: response.status,
        body: contentType.includes('json')
          ? await response.json()
          : await response.text(),
      }
    },
    { base, path, method, body, expectedUser, version },
  )
}

async function readOwner(page, base) {
  const result = await api(page, base, '/identity')
  assert.ok([200, 401].includes(result.status), '身份接口异常')
  return result.status === 200 ? result.body : null
}

async function identity(page, base) {
  return (await readOwner(page, base))?.userId ?? null
}

function waitForMember(page, base) {
  return waitFor(
    async () => (await readOwner(page, base))?.kind === 'member',
    '等待工作区切换为会员身份',
  )
}

async function login(page, base, email, password) {
  await waitFor(
    () => page.getByRole('button', { name: '游客', exact: true }).isVisible(),
    '登录入口',
  )
  await page.getByRole('button', { name: '游客', exact: true }).click()
  await page.getByLabel('邮箱').fill(email)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '登录', exact: true })
    .click()
  await waitForMember(page, base)
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.waitForLoadState('networkidle')
}

async function register(
  page,
  base,
  password,
  email = `client-${randomUUID()}@example.com`,
) {
  const account = {
    email,
    password,
    name: '费曼学习搭档双端验收长昵称用于检查侧栏截断效果',
  }

  await page.getByRole('button', { name: '游客', exact: true }).click()
  await page.getByRole('button', { name: '立即注册' }).click()
  await page.getByLabel('昵称', { exact: true }).fill(account.name)
  await page.getByLabel('邮箱').fill(email)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByLabel('确认密码', { exact: true }).fill(password)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '注册', exact: true })
    .click()
  await page.waitForLoadState('networkidle')
  if (
    !(await page.getByRole('button', { name: '登录', exact: true }).count())
  ) {
    await waitForMember(page, base)
    return account
  }
  await page.getByRole('dialog').getByLabel('邮箱').fill(email)
  await page
    .getByRole('dialog')
    .getByLabel('密码', { exact: true })
    .fill(password)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '登录', exact: true })
    .click()
  await waitForMember(page, base)
  await page.waitForLoadState('networkidle')
  return account
}

async function configure(page, base, userId, providersUrl) {
  const current = await api(page, base, '/settings', { expectedUser: userId })
  assert.equal(current.status, 200)
  const result = await api(page, base, '/settings/models', {
    method: 'POST',
    expectedUser: userId,
    version: current.body.version,
    body: {
      providerId: 'local',
      providerName: 'Local Smoke',
      baseUrl: providersUrl,
      apiKey: 'smoke-secret-not-exported',
      models: [
        {
          modelId: 'smoke-model',
          contextWindow: 200000,
          reasoningLevels: ['high'],
        },
      ],
    },
  })
  assert.equal(result.status, 200)
  const model = result.body.models.find(item => item.modelId === 'smoke-model')
  assert.ok(model)
  const defaults = await api(page, base, '/settings/conversation-defaults', {
    method: 'PUT',
    expectedUser: userId,
    version: result.body.version,
    body: { modelEntryId: model.id, contextUsageLimit: 200000 },
  })
  assert.equal(defaults.status, 200)
  const search = await api(page, base, '/settings/web-search', {
    method: 'PUT',
    expectedUser: userId,
    version: defaults.body.version,
    body: { apiKey: 'smoke-secret-not-exported' },
  })
  assert.equal(search.status, 200)
  return model
}

function streamText(raw) {
  return raw
    .split('\n')
    .flatMap(line => {
      if (!line.startsWith('data: ')) return []
      try {
        const event = JSON.parse(line.slice(6))
        return event.type === 'text-delta' && typeof event.delta === 'string'
          ? [event.delta]
          : []
      } catch {
        return []
      }
    })
    .join('')
}

async function createMessages(page, base, userId, marker) {
  const threads = []
  for (const label of ['甲', '乙']) {
    const created = await api(page, base, '/conversations', {
      method: 'POST',
      expectedUser: userId,
      body: {},
    })
    assert.equal(created.status, 201)
    const id = created.body.conversation.id

    const renamed = await api(page, base, `/conversations/${id}`, {
      method: 'PATCH',
      expectedUser: userId,
      body: { title: `${marker}-${label}` },
    })
    assert.equal(renamed.status, 200)
    const stream = await api(page, base, '/chat/personalAssistant', {
      method: 'POST',
      expectedUser: userId,
      body: {
        messages: [
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: `${marker}-${label}` }],
          },
        ],
        memory: { thread: id },
      },
    })
    assert.equal(stream.status, 200)
    assert.ok(
      streamText(stream.body).includes('reply:smoke-model'),
      `聊天响应缺少替身标记: ${stream.status}`,
    )
    threads.push(id)
  }
  return threads
}

async function accountTab(page, base, pageBase = base) {
  await page.goto(`${pageBase}/#/settings/account`)
  await page.getByRole('heading', { name: '账户设置' }).waitFor()
}

async function signOut(page, base, pageBase = base) {
  await accountTab(page, base, pageBase)
  const [logout] = await Promise.all([
    page.waitForResponse(
      r =>
        r.url().endsWith('/auth/sign-out') && r.request().method() === 'POST',
    ),
    page.getByRole('button', { name: '退出登录' }).click(),
  ])
  assert.equal(logout.status(), 200)
  await page.getByRole('button', { name: '游客', exact: true }).waitFor()
  assert.equal((await readOwner(page, base))?.kind, 'anonymous')
}

export {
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
}
