import { createServer } from 'node:http'
let cancelled = false
createServer(async (req, res) => {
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
}).listen(4111, '0.0.0.0')
