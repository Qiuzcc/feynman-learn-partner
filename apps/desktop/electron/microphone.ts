import { app, type Session, type WebContents } from 'electron'

import { decideNavigation } from './navigation'

export function installMicrophonePermissions(
  session: Session,
  allowedOrigins: string[],
): void {
  const trusted = (url: string) =>
    decideNavigation(url, allowedOrigins) === 'allow'
  function trustedFrame(
    contents: WebContents | null,
    details: {
      isMainFrame: boolean
      requestingUrl?: string
      securityOrigin?: string
    },
  ) {
    return (
      details.isMainFrame &&
      !!contents &&
      trusted(contents.getURL()) &&
      !!details.requestingUrl &&
      trusted(details.requestingUrl) &&
      (details.securityOrigin === undefined || trusted(details.securityOrigin))
    )
  }

  // 自定义处理器会替换 Electron 45 的默认分支。检查与请求的默认拒绝项不同。
  session.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (permission !== 'media')
      return permission !== 'deprecated-sync-clipboard-read'
    return (
      details.mediaType === 'audio' &&
      trusted(origin) &&
      trustedFrame(contents, details)
    )
  })
  session.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      if (permission !== 'media') {
        const disabled =
          permission === 'geolocation' &&
          process.platform === 'darwin' &&
          app.commandLine.hasSwitch('disable-geolocation')
        callback(!disabled)
        return
      }
      callback(
        'mediaTypes' in details &&
          details.mediaTypes?.length === 1 &&
          details.mediaTypes[0] === 'audio' &&
          trustedFrame(contents, details),
      )
    },
  )
}
