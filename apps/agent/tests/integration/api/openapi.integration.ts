import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { prepareBackendDatabase } from '../../helpers/backend'
import { validate } from '@scalar/openapi-parser'
import { mountApiDocs } from '../../../dev/api-docs'
import { createBackendApp, startBackend } from '../../../src/api/server'

test('公开探针与注册状态无需登录，身份查询必须登录', async () => {
  const pools = await prepareBackendDatabase()
  try {
    const { app } = createBackendApp({
      pools,
      baseURL: 'http://127.0.0.1:4198',
      origins: [],
      secret: randomBytes(32).toString('hex'),
      encryptionKey: randomBytes(32).toString('base64'),
      registrationOpen: false,
    })
    const ready = await app.request('/readyz')
    assert.equal(ready.status, 200)
    assert.equal(await ready.text(), '')
    const response = await app.request('/auth/registration-status')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), { open: false })
    assert.equal((await app.request('/identity')).status, 401)
    const spec = app.getOpenAPI31Document({
      openapi: '3.1.0',
      info: { title: 'API', version: '1' },
    })
    assert.ok(spec.paths?.['/identity']?.get?.responses?.[401])
    assert.ok(spec.paths?.['/readyz']?.get?.responses?.[503])
    assert.equal(spec.paths?.['/chat/{agentId}'], undefined)
  } finally {
    await pools.close()
  }
})

test('开发后端从完整注册表提供 OpenAPI，非回环监听不注册文档', async t => {
  const pools = await prepareBackendDatabase()
  t.after(() => pools.close())
  const baseURL = 'http://127.0.0.1:4198'
  const options = {
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    mountApiDocs,
  }
  const disabled = createBackendApp({
    ...options,
    listen: { host: '0.0.0.0', port: 4198 },
  })
  assert.equal(
    (
      await disabled.app.request(baseURL + '/docs', {
        headers: { host: '127.0.0.1:4198' },
      })
    ).status,
    404,
  )
  const server = await startBackend(options)
  try {
    assert.equal(
      (
        await fetch(baseURL + '/docs', {
          headers: { origin: 'https://example.com' },
        })
      ).status,
      403,
    )
    assert.equal((await fetch(baseURL + '/docs')).status, 200)
    const response = await fetch(baseURL + '/openapi.json')
    assert.equal(response.status, 200)
    const spec = await response.json()
    const { valid, errors } = await validate(spec)
    assert.equal(valid, true, JSON.stringify(errors))
    assert.equal(spec.openapi, '3.1.0')
    assert.ok(spec.paths['/context/usage'].get)
    assert.ok(spec.paths['/context/compact'].post)
    assert.ok(spec.paths['/suggestions/welcome'].post)
    assert.equal(
      Object.keys(spec.paths).some(p => p.startsWith('/chat/')),
      false,
    )
    assert.ok(spec.paths['/conversations'].post.responses[201])
    assert.ok(spec.paths['/conversations/{threadId}/messages'].get)
    assert.ok(spec.paths['/retellings/{id}/reports'].post)
    assert.ok(!spec.paths['/retellings/{id}/stream'])
    assert.ok(
      spec.paths['/knowledge-docs/runs/{runId}/cancel'].post.responses[202],
    )
    assert.ok(
      spec.paths['/knowledge-docs/runs/{runId}/cancel'].post.responses[200],
    )
    assert.equal(
      spec.paths['/knowledge-docs/{id}'].delete.responses[204].content,
      undefined,
    )
    const settings = Object.entries(spec.paths)
      .filter(([path]) => path.startsWith('/settings'))
      .flatMap(([, group]) =>
        Object.entries(
          group as Record<
            string,
            { parameters?: { name: string; required?: boolean }[] }
          >,
        ),
      )
    assert.equal(settings.length, 9)
    for (const [method, op] of settings)
      assert.equal(
        op.parameters?.some(
          p => p.name.toLowerCase() === 'if-match' && p.required,
        ) ?? false,
        method !== 'get',
      )
    assert.equal(
      spec.paths['/settings/web-search'].put.requestBody.content[
        'application/json'
      ].schema.properties.apiKey.writeOnly,
      true,
    )
    assert.ok(spec.paths['/identity'].get)
    assert.equal(spec.paths['/readyz'].get.responses[200].content, undefined)
  } finally {
    await server.close()
  }
})
