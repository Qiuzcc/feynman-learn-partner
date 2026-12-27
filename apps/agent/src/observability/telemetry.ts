import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { startRetelling, type RetellingTrace } from './retelling-trace'
import {
  begin,
  type Operation,
  type OperationContext,
  type OperationHandle,
  type SignalSink,
} from './operation'
export interface Telemetry {
  startRetelling(context: OperationContext): RetellingTrace
  bindRequest(requestId: string): void
  withoutBaggage<T>(next: () => T): T
  beginOperation(
    operation: Operation,
    context: OperationContext,
  ): OperationHandle
  shutdown(): Promise<void>
}
const idle: OperationHandle = { issue() {}, mark() {}, finish() {} }
export const noopTelemetry: Telemetry = {
  startRetelling: ctx => startRetelling(ctx, () => {}),
  beginOperation: () => idle,
  bindRequest() {},
  withoutBaggage: next => next(),
  async shutdown() {},
}
export function createTelemetry(sink: SignalSink, sdk?: NodeSDK): Telemetry {
  return {
    ...noopTelemetry,
    startRetelling: ctx => startRetelling(ctx, sink, sdk),
    beginOperation: (operation, context) => begin(operation, context, sink),
  }
}
