import { sql, type SQL } from 'drizzle-orm'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'

type DB = Pick<BackendPools['db'], 'execute'>
type ThreadRow = {
  id: string
  resourceId: string
  title: string | null
  metadata: unknown
  createdAt: Date
  updatedAt: Date
  folderId: string | null
  pinnedAt: Date | null
  boundary: string
}
export type Boundary = { time: string; id: string }
const updated = sql`coalesce(t."updatedAtZ",t."updatedAt")`
const join = (owner: Owner) => sql`from mastra.mastra_threads t
left join app.conversation_organization o on o.thread_id=t.id and o.user_id=${owner.userId}
left join app.conversation_folders f on f.id=o.folder_id and f.user_id=o.user_id
where t."resourceId"=${owner.resourceId}`

export function sidebarStorage(db: DB, owner: Owner) {
  async function rows(criteria: SQL) {
    const result =
      await db.execute<ThreadRow>(sql`select t.id,t."resourceId",t.title,t.metadata,
 coalesce(t."createdAtZ",t."createdAt") as "createdAt",${updated} as "updatedAt",
 to_char(${updated} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as boundary,
 f.id as "folderId",o.pinned_at as "pinnedAt" ${join(owner)} ${criteria}`)
    return result.rows
  }
  return {
    one: (id: string) => rows(sql`and t.id=${id}`),
    pinned: () =>
      rows(
        sql`and o.pinned_at is not null order by o.pinned_at desc,t.id desc`,
      ),
    page: (limit: number, folderId?: string, before?: Boundary) =>
      rows(sql`and o.pinned_at is null
 and ${folderId ? sql`f.id=${folderId}` : sql`f.id is null`}
 ${before ? sql`and (${updated},t.id)<(${before.time}::timestamptz,${before.id})` : sql.empty()}
 order by ${updated} desc,t.id desc limit ${limit + 1}`),
    async latest() {
      const result = await db.execute<{ id: string }>(
        sql`select t.id from mastra.mastra_threads t where t."resourceId"=${owner.resourceId} order by ${updated} desc,t.id desc limit 1`,
      )
      return result.rows[0]?.id ?? null
    },
    async hasFolder(id: string) {
      const result = await db.execute(
        sql`select 1 from app.conversation_folders where user_id=${owner.userId} and id=${id}`,
      )
      return result.rows.length > 0
    },
    async folders(id?: string) {
      const result = await db.execute<{
        id: string
        name: string
        createdAt: Date
        count: number
        totalCount: number
      }>(sql`
 select f.id,f.name,f.created_at as "createdAt",
 (count(t.id) filter(where o.pinned_at is null))::int as count,count(t.id)::int as "totalCount"
 from app.conversation_folders f
 left join app.conversation_organization o on o.folder_id=f.id and o.user_id=f.user_id
 left join mastra.mastra_threads t on t.id=o.thread_id and t."resourceId"=${owner.resourceId}
 where f.user_id=${owner.userId} ${id ? sql`and f.id=${id}` : sql.empty()}
 group by f.id order by f.created_at,f.id`)
      return result.rows.map(f => ({
        ...f,
        createdAt: new Date(f.createdAt).toISOString(),
      }))
    },
  }
}

export async function lockThread(db: DB, owner: Owner, id: string) {
  const result = await db.execute(
    sql`select 1 from mastra.mastra_threads where id=${id} and "resourceId"=${owner.resourceId} for key share`,
  )
  return !!result.rows.length
}

export async function cleanOrphans(db: DB, owner: Owner) {
  await db.execute(sql`delete from app.conversation_organization o where o.user_id=${owner.userId} and o.thread_id in
 (select x.thread_id from app.conversation_organization x where x.user_id=${owner.userId}
 and not exists(select 1 from mastra.mastra_threads t where t.id=x.thread_id and t."resourceId"=${owner.resourceId}) limit 100)`)
}
