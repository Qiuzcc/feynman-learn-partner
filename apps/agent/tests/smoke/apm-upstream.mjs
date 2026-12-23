// HTTP clients and mock providers run in different processes.
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const secret = 'PRIVATE_TEST_SENTINEL'
const headers = { authorization: 'Bearer ' + secret }

export async function exerciseClients({ base, tls, ca }) {
  const http = await import('node:http')
  const https = await import('node:https')
  const { tsImport } = await import('tsx/esm/api')
  const { createOpenAICompatibleModel } = await tsImport(
    '../../src/mastra/models/model.ts',
    import.meta.url,
  )
  const { createBailianSearchClient } = await tsImport(
    '../../src/mastra/tools/bailian-search.ts',
    import.meta.url,
  )
  const model = createOpenAICompatibleModel({
    baseURL: base + '/v1',
    apiKey: secret,
    modelId: 'test',
  })
  const { stream } = await model.doStream({
    prompt: [{ role: 'user', content: [{ type: 'text', text: secret }] }],
  })
  let received = false
  for await (const chunk of stream)
    if (chunk.type === 'text-delta') received = true
  assert.ok(received)
  const search = createBailianSearchClient({
    workspaceId: 'test',
    apiKey: secret,
    fetchImpl: (url, opts) => fetch(base + new URL(url).pathname, opts),
  })
  await search.search({ query: 'test' })
  for (const [client, url] of [
    [http, base],
    [https, tls],
  ]) {
    await new Promise((resolve, reject) => {
      client
        .get(url + '/native?signature=' + secret, { headers, ca }, res => {
          res.resume()
          res.once('end', resolve)
        })
        .once('error', reject)
    })
  }
  for (const path of ['/redirect', '/retry', '/retry']) {
    const res = await fetch(base + path + '?key=' + secret, { headers })
    await res.text()
  }
  await assert.rejects(fetch(base + '/disconnect', { headers }))
  await assert.rejects(
    fetch(base + '/timeout', { headers, signal: AbortSignal.timeout(100) }),
  )
  const controller = new AbortController()
  const cancelled = fetch(base + '/timeout', {
    headers,
    signal: controller.signal,
  })
  setTimeout(() => controller.abort(new Error(secret)), 80)
  await assert.rejects(cancelled)
  await new Promise(resolve => {
    const req = http.get(base + '/abort', { headers }, res => {
      res.once('data', () => req.destroy(new Error(secret)))
      res.on('error', () => {})
    })
    req.on('error', () => {})
    req.once('close', resolve)
  })
}
export async function withUpstream(exercise) {
  const http = await import('node:http')
  const https = await import('node:https')
  const pem = execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-days',
      '1',
      '-keyout',
      '-',
      '-out',
      '-',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
  const ca = pem.match(
    /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/,
  )[0]
  const attempts = []
  let retries = 0
  function reply(req, res) {
    const path = req.url.split('?')[0]
    attempts.push({
      path,
      authMatched: req.headers.authorization === headers.authorization,
      traceparent: req.headers.traceparent,
      baggage: req.headers.baggage,
    })
    req.resume()
    if (path === '/v1/chat/completions') {
      res.setHeader('Content-Type', 'text/event-stream')
      return res.end(
        'data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      )
    }
    if (path.endsWith('/tools'))
      return res.end(
        JSON.stringify({
          success: true,
          data: [
            { name: 'WebSearch', inputSchema: { properties: { query: {} } } },
          ],
        }),
      )
    if (path.endsWith('/call'))
      return res.end(
        JSON.stringify({ success: true, data: { content: [{ text: '[]' }] } }),
      )
    if (path === '/redirect')
      return res.writeHead(302, { location: '/unauthorized' }).end()
    if (path === '/unauthorized') return res.writeHead(401).end()
    if (path === '/retry' && !retries++) return res.writeHead(500).end()
    if (path === '/disconnect') return req.socket.destroy()
    if (path === '/timeout') return
    if (path === '/abort') return res.write('first')
    res.end('ok')
  }
  const plain = http.createServer(reply),
    secure = https.createServer({ key: pem, cert: ca }, reply)
  try {
    for (const server of [plain, secure]) {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
    }
    await exercise(
      {
        base: 'http://127.0.0.1:' + plain.address().port,
        tls: 'https://127.0.0.1:' + secure.address().port,
        ca,
      },
      attempts,
    )
  } finally {
    for (const server of [plain, secure]) {
      server.close()
      server.closeAllConnections()
    }
  }
}
