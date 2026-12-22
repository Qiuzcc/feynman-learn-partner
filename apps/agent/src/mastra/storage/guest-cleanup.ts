import { sql } from 'drizzle-orm'
import type { GuestStorage } from '../../services/guest/cleanup'
// Mastra 与应用数据共库。持有匿名用户、工作区和相关执行权行锁，任意步骤失败均整体回滚。
export const guestStorage: GuestStorage = {
  async purge(tx, id) {
    const threads = sql`select id from mastra.mastra_threads where "resourceId"=${id}`
    const runs = sql`select id from app.knowledge_runs where user_id=${id} union select run_id from mastra.mastra_workflow_runs where "resourceId"=${id} union select run_id from mastra.mastra_workflow_snapshot where "resourceId"=${id}`
    const ids = sql`${threads} union ${runs}`
    const locks = await tx.execute(
      sql`select "leaseExpiresAt">extract(epoch from clock_timestamp())*1000 as live from mastra.mastra_workflow_run_owners where "runId" in (${ids}) for update`,
    )
    if (locks.rows.some(r => r.live)) throw Error('Workflow active')
    await tx.execute(
      sql`delete from mastra.mastra_thread_state where "threadId" in (${threads})`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_messages where "resourceId"=${id} or ("resourceId" is null and thread_id in (${threads}))`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_observational_memory where "resourceId"=${id} or ("resourceId" is null and "threadId" in (${threads}))`,
    )
    await tx.execute(sql`delete from mastra.mastra_resources where id=${id}`)
    await tx.execute(
      sql`delete from mastra.mastra_memory_run_fences where "runId" in (${ids})`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_workflow_run_owners where "runId" in (${ids})`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_workflow_run_entries where run_id in (${runs})`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_workflow_runs where "resourceId"=${id} or ("resourceId" is null and run_id in (${runs}))`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_workflow_snapshot where "resourceId"=${id} or ("resourceId" is null and run_id in (${runs}))`,
    )
    await tx.execute(
      sql`delete from mastra.mastra_threads where "resourceId"=${id}`,
    )
  },
}
