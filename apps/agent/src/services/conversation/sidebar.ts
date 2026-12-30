import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { sidebarStorage } from '../../mastra/storage/conversation-sidebar'
import type {
  SidebarRow,
  SidebarPage,
  SidebarSnapshot,
} from '../../schemas/conversation-organization'
import { toDTO } from './conversation-dto'
import { MemoryError } from './memory'

type Storage = ReturnType<typeof sidebarStorage>
function convert(row: Awaited<ReturnType<Storage['one']>>[number]): SidebarRow {
  const metadata =
    typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
  return {
    conversation: toDTO({
      id: row.id,
      resourceId: row.resourceId,
      ...(row.title !== null && { title: row.title }),
      metadata: metadata ?? {},
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
    }),
    folderId: row.folderId,
    pinnedAt: row.pinnedAt ? new Date(row.pinnedAt).toISOString() : null,
  }
}
type PageInput = {
  limit?: number | undefined
  cursor?: string | undefined
  folderId?: string | undefined
}
function parseCursor(value: string, owner: Owner, folderId?: string) {
  try {
    const [version, user, folder, time, id] = JSON.parse(
      Buffer.from(value, 'base64url').toString(),
    )
    if (
      version === 1 &&
      user === owner.userId &&
      folder === (folderId ?? null) &&
      typeof id === 'string' &&
      id &&
      !id.includes('\0') &&
      typeof time === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) &&
      new Date(time).toISOString() === time.slice(0, 23) + 'Z'
    )
      return { time, id }
  } catch {
    /* invalid cursor */
  }
  throw new MemoryError(400, 'Invalid cursor')
}

async function readPage(
  storage: Storage,
  owner: Owner,
  { limit = 30, cursor, folderId }: PageInput,
): Promise<SidebarPage> {
  const boundary = cursor ? parseCursor(cursor, owner, folderId) : undefined
  if (folderId && !(await storage.folders(folderId)).length)
    throw new MemoryError(404, 'Folder not found')
  const found = await storage.page(limit, folderId, boundary)
  const last = found[limit - 1]
  const nextCursor =
    found.length > limit && last
      ? Buffer.from(
          JSON.stringify([
            1,
            owner.userId,
            folderId ?? null,
            last.boundary,
            last.id,
          ]),
        ).toString('base64url')
      : null
  return { items: found.slice(0, limit).map(convert), nextCursor }
}
export async function readSidebarRow(storage: Storage, id: string) {
  const [row] = await storage.one(id)
  if (!row) throw new MemoryError(404, 'Conversation not found')
  return convert(row)
}
export function sidebarFor(db: BackendPools['db']) {
  const config = {
    accessMode: 'read only',
    isolationLevel: 'repeatable read',
  } as const
  return {
    one: (owner: Owner, id: string) =>
      readSidebarRow(sidebarStorage(db, owner), id),
    page: (owner: Owner, input: PageInput) =>
      db.transaction(
        tx => readPage(sidebarStorage(tx, owner), owner, input),
        config,
      ),
    snapshot: (owner: Owner): Promise<SidebarSnapshot> =>
      db.transaction(async tx => {
        const store = sidebarStorage(tx, owner)
        return {
          pinned: (await store.pinned()).map(convert),
          folders: await store.folders(),
          ungrouped: await readPage(store, owner, {}),
          latestThreadId: await store.latest(),
        }
      }, config),
  }
}
