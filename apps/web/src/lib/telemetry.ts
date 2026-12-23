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

import { createContext, useContext } from 'react'
import { requestId } from './request-id'
export const ClientContext = createContext<ClientTelemetry>(noopClient)
export function useClientTelemetry() {
  return useContext(ClientContext)
}
export type Diagnostic = { time: number; requestId?: string }
export function diagnosticText(details: Diagnostic, release = 'unknown') {
  return [
    new Date(details.time).toISOString(),
    release,
    requestId(details.requestId),
  ]
    .filter(Boolean)
    .join(' ')
}
