import type { BrowserWindow } from 'electron'

export type NavigationDecision = 'allow' | 'external' | 'block'

export function decideNavigation(
  rawUrl: string,
  allowedOrigins: readonly string[],
): NavigationDecision {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return 'block'
  }

  // `URL.origin` is "null" for non-special schemes such as `app:`, so the
  // scheme+host pair is compared instead.
  const origin = `${url.protocol}//${url.host}`
  if (allowedOrigins.includes(origin)) return 'allow'
  if (url.protocol === 'http:' || url.protocol === 'https:') return 'external'
  return 'block'
}

// Kept free of top-level `electron` imports so the decision stays
// unit-testable under plain node.
export function installNavigationGuards(
  win: BrowserWindow,
  allowedOrigins: readonly string[],
): void {
  const openExternally = async (rawUrl: string) => {
    const { shell } = await import('electron')
    await shell.openExternal(rawUrl)
  }

  win.webContents.on('will-navigate', (event, url) => {
    const decision = decideNavigation(url, allowedOrigins)
    if (decision === 'allow') return
    event.preventDefault()
    if (decision === 'external') void openExternally(url)
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (decideNavigation(url, allowedOrigins) === 'external') {
      void openExternally(url)
    }
    return { action: 'deny' }
  })
}
