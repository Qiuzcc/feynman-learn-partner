import { observeRequests, checkWelcomeDraft } from './observe-requests.mjs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fork, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer as createListener } from 'node:net'
import test from 'node:test'
import { chromium, _electron } from 'playwright'
import { createServer } from 'vite'

async function localPort() {
  const server = createListener().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

async function checkBlockedQuestion(page, question, message) {
  const input = page.getByLabel('消息输入框')
  await input.fill(question)
  const notice = page.getByRole('alert').filter({ hasText: message })
  assert.equal(await notice.count(), 0)
  await input.press('Enter')
  await notice.waitFor()
  assert.equal(await input.inputValue(), question)
  assert.ok(await input.isEditable())
}

async function openGuest(page, home, control) {
  const [created] = await Promise.all([
    page.waitForResponse(
      r =>
        r.url().endsWith('/guest-sessions') && r.request().method() === 'POST',
    ),
    page.goto(home),
  ])
  assert.equal(created.status(), 201)
  await control('remember', (await created.json()).userId)
}

async function checkColdEntries(browser, home, control) {
  const context = await browser.newContext()
  const requests = observeRequests(context)
  try {
    const first = await context.newPage()
    await first.goto(home + '/#/chat/private')
    await first.getByRole('dialog').getByLabel('邮箱').waitFor()
    await first.keyboard.press('Escape')
    await first.getByRole('dialog').waitFor({ state: 'hidden' })
    requests.verify('POST', '/guest-sessions', 0)
    requests.verify('GET', '/conversations/private/messages', 0)
    assert.equal(await first.getByLabel('消息输入框').count(), 0)
    await first.goto('about:blank')
    const second = await context.newPage()
    const [a, b] = await Promise.all(
      [first, second].map(async (page, i) => {
        const identity = page.waitForResponse(
          r =>
            r.url().endsWith('/identity') &&
            r.request().method() === 'GET' &&
            r.ok(),
        )
        await page.goto(i ? home + '/#/chat/new' : home)
        await page.getByLabel('消息输入框').waitFor()
        return (await identity).json()
      }),
    )
    await control('remember', a.userId)
    assert.equal(a.kind, 'anonymous')
    assert.ok(a.userId)
    assert.equal(a.userId, b.userId)
    requests.verify('POST', '/guest-sessions', 1)
    requests.verify('POST', '/suggestions/welcome', 0)
  } finally {
    requests.dispose()
    await context.close()
  }
}

async function enterGuestPage(page, name) {
  const button = name => page.getByRole('button', { name, exact: true })
  if (await button('展开会话栏').isVisible()) await button('展开会话栏').click()
  await button(name).click()
  await button('导入示例文档').waitFor()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('alert').count(), 0)
}

function verifyFirstTurn(requests) {
  for (const path of [
    '/guest-sessions',
    '/conversations',
    '/chat/personalAssistant',
  ])
    requests.verify('POST', path, 1)
  requests.verify('POST', '/suggestions/welcome', 0)
}

