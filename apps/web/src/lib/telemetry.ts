export type ClientStage =
  'react' | 'router' | 'script' | 'promise' | 'resource' | 'chat'
export interface ErrorSummary {
  code: 'client_error' | 'resource_error' | 'transport_error' | 'stream_error'
  stage: ClientStage
  frames?: readonly string[]
  requestId?: string
}
import type { ClientSpeechSummary } from '@feynman-learn-partner/contracts'
export type DisplayState =
  'rendered' | 'hidden' | 'not_received' | 'render_missing' | 'unknown'
export type RecordingFailure =
  | 'permission_denied'
  | 'permission_restricted'
  | 'permission_unknown'
  | 'permission_timeout'
  | 'capture_failed'
  | 'capture_interrupted'
  | 'network'
export type RecordingReport = ClientSpeechSummary & {
  failureReason?: RecordingFailure
  errorRendered?: boolean
}
export interface RecordingTrace {
  active(): boolean
  bind(id: string): void
  permission(): Promise<ClientSpeechSummary['permissionBefore']>
  finish(summary: RecordingReport, display: DisplayState): void
}
export interface ClientTelemetry {
  beginRecording?(signal: AbortSignal): RecordingTrace | undefined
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
