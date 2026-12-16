import { createServer } from 'node:http'
import { once } from 'node:events'

export async function startProviders() {
  const calls: Array<{ authorization: string | undefined; body: { model: string; messages: Array<{ content: string }> } }> = []
  let delay = 0
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    calls.push({ authorization: request.headers.authorization, body })
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: 'pong' } }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Provider address unavailable')
  return {
    url: `http://127.0.0.1:${address.port}/v1`, calls,
    setDelay(ms: number) { delay = ms },
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  }
}
