import { observeRequests, checkWelcomeDraft } from './observe-requests.mjs'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { createServer as createListener } from 'node:net'
import test from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

async function localPort() {
  const server = createListener().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise(resolve => server.close(resolve))
  return port
}

async function exercise(page, home, { base, accounts }, checkReport) {
  const requests = observeRequests(page)
  const button = (name, root = page) =>
    root.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const go = path => page.goto(home + '/#/' + path)
  const login = async account => {
    await button('游客').click()
    await page.getByLabel('邮箱').fill(account.email)
    await page.getByLabel('密码', { exact: true }).fill(account.password)
    await button('登录', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
  }
  const configureSpeech = async provider => {
    await go('settings/speech')
    if (provider === 'bailian') {
      await page.getByRole('radio', { name: /百炼.*当前使用/ }).waitFor()
      await button('更换密钥').click()
      await page.getByLabel('API Key', { exact: true }).fill('invalid-key')
      await button('测试并更换').click()
      const alert = page.getByRole('alert')
      await alert.waitFor()
      assert.doesNotMatch(
        await alert.innerText(),
        /private-provider-detail|invalid-key/,
      )
      await button('取消').click()
      return
    }
    await button('火山引擎').click()
    await page.getByLabel('API Key', { exact: true }).fill('synthetic')
    await button('测试并接入').click()
    await page.getByRole('radio', { name: /火山引擎/ }).check()
    await button('测试并切换').click()
    await page.getByRole('radio', { name: /火山引擎.*当前使用/ }).waitFor()
  }
  const response = (suffix, method = 'GET') =>
    page
      .waitForResponse(
        r =>
          new URL(r.url()).pathname.endsWith(suffix) &&
          r.request().method() === method &&
          r.ok(),
      )
      .then(r => r.json())
  let step = '登录和默认模型配置'
  try {
    await go('')
    await login(accounts[0])
    const headers = { origin: home, 'X-Expected-User-Id': accounts[0].userId }
    await go('settings/ai-services')
    await page.getByRole('textbox', { name: '工作空间 ID' }).waitFor()
    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ width, height: 850 })
      await page.emulateMedia({ colorScheme: width === 375 ? 'dark' : 'light' })
      await page.getByRole('radio', { name: /火山引擎/ }).check()
      await page.getByLabel('方舟 API Key', { exact: true }).fill('ark-example')
      const panel = page.getByRole('tabpanel')
      assert.equal(
        await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1),
        true,
        'AI 服务横向溢出 ' + width,
      )
      await page.getByRole('radio', { name: /阿里云百炼/ }).check()
      assert.equal(
        await page.getByLabel('API Key', { exact: true }).inputValue(),
        '',
      )
    }
    const fee = page.getByText(/测试可能产生费用.*首次访问可能自动开通百炼工具/)
    await fee.waitFor()
    const search = page.getByRole('switch', { name: '联网搜索' })
    await search.focus()
    await page.keyboard.press('Space')
    assert.equal(await search.getAttribute('aria-checked'), 'false')
    assert.equal(await fee.count(), 0)
    await page.keyboard.press('Space')
    assert.equal(await search.getAttribute('aria-checked'), 'true')
    await fee.waitFor()
    await page.getByRole('textbox', { name: '工作空间 ID' }).fill('test')
    await page.getByLabel('API Key', { exact: true }).fill('synthetic')
    await button('测试并保存').click()
    await button('查看服务概览').click()
    await page.getByText('三项服务均已接入').waitFor()
    const settings = await (
      await page.request.get(base + '/settings', { headers })
    ).json()
    assert.equal(settings.models[0].modelId, 'qwen3.8-flash')
    assert.equal(settings.searchSettings.active, 'bailian')
    assert.equal(settings.speechSettings.active, 'bailian')
    assert.equal(settings.webSearch.apiKeyConfigured, false)
    await button('接入更多服务').click()
    await page.getByRole('radio', { name: /火山引擎/ }).check()
    assert.equal(
      await page.getByLabel('方舟 API Key', { exact: true }).inputValue(),
      '',
    )
    await button('取消').click()
    await page.getByText('三项服务均已接入').waitFor()
    step = '欢迎建议按工作区请求一次'
    const welcome = '/suggestions/welcome'
    const before = requests.count('POST', welcome)
    await Promise.all([response(welcome, 'POST'), page.reload()])
    await button('新建会话').click()
    await page.getByLabel('消息输入框').waitFor()
    await checkWelcomeDraft(page, requests)
    assert.equal(requests.count('POST', welcome) - before, 1)
    await button('新建会话').click()
    step = '导入 Markdown'
    await go('knowledge')
    await page.getByLabel('选择 Markdown 文件').setInputFiles({
      name: '网络基础.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(
        '# 网络基础\n\n## 三次握手\n\n客户端先发送 SYN。\n\n## 半关闭\n\n收到 FIN 可以继续发送数据。',
      ),
    })
    await page.getByText('网络基础', { exact: true }).first().waitFor()
    assert.equal(requests.count('POST', welcome) - before, 1)
    step = '百炼配置和创建复述'
    await configureSpeech('bailian')
    await go('retellings')
    await button('开始复述').first().click()
    await button('开始复述', dialog).click()
    await button('开始录音').waitFor()
    const sessionPath = new URL(page.url()).hash.slice(1)
    step = '切换三种查阅方式'
    const reference = page.getByLabel('参考文档')
    await button('大纲提示').press('Enter')
    await reference.getByText('三次握手').waitFor()
    assert.equal(await reference.getByText(/客户端/).count(), 0)
    await button('自由查阅').click()
    await reference.getByText(/客户端/).waitFor()
    await button('完全脱稿').click()
    await reference.waitFor({ state: 'detached' })
    step = '百炼首段录音'
    await button('开始录音').click()
    await page.getByText(/首次讲解/).waitFor()
    await button('结束本段').click()
    await button('修正转写').waitFor()
    step = '刷新恢复和纠错'
    const released = async () =>
      assert.equal(
        await page.evaluate(() => window.syntheticTrack.readyState),
        'ended',
      )
    await released()
    await checkReport()
    await page.reload()
    await button('修正转写').click()
    const transcript = dialog.getByLabel('第 1 段转写')
    assert.ok((await transcript.inputValue()).includes('首次讲解'))
    const correction = '客户端先发 SYN，服务端确认后，客户端再确认。'
    await transcript.fill(correction)
    await button('保存修改', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    step = '切换火山并重新进入草稿'
    await button('保存并返回').click()
    await button('保存并返回', dialog).click()
    await button('继续复述').first().waitFor()
    await configureSpeech('volcengine')
    await go('retellings')
    await button('继续复述').first().click()
    await page.getByText(correction).waitFor()
    step = '转到后台停留在复述页，主动离开后从通知打开首轮报告'
    const releaseReport = Promise.withResolvers()
    await page.route(
      '**/retellings/*/reports',
      async route => {
        const upstream = await route.fetch()
        await releaseReport.promise
        await route.fulfill({ response: upstream })
      },
      { times: 1 },
    )
    await button('提交评估').click()
    await button('转到后台', dialog).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).hash.slice(1), sessionPath)
    assert.ok(await button('后台评估中').isDisabled())
    await button('自由查阅').click()
    await reference.getByText(/客户端/).waitFor()
    await button('保存并返回').click()
    await button('保存并返回', dialog).click()
    await button('继续复述').first().waitFor()
    await go('knowledge')
    await page.getByText('网络基础', { exact: true }).first().waitFor()
    releaseReport.resolve()
    const notification = page.getByRole('button', {
      name: /评估已完成.*查看报告/,
    })
    await notification.waitFor()
    assert.equal(new URL(page.url()).hash, '#/knowledge')
    await notification.click()
    await dialog.getByText('首轮反馈').waitFor()
    assert.equal(new URL(page.url()).hash.slice(1), sessionPath)
    await page.setViewportSize({ width: 960, height: 640 })
    await page.emulateMedia({ colorScheme: 'dark' })
    step = '火山补讲'
    await button('继续复述', dialog).click()
    await page.getByText(/补充讲解/).waitFor()
    await page.setViewportSize({ width: 390, height: 680 })
    step = '第二轮评估和结束确认'
    await button('提交评估').click()
    await dialog.getByText('最终反馈').waitFor()
    await released()
    await button('结束复述', dialog).click()
    const detail = async () =>
      (await page.request.get(base + sessionPath, { headers })).json()
    assert.equal((await detail()).status, 'draft')
    const [finish] = await Promise.all([
      response('/finish', 'POST'),
      button('结束并更新记忆', dialog).click(),
    ])
    assert.equal(finish.memoryStatus, 'synced')
    step = '检查统计和历轮快照'
    const [overview] = await Promise.all([
      response('/retellings/overview'),
      button('返回概览', dialog).click(),
    ])
    const session = await detail()
    assert.equal(session.status, 'finished')
    assert.equal(overview.documents[0].completedCount, 1)
    assert.equal(
      overview.days.reduce((n, day) => n + day.count, 0),
      1,
    )
    assert.deepEqual(
      session.reports.map(r => r.transcript),
      [[correction], [correction, '补充讲解']],
    )
    await page.setViewportSize({ width: 1280, height: 850 })
    await button('查看报告').first().click()
    await dialog.getByText('最终反馈').waitFor()
    await page.keyboard.press('Escape')
    step = '新聊天读取最终摘要'
    await dialog.waitFor({ state: 'hidden' })
    await button('新建会话').click()
    await checkWelcomeDraft(page, requests)
    await page.getByLabel('消息输入框').fill('回顾学习进度')
    await button('发送消息').click()
    await page.getByText('reply:qwen3.8-flash').waitFor()
    requests.verify('POST', '/conversations', 1)
    requests.verify('POST', '/chat/personalAssistant', 1)
    step = '退出并切换工作区'
    await go('settings/account')
    await button('退出登录').click()
    await login(accounts[1])
    const [other] = await Promise.all([
      response('/retellings/overview'),
      go('retellings'),
    ])
    assert.equal(other.documents.length, 0)
    assert.equal(other.completedDocumentCount, 0)
    assert.equal(await page.getByText('网络基础').count(), 0)
    assert.equal(
      (
        await page.request.get(base + sessionPath, {
          headers: { ...headers, 'X-Expected-User-Id': accounts[1].userId },
        })
      ).status(),
      404,
    )
    step = '独立工作区文档切换、目录、确认框与保存'
    await go('knowledge')
    await page.setViewportSize({ width: 1600, height: 900 })
    async function upload(title, content) {
      const [data] = await Promise.all([
        response('/knowledge-docs/import', 'POST'),
        page.getByLabel('选择 Markdown 文件').setInputFiles({
          name: title + '.md',
          mimeType: 'text/markdown',
          buffer: Buffer.from('# ' + title + '\n\n' + content),
        }),
      ])
      await page.getByText(title, { exact: true }).first().waitFor()
      return '/knowledge-docs/' + data.document.id
    }
    const ocr = '<!-- 这是一张图片，ocr 内容为：握手示意图 -->'
    const font = '<font style="color:red;">'
    const a = await upload(
      '示例甲',
      [
        '## 甲目录',
        '导入甲',
        ocr,
        '前面 ' + font + '重点</font> 后面',
        '```js\nconst a = 1\n```',
      ].join('\n\n'),
    )
    const b = await upload('示例乙', '## 乙目录\n\n正文乙')
    const open = async path => {
      const visit = path + '/visit'
      const before = requests.count('POST', visit)
      await Promise.all([
        response(visit, 'POST'),
        go('knowledge/' + path.split('/').at(-1)),
      ])
      requests.verify('POST', visit, before + 1)
    }
    await open(a)
    await open(b)
    const editor = page.locator('article .ProseMirror')
    await editor.getByText('正文乙').waitFor()
    assert.equal(await editor.count(), 1)
    assert.equal(await editor.getAttribute('contenteditable'), 'false')
    assert.doesNotMatch(await editor.innerText(), /导入甲/)
    await page
      .getByRole('navigation', { name: '本文目录' })
      .getByText('乙目录')
      .waitFor()
    await button('编辑').click()
    await editor.getByText('正文乙').click()
    await page.keyboard.press('End')
    await page.keyboard.insertText('保存标记')
    const cancel = button('取消')
    for (const verifySession of [false, true]) {
      await cancel.click()
      const keep = button('继续编辑')
      await keep.waitFor()
      if (verifySession) {
        step = '身份复核暂时遮罩确认框，恢复后关闭仍聚焦原按钮'
        const resume = Promise.withResolvers()
        await page.route(
          '**/auth/get-session',
          async route => {
            await resume.promise
            await route.continue()
          },
          { times: 1 },
        )
        try {
          await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
          await keep.waitFor({ state: 'hidden' })
        } finally {
          resume.resolve()
        }
        await keep.waitFor()
      }
      assert.ok(await keep.evaluate(node => document.activeElement === node))
      await page.keyboard.press('Escape')
      await keep.waitFor({ state: 'hidden' })
      assert.ok(await cancel.evaluate(node => document.activeElement === node))
    }
    step = '保存后返回只读模式'
    await Promise.all([response(b, 'PATCH'), button('保存').click()])
    await button('编辑').waitFor()
    await open(a)
    await editor.getByText('导入甲').waitFor()
    await editor.locator('.cm-editor').waitFor()
    step = '只读展示导入标记，编辑模式保留原始内容'
    const note = editor.getByRole('button', { name: /图片识别文字/ })
    await note.waitFor()
    assert.equal(await note.getAttribute('aria-expanded'), 'false')
    await note.click()
    assert.equal(await note.getAttribute('aria-expanded'), 'true')
    assert.match(await note.getAttribute('aria-label'), /握手示意图/)
    const fontTag = editor.getByText(font, { exact: true })
    await fontTag.waitFor({ state: 'attached' })
    assert.equal(await fontTag.isVisible(), false)
    await button('编辑').click()
    await editor.getByText(ocr, { exact: true }).waitFor()
    await fontTag.waitFor()
    assert.equal(await note.count(), 0)
    await button('取消').click()
    await note.waitFor()
    requests.verify('PATCH', a, 0)
    step = '切回文档确认保存内容'
    await open(b)
    await editor.getByText(/保存标记/).waitFor()
    assert.equal(await editor.count(), 1)
    requests.verify('PATCH', b, 1)
    requests.verify('POST', a + '/visit', 2)
    requests.verify('POST', b + '/visit', 2)
    return {
      documents: overview.documents.length,
      completed: overview.completedDocumentCount,
      rounds: session.reports.length,
    }
  } catch (error) {
    throw new Error('失败步骤 ' + step, { cause: error })
  } finally {
    requests.dispose()
  }
}