async function exercise(page, home, { email, password, control }) {
  const button = (name, root = page) =>
    root.getByRole('button', { name, exact: true })
  const input = page.getByLabel('消息输入框')
  let dialog = page.getByRole('dialog')
  const visible = text =>
    page.getByText(text, { exact: true }).first().waitFor()
  const noMeter = async () =>
    assert.equal(
      await page.getByText(/剩余.*次|剩余.*分钟|即将用完/).count(),
      0,
    )
  const send = async text => {
    await input.fill(text)
    await input.press('Enter')
  }
  const download = async (target, text, source = page) => {
    const [file] = await Promise.all([
      source.waitForEvent('download'),
      target.click(),
    ])
    assert.match(file.suggestedFilename(), /\.md$/)
    const body = await readFile(await file.path(), 'utf8')
    assert.ok(body.includes(text))
  }
  const menu = async name => {
    if (
      !(await button(name).isVisible()) &&
      (await button('展开会话栏').isVisible())
    )
      await button('展开会话栏').click()
    await button(name).click()
  }
  let creates = 0,
    sends = 0
  const remember = async r => {
    if (r.url().endsWith('/guest-sessions') && r.status() === 201) {
      creates++
      await control('remember', (await r.json()).userId)
    }
    if (
      r.url().endsWith('/chat/personalAssistant') &&
      r.request().method() === 'POST'
    )
      sends++
  }
  const requests = observeRequests(page)
  page.on('response', remember)
  let step = '01 游客首页'
  try {
    await page.goto(home)
    await button('DeepSeek Flash').waitFor()
    await noMeter()
    assert.equal(creates, 1)
    await checkWelcomeDraft(page, requests)
    requests.verify('POST', '/suggestions/welcome', 0)
    step = '03 公共模型'
    await button('DeepSeek Flash').click()
    const model = page.getByRole('dialog', { name: '公共模型' })
    await model.waitFor()
    assert.equal(
      await model.getByRole('button', { name: /登录|注册/ }).count(),
      0,
    )
    await page.keyboard.press('Escape')
    step = '02 首问与历史'
    const held = Promise.withResolvers()
    await page.route(
      '**/chat/personalAssistant',
      async route => {
        await held.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      await Promise.all([
        page.waitForRequest('**/chat/personalAssistant'),
        send('解释散射'),
      ])
      await menu('知识库')
      await button('导入 Markdown').waitFor()
    } finally {
      held.resolve()
    }
    await page
      .getByRole('navigation', { name: '会话列表' })
      .getByRole('button', { name: /^打开 / })
      .first()
      .click()
    const answer = 'reply:deepseek-flash'
    await visible(answer)
    assert.equal(creates, 1)
    assert.equal(sends, 1)
    verifyFirstTurn(requests)
    assert.ok(await input.isEnabled())
    await page.reload()
    await visible(answer)
    const thread = page.url()
    const history = page
      .getByRole('navigation', { name: '会话列表' })
      .getByRole('button', { name: /^打开 / })
    for (const [entry, target, ready, hash] of [
      ['新建会话', button('新建会话'), input, '#/chat/new'],
      ['知识库', button('知识库'), button('导入 Markdown'), '#/knowledge'],
      ['费曼复述', button('费曼复述'), button('导入示例文档'), '#/retellings'],
      [
        '历史会话',
        history,
        page.getByText(answer, { exact: true }),
        new URL(thread).hash,
      ],
    ]) {
      step = `游客从外观设置进入${entry}`
      await menu('设置')
      await page.getByRole('tab', { name: '外观', selected: true }).waitFor()
      await target.click()
      await ready.or(dialog).first().waitFor()
      assert.equal(await dialog.count(), 0, `${step}不应弹出登录框`)
      assert.equal(new URL(page.url()).hash, hash)
    }
    await page.getByText(answer, { exact: true }).hover()
    await button('更多').first().click()
    await download(page.getByText('导出为 Markdown', { exact: true }), answer)
    step = '11 搜索受限与用户主动重试'
    await control('search')
    await send('联网查询散射')
    await visible('今日免费搜索额度已用完')
    await button('改用普通对话').click()
    await page.getByText(answer, { exact: true }).nth(1).waitFor()
    assert.equal(
      await page.getByText('联网查询散射', { exact: true }).count(),
      1,
    )
    await control('reset')
    step = '04 大纲和正文确认'
    await input.press('/')
    await page.getByText('生成知识文档', { exact: true }).first().click()
    await button('确认并继续').click()
    await button('保存到知识库').waitFor()
    await download(button('导出 Markdown'), 'workflow:')
    await button('保存到知识库').click()
    await page
      .getByText(/已保存/)
      .first()
      .waitFor()
    step = '10 仅在发送时提示模型到限'
    await page.goto(thread)
    await page.reload()
    await visible(answer)
    await control('model')
    await noMeter()
    await send('受限的问题')
    await visible('今日免费模型额度已用完')
    await visible('受限的问题')
    step = '05 额度耗尽仍可导出知识库文档'
    await menu('知识库')
    await page
      .getByText(/workflow:/)
      .first()
      .click()
    await download(button('导出为 Markdown'), 'workflow:')
    step = '06 登录提醒可取消'
    await menu('游客')
    await dialog.getByLabel('邮箱').waitFor()
    await dialog.getByRole('note').waitFor()
    await page.keyboard.press('Escape')
    await button('导出为 Markdown').waitFor()
    step = '14 全站额度耗尽'
    await control('global')
    const blocked = await page.context().browser().newPage()
    await openGuest(blocked, home, control)
    await button('DeepSeek Flash', blocked).waitFor()
    await checkBlockedQuestion(blocked, '全站受限', '今日公共服务额度已用完')
    await enterGuestPage(blocked, '知识库')
    await blocked.close()
    await control('reset')
    step = '13 移除配置并重启后历史仍可读'
    const ctx = page.context(),
      browser = ctx.browser(),
      url = page.url()
    const storageState = await ctx.storageState()
    await ctx.close()
    await control('restart')
    const noServices = await control('count')
    for (const name of ['知识库', '费曼复述']) {
      step = `13 无公共服务，新游客首次进入${name}`
      const visitor = await browser.newPage({
        viewport: { width: name === '知识库' ? 1350 : 390, height: 852 },
      })
      visitor.setDefaultTimeout(10000)
      await openGuest(visitor, home, control)
      await button('公共模型', visitor).waitFor()
      await enterGuestPage(visitor, name)
      const modal = visitor.getByRole('dialog')
      await button('导入示例文档', visitor).click()
      await button('为什么天空是蓝色的', modal).click()
      await modal.waitFor({ state: 'hidden' })
      if (name === '知识库') {
        await visitor
          .getByText(/为什么天空是蓝色的/)
          .first()
          .click()
        await button('导出为 Markdown', visitor).waitFor()
        await visitor.reload()
        await download(
          button('导出为 Markdown', visitor),
          '为什么天空是蓝色的',
          visitor,
        )
      } else {
        await button('开始复述', visitor).first().click()
        await button('开始复述', modal).waitFor()
        assert.equal(await modal.getByRole('alert').count(), 0)
        const [result] = await Promise.all([
          visitor.waitForResponse(
            r =>
              r.url().endsWith('/retellings') &&
              r.request().method() === 'POST',
          ),
          button('开始复述', modal).click(),
        ])
        assert.equal(result.status(), 403)
        await modal.getByRole('alert').waitFor()
        await visitor.keyboard.press('Escape')
        await button('开始复述', visitor).first().waitFor()
      }
      await visitor.close()
    }
    assert.equal((await control('count')).calls, noServices.calls)
    step = '13 移除配置并重启后历史仍可读'
    page = await (
      await browser.newContext({
        storageState,
        viewport: { width: 1350, height: 852 },
      })
    ).newPage()
    page.setDefaultTimeout(12000)
    await page.goto(url)
    dialog = page.getByRole('dialog')
    await download(button('导出为 Markdown'), 'workflow:')
    const other = await page.context().newPage()
    await other.goto(thread)
    other.setDefaultTimeout(8000)
    await other.getByText(answer, { exact: true }).first().waitFor()
    step = '06 双标签身份切换'
    await page.bringToFront()
    await menu('游客')
    await page.getByLabel('邮箱').fill(email)
    const pass = page.getByLabel('密码', { exact: true })
    await pass.fill('incorrect')
    await button('登录', dialog).click()
    await dialog.getByRole('alert').first().waitFor()
    await pass.fill(password)
    const before = await control('count')
    let staleRequests = 0
    page.context().on('request', request => {
      const path = new URL(request.url()).pathname
      if (
        request.method() !== 'OPTIONS' &&
        /^(\/knowledge-docs\/[^/]+\/visit|\/conversations\/[^/]+\/messages)$/.test(
          path,
        )
      )
        staleRequests++
    })
    await button('登录', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByPlaceholder(/请先配置模型/).waitFor()
    await other.bringToFront()
    await other
      .getByText(answer, { exact: true })
      .first()
      .waitFor({ state: 'hidden' })
    assert.equal((await control('count')).calls, before.calls)
    await other.getByPlaceholder(/请先配置模型/).waitFor()
    assert.equal(staleRequests, 0, '切换后不应请求旧账号内容')
    await other.close()
    const fresh = await page.context().browser().newPage()
    await fresh.setViewportSize({ width: 390, height: 844 })
    await openGuest(fresh, home, control)
    step = '窄屏游客从侧栏直接登录，取消后回到首页'
    await button('展开会话栏', fresh).click()
    await button('游客', fresh).click()
    await fresh.getByRole('dialog').getByLabel('邮箱').waitFor()
    await fresh.keyboard.press('Escape')
    await fresh.getByRole('dialog').waitFor({ state: 'hidden' })
    step = '13 新用户无配置保留输入'
    await checkBlockedQuestion(
      fresh,
      '没有公共模型',
      '当前暂未提供此项免费体验',
    )
    await fresh.getByRole('alert').getByRole('button', { name: /登录/ }).click()
    await fresh.getByLabel('邮箱').waitFor()
    await fresh.keyboard.press('Escape')
    await fresh.locator('textarea[aria-label="消息输入框"]:focus').waitFor()
    assert.equal(
      await fresh.getByLabel('消息输入框').inputValue(),
      '没有公共模型',
    )
    await fresh.close()
  } catch (e) {
    throw Error(step, { cause: e })
  } finally {
    requests.dispose()
  }
}

async function retell(page, home, control) {
  const button = (name, root = page) =>
    root.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const geometry = async () => {
    const title = page.getByRole('heading', { name: /选择复述材料/ })
    await title.waitFor()
    const banner = await page.locator('main section').first().boundingBox()
    assert.ok((await title.boundingBox()).y >= banner.y + banner.height)
    assert.ok(await title.evaluate(el => el.clientHeight < 55))
  }
  await openGuest(page, home, control)
  await button('DeepSeek Flash').waitFor()
  if (await button('展开会话栏').isVisible()) await button('展开会话栏').click()
  await button('费曼复述').click()
  await geometry()
  await button('导入示例文档').click()
  await button('为什么天空是蓝色的', dialog).click()
  await button('开始复述').first().waitFor()
  await geometry()
  await button('开始复述').first().click()
  await button('开始复述', dialog).click()
  await button('开始录音').click()
  await page.getByText('今日免费录音时长已用完').waitFor()
  assert.equal(
    await page.evaluate(() => window.syntheticTrack.readyState),
    'ended',
  )
  await page
    .getByText(/确认的最后一句/)
    .first()
    .waitFor()
  await control('model')
  await button('提交评估').click()
  await dialog.getByText('今日免费模型额度已用完').waitFor()
  await control('reset')
  await button('重新评估').click()
  await dialog.getByText('模拟评估通过').waitFor()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button('导出 Markdown', dialog).click(),
  ])
  const report = await readFile(await file.path(), 'utf8')
  assert.match(report, /模拟评估通过/)
  assert.match(report, /确认的最后一句/)
  await page.close()
}

