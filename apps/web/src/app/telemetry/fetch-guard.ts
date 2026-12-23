import { allowRequest } from '@/lib/rum-policy'
// The SDK appends same-origin matches. Keep everything except non-redirecting business requests outside its hook.
export function guardFetch(
  original: typeof fetch,
  sdk: typeof fetch,
  signal: AbortSignal,
  origin: string,
): typeof fetch {
  return (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof Request
          ? input.url
          : input.href
    if (
      !signal.aborted &&
      init?.redirect === 'error' &&
      allowRequest(url, origin) &&
      (url.startsWith(origin + '/') || location.origin === origin)
    )
      return sdk.call(window, input, init)
    return original.call(window, input, init)
  }
}
