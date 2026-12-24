export type Release = {
  version: string
  platform: string
  arch: string
  url: string
}
export const release: Release | null = null
const releases = 'https://github.com/Qiuzcc/feynman-learn-partner/releases'
function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
const downloadIcon = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3v12m-6-6 6 6 6-6M4 16v4h16v-4"/>
</svg>`

export function renderRelease(value: Release | null): string {
  const prefix = releases + '/download/'
  if (
    !value ||
    ![value.platform, value.version, value.arch].every(field =>
      field?.trim(),
    ) ||
    !value.url?.startsWith(prefix) ||
    !/^[-\w][\w.+-]*\/[-\w][\w.+-]*$/.test(value.url.slice(prefix.length))
  ) {
    return `<a class="download" href="${releases}" target="_blank" rel="noopener">${downloadIcon}下载桌面端</a>`
  }
  const label = [value.platform, value.arch, value.version]
    .map(escape)
    .join(' ')
  return `<a class="download" href="${escape(value.url)}">${downloadIcon}下载桌面端 · ${label}</a>`
}
