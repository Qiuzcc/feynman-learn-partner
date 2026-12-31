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
    assert.deepEqual(spec.components?.securitySchemes?.session, {
      type: 'apiKey',
      in: 'cookie',
      name: 'better-auth.session_token',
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
  let registered: Route[] = []
  const baseURL = 'http://127.0.0.1:4198'
  const options = {
    pools,
    baseURL,
    origins: [baseURL],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    cookiePrefix: 'feynman-dev' as const,
    mountApiDocs: (...args: Parameters<typeof mountApiDocs>) => {
      registered = args[0].routes
      mountApiDocs(...args)
    },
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
    assert.equal(
      spec.components.securitySchemes.session.name,
      'feynman-dev.session_token',
    )
    verifyDocument(registered, spec.paths)
    assert.deepEqual(
      registered
        .filter(r => r.path === '/auth/*')
        .map(r => r.method)
        .sort(),
      ['GET', 'POST'],
    )
    for (const group of Object.values(spec.paths))
      for (const op of Object.values(
        group as Record<
          string,
          {
            operationId: string
            responses: Record<
              string,
              {
                content?: Record<
                  string,
                  { example?: unknown; schema?: { example?: unknown } }
                >
              }
            >
          }
        >,
      )) {
        for (const [code, response] of Object.entries(op.responses)) {
          const json = response.content?.['application/json']
          if (!code.startsWith('2') || !json) continue
          const example = json.example ?? json.schema?.example
          assert.notEqual(example, undefined, op.operationId)
          assert.doesNotMatch(
            JSON.stringify(example),
            /"(apiKey|password|cookie|authorization)"\s*:/i,
          )
        }
      }
    const duplicate = structuredClone(spec)
    duplicate.paths['/identity'].get.operationId =
      spec.paths['/readyz'].get.operationId
    assert.throws(
      () => verifyDocument(registered, duplicate.paths),
      /operationId/,
    )
    const broken = structuredClone(spec)
    broken.paths['/settings'].get.responses[200] = {
      $ref: '#/components/responses/MISSING',
    }
    assert.equal((await validate(broken)).valid, false)
    assert.ok(!JSON.stringify(spec).includes(options.secret))
    assert.ok(!JSON.stringify(spec).includes(options.encryptionKey))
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
    assert.equal(settings.length, 11)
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
type Route = { method: string; path: string }
const expected = [
  [
    'GET /readyz',
    'GET /auth/registration-status',
    'GET /identity',
    'GET /public-services/status',
    'POST /guest-sessions',
  ],
  [
    'GET /settings',
    'POST /settings/ai-services',
    'PUT /settings/ai-services',
    'GET /settings/speech',
    'PUT /settings/speech',
    'POST /settings/models',
    'PUT /settings/models/{id}',
    'DELETE /settings/models/{id}',
    'PUT /settings/web-search',
    'PUT /settings/workflow-models',
    'PUT /settings/conversation-defaults',
  ],
  [
    'GET /conversations',
    'GET /conversations/organization/sidebar',
    'GET /conversations/organization/threads',
    'GET /conversations/{threadId}/organization',
    'PUT /conversations/{threadId}/organization',
    'POST /conversations/organization/folders',
    'PATCH /conversations/organization/folders/{folderId}',
    'DELETE /conversations/organization/folders/{folderId}',
    'POST /conversations',
    'GET /conversations/{threadId}',
    'GET /conversations/{threadId}/messages',
    'POST /conversations/{threadId}/forks',
    'PUT /conversations/{threadId}/model-config',
    'PATCH /conversations/{threadId}',
    'DELETE /conversations/{threadId}',
  ],
  ['GET /context/usage', 'POST /context/compact', 'POST /suggestions/welcome'],
  [
    'GET /knowledge-docs',
    'POST /knowledge-docs/import',
    'POST /knowledge-docs/{id}/visit',
    'PATCH /knowledge-docs/{id}',
    'PATCH /knowledge-docs/{id}/favorite',
    'DELETE /knowledge-docs/{id}',
  ],
  [
    'GET /knowledge-docs/runs',
    'POST /knowledge-docs/runs',
    'GET /knowledge-docs/runs/{runId}',
    'POST /knowledge-docs/runs/{runId}/cancel',
    'POST /knowledge-docs/runs/{runId}/resume',
    'PATCH /knowledge-docs/runs/{runId}/draft',
  ],
  [
    'POST /retellings',
    'GET /retellings/{id}',
    'PATCH /retellings/{id}',
    'GET /retellings/history',
    'GET /retellings/overview',
    'POST /retellings/{id}/reports',
    'POST /retellings/{id}/finish',
  ],
]
const excluded = new Set([
  'GET /auth/*',
  'POST /auth/*',
  'GET /docs',
  'GET /docs/scalar.js',
  'GET /openapi.json',
  'POST /chat/:agentId',
  'GET /retellings/:id/stream',
])
function verifyRoutes(routes: Route[], documented: string[]) {
  const actual = new Set(
    routes
      .filter(
        ({ method, path }) =>
          !(method === 'ALL' && (path === '*' || path.endsWith('/*'))) &&
          !excluded.has(method + ' ' + path),
      )
      .map(
        ({ method, path }) => method + ' ' + path.replace(/:(\w+)/g, '{$1}'),
      ),
  )
  assert.deepEqual(actual, new Set(expected.flat()))
  assert.deepEqual(new Set(documented), actual)
}
function verifyDocument(
  routes: Route[],
  paths: Record<
    string,
    Record<
      string,
      {
        operationId: string
        parameters?: { in: string; name: string; required?: boolean }[]
        responses: Record<number, unknown>
      }
    >
  >,
) {
  const ids = new Set<string>(),
    operations: string[] = []
  let expectedUser = 0,
    ifMatch = 0
  for (const [path, group] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(group)) {
      const key = method.toUpperCase() + ' ' + path
      operations.push(key)
      assert.ok(
        operation.operationId && !ids.has(operation.operationId),
        key + ' operationId',
      )
      ids.add(operation.operationId)
      const headers =
        operation.parameters
          ?.filter(p => p.in === 'header' && p.required)
          .map(p => p.name.toLowerCase()) ?? []
      const scoped = !expected[0]!.includes(key)
      assert.equal(headers.includes('x-expected-user-id'), scoped, key)
      assert.equal(
        headers.includes('if-match'),
        path.startsWith('/settings') && method !== 'get',
        key,
      )
      if (scoped)
        for (const code of [401, 403, 409, 503])
          assert.ok(operation.responses[code], key + ' ' + code)
      if (headers.includes('x-expected-user-id')) expectedUser++
      if (headers.includes('if-match')) ifMatch++
    }
  }
  verifyRoutes(routes, operations)
  assert.deepEqual([ids.size, expectedUser, ifMatch], [53, 48, 9])
}
test('清单能定位遗漏操作、未登记路径和混入文档的聊天或升级接口', () => {
  const operations = expected.flat()
  const routes = operations.map(key => ({
    method: key.split(' ')[0]!,
    path: key.split(' ')[1]!,
  }))
  assert.throws(
    () =>
      verifyRoutes(
        [...routes, { method: 'GET', path: '/forgotten' }],
        operations,
      ),
    /GET \/forgotten/,
  )
  assert.throws(() => verifyRoutes(routes, operations.slice(1)), /GET \/readyz/)
  for (const extra of excluded)
    assert.throws(() => verifyRoutes(routes, [...operations, extra]))
})
