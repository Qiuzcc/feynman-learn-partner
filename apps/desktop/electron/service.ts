import { createHash } from 'node:crypto'
import { protocol, session, type Session } from 'electron'

import { resolveServiceOrigin } from '../../web/src/lib/workspace'
import { APP_SCHEME, createAppProtocolHandler } from './app-protocol'

export function resolveBackendOrigin(value: string | undefined): string {
  return resolveServiceOrigin(value, true, '')
}

export function partitionFor(origin: string): string {
  const normalized = new URL(origin).origin
  const digest = createHash('sha256').update(normalized).digest('hex')
  return `persist:flp-${digest}`
}

export function createAppSession(origin: string, webRoot: string): Session {
  const serviceSession = session.fromPartition(partitionFor(origin))
  serviceSession.protocol.handle(APP_SCHEME, createAppProtocolHandler(webRoot))
  return serviceSession
}
