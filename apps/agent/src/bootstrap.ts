import { bootService } from './observability/bootstrap'
await bootService(process.env, async telemetry => {
  const { runBackendCli } = await import('./main')
  await runBackendCli({ telemetry })
})
