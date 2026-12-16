const assert = require('node:assert/strict')

async function probe(api) {
  const request = (path, init) => fetch(api + path, { credentials: 'include', ...init })
  const anonymous = await request('/identity-stream')
  if (anonymous.status !== 401) return { anonymous: anonymous.status }
  const signup = await request('/auth/sign-up/email', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test', email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }),
  })
  if (!signup.ok) return { signup: signup.status }
  const { user } = await signup.json()
  const restored = await (await request('/auth/get-session')).json()
  const stream = await request('/identity-stream')
  return {
    anonymous: anonymous.status, signup: signup.status, restored: !!user.id && restored?.user.id === user.id,
    stream: stream.status, event: stream.headers.get('content-type')?.startsWith('text/event-stream') &&
      (await stream.text()) === `data: ${user.id}\n\ndata: done\n\n`,
  }
}

function verify(label, result, cookies) {
  console.log(label, result)
  assert.deepEqual(result, { anonymous: 401, signup: 200, restored: true, stream: 200, event: true })
  assert.ok(cookies.some(c => c.name.endsWith('session_token') && c.httpOnly && c.secure && c.sameSite === 'None'))
}

module.exports = { probe, verify }
if (process.versions.electron) {
  const { app, BrowserWindow, protocol } = require('electron')
  const api = process.argv[2]
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
    standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
  } }])
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { partition: 'desktop', sandbox: true } })
    const session = win.webContents.session
    session.protocol.handle('app', () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }))
    await win.loadURL('app://mastra-shell/index.html')
    const result = await win.webContents.executeJavaScript(`(${probe})(${JSON.stringify(api)})`)
    const cookies = await session.cookies.get({ url: api })
    verify(`Electron ${process.versions.electron}`, result, cookies.map(c => ({ ...c, sameSite: c.sameSite === 'no_restriction' ? 'None' : c.sameSite })))
    win.destroy()
    app.exit(0)
  }).catch(error => { console.error(error.message); app.exit(1) })
}
