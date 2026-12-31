import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { Owner } from '../../auth/identity'
import {
  cleanOrphans,
  lockThread,
  sidebarStorage,
} from '../../mastra/storage/conversation-sidebar'
import type { OrganizationChange } from '../../schemas/conversation-organization'
import { memoryFor, MemoryError, type MemoryDeps } from './memory'
import { readSidebarRow } from './sidebar'

function missing(): never {
  throw new MemoryError(404, 'Folder not found')
}
export function organizationFor({
  db,
  memory,
}: Pick<MemoryDeps, 'db' | 'memory'>) {
  const { ownedThread } = memoryFor({ db, memory })
  async function save(owner: Owner, raw: string, id?: string) {
    const name = raw.trim()
    if (!name || Array.from(name).length > 40)
      throw new MemoryError(400, 'Invalid folder name')
    const key = id ?? randomUUID()
    try {
      return await db.transaction(async tx => {
        if (id) {
          const result = await tx.execute(
            sql`update app.conversation_folders set name=${name},updated_at=now() where user_id=${owner.userId} and id=${key} returning id`,
          )
          if (!result.rows.length) missing()
        } else
          await tx.execute(
            sql`insert into app.conversation_folders(id,user_id,name) values(${key},${owner.userId},${name})`,
          )
        return (await sidebarStorage(tx, owner).folders(key))[0] ?? missing()
      })
    } catch (error) {
      const cause = error instanceof Error ? error.cause : null
      if (
        cause &&
        typeof cause === 'object' &&
        'code' in cause &&
        cause.code === '23505'
      )
        throw new MemoryError(409, 'Folder already exists')
      throw error
    }
  }
  return {
    createFolder: (owner: Owner, name: string) => save(owner, name),
    renameFolder: (owner: Owner, id: string, name: string) =>
      save(owner, name, id),
    async removeFolder(owner: Owner, id: string) {
      await db.transaction(async tx => {
        const where = sql`user_id=${owner.userId} and id=${id}`
        const folder = await tx.execute(
          sql`select id from app.conversation_folders where ${where} for update`,
        )
        if (!folder.rows.length) missing()
        const linked = sql`user_id=${owner.userId} and folder_id=${id}`
        await tx.execute(
          sql`delete from app.conversation_organization where ${linked} and pinned_at is null`,
        )
        await tx.execute(
          sql`update app.conversation_organization set folder_id=null where ${linked}`,
        )
        await tx.execute(
          sql`delete from app.conversation_folders where ${where}`,
        )
      })
    },
    async organize(owner: Owner, id: string, change: OrganizationChange) {
      await ownedThread(owner, id)
      const user = owner.userId
      return db.transaction(async tx => {
        if (change.action === 'move' && change.folderId !== null) {
          const result = await tx.execute(
            sql`select id from app.conversation_folders where user_id=${user} and id=${change.folderId} for key share`,
          )
          if (!result.rows.length) missing()
        }
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${user}),hashtext(${id}))`,
        )
        if (!(await lockThread(tx, owner, id)))
          throw new MemoryError(404, 'Conversation not found')
        const where = sql`user_id=${user} and thread_id=${id}`
        if (change.action === 'move') {
          await tx.execute(sql`insert into app.conversation_organization(user_id,thread_id,folder_id) values(${user},${id},${change.folderId})
 on conflict(user_id,thread_id) do update set folder_id=excluded.folder_id,pinned_at=null`)
        } else if (change.pinned) {
          await tx.execute(sql`insert into app.conversation_organization as o(user_id,thread_id,pinned_at) values(${user},${id},clock_timestamp())
 on conflict(user_id,thread_id) do update set pinned_at=coalesce(o.pinned_at,excluded.pinned_at)`)
        } else
          await tx.execute(
            sql`update app.conversation_organization set pinned_at=null where ${where}`,
          )
        await tx.execute(
          sql`delete from app.conversation_organization where ${where} and folder_id is null and pinned_at is null`,
        )
        return readSidebarRow(sidebarStorage(tx, owner), id)
      })
    },
    async forget(owner: Owner, id: string) {
      try {
        await db.execute(
          sql`delete from app.conversation_organization where user_id=${owner.userId} and thread_id=${id}`,
        )
        await cleanOrphans(db, owner)
      } catch {
        console.warn('Conversation organization cleanup deferred')
      }
    },
  }
}
