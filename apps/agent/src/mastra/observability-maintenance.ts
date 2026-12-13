import type { MastraCompositeStore } from '@mastra/core/storage'

export const DEFAULT_OBSERVABILITY_MAX_TRACES = 10_000
const DEFAULT_FIRST_DELAY_MS = 60_000
const DEFAULT_INTERVAL_MS = 3_600_000
const TRACE_PAGE_SIZE = 100
const TRACE_DELETE_BATCH_SIZE = 1_000

export type ObservabilityMaintenanceOptions = {
  maxTraces?: number
  firstDelayMs?: number
  intervalMs?: number
  onError?: (error: unknown) => void
}

export function parseObservabilityMaxTraces(value: string | undefined): number {
  if (value === undefined) return DEFAULT_OBSERVABILITY_MAX_TRACES
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(
      'MASTRA_OBSERVABILITY_MAX_TRACES must be a positive integer',
    )
  }
  return parsed
}

export async function pruneObservabilityTraces(
  storage: MastraCompositeStore,
  maxTraces: number,
): Promise<number> {
  const store = await storage.getStore('observability')
  if (!store) return 0

  const firstPage = await store.listTracesLight({
    pagination: { page: 0, perPage: TRACE_PAGE_SIZE },
    orderBy: { field: 'startedAt', direction: 'ASC' },
  })
  const total = firstPage.pagination?.total
  if (total === undefined) return 0

  let remaining = total - maxTraces
  if (remaining <= 0) return 0

  const traceIds: string[] = []
  let page = 0
  let result = firstPage

  while (remaining > 0) {
    for (const span of result.spans) {
      if (span.status === 'running') continue
      traceIds.push(span.traceId)
      remaining -= 1
      if (remaining === 0) break
    }

    if (remaining === 0 || !result.pagination?.hasMore) break
    if (result.spans.length === 0) break

    page += 1
    result = await store.listTracesLight({
      pagination: { page, perPage: TRACE_PAGE_SIZE },
      orderBy: { field: 'startedAt', direction: 'ASC' },
    })
  }

  for (
    let index = 0;
    index < traceIds.length;
    index += TRACE_DELETE_BATCH_SIZE
  ) {
    await store.batchDeleteTraces({
      traceIds: traceIds.slice(index, index + TRACE_DELETE_BATCH_SIZE),
    })
  }

  return traceIds.length
}

export function startObservabilityMaintenance(
  storage: MastraCompositeStore,
  options: ObservabilityMaintenanceOptions = {},
): () => void {
  const maxTraces = options.maxTraces ?? DEFAULT_OBSERVABILITY_MAX_TRACES
  const firstDelayMs = options.firstDelayMs ?? DEFAULT_FIRST_DELAY_MS
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS
  const onError = options.onError ?? console.error
  let stopped = false
  let timer: NodeJS.Timeout | undefined

  const schedule = (delayMs: number) => {
    timer = setTimeout(() => {
      void (async () => {
        try {
          await pruneObservabilityTraces(storage, maxTraces)
        } catch (error) {
          onError(error)
        } finally {
          if (!stopped) schedule(intervalMs)
        }
      })()
    }, delayMs)
    timer.unref()
  }

  schedule(firstDelayMs)

  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}
