const { app, BrowserWindow, protocol } = require('electron')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])
let win
app
  .whenReady()
  .then(async () => {
    protocol.handle(
      'app',
      () =>
        new Response('<!doctype html>', {
          headers: { 'Content-Type': 'text/html' },
        }),
    )
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
    await win.loadURL('app://mastra-shell/index.html')
  })
  .catch(() => app.exit(1))
