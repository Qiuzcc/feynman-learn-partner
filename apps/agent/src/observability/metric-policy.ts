import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import type { Attributes } from '@opentelemetry/api'

// Normalize labels before the SDK partitions the metric into time series.
export function protectMetrics(
  sdk: NodeSDK,
  scopes: string[],
  labels: (attrs?: Attributes) => Attributes | undefined,
) {
  for (const scope of scopes) {
    const meter = sdk.getMeter(scope)
    const createCounter = meter.createCounter.bind(meter)
    const createHistogram = meter.createHistogram.bind(meter)
    meter.createCounter = (name, options) => {
      const counter = createCounter(name, options)
      return {
        add(value, attrs, context) {
          counter.add(value, labels(attrs), context)
        },
      }
    }
    meter.createHistogram = (name, options) => {
      const histogram = createHistogram(name, options)
      return {
        record(value, attrs, context) {
          histogram.record(value, labels(attrs), context)
        },
      }
    }
  }
}
