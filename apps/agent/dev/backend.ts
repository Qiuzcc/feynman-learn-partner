import { bootService } from '../src/observability/bootstrap'
await bootService(process.env, async telemetry => {
  const { runBackendCli } = await import('../src/main')
  const { mountApiDocs } = await import('./api-docs')
  await runBackendCli({ telemetry, mountApiDocs, cookiePrefix: 'feynman-dev' })
})
