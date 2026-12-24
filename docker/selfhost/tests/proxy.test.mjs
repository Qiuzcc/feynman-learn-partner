import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { root, withProject } from './fixture.mjs'
test('同源页面、API 和可取消事件流', t =>
  withProject(t, async ({ files, dir, compose }) => {
    const file = join(dir, 'proxy.json')
    writeFileSync(
      file,
      JSON.stringify({
        services: {
          agent: {
            image: 'node:24-bookworm-slim',
            volumes: [
              join(root, 'docker/selfhost/tests/upstream.mjs') +
                ':/upstream.mjs:ro',
            ],
            command: ['node', '/upstream.mjs'],
          },
          web: {
            build: {
              context: root,
              dockerfile: 'docker/selfhost/web.Dockerfile',
            },
            ports: ['127.0.0.1::8080'],
            environment: { SITE_ADDRESS: 'http://127.0.0.1:8080' },
          },
        },
      }),
    )
    files.push(file)
    compose('up', '--build', '-d', '--wait')
    for (const url of ['http://127.0.0.1:8080', 'https://learn.example'])
      compose(
        'exec',
        '-T',
        '-e',
        'SITE_ADDRESS=' + url,
        'web',
        'caddy',
        'validate',
        '--config',
        '/etc/caddy/Caddyfile',
      )
    const base = 'http://' + compose('port', 'web', '8080')
    const get = (path, options = {}) =>
      fetch(base + path, { signal: AbortSignal.timeout(5000), ...options })
    const redirect = await get('/home?from=readme', { redirect: 'manual' })
    assert.ok([301, 308].includes(redirect.status), String(redirect.status))
    assert.equal(
      new URL(redirect.headers.get('location'), base).href,
      base + '/home/?from=readme',
    )
    const home = await get('/home/')
    assert.equal(home.status, 200)
    assert.equal(home.headers.get('cache-control'), 'no-cache')
    const html = await home.text()
    const direct = await get('/home/index.html')
    assert.equal(direct.headers.get('cache-control'), 'no-cache')
    assert.equal(await direct.text(), html)
    for (const ext of ['css', 'js', 'webp']) {
      const asset = Array.from(
        html.matchAll(/"(\/home\/assets\/[^"]+)"/g),
        m => m[1],
      ).find(path => path.endsWith('.' + ext))
      assert.ok(asset, ext)
      const response = await get(asset)
      assert.equal(response.status, 200)
      assert.equal(
        response.headers.get('cache-control'),
        'public, max-age=31536000, immutable',
      )
    }
    for (const path of [
      '/home/missing',
      '/home/assets/missing-AbCd1234.js',
      '/home/CAPTURES.md',
      '/home/.env',
    ]) {
      const missing = await get(path)
      assert.equal(missing.status, 404)
      assert.doesNotMatch(
        missing.headers.get('cache-control') ?? '',
        /immutable/,
      )
    }
    assert.equal(
      compose('exec', '-T', 'web', 'find', '/srv', '-name', '*.map'),
      '',
    )
    const cfg = await get('/rum-config.json')
    assert.equal(cfg.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await cfg.json(), { enabled: false })
    for (const [mode, active, percent] of [
      ['cloud', true, '0'],
      ['selfhost', false, '10'],
      ['selfhost', true, '10'],
      ['cloud', true, '-1'],
      ['cloud', true, '1"\n'],
    ]) {
      const endpoint =
        'https://' +
        mode +
        '.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y'
      const config = JSON.parse(
        compose(
          'exec',
          '-T',
          '-e',
          'DEPLOYMENT_MODE=' + mode,
          '-e',
          'DECLARED_DEPLOYMENT_MODE=' + mode,
          '-e',
          'TELEMETRY_ENABLED=' + active,
          '-e',
          'RUM_WEB_ENABLED=true',
          '-e',
          'RUM_WEB_ENDPOINT=' + endpoint,
          '-e',
          'RUM_TRACE_PERCENT=' + percent,
          'web',
          'sh',
          '-c',
          `caddy(){ cat "$RUM_CONFIG_DIR/rum-config.json"; }; eval "$(sed 's/^exec caddy/caddy/' /start-web.sh)"`,
        ),
      )
      if (!active || !['10', '0'].includes(percent))
        assert.deepEqual(config, { enabled: false })
      else
        assert.deepEqual(config, {
          enabled: true,
          deploymentMode: mode,
          release: compose('exec', '-T', 'web', 'cat', '/web-release'),
          endpoint,
          sessionPercent: 100,
          tracePercent: Number(percent),
        })
    }
    assert.equal((await get('/assets/app.js.map')).status, 404)
    const index = await get('/index.html')
    assert.equal(index.headers.get('cache-control'), 'no-cache')
    const page = await index.text()
    assert.doesNotMatch(page, /\/home\/assets\//)
    for (const ext of ['js', 'css']) {
      const url = page
        .match(new RegExp('"/assets/[^"]+\\.' + ext + '"'))?.[0]
        .slice(1, -1)
      assert.ok(url)
      const gzip = await get(url, { headers: { 'accept-encoding': 'gzip' } })
      const plain = await get(url, {
        headers: { 'accept-encoding': 'identity' },
      })
      assert.equal(gzip.headers.get('content-encoding'), 'gzip')
      assert.match(gzip.headers.get('vary') ?? '', /accept-encoding/i)
      assert.equal(plain.headers.get('content-encoding'), null)
      assert.equal(
        plain.headers.get('cache-control'),
        'public, max-age=31536000, immutable',
      )
      assert.equal(await gzip.text(), await plain.text())
    }
    const missing = await get('/assets/missing-AbCd1234.js')
    assert.equal(missing.status, 404)
    assert.doesNotMatch(
      missing.headers.get('cache-control') ?? '',
      /immutable|31536000/,
    )
    for (const path of [
      '/',
      '/settings',
      '/chat/t1',
      '/settings/models',
      '/settings/speech',
      '/retellings',
      '/retellings/12345678-1234-1234-1234-123456789abc',
      '/knowledge/x',
    ]) {
      const response = await get(path, { headers: { accept: 'text/html' } })
      assert.equal(response.headers.get('cache-control'), 'no-cache')
      const html = await response.text()
      const src = html.match(/src="(\/assets\/[^"]+.js)"/)?.[1]
      assert.ok(src, path)
      assert.equal((await get(src)).status, 200)
    }
    assert.equal(
      (await get('/settings', { headers: { accept: 'application/json' } }))
        .status,
      401,
    )
    for (const path of [
      '/auth/get-session',
      '/public-services/status',
      '/identity',
      '/retellings',
      '/retellings/12345678-1234-1234-1234-123456789abc',
      '/retellings/12345678-1234-1234-1234-123456789abc/stream',
      '/settings/speech',
      '/knowledge-docs',
      '/conversations',
      '/context/usage',
      '/suggestions/welcome',
    ]) {
      assert.equal((await (await get(path)).json()).url, path)
    }
    for (const path of [
      '/guest-sessions',
      '/chat/personalAssistant?q=1',
      '/settings/models',
    ]) {
      for (const method of ['POST', 'OPTIONS']) {
        const res = await get(path, {
          method,
          body: 'example',
          headers: { cookie: 'a=b', 'X-Expected-User-Id': 'alice' },
        })
        assert.match(res.headers.get('set-cookie'), /reply=ok/)
        assert.deepEqual(await res.json(), {
          method,
          url: path,
          cookie: 'a=b',
          owner: 'alice',
          body: 'example',
        })
      }
    }
    for (const path of [
      '/readyz',
      '/api',
      '/studio',
      '/admin',
      '/settingsX',
      '/retellingsX',
      '/assets/missing.js',
    ])
      assert.equal((await get(path)).status, 404, path)
    const unrelated = await fetch(
      base.replace('127.0.0.1', 'localhost') + '/identity',
    )
    assert.ok(unrelated.status >= 400)
    const stream = await get('/chat/stream')
    const reader = stream.body.getReader()
    assert.match(new TextDecoder().decode((await reader.read()).value), /first/)
    await reader.cancel()
    for (let n = 0; n < 40 && !(await (await get('/chat/status')).json()); n++)
      await delay(100)
    assert.equal(await (await get('/chat/status')).json(), true)
    function throughProxy() {
      const socket = new WebSocket(
        base.replace('http:', 'ws:') +
          '/retellings/12345678-1234-1234-1234-123456789abc/stream',
      )
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('未收到确认帧')), 5000)
        socket.onmessage = event => {
          clearTimeout(timer)
          resolve(JSON.parse(event.data).type)
        }
        socket.onerror = () => {
          clearTimeout(timer)
          reject(Error('WebSocket 升级失败'))
        }
      }).finally(() => socket.close())
    }
    await t.test('代理可升级并正常收到确认帧', async () =>
      assert.equal(await throughProxy(), 'confirmed'),
    )
    compose('stop', 'agent')
    assert.ok((await get('/identity')).status >= 500)
    assert.equal((await get('/')).status, 200)
  }))