async function runJourney() {
  const base = 'http://127.0.0.1:' + (await localPort())
  process.env.VITE_BACKEND_BASE_URL = base
  const endpoint =
    'https://fixture.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y'
  Object.assign(process.env, {
    DEPLOYMENT_MODE: 'dev',
    TELEMETRY_ENABLED: 'true',
    RUM_WEB_ENABLED: 'true',
    RUM_WEB_ENDPOINT: endpoint,
    RUM_TRACE_PERCENT: '100',
    RUM_SESSION_PERCENT: '100',
  })
  const server = await createServer({
    server: { host: '127.0.0.1', port: await localPort(), strictPort: true },
  })
  let browser, child
  try {
    await server.listen()
    const home = new URL(server.resolvedUrls.local[0]).origin
    child = fork('tests/helpers/retelling-fixture.ts', [base, home], {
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
    browser = await chromium.launch({
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    })
    const page = await browser.newPage({
      viewport: { width: 1280, height: 850 },
    })
    // 仅替换设备输入。录音控制、AudioWorklet、WebSocket 均走真实实现。
    await page.addInitScript(() => {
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
    })
    page.setDefaultTimeout(10000)
    const renderer = process.env.DESKTOP_BUILD === '1'
    const events = [],
      operations = new Set(),
      stops = []
    await page.route(endpoint, route => {
      const req = route.request()
      if (req.method() === 'POST') {
        events.push(...req.postDataJSON().events)
        collect(events)
      }
      return route.fulfill({
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    })
    page.on('websocket', ws => {
      if (!ws.url().endsWith('/stream')) return
      ws.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string') {
          const msg = JSON.parse(payload)
          if (msg.type === 'ready' && msg.operationId)
            operations.add(msg.operationId)
        }
      })
      ws.on('framesent', ({ payload }) => {
        if (typeof payload === 'string') {
          const msg = JSON.parse(payload)
          if (msg.type === 'stop' && msg.diagnostics)
            stops.push(msg.diagnostics)
        }
      })
    })
    const received = Promise.withResolvers()
    const collect = list => {
      if (list.some(e => e.name === 'retelling.recording')) received.resolve()
    }
    if (renderer) {
      await page.exposeFunction('fixtureReport', list => {
        events.push(...list)
        collect(list)
      })
      await page.addInitScript(
        ({ base, endpoint }) => {
          window.diagnostics = {
            read: () => ({
              enabled: true,
              origin: base,
              endpoint,
              deploymentMode: 'dev',
              release: 'desktop-1234567890abcdef',
              sessionPercent: 100,
              tracePercent: 100,
            }),
            onDisabled: () => () => {},
            microphoneStatus: async () => 'not-determined',
          }
          window.ArmsEventBridge = {
            send: raw => void window.fixtureReport(JSON.parse(raw)),
          }
        },
        { base, endpoint },
      )
    }
    const result = await exercise(page, home, fixture, async () => {
      const signal = AbortSignal.timeout(6000)
      await Promise.race([
        received.promise,
        new Promise((_, reject) =>
          signal.addEventListener('abort', () =>
            reject(Error('missing recording event before reload')),
          ),
        ),
      ])
    })

    const records = events.filter(e => e.name === 'retelling.recording')
    if (renderer)
      assert.equal(records[0]?.properties.permissionAfter, 'not-determined')
    assert.ok(operations.size >= 2, 'missing v2 operations: ' + operations.size)
    assert.ok(
      stops.some(s => s.sentBytes > 0 && s.receivedPartial > 0),
      'missing diagnostics',
    )
    assert.ok(
      records.some(
        e =>
          operations.has(e.properties.operation_id) &&
          e.properties.display === 'rendered' &&
          e.properties.captureResult === 'started' &&
          e.properties.receivedFinal > 0,
      ),
      'missing associated rendered result: ' + records.length,
    )
    assert.doesNotMatch(
      JSON.stringify([records, stops]),
      /首次讲解|private-provider-detail/,
    )
    return result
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

test('真实页面从导入到补讲结束', async () =>
  assert.deepEqual(await runJourney(), {
    documents: 1,
    completed: 1,
    rounds: 2,
  }))
