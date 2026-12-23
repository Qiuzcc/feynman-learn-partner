export type ClientStage =
  'react' | 'router' | 'script' | 'promise' | 'resource' | 'chat'
export interface ErrorSummary {
  code: 'client_error' | 'resource_error' | 'transport_error' | 'stream_error'
  stage: ClientStage
  frames?: readonly string[]
  requestId?: string
}
export interface ClientTelemetry {
  reportError(summary: ErrorSummary): void
}
export const noopClient: ClientTelemetry = { reportError() {} }
export const clientRelease: string =
  import.meta.env.VITE_CLIENT_RELEASE ?? 'unknown'
