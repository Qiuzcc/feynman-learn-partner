import { noopTelemetry } from './noop'
export { noopTelemetry }
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import {
  createSpeechMetrics,
  type DisconnectReason,
  type Rejection,
} from './speech-metrics'
import { startRetelling, safely, type RetellingTrace } from './retelling-trace'
import {
  begin,
  type Operation,
  type OperationContext,
  type OperationHandle,
  type SignalSink,
} from './operation'
export interface Telemetry {
  openedStream(): (reason: DisconnectReason) => void
  rejectStream(reason: Rejection): void
  startRetelling(context: OperationContext): RetellingTrace
  bindRequest(requestId: string): void
  withoutBaggage<T>(next: () => T): T
  beginOperation(
    operation: Operation,
    context: OperationContext,
  ): OperationHandle
  shutdown(): Promise<void>
}
export function createTelemetry(sink: SignalSink, sdk?: NodeSDK): Telemetry {
  const metrics = sdk && safely(() => createSpeechMetrics(sdk))
  return {
    ...noopTelemetry,
    openedStream: () => metrics?.opened() ?? (() => {}),
    rejectStream: reason => metrics?.reject(reason),
    startRetelling: ctx => startRetelling(ctx, sink, sdk, metrics?.record),
    beginOperation: (operation, context) => begin(operation, context, sink),
  }
}
