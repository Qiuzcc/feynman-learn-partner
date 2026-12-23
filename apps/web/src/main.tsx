import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/geist'
import './globals.css'
import { App } from './app/app'

import { createRuntime } from './app/telemetry/runtime'
import { IS_DESKTOP } from './lib/config'
import { noopClient } from './lib/telemetry'
import { createCapture, listen } from './app/telemetry/errors'
const runtime = createRuntime({
  desktop: IS_DESKTOP,
  load: async (config, signal) => {
    const adapter = IS_DESKTOP
      ? { ...noopClient, stop() {} }
      : await (
          await import('./app/telemetry/browser')
        ).loadBrowser(config, signal)
    if (!signal.aborted) listen(capture, signal)
    return adapter
  },
})
const capture = createCapture(runtime.client)
const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

const root = createRoot(container, {
  onCaughtError(error) {
    capture(error, 'react')
    console.error(error)
  },
  onUncaughtError(error) {
    capture(error, 'react')
    window.reportError(error)
  },
})
root.render(
  <StrictMode>
    <App runtime={runtime} />
  </StrictMode>,
)
void runtime.start()
function shutdown() {
  runtime.dispose()
  root.unmount()
}
import.meta.hot?.dispose(shutdown)
