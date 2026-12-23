import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/geist'
import './globals.css'
import { App } from './app/app'
import { router } from './app/router'
import { routerViews } from './app/telemetry/views'

import { createRuntime } from './app/telemetry/runtime'
import { IS_DESKTOP } from './lib/config'
import { createCapture, listen } from './app/telemetry/errors'
function disable() {
  runtime.dispose()
}
const runtime = createRuntime({
  readDesktop:
    import.meta.env.VITE_DESKTOP_BUILD === '1'
      ? async signal =>
          (await import('./app/telemetry/electron')).readDesktop(
            signal,
            disable,
          )
      : undefined,
  desktop: IS_DESKTOP,
  load: async (config, signal) => {
    const views = routerViews(router)
    const adapter =
      import.meta.env.VITE_DESKTOP_BUILD === '1'
        ? await (
            await import('./app/telemetry/electron')
          ).loadElectron(config, signal, views)
        : await (
            await import('./app/telemetry/browser')
          ).loadBrowser(config, signal, views)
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