async function checkDesktopLayout(app, win) {
  const native = await app.browserWindow(win)
  const button = name => win.getByRole('button', { name, exact: true })
  await button('知识库').click()
  await win.getByLabel('选择 Markdown 文件').setInputFiles({
    name: '图表检查.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# 图表检查\n\n```mermaid\nflowchart LR\nA --> B\n```'),
  })
  await win.getByText('图表检查', { exact: true }).first().click()
  const expand = button('放大查看')
  await expand.waitFor()
  async function closeDiagram() {
    await expand.click()
    const dialog = win.getByRole('dialog', { name: 'Mermaid 图表' })
    const close = dialog.getByRole('button', { name: 'Close' })
    await close.hover()
    // Playwright 的合成点击会绕过原生窗口拖拽命中测试，同时检查关闭按钮是否落入拖拽区。
    const blocked = await close.evaluate(el => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2,
        y = r.top + r.height / 2
      let drag = false
      for (const node of document.querySelectorAll('*')) {
        const region =
          getComputedStyle(node).getPropertyValue('-webkit-app-region')
        if (region !== 'drag' && region !== 'no-drag') continue
        const b = node.getBoundingClientRect()
        if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)
          drag = region === 'drag'
      }
      return drag
    })
    assert.equal(blocked, false, '关闭按钮被原生标题栏拖拽区覆盖')
    await close.click()
    await dialog.waitFor({ state: 'hidden' })
  }
  await native.evaluate(w => w.setSize(960, 640))
  await closeDiagram()
  const title = win.getByText('费曼学习搭档', { exact: true })
  const inset = (await title.boundingBox()).y
  await native.evaluate(w => w.maximize())
  await win.waitForFunction(() => innerWidth === screen.width)
  assert.equal((await title.boundingBox()).y, inset, '最大化时仍应为红绿灯留位')
  for (const full of [true, false]) {
    await native.evaluate((w, value) => w.setFullScreen(value), full)
    await win.waitForFunction(
      value =>
        document.documentElement.hasAttribute('data-desktop-fullscreen') ===
        value,
      full,
    )
    await win.waitForFunction(
      ({ full, inset }) => {
        const top = document
          .querySelector('[data-testid="sidebar-top"] span')
          .getBoundingClientRect().top
        return full ? top < inset - 10 : top >= inset - 2
      },
      { full, inset },
    )
    await closeDiagram()
  }
}

