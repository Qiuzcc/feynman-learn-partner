export function uploadKind(path: string) {
  if (path.startsWith('/apm/trace/api/v1/arms/otel/')) return 'traces'
  if (
    path.startsWith('/apm/metric/collector/arms/ot/') ||
    path.startsWith('/apm/metric/arms/v1/metric_log/')
  )
    return 'metrics'
  if (path.startsWith('/apm/meta/api/v2/arms/metadata/')) return 'metadata'
  if (path.startsWith('/apm/meta/arms/v1/logs/')) return 'logs'
}
