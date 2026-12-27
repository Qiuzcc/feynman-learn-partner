import type { Telemetry } from './telemetry'
import type { OperationHandle } from './operation'
const idle: OperationHandle = { issue() {}, mark() {}, finish() {} }
export const noopTelemetry: Telemetry = {
  openedStream: () => () => {},
  rejectStream() {},
  startRetelling: () => ({
    stream: idle,
    recognize: () => idle,
    phase: () => () => {},
    event() {},
    summary() {},
  }),
  beginOperation: () => idle,
  bindRequest() {},
  withoutBaggage: next => next(),
  async shutdown() {},
}
