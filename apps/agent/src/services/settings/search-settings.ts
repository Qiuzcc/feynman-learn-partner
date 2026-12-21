import { and, eq } from 'drizzle-orm'
import type { BackendPools } from '../../db/pools'
import {
  userSettings,
  webSearchSettings as search,
  type SearchProvider,
} from '../../db/schema'
import type { Scope } from './credentials'
type Reader = Pick<BackendPools['db'], 'select'>
type Writer = Pick<BackendPools['db'], 'insert' | 'update' | 'select'>
export function searchScope(userId: string, provider: SearchProvider): Scope {
  return {
    userId,
    purpose: 'search',
    id: provider === 'deepseek' ? userId : provider,
  }
}
export async function searchRecord(
  db: Reader,
  userId: string,
  provider: SearchProvider,
) {
  return (
    await db
      .select()
      .from(search)
      .where(and(eq(search.userId, userId), eq(search.provider, provider)))
  )[0]
}
export async function readSearchSettings(db: Reader, userId: string) {
  const rows = await db
    .select({
      active: userSettings.activeWebSearchProvider,
      provider: search.provider,
      status: search.status,
      lastTestedAt: search.lastTestedAt,
      lastError: search.lastError,
    })
    .from(userSettings)
    .leftJoin(search, eq(userSettings.userId, search.userId))
    .where(eq(userSettings.userId, userId))
    .orderBy(search.provider)
  return {
    active: rows[0]?.active ?? null,
    providers: rows.flatMap(r =>
      r.provider
        ? [
            {
              provider: r.provider,
              configured: true,
              status: (r.status ?? 'untested') as
                'untested' | 'connected' | 'error',
              lastTestedAt: r.lastTestedAt?.toISOString() ?? null,
              lastError: r.lastError,
            },
          ]
        : [],
    ),
  }
}
export async function writeSearchSettings(
  tx: Writer,
  userId: string,
  record: Omit<typeof search.$inferInsert, 'userId'>,
  activate: boolean,
) {
  const { provider, ...values } = record
  await tx
    .insert(search)
    .values({ ...record, userId })
    .onConflictDoUpdate({
      target: [search.userId, search.provider],
      set: values,
    })
  const { active, providers } = await readSearchSettings(tx, userId)
  if (activate || !active || providers.length === 1)
    await tx
      .update(userSettings)
      .set({ activeWebSearchProvider: provider })
      .where(eq(userSettings.userId, userId))
}
