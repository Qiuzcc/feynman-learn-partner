import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

export const APP_SCHEME = 'app'
export const APP_HOST = 'mastra-shell'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`

const MIME_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

// Kept free of top-level `electron` imports so the path mapping stays
// unit-testable under plain node.
export async function registerAppScheme(): Promise<void> {
  const { protocol } = await import('electron')
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ])
}

export function resolveStaticFile(
  rootDir: string,
  urlPathname: string,
): string | null {
  const withoutQuery = urlPathname.split(/[?#]/)[0] ?? ''
  let decoded: string
  try {
    decoded = decodeURIComponent(withoutQuery)
  } catch {
    return null
  }

  const root = resolve(rootDir)
  const target = resolve(root, decoded.replace(/^\/+/, ''))
  if (target !== root && !target.startsWith(root + sep)) return null
  if (extname(target) === '') return join(root, 'index.html')
  return target
}

export function createAppProtocolHandler(
  rootDir: string,
): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    const filePath = resolveStaticFile(rootDir, new URL(request.url).pathname)
    if (filePath === null) return new Response('Not found', { status: 404 })

    try {
      const body = await readFile(filePath)
      return new Response(new Uint8Array(body), {
        headers: {
          'content-type':
            MIME_TYPES[extname(filePath).toLowerCase()] ??
            'application/octet-stream',
        },
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  }
}
