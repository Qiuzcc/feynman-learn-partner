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
    return (
      '<span>桌面端暂未发布</span><a href="' +
      releases +
      '" target="_blank" rel="noopener">查看发布页 ↗</a>'
    )
  }
  return (
    '<a href="' +
    escape(value.url) +
    '">下载桌面端 · ' +
    [value.platform, value.arch, value.version].map(escape).join(' ') +
    '</a>'
  )
}
