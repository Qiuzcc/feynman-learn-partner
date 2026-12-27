import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, cp, rm, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const require = createRequire(import.meta.url)
const { _electron } = createRequire(
  new URL('../../web/package.json', import.meta.url),
)('playwright')

function build(enabled) {
  execFileSync(process.execPath, ['scripts/build-main.mjs'], {
    cwd: join(import.meta.dirname, '..'),
    env: {
      ...process.env,
      VITE_BACKEND_BASE_URL: 'http://127.0.0.1:4111',
      TELEMETRY_ENABLED: String(enabled),
      RUM_ELECTRON_ENABLED: 'true',
      RUM_ELECTRON_ENDPOINT:
        'https://fixture.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y',
      RUM_TRACE_PERCENT: '100',
      RUM_SESSION_PERCENT: '100',
      DEPLOYMENT_MODE: 'selfhost',
    },
    stdio: 'pipe',
  })
}
export async function checkDesktop(enabled = false) {
  const dir = await mkdtemp(join(tmpdir(), 'flp-telemetry-'))
  let app
  try {
    if (enabled) build(true)
    await cp(
      'apps/desktop/node_modules/@arms/rum-electron',
      join(dir, 'node_modules/@arms/rum-electron'),
      { recursive: true, dereference: true },
    )
    await cp('apps/desktop/build/dev.png', join(dir, 'build/dev.png'))
    await cp('apps/desktop/dist', join(dir, 'dist'), { recursive: true })
    await cp('apps/web/out', join(dir, 'resources/web'), { recursive: true })
    const partition =
      'persist:flp-' +
      createHash('sha256').update('http://127.0.0.1:4111').digest('hex')
    // An old installation's preference must not override the deployment configuration.
    if (enabled)
      await writeFile(
        join(dir, 'diagnostics-selfhost-' + partition.slice(8) + '.txt'),
        'no',
      )
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'flp-telemetry-smoke', main: 'entry.cjs' }),
    )
    await writeFile(
      join(dir, 'entry.cjs'),
      `const {app,session}=require('electron')
 require('electron').dialog.showErrorBox=(title,message)=>{console.error(title,message);app.exit(1)}
 app.setPath('userData',__dirname)
 globalThis.wire=[]
 globalThis.fetch=async (url,options)=>{if(options.body)globalThis.wire.push(JSON.parse(options.body));return new Response(null,{status:204})}
 require('node:net').Socket.prototype.connect=function(){throw Error('No external connections')}
 app.whenReady().then(()=>session.fromPartition('${partition}').webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,cb)=>cb({cancel:true})))
 require('./dist/main.cjs')`,
    )
    const main = await readFile(join(dir, 'dist/main.cjs'), 'utf8')
    assert.ok(
      !main.includes('ARMS_LICENSE_KEY') &&
        main.includes('fixture.log.aliyuncs.com') === enabled,
    )
    const env = {
      ...process.env,
      DESKTOP_RENDERER_URL: '',
      NODE_PATH: join(import.meta.dirname, '../node_modules'),
    }
    delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({
      executablePath: require('electron'),
      args: [
        '--user-data-dir=' + dir,
        '--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND',
        dir,
      ],
      env,
      timeout: 15000,
    })
    const window = await app.firstWindow({ timeout: 10000 })
    await window.waitForLoadState('domcontentloaded')
    assert.ok(window.url().startsWith('app://mastra-shell/index.html'))
    if (enabled) {
      const active = await window.evaluate(
        async () => (await window.diagnostics.read()).enabled,
      )
      assert.ok(active, 'diagnostics read failed')
      await window.waitForFunction(() => !!window.RumSDK, null, {
        timeout: 4000,
      })
      await window.evaluate(() => {
        location.hash = '#/knowledge/PRIVATE_TEST_SENTINEL'
        setTimeout(() => {
          throw new Error('PRIVATE_TEST_SENTINEL')
        })
      })
      const operation = await window.evaluate(async () => {
        const id = crypto.randomUUID()
        const permissionAfter = await window.diagnostics.microphoneStatus()
        window.ArmsEventBridge.send(
          JSON.stringify([
            {
              event_type: 'custom',
              type: 'retelling',
              name: 'retelling.recording',
              value: 1,
              properties: {
                epoch: crypto.randomUUID(),
                release: 'renderer-1234567890abcdef',
                operation_id: id,
                permissionAfter,
                display: 'not_received',
                captureResult: 'failed',
                failureReason: 'capture_failed',
                errorRendered: true,
                device: 'PRIVATE_TEST_SENTINEL',
              },
            },
          ]),
        )
        return { id, permissionAfter }
      })
      await window.waitForTimeout(1800)
      const reports = await app.evaluate(() => globalThis.wire)
      assert.ok(!JSON.stringify(reports).includes('PRIVATE_TEST_SENTINEL'))
      const recording = reports
        .flatMap(r => r.events)
        .find(e => e.name === 'retelling.recording')
      assert.equal(recording?.properties.operation_id, operation.id)
      assert.equal(
        recording.properties.permissionAfter,
        operation.permissionAfter,
      )
      assert.equal(recording.properties.display, 'not_received')
      assert.equal(recording.properties.captureResult, 'failed')
      assert.equal(recording.properties.failureReason, 'capture_failed')
      assert.equal(recording.properties.errorRendered, true)
      const views = reports.flatMap(r =>
        r.events.filter(e => e.type === 'pv').map(e => e.view ?? r.view),
      )
      assert.deepEqual(
        views.map(view => view.name),
        ['/', '/knowledge/:id'],
      )
      assert.notEqual(views[0].id, views[1].id)
      assert.ok(
        reports.some(r => r.app.version.startsWith('renderer-')),
        'renderer release was lost',
      )
      assert.equal(
        reports
          .flatMap(r => r.events)
          .filter(e => e.message === 'script.client_error').length,
        1,
      )
      assert.equal(
        await app.evaluate(({ ipcMain }) =>
          ipcMain.listenerCount('arms:rum-bridge'),
        ),
        1,
      )
      console.log('Electron automatic startup and real SDK bridge OK')
      return
    }
    assert.deepEqual(
      await window.evaluate(async () => [
        !!window.RumSDK,
        await window.diagnostics.read(),
      ]),
      [false, { enabled: false }],
    )
    assert.equal(
      await app.evaluate(({ ipcMain }) =>
        ipcMain.listenerCount('arms:rum-bridge'),
      ),
      0,
    )
    console.log('Electron main/preload/renderer disabled OK')
  } finally {
    if (enabled) build(false)
    await app?.close()
    await rm(dir, { recursive: true, force: true })
  }
}
