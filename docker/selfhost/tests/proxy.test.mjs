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
      const html = await (
        await get(path, { headers: { accept: 'text/html' } })
      ).text()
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
    for (const path of ['/chat/personalAssistant?q=1', '/settings/models']) {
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
