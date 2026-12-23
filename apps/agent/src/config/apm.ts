export function readApmConfig(env: NodeJS.ProcessEnv) {
  const {
    DEPLOYMENT_MODE: mode,
    ARMS_APP_NAME: serviceName,
    ARMS_REGION_ID: regionId,
    ARMS_WORKSPACE: workspace,
    ARMS_LICENSE_KEY: licenseKey,
    ARMS_NETWORK_STRATEGY: networkStrategy = 'auto',
    APM_ROOT_TRACE_PERCENT: percent = '5',
  } = env
  if (
    (env.DECLARED_DEPLOYMENT_MODE !== undefined &&
      env.DECLARED_DEPLOYMENT_MODE !== mode) ||
    env.TELEMETRY_ENABLED !== 'true' ||
    env.BACKEND_APM_ENABLED !== 'true' ||
    (mode !== 'dev' && mode !== 'selfhost' && mode !== 'cloud')
  )
    return null
  if (
    !serviceName ||
    !regionId ||
    !workspace ||
    !licenseKey ||
    ![serviceName, regionId, workspace].every(v =>
      /^[a-zA-Z0-9_.-]{1,128}$/.test(v),
    ) ||
    !/^[a-z0-9-]+$/.test(regionId) ||
    !/^\S+$/.test(licenseKey) ||
    (networkStrategy !== 'auto' && networkStrategy !== 'public') ||
    !/^\d+(\.\d+)?$/.test(percent) ||
    Number(percent) > 100
  )
    return null
  return {
    mode,
    serviceName,
    regionId,
    workspace,
    licenseKey,
    networkStrategy,
    rootPercent: Number(percent),
  } as const
}
export type ApmConfig = NonNullable<ReturnType<typeof readApmConfig>>
