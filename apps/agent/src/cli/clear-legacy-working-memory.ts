import { pathToFileURL } from 'node:url'
import type { MemoryStorage } from '@mastra/core/storage'
import { migrationUrl } from '../db/migration-url'
import { createDatabasePools, type BackendPools } from '../db/pools'
import { user } from '../db/schema'
import { createPostgresStorage } from '../mastra/storage/postgres'

export function assertLocalDevelopment(env: NodeJS.ProcessEnv) {
  const local = ['127.0.0.1', 'localhost', '[::1]']
  const app = new URL(migrationUrl(env.DATABASE_URL))
  const obs = new URL(env.OBSERVABILITY_DATABASE_URL ?? '')
  const backend = new URL(env.BACKEND_BASE_URL ?? '')
  if (
    (env.NODE_ENV && env.NODE_ENV !== 'development') ||
    Object.keys(env).some(key => key.startsWith('SELFHOST_')) ||
    (env.BACKEND_LISTEN_HOST && env.BACKEND_LISTEN_HOST !== '127.0.0.1') ||
    !local.includes(backend.hostname) ||
    [app, obs].some(url => !local.includes(url.hostname) || url.search)
  )
    throw new Error('Local development only')
}

function isLegacy(raw?: string) {
  if (!raw?.trim()) return false
  // 旧工具允许自由格式 Markdown。保留所有合法 JSON，包括当前资料以外的结构。
  try {
    JSON.parse(raw)
    return false
  } catch {
    return true
  }
}

export async function clearLegacyWorkingMemory({
  db,
  store,
  apply,
}: {
  db: BackendPools['db']
  store: Pick<MemoryStorage, 'getResourceById' | 'mergeResourceWorkingMemory'>
  apply: boolean
}): Promise<number> {
  let count = 0
  const users = await db.select({ id: user.id }).from(user)
  for (const { id: resourceId } of users) {
    const resource = await store.getResourceById({ resourceId })
    if (!isLegacy(resource?.workingMemory)) continue
    if (apply) {
      // 在行锁下重读。若已切换为新资料，回滚以免改动资源的更新时间。
      const skipped = new Error('Working memory already changed')
      try {
        await store.mergeResourceWorkingMemory({
          resourceId,
          merge: existing => {
            if (!isLegacy(existing)) throw skipped
            return ''
          },
        })
      } catch (error) {
        if (error === skipped) continue
        throw error
      }
    }
    count++
  }
  return count
}

async function run() {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length && args[0] !== '--apply'))
    throw new Error('Invalid arguments')
  assertLocalDevelopment(process.env)
  const pools = createDatabasePools(process.env)
  try {
    const storage = createPostgresStorage(pools)
    const store = await storage.getStore('memory')
    if (!store) throw new Error('Memory store unavailable')
    console.log(
      await clearLegacyWorkingMemory({
        db: pools.db,
        store,
        apply: args[0] === '--apply',
      }),
    )
  } finally {
    await pools.close()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  run().catch(() => {
    console.error(
      'Legacy working memory cleanup failed. Check local development settings and arguments.',
    )
    process.exitCode = 1
  })
}
