import { randomUUID } from 'node:crypto'
import { and, eq, notExists } from 'drizzle-orm'
import type { BackendPools } from '../../db/pools'
import {
  bailianCredentials as shared,
  speechSettings as speech,
  webSearchSettings,
  modelConnections,
} from '../../db/schema'
import { workspace } from '../../schemas/settings'
import type { createCredentials, Scope } from './credentials'
import { SettingsError } from './settings-types'

type DB = BackendPools['db']
type Owner = {
  userId: string
  credentials: ReturnType<typeof createCredentials>
}
type Source = { apiKey: string; workspaceId: string } | { connectionId: string }
type Resolved = {
  apiKey: string
  workspaceId: string
  id?: string
  promoteSpeech?: boolean
}
export const bailianUrl = (workspaceId: string) =>
  `https://${workspace.parse(workspaceId)}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`
function invalid(): never {
  throw new SettingsError(400, 'Invalid Bailian credential or workspace')
}

export async function resolveBailianCredential(
  db: Pick<DB, 'select'>,
  { userId, credentials }: Owner,
  source: Source,
  expected?: string,
): Promise<Resolved> {
  let value: Resolved
  if ('apiKey' in source)
    value = { apiKey: source.apiKey, workspaceId: source.workspaceId }
  else if (source.connectionId === 'speech:bailian') {
    const [row] = await db
      .select()
      .from(speech)
      .where(and(eq(speech.userId, userId), eq(speech.provider, 'bailian')))
    if (!row?.encryptedApiKey || !row.workspaceId) invalid()
    value = {
      apiKey: credentials.open(
        { userId, purpose: 'speech', id: 'bailian' },
        row.encryptedApiKey,
      ),
      workspaceId: row.workspaceId,
      promoteSpeech: true,
    }
  } else {
    const [row] = await db
      .select()
      .from(shared)
      .where(and(eq(shared.userId, userId), eq(shared.id, source.connectionId)))
    if (!row) invalid()
    value = {
      id: row.id,
      workspaceId: row.workspaceId,
      apiKey: credentials.open(
        { userId, purpose: 'bailian', id: row.id },
        row.encryptedApiKey,
      ),
    }
  }
  if (
    !workspace.safeParse(value.workspaceId).success ||
    (expected !== undefined && expected !== value.workspaceId) ||
    !value.apiKey.trim() ||
    /^sk-sp-/i.test(value.apiKey.trim())
  )
    invalid()
  return value
}

// 仅在版本检查通过且至少一项测试成功后，在同一事务内绑定各项引用。
export async function bindBailianCredential(
  tx: Pick<DB, 'insert' | 'update'>,
  { userId, credentials }: Owner,
  value: Resolved,
) {
  if (value.id) return value.id
  const id = randomUUID()
  await tx
    .insert(shared)
    .values({
      userId,
      id,
      workspaceId: value.workspaceId,
      encryptedApiKey: credentials.seal(
        { userId, purpose: 'bailian', id },
        value.apiKey,
      ),
    })
  if (value.promoteSpeech)
    await tx
      .update(speech)
      .set({ bailianCredentialId: id, encryptedApiKey: null })
      .where(
        and(
          eq(speech.userId, userId),
          eq(speech.provider, 'bailian'),
          eq(speech.workspaceId, value.workspaceId),
        ),
      )
  return id
}

export async function openServiceKey(
  db: Pick<DB, 'select'>,
  credentials: Owner['credentials'],
  scope: Scope,
  row: {
    encryptedApiKey: string | null
    bailianCredentialId: string | null
    workspaceId?: string | null
    baseUrl?: string
  },
) {
  if (row.encryptedApiKey) return credentials.open(scope, row.encryptedApiKey)
  if (!row.bailianCredentialId) invalid()
  const value = await resolveBailianCredential(
    db,
    { userId: scope.userId, credentials },
    { connectionId: row.bailianCredentialId },
    row.workspaceId ?? undefined,
  )
  if (
    row.baseUrl !== undefined &&
    row.baseUrl !== bailianUrl(value.workspaceId)
  )
    invalid()
  return value.apiKey
}

export async function cleanUnusedCredentials(
  tx: Pick<DB, 'delete' | 'select'>,
  userId: string,
) {
  await tx
    .delete(shared)
    .where(
      and(
        eq(shared.userId, userId),
        notExists(
          tx
            .select()
            .from(speech)
            .where(eq(speech.bailianCredentialId, shared.id)),
        ),
        notExists(
          tx
            .select()
            .from(modelConnections)
            .where(eq(modelConnections.bailianCredentialId, shared.id)),
        ),
        notExists(
          tx
            .select()
            .from(webSearchSettings)
            .where(eq(webSearchSettings.bailianCredentialId, shared.id)),
        ),
      ),
    )
}
