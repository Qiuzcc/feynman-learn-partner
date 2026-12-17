export function resolveServiceOrigin(value, desktop, webOrigin) {
  const address = value?.trim() || (desktop ? '' : webOrigin)
  if (!address) throw new Error('VITE_BACKEND_BASE_URL is required')
  const invalid = new Error(
    'VITE_BACKEND_BASE_URL must be an HTTPS or loopback HTTP origin',
  )
  if (
    !/^https?:\/\/[^/@?#\\\s]+\/?$/i.test(address) ||
    !URL.canParse(address)
  ) {
    throw invalid
  }
  const url = new URL(address)
  const loopback =
    url.hostname === 'localhost' ||
    url.hostname === '[::1]' ||
    /^127(?:\.\d+){3}$/.test(url.hostname)
  if (url.protocol === 'http:' && !loopback) throw invalid
  return url.origin
}