async function desktopCheck(base, home, fixture, control) {
  const root = fileURLToPath(new URL('../../desktop/', import.meta.url))
  const profile = await mkdtemp(join(tmpdir(), 'guest-desktop-'))
  const env = {
    ...process.env,
    VITE_BACKEND_BASE_URL: base,
    DESKTOP_RENDERER_URL: home,
  }
  let app
  try {
    execFileSync('pnpm', ['build:main'], { cwd: root, env, stdio: 'pipe' })
    app = await _electron.launch({
      cwd: root,
      executablePath: createRequire(join(root, 'package.json'))('electron'),
      args: ['--user-data-dir=' + profile, '.'],
      env,
      timeout: 25000,
    })
    const windowReady = async () => {
      for (let i = 0; i < 160; i++) {
        const page = app.windows().find(w => w.url().startsWith(home))
        if (page) return page
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      throw Error('未加载独立桌面渲染器')
    }
    const win = await windowReady()
    win.setDefaultTimeout(12000)
    const requests = observeRequests(win)
    const input = win.getByLabel('消息输入框')
    await win.getByRole('button', { name: 'DeepSeek Flash' }).waitFor()
    // Electron 的首个窗口可能在 Playwright 接管前就已完成建号。
    const identity = await win.evaluate(async base => {
      const count = performance.getEntriesByName(
        base + '/guest-sessions',
      ).length
      const response = await fetch(base + '/identity', {
        credentials: 'include',
      })
      return { ...(await response.json()), count }
    }, base)
    assert.equal(identity.kind, 'anonymous')
    assert.equal(identity.count, 1)
    await control('remember', identity.userId)
    await checkWelcomeDraft(win, requests)
    await input.fill('桌面首问')
    await input.press('Enter')
    const reply = win.getByText('reply:deepseek-flash', { exact: true })
    await reply.waitFor()
    requests.verify('POST', '/conversations', 1)
    requests.verify('POST', '/chat/personalAssistant', 1)
    requests.verify('POST', '/suggestions/welcome', 0)
    requests.dispose()
    await win.clock.setFixedTime(new Date())
    await win.evaluate(() => window.dispatchEvent(new Event('blur')))
    await win.clock.setFixedTime(new Date(Date.now() + 3700000))
    const recheck = win.waitForResponse(
      r => r.url().endsWith('/identity') && r.ok(),
    )
    await win.evaluate(() => window.dispatchEvent(new Event('focus')))
    await recheck
    await reply.hover()
    await win.getByRole('button', { name: '更多', exact: true }).first().click()
    // 客户端使用独立的持久会话，直接监听该会话的原生下载事件。
    const path = join(profile, 'reply.md')
    const [result] = await Promise.all([
      app.evaluate(
        ({ BrowserWindow }, { target, home }) =>
          new Promise(resolve => {
            const timer = setTimeout(() => resolve('timeout'), 12000)
            const window = BrowserWindow.getAllWindows().find(w =>
              w.webContents.getURL().startsWith(home),
            )
            window.webContents.session.once('will-download', (_, item) => {
              item.setSavePath(target)
              item.once('done', (_, state) => {
                clearTimeout(timer)
                resolve(state)
              })
            })
          }),
        { target: path, home },
      ),
      win.getByText('导出为 Markdown', { exact: true }).click(),
    ])
    assert.equal(result, 'completed')
    assert.match(await readFile(path, 'utf8'), /reply:deepseek-flash/)
    await win.route('**/auth/get-session', route =>
      route.abort('internetdisconnected'),
    )
    await win.reload()
    const retry = win.getByRole('button', { name: '重新连接' })
    await retry.waitFor()
    assert.equal(await input.count(), 0)
    await win.unroute('**/auth/get-session')
    await retry.click()
    await reply.waitFor()
    await checkDesktopLayout(app, win)
    await win.getByRole('button', { name: '游客', exact: true }).click()
    await win.getByRole('dialog').getByRole('note').waitFor()
    await win.getByLabel('邮箱').fill(fixture.email)
    await win.getByLabel('密码', { exact: true }).fill(fixture.password)
    await win
      .getByRole('dialog')
      .getByRole('button', { name: '登录', exact: true })
      .click()
    await win.getByPlaceholder(/请先配置模型/).waitFor()
    assert.equal(await reply.count(), 0)
  } finally {
    try {
      await app?.close()
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  }
}

async function runJourney() {
  const desktop = process.env.GUEST_DESKTOP === '1'
  if (desktop) process.env.DESKTOP_BUILD = '1'
  const base =
    (desktop ? 'http://localhost:' : 'http://127.0.0.1:') + (await localPort())
  process.env.VITE_BACKEND_BASE_URL = base
  const server = await createServer({
    server: {
      host: desktop ? 'localhost' : '127.0.0.1',
      port: await localPort(),
      strictPort: true,
    },
  })
  let browser, child
  try {
    await server.listen()
    const home = new URL(server.resolvedUrls.local[0]).origin
    child = fork('tests/helpers/guest-browser-fixture.ts', [base, home], {
      cwd: new URL('../../agent/', import.meta.url),
      execArgv: ['--import', 'tsx'],
      // 数据库辅助命令会回显测试连接参数，不向控制台转发。
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    const [fixture] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(60000) }),
      once(child, 'exit').then(() => {
        throw Error('后端夹具提前退出')
      }),
    ])
    if (desktop) {
      await desktopCheck(base, home, fixture, control)
      return
    }
    browser = await chromium.launch({
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    })
    await checkColdEntries(browser, home, control)
    const context = await browser.newContext({
      viewport: { width: 1350, height: 852 },
    })
    const page = await context.newPage()
    // 仅替换设备输入。录音控制、AudioWorklet、WebSocket 均走真实实现。
    const initAudio = () => {
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext()
        const output = context.createMediaStreamDestination()
        const oscillator = context.createOscillator()
        oscillator.connect(output)
        oscillator.start()
        await context.resume()
        const [track] = output.stream.getAudioTracks()
        const stop = track.stop.bind(track)
        track.stop = () => {
          stop()
          void context.close()
        }
        window.syntheticTrack = track
        return output.stream
      }
    }
    async function control(action, id) {
      const next = once(child, 'message', {
        signal: AbortSignal.timeout(75000),
      })
      child.send({ action, id })
      return (await next)[0]
    }
    page.setDefaultTimeout(12000)
    const status = await fetch(base + '/public-services/status')
    assert.equal(status.status, 200)
    assert.equal(status.headers.get('set-cookie'), null)
    assert.doesNotMatch(
      await status.text(),
      /secret|synthetic|remaining|apiKey|limit/i,
    )
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1350, height: 852 },
    ]) {
      const room = await browser.newPage({ viewport })
      await room.addInitScript(initAudio)
      room.setDefaultTimeout(14000)
      await retell(room, home, control)
      console.info('retell passed', viewport.width)
    }
    await exercise(page, home, { ...fixture, control })
  } finally {
    try {
      await browser?.close()
    } finally {
      const exited = child?.connected && once(child, 'exit')
      if (exited) child.disconnect()
      await server.close()
      if (exited) assert.equal((await exited)[0], 0)
    }
  }
}

test('游客学习、到限导出、撤除公共配置和切换账号', runJourney)
