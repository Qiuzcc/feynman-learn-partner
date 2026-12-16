import { createServer } from 'node:http'
import { once } from 'node:events'

export async function startProviders() {
  const calls: Array<{ path: string | undefined; authorization: string | undefined; body: Record<string, unknown> }> = []
  let fallbackCalls = 0
  let delay = 0
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    const path = request.url
    calls.push({ path, authorization: request.headers.authorization, body })
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    if (path === '/v1/tools/search') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ results: [{ rerank_score: 1, title: 'search-result', url: 'https://example.invalid/result', snippet: 'snippet', summary: 'summary', site_name: null, site_icon: null, date: null, authority: 1 }] }))
      return
    }
    if (path === '/v1/tools/fetch') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ title: 'page-title', content: 'page-content' }))
      return
    }
    if (path !== '/v1/chat/completions') {
      fallbackCalls += 1
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Unexpected test endpoint' } }))
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Provider address unavailable')
  return {
    url: `http://127.0.0.1:${address.port}/v1`, calls,
    get fallbackCalls() { return fallbackCalls },
    setDelay(ms: number) { delay = ms },
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  }
}
