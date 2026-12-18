import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore, MastraCompositeStore } from '@mastra/core/storage'
import { ConsoleExporter, Observability } from '@mastra/observability'
import { ObservabilityStoragePostgresVNext } from '@mastra/pg'
import type { Pool } from 'pg'

const host = '127.0.0.1'
const port = 4198
const origin = `http://${host}:${port}`

// Studio 的筛选与聚合使用 POST，其他写入操作（包括删除链路）不对外提供。
const queryPaths = [
  /^\/api\/observability\/traces\/query\/(fields|values)$/,
  /^\/api\/observability\/(threads|traces|spans)\/query$/,
  /^\/api\/observability\/(traces|spans)\/aggregate$/,
  /^\/api\/observability\/(metrics|scores|feedback)\/(aggregate|breakdown|timeseries|percentiles)$/,
]

export function createLocalStudio(pool: Pool, schemaName = 'mastra') {
  return new Mastra({
    server: {
      host,
      port,
      cors: { origin },
      middleware: async (c, next) => {
        const source = c.req.header('origin')
        if (source && source !== origin) return c.body(null, 403)
        const { method, path } = c.req
        if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next()
        if (method === 'POST' && queryPaths.some(pattern => pattern.test(path)))
          return next()
        return c.body(null, 405)
      },
    },
    // Studio 根据默认观测实例启用视图。查看进程自身的事件不回写观测库。
    observability: new Observability({
      configs: {
        default: {
          serviceName: 'local-studio',
          exporters: [new ConsoleExporter()],
        },
      },
    }),
    storage: new MastraCompositeStore({
      id: 'local-studio',
      disableInit: true,
      default: new InMemoryStore(),
      domains: {
        observability: new ObservabilityStoragePostgresVNext({
          pool,
          schemaName,
        }),
      },
    }),
  })
}
