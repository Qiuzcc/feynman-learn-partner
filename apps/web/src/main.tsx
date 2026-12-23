import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import '@fontsource-variable/geist'
import './globals.css'
import { App } from './app/app'

import { createRuntime } from './app/telemetry/runtime'
import { IS_DESKTOP } from './lib/config'
import { noopClient } from './lib/telemetry'
const runtime = createRuntime({
  desktop: IS_DESKTOP,
  load: async () => ({ ...noopClient, stop() {} }),
})
const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')

const root = createRoot(container)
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
