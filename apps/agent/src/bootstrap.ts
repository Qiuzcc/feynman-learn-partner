import { bootService } from './observability/bootstrap'
import { noopTelemetry } from './observability/noop'
await bootService(process.env, async telemetry => {
  const { runBackendCli } = await import('./main')
  await runBackendCli(telemetry === noopTelemetry ? {} : { telemetry })
})
