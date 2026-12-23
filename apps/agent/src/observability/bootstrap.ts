import { register } from 'node:module'
import { readApmConfig, type ApmConfig } from '../config/apm'
import { noopTelemetry, type Telemetry } from './telemetry'
import { logApm, watchApmUploads, type ApmDebug } from './debug'

async function initialize(config: ApmConfig, debug?: ApmDebug) {
  const hooks = import.meta.resolve('@loongsuite/cms_node_sdk/import-hooks')
  register(hooks, import.meta.url)
  const { createArmsTelemetry } = await import('./arms')
  return createArmsTelemetry(config, debug)
}
export async function bootService(
  env: NodeJS.ProcessEnv,
  load: (telemetry: Telemetry) => Promise<void>,
  init = initialize,
) {
  const config = readApmConfig(env)
  const debug =
    env.DEPLOYMENT_MODE === 'dev' && env.TELEMETRY_DEBUG === 'true'
      ? logApm
      : undefined
  let stop: (() => void) | undefined
  let telemetry = noopTelemetry
  if (config) {
    try {
      if (debug) stop = watchApmUploads(debug)
      telemetry = await init(config, debug)
      debug?.(`SDK initialized root_sample=${config.rootPercent}%`)
    } catch {
      stop?.()
      stop = undefined
      debug?.('SDK init_failed')
      console.warn('APM_INIT_FAILED')
    }
  } else if (
    env.TELEMETRY_ENABLED === 'true' &&
    env.BACKEND_APM_ENABLED === 'true'
  ) {
    debug?.('disabled config_invalid')
    console.warn('APM_CONFIG_INVALID')
  } else debug?.('disabled by configuration')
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
      stop?.()
    }
  }
}
