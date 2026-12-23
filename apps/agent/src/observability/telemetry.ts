import {
  begin,
  type Operation,
  type OperationContext,
  type OperationHandle,
  type SignalSink,
} from './operation'
export interface Telemetry {
  beginOperation(
    operation: Operation,
    context: OperationContext,
  ): OperationHandle
  shutdown(): Promise<void>
}
const idle: OperationHandle = { mark() {}, finish() {} }
export const noopTelemetry: Telemetry = {
  beginOperation: () => idle,
  async shutdown() {},
}
export function createTelemetry(sink: SignalSink): Telemetry {
  return {
    ...noopTelemetry,
    beginOperation: (operation, context) => begin(operation, context, sink),
  }
}
