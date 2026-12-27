import { requestId } from './request-id'
import type { ErrorSummary, RecordingFailure } from './telemetry'
const recordingFailures: Record<RecordingFailure, true> = {
  permission_denied: true,
  permission_restricted: true,
  permission_unknown: true,
  permission_timeout: true,
  capture_failed: true,
  capture_interrupted: true,
  network: true,
}
const paths = new Set([
  '/chat/personalAssistant',
  '/knowledge-docs',
  '/knowledge-docs/import',
  '/knowledge-docs/runs',
  '/retellings',
  '/retellings/overview',
  '/retellings/history',
  '/suggestions/welcome',
  '/conversations',
  '/public-services/status',
])
export function allowRequest(url: string, origin: string) {
  try {
    const parsed = new URL(url, origin)
    return (
      parsed.origin === origin &&
      paths.has(parsed.pathname) &&
      (url === origin + parsed.pathname || url === parsed.pathname)
    )
  } catch {
    return false
  }
}
export function routeTemplate(hash: string) {
  const path = hash.replace(/^#/, '').split('?')[0]!.replace(/\/$/, '') || '/'
  if (['/', '/knowledge', '/retellings'].includes(path)) return path
  if (/^\/settings(?:\/[^/]+)?$/.test(path)) return '/settings'
  const match = path.match(/^\/(knowledge|retellings|chat)\/[^/]+$/)
  return match ? '/' + match[1] + '/:id' : 'unknown'
}
const frame = /^assets\/[a-zA-Z0-9_-]{1,90}[-.][\w-]{6,20}\.js:\d{1,8}:\d{1,8}$/
export function exception(summary: ErrorSummary) {
  return {
    type: 'error' as const,
    name: 'Error',
    message: summary.stage + '.' + summary.code,
    stack: summary.frames
      ?.filter(v => frame.test(v))
      .slice(0, 5)
      .join('\n'),
    properties: { request_id: requestId(summary.requestId) },
  }
}
const record = (x: unknown): Record<string, unknown> =>
  typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {}
const numeric = (r: Record<string, unknown>, fields: string[]) =>
  Object.fromEntries(
    fields.flatMap(k =>
      typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] >= 0
        ? [[k, r[k]]]
        : [],
    ),
  )
function trace(r: Record<string, unknown>) {
  if (
    typeof r.trace_id !== 'string' ||
    !/^[a-f0-9]{32}$/.test(r.trace_id) ||
    typeof r.trace_data !== 'string'
  )
    return {}
  try {
    const t = record(JSON.parse(r.trace_data))
    if (
      typeof t.spanId === 'string' &&
      /^[a-f0-9]{16}$/.test(t.spanId) &&
      t.sampled === true
    )
      return {
        trace_id: r.trace_id,
        trace_data: JSON.stringify({
          spanId: t.spanId,
          sampled: true,
          headers: { traceparent: '00-' + r.trace_id + '-' + t.spanId + '-01' },
        }),
      }
  } catch {
    /* optional */
  }
  return {}
}
function permission(value: unknown) {
  return typeof value === 'string' &&
    ['granted', 'denied', 'restricted', 'not-determined'].includes(value)
    ? value
    : 'unknown'
}
export function projectEvent(raw: unknown, origin = '', view = 'unknown') {
  const r = record(raw)
  const base = {
    ...numeric(r, ['timestamp', 'times']),
    event_id: crypto.randomUUID(),
  }
  if (
    r.event_type === 'custom' &&
    r.type === 'retelling' &&
    r.name === 'retelling.recording'
  ) {
    const p = record(r.properties)
    if (
      typeof p.display !== 'string' ||
      ![
        'rendered',
        'hidden',
        'not_received',
        'render_missing',
        'unknown',
      ].includes(p.display)
    )
      return null
    const operation_id = requestId(p.operation_id)
    const counts = Object.fromEntries(
      [
        'captureMs',
        'sentFrames',
        'sentBytes',
        'receivedPartial',
        'receivedFinal',
        'firstRenderMs',
        'samplePercent',
      ].flatMap(key => {
        const v = p[key]
        return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
          ? [[key, v]]
          : []
      }),
    )
    return {
      ...base,
      event_type: 'custom',
      type: 'retelling',
      name: 'retelling.recording',
      value: 1,
      properties: {
        ...(operation_id && { operation_id }),
        display: p.display,
        permissionBefore: permission(p.permissionBefore),
        permissionAfter: permission(p.permissionAfter),
        ...(typeof p.captureResult === 'string' &&
          [
            'not_started',
            'pending',
            'started',
            'failed',
            'timeout',
            'interrupted',
          ].includes(p.captureResult) && { captureResult: p.captureResult }),
        ...(typeof p.failureReason === 'string' &&
          Object.hasOwn(recordingFailures, p.failureReason) && {
            failureReason: p.failureReason,
            ...(typeof p.errorRendered === 'boolean' && {
              errorRendered: p.errorRendered,
            }),
          }),
        rendered: p.rendered === true,
        ...counts,
      },
    }
  }
  if (
    r.event_type === 'exception' &&
    typeof r.message === 'string' &&
    /^(main|react|router|script|resource|chat|promise)\.(client_error|resource_error|transport_error|stream_error)$/.test(
      r.message,
    )
  ) {
    const frames =
      typeof r.stack === 'string'
        ? r.stack
            .split('\n')
            .filter(f => frame.test(f))
            .slice(0, 5)
        : []
    return {
      ...base,
      event_type: 'exception',
      type: 'error',
      name: 'Error',
      message: r.message,
      stack: frames.join('\n'),
      properties: { request_id: requestId(record(r.properties).request_id) },
    }
  }
  if (r.event_type === 'application' && r.type === 'launch')
    return { ...base, event_type: 'application', type: 'launch' }
  if (
    r.event_type === 'view' &&
    (r.type === 'pv' || r.type === 'perf' || r.type === 'webvitals')
  )
    return {
      ...base,
      event_type: 'view',
      type: r.type,
      url: view,
      ...numeric(r, [
        'largest_contentful_paint',
        'first_input_delay',
        'cumulative_layout_shift',
        'first_contentful_paint',
        'dom_complete',
        'load_event',
        'interaction_to_next_paint',
      ]),
    }
  if (
    r.event_type === 'resource' &&
    typeof r.url === 'string' &&
    allowRequest(r.url, origin) &&
    typeof r.method === 'string' &&
    /^(GET|POST|PUT|PATCH|DELETE)$/.test(r.method)
  )
    return {
      ...base,
      event_type: 'resource',
      type: 'fetch',
      url: r.url,
      name: new URL(r.url, origin).pathname,
      method: r.method,
      ...numeric(r, ['duration', 'status_code', 'success']),
      ...trace(r),
    }
  return null
}
export function ipcProperties(raw: unknown) {
  const { epoch, release, route, viewId } = record(record(raw).properties)
  return {
    epoch: requestId(epoch),
    viewId: requestId(viewId),
    release:
      typeof release === 'string' && /^renderer-[a-f0-9]{16}$/.test(release)
        ? release
        : undefined,
    route: typeof route === 'string' ? routeTemplate(route) : 'unknown',
  }
}
type RumView = { id: string; name: string }
export type ViewVisit = { view: RumView; startedAt: number }

