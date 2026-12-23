import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** @param {'agent'|'web'|'desktop'|'maintenance'} role @param {NodeJS.ProcessEnv} env */
export function selectDevEnv(role, env) {
  const result = { ...env }
  if (role !== 'desktop' && role !== 'agent') delete result.TELEMETRY_DEBUG
  const client = role === 'web' || role === 'desktop'
  for (const key of Object.keys(result)) {
    if (/^(ARMS_|APM_|BACKEND_APM_)/.test(key) && role !== 'agent')
      delete result[key]
    if (
      client &&
      /^(BACKEND_|DATABASE_|OBSERVABILITY_|APP_DB_|POSTGRES_)/.test(key)
    )
      delete result[key]
    if (
      key.startsWith('RUM_') &&
      !(
        client &&
        [
          'RUM_SESSION_PERCENT',
          'RUM_TRACE_PERCENT',
          'RUM_' + (role === 'web' ? 'WEB' : 'ELECTRON') + '_ENABLED',
          'RUM_' + (role === 'web' ? 'WEB' : 'ELECTRON') + '_ENDPOINT',
        ].includes(key)
      )
    )
      delete result[key]
  }
  if (role === 'maintenance') {
    delete result.DEPLOYMENT_MODE
    delete result.TELEMETRY_ENABLED
  } else {
    if (env.DEPLOYMENT_MODE !== undefined && env.DEPLOYMENT_MODE !== 'dev')
      result.TELEMETRY_ENABLED = 'false'
    result.DEPLOYMENT_MODE = 'dev'
  }
  return result
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [role, command, ...args] = process.argv.slice(2)
  if (!['agent', 'web', 'desktop', 'maintenance'].includes(role) || !command)
    throw Error('Invalid dev role or command')
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: selectDevEnv(role, process.env),
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => child.kill(signal))
  child.once('exit', (code, signal) => {
    process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 143)
  })
}
