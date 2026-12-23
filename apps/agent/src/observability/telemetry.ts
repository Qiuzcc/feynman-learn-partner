import type { FailureCode } from './operation'
export type SafeHttp = {
  method: string
  route: string
  requestId: string
  traceparent?: string
}
export interface HttpObserver {
  run<T>(input: SafeHttp, next: () => Promise<T>): Promise<T>
  complete(status: number, code?: FailureCode): void
}
import {
  begin,
  type Operation,
  type OperationContext,
  type OperationHandle,
  type SignalSink,
} from './operation'
export interface Telemetry {
  http: HttpObserver
  beginOperation(
    operation: Operation,
    context: OperationContext,
  ): OperationHandle
  shutdown(): Promise<void>
}
const idle: OperationHandle = { issue() {}, mark() {}, finish() {} }
export const noopTelemetry: Telemetry = {
  beginOperation: () => idle,
  http: { run: (_, next) => next(), complete() {} },
  async shutdown() {},
}
export function createTelemetry(sink: SignalSink): Telemetry {
  return {
    ...noopTelemetry,
    beginOperation: (operation, context) => begin(operation, context, sink),
  }
}
