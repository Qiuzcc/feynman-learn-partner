import { createServer } from 'node:net'

function canListen(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true))
    })
  })
}

export async function pickPort(preferred: number, span: number): Promise<number> {
  for (let offset = 0; offset < span; offset += 1) {
    const candidate = preferred + offset
    if (await canListen(candidate)) return candidate
  }
  throw new Error(
    `No free port in range ${preferred}-${preferred + span - 1}`,
  )
}
