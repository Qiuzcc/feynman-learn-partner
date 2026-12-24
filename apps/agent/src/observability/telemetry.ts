import {
  begin,
  type Operation,
  type OperationContext,
  type OperationHandle,
  type SignalSink,
} from './operation'
export interface Telemetry {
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
  beginOperation: () => idle,
  bindRequest() {},
  withoutBaggage: next => next(),
  async shutdown() {},
}
export function createTelemetry(sink: SignalSink): Telemetry {
  return {
    ...noopTelemetry,
    beginOperation: (operation, context) => begin(operation, context, sink),
  }
}
