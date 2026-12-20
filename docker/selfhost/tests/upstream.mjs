import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
let cancelled = false
const server = createServer(async (req, res) => {
  if (req.url === '/chat/status') return res.end(JSON.stringify(cancelled))
  if (req.url === '/chat/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: first\n\n')
    res.once('close', () => {
      cancelled = true
    })
    return
  }
  let body = ''
  for await (const piece of req) body += piece
  res.writeHead(req.url === '/settings' ? 401 : 200, {
    'Set-Cookie': 'reply=ok; HttpOnly',
    'Content-Type': 'application/json',
  })
  res.end(
    JSON.stringify({
      url: req.url,
      method: req.method,
      cookie: req.headers.cookie,
      owner: req.headers['x-expected-user-id'],
      body,
    }),
  )
})

// 测试镜像只有 Node。按 RFC 6455 握手后发送单个未分片的短文本帧。
server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key']
  if (
    !key ||
    req.url !== '/retellings/12345678-1234-1234-1234-123456789abc/stream' ||
    req.headers.upgrade?.toLowerCase() !== 'websocket'
  )
    return socket.destroy()
  const accept = createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64')
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Accept: ' + accept,
      '',
      '',
    ].join('\r\n'),
  )
  const payload = Buffer.from(JSON.stringify({ type: 'confirmed' }))
  socket.end(Buffer.concat([Buffer.from([0x81, payload.length]), payload]))
})
server.listen(4111, '0.0.0.0')
