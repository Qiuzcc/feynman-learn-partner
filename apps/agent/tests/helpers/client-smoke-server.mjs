// 在独立后端进程启动前安装探针，捕获 Electron 首帧和 Web 反代到达的请求。
import { channel } from 'node:diagnostics_channel'
import { main } from '../../src/main.ts'

const provider = new URL(process.env.BACKEND_DEEPSEEK_BASE_URL)
if (provider.hostname !== '127.0.0.1' || !process.send || process.env.NODE_ENV !== 'test') {
  throw new Error('Expected isolated smoke server')
}
const send = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.origin !== provider.origin) {
    process.send({ blocked: true })
    throw new Error('Unexpected provider origin')
  }
  return send(input, { ...init, redirect: 'error' })
}

channel('http.server.request.start').subscribe(({ request }) => {
  if (request.method === 'OPTIONS') return
  const path = request.url.split('?')[0]
  if (path === '/identity' || /^\/auth\/(get-session|sign-in|sign-up)/.test(path)) return
  process.send({ owner: request.headers['x-expected-user-id'] ?? null, desktop: request.headers.origin === 'app://mastra-shell' })
})

await main(process.env)
