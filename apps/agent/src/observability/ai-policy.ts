import type { NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import type { Attributes } from '@opentelemetry/api'

const identifierFields = [
  'modelName',
  'gen_ai.provider.name',
  'gen_ai.request.model',
  'gen_ai.response.model',
]
function safeIdentifier(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 256 ||
    !/^[\p{L}\d_.-][\p{L}\d_.\x2f:-]*(?:@[\w.-]+)?$/u.test(value) ||
    /:\/\/|:.*@|(?:^|\/)(?:sk-|gh[pousr]_|github_pat_|AKIA)/.test(value)
  )
    return 'unknown'
  return value
}
function errorClass(value: unknown) {
  return typeof value === 'string' &&
    /^(?:AI_)?[A-Za-z]{0,60}Error$/.test(value)
    ? value
    : 'AIError'
}
export function aiLabels(attrs?: Attributes) {
  if (!attrs) return attrs
  const labels = { ...attrs }
  for (const key of identifierFields)
    if (key in labels) labels[key] = safeIdentifier(labels[key])
  if ('error.type' in labels)
    labels['error.type'] = errorClass(labels['error.type'])
  return labels
}

// The SDK's no-content option excludes messages, but not provider errors or
// model IDs. Its metadata exporter also reads excep.* from these same spans.
export const aiSpans: NonNullable<
  NodeSDKConfiguration['spanProcessors']
>[number] = {
  setContextManager() {},
  onStart() {},
  async shutdown() {},
  async forceFlush() {},
  onEnd(span) {
    const attrs = span.attributes
    if (!attrs['gen_ai.operation.name'] && !attrs['gen_ai.mastra.span_type'])
      return
    for (const key of identifierFields) {
      if (!(key in attrs)) continue
      const raw = attrs[key]
      const safe = safeIdentifier(raw)
      attrs[key] = safe
      if (
        raw !== safe &&
        typeof raw === 'string' &&
        raw &&
        span.name.includes(raw)
      ) {
        Object.assign(span, { name: span.name.replaceAll(raw, safe) })
      }
    }
    delete span.status.message
    if (span.status.code === 2 || attrs['error.type']) {
      attrs['error.type'] = errorClass(
        attrs['error.type'] ?? attrs['excep.name'],
      )
    }
    for (const key of Object.keys(attrs)) {
      if (
        /^(?:excep\.|exception\.|error\.(?:message|stack)|gen_ai\.error)/.test(
          key,
        )
      )
        delete attrs[key]
    }
    for (const event of span.events) {
      if (event.name === 'exception' && event.attributes) {
        for (const key of Object.keys(event.attributes))
          delete event.attributes[key]
        event.attributes['exception.type'] = attrs['error.type'] ?? 'AIError'
      }
    }
  },
}
