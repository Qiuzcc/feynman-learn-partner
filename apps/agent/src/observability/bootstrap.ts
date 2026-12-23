import { register } from 'node:module'
import { readApmConfig, type ApmConfig } from '../config/apm'
import { noopTelemetry, type Telemetry } from './telemetry'
async function initialize(config: ApmConfig) {
  const hooks = import.meta.resolve('@loongsuite/cms_node_sdk/import-hooks')
  register(hooks, import.meta.url)
  const { createArmsTelemetry } = await import('./arms')
  return createArmsTelemetry(config)
}
export async function bootService(
  env: NodeJS.ProcessEnv,
  load: (telemetry: Telemetry) => Promise<void>,
  init = initialize,
) {
  const config = readApmConfig(env)
  let telemetry = noopTelemetry
  if (config) {
    try {
      telemetry = await init(config)
    } catch {
      console.warn('APM_INIT_FAILED')
    }
  } else if (
    env.TELEMETRY_ENABLED === 'true' &&
    env.BACKEND_APM_ENABLED === 'true'
  )
    console.warn('APM_CONFIG_INVALID')
  try {
    await load(telemetry)
  } finally {
    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        telemetry.shutdown(),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, 2000)
        }),
      ])
    } catch {
      /* best effort */
    } finally {
      clearTimeout(timer)
    }
  }
}