export function projector(
  config: {
    endpoint: string
    deploymentMode: 'cloud' | 'selfhost' | 'dev'
    release: string
  },
  origin: string,
  signal: AbortSignal,
  platform = 'browser',
  visits: readonly ViewVisit[] = [],
) {
  const params = new URL(config.endpoint).searchParams
  const service_id = params.get('service_id'),
    workspace = params.get('workspace')
  let session = { id: crypto.randomUUID() }
  let currentEpoch: string | undefined
  let unknownView: RumView = { id: crypto.randomUUID(), name: 'unknown' }
  return (raw: unknown) => {
    if (signal.aborted) return null
    try {
      const list = record(raw).events
      if (!Array.isArray(list)) return null
      const ipc = platform === 'electron' ? ipcProperties(list[0]) : undefined
      if (ipc?.epoch !== currentEpoch) {
        currentEpoch = ipc?.epoch
        session = { id: crypto.randomUUID() }
        unknownView = { name: 'unknown', id: crypto.randomUUID() }
      }
      const batchKey = record(record(raw).view).name
      function capturedView(event: Record<string, unknown>): RumView {
        if (ipc) {
          const { viewId, route } = ipcProperties(event)
          return viewId ? { id: viewId, name: route } : unknownView
        }
        // Browser batches omit event.view when it matches the batch view.
        const key = record(event.view).name
        const time = event.timestamp
        if (
          platform === 'renderer' &&
          !key &&
          event.event_type === 'resource' &&
          typeof time === 'number'
        ) {
          // Electron fetch captures the request start time but no view.
          return visits.find(v => v.startedAt <= time)?.view ?? unknownView
        }
        return (
          visits.find(v => v.view.id === (key ?? batchKey))?.view ?? unknownView
        )
      }
      const events = list.flatMap(item => {
        if (ipc && ipcProperties(item).epoch !== currentEpoch) return []
        const view = capturedView(record(item))
        const event = projectEvent(item, origin, view.name)
        return event ? [{ event, view }] : []
      })
      if (!events.length) return null
      const view = events[0]!.view
      return {
        service_id,
        workspace,
        app: {
          id: service_id,
          type: platform,
          version: ipc?.release ?? config.release,
          env: config.deploymentMode === 'dev' ? 'local' : 'prod',
        },
        session,
        user: { id: session.id },
        view,
        net: {},
        properties: { deployment_mode: config.deploymentMode },
        events: events.map(({ event, view: captured }) => ({
          ...event,
          ...(captured.id !== view.id && { view: captured }),
          source:
            platform === 'browser'
              ? 'browser'
              : event.event_type === 'application' ||
                  ('message' in event && event.message === 'main.client_error')
                ? 'main'
                : 'renderer',
        })),
      }
    } catch {
      return null
    }
  }
}
