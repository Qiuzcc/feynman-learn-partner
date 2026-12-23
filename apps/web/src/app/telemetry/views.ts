import type { AnyRouter } from '@tanstack/react-router'
import { routeTemplate, type ViewVisit } from '@/lib/rum-policy'

export type ViewSource = (visit: (pathname: string) => void) => () => void

export function routerViews(
  router: Pick<AnyRouter, 'state' | 'subscribe'>,
): ViewSource {
  return visit => {
    const { resolvedLocation, location } = router.state
    visit((resolvedLocation ?? location).pathname)
    return router.subscribe('onResolved', ({ toLocation }) =>
      visit(toLocation.pathname),
    )
  }
}

export function trackViews(
  source: ViewSource,
  sdk: { startView(name: string): void },
  visits: ViewVisit[],
  signal: AbortSignal,
) {
  let previous: string | undefined
  const unsubscribe = source(path => {
    if (signal.aborted || previous === path) return
    previous = path
    // Both SDKs deduplicate successive startView calls with the same name.
    // Only this opaque key reaches the SDK. Restore the template before reporting.
    const view = { id: crypto.randomUUID(), name: routeTemplate(path) }
    visits.unshift({ view, startedAt: Date.now() })
    if (visits.length > 64) visits.pop()
    try {
      sdk.startView(view.id)
    } catch {
      // A diagnostics failure must not interrupt router subscribers.
    }
  })
  signal.addEventListener('abort', unsubscribe, { once: true })
}
