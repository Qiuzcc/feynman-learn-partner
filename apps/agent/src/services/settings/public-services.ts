import { randomUUID } from 'node:crypto'
import { eq, and, exists } from 'drizzle-orm'
import type { Owner } from '../../auth/identity'
import type { PublicServices } from '../../config/public-services'
import {
  modelConnections as connections,
  modelEntries as entries,
  userSettings,
  guestWorkspaces as guests,
  user,
} from '../../db/schema'
import { activeGuest, type Db, type Tx } from '../guest/workspaces'
import { PublicServiceError } from '../guest/errors'
import type { Usage } from '../guest/usage'
import { publicFetch } from '../guest/metered-fetch'
import { providerSearch } from './ai-services'
import {
  chatContextLimit,
  type Binding,
  type ConversationRuntimeConfig,
} from './settings-types'
import type { SearchClient } from '../../mastra/tools/search-client'

export async function ensurePublicBinding(
  tx: Tx,
  userId: string,
  config: PublicServices,
): Promise<Binding> {
  const model = config.model
  if (!model) throw new PublicServiceError('model')
  const [active] = await tx
    .select()
    .from(guests)
    .where(
      and(
        eq(guests.userId, userId),
        exists(
          tx
            .select()
            .from(user)
            .where(and(eq(user.id, userId), eq(user.isAnonymous, true))),
        ),
        activeGuest,
      ),
    )
    .for('update')
  if (!active) throw new PublicServiceError('model')
  const {
    provider: providerId,
    providerName,
    baseUrl,
    entry,
    contextWindow,
  } = model
  const fields = { userId, providerId, providerName, baseUrl }
  let [connection] = await tx
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.userId, userId),
        eq(connections.providerId, providerId),
        eq(connections.baseUrl, baseUrl),
      ),
    )
  if (!connection)
    [connection] = await tx
      .insert(connections)
      .values({ ...fields, id: randomUUID(), credentialSource: 'public' })
      .returning()
  if (connection?.credentialSource !== 'public')
    throw new PublicServiceError('model')
  const connectionId = connection.id
  let [row] = await tx
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.userId, userId),
        eq(entries.connectionId, connectionId),
        eq(entries.modelId, entry.id),
      ),
    )
  if (!row)
    [row] = await tx
      .insert(entries)
      .values({
        ...fields,
        id: randomUUID(),
        connectionId,
        modelId: entry.id,
        displayName: entry.displayName,
        contextWindow,
        reasoningLevels: JSON.stringify(entry.reasoningLevels ?? []),
      })
      .returning()
  if (!row || row.baseUrl !== baseUrl || row.providerId !== providerId)
    throw new PublicServiceError('model')
  const defaults = {
    defaultModelEntryId: row.id,
    defaultReasoningLevel: entry.defaultReasoningLevel ?? null,
    contextUsageLimit: chatContextLimit(contextWindow),
  }
  const [existing] = await tx
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
  if (existing?.defaultModelEntryId !== row.id)
    await tx
      .insert(userSettings)
      .values({ userId, ...defaults })
      .onConflictDoUpdate({ target: userSettings.userId, set: defaults })
  return {
    connectionId,
    modelEntryId: row.id,
    contextUsageLimit: defaults.contextUsageLimit,
    ...(entry.defaultReasoningLevel && {
      reasoningLevel: entry.defaultReasoningLevel,
    }),
  }
}

export async function publicModel(
  db: Db,
  owner: Owner,
  ref: Pick<Binding, 'modelEntryId' | 'connectionId'>,
  services: PublicServices,
) {
  const m = services.model
  if (owner.kind !== 'anonymous' || !m) throw new PublicServiceError('model')
  const [row] = await db
    .select({ id: entries.id })
    .from(entries)
    .innerJoin(connections, eq(entries.connectionId, connections.id))
    .innerJoin(guests, eq(guests.userId, entries.userId))
    .where(
      and(
        activeGuest,
        eq(entries.id, ref.modelEntryId),
        eq(entries.userId, owner.userId),
        eq(connections.userId, owner.userId),
        eq(connections.id, ref.connectionId),
        eq(connections.credentialSource, 'public'),
        eq(entries.providerId, m.provider),
        eq(connections.providerId, m.provider),
        eq(entries.modelId, m.entry.id),
        eq(entries.baseUrl, m.baseUrl),
        eq(connections.baseUrl, m.baseUrl),
      ),
    )
  if (!row) throw new PublicServiceError('model')
  const config: ConversationRuntimeConfig = {
    modelEntryId: ref.modelEntryId,
    connectionId: ref.connectionId,
    providerId: m.provider,
    providerName: m.providerName,
    baseUrl: m.baseUrl,
    modelId: m.entry.id,
    contextUsageLimit: chatContextLimit(m.contextWindow),
  }
  return { config, apiKey: m.apiKey }
}
export function publicSearch(
  owner: Owner,
  services: PublicServices,
  usage: Usage,
  transport: typeof fetch,
): SearchClient | null {
  const s = services.search
  if (!s || owner.kind !== 'anonymous') return null
  async function run<T>(work: (client: SearchClient) => Promise<T>) {
    if (!s) throw new PublicServiceError('search')
    const calls =
      s.provider === 'bailian'
        ? await usage.reserveGroup(owner, 'search', [
            randomUUID(),
            randomUUID(),
          ])
        : []
    try {
      const request = publicFetch(owner, 'search', usage, transport, calls)
      return await work(
        providerSearch(s.provider, s.apiKey, s.workspaceId, request, 1),
      )
    } finally {
      for (const c of calls) await usage.settle(c.callId, 0)
    }
  }
  return {
    search: (input, signal) => run(c => c.search(input, signal)),
    fetchPage: (input, signal) => run(c => c.fetchPage(input, signal)),
  }
}
