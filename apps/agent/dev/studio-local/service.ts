import { Agent } from '@mastra/core/agent'
import type { ServerConfig } from '@mastra/core/server'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore, MastraCompositeStore } from '@mastra/core/storage'
import { ConsoleExporter, Observability } from '@mastra/observability'
import { Memory } from '@mastra/memory'
import { MockLanguageModelV4 } from 'ai/test'
import { MemoryPG, ObservabilityStoragePostgresVNext } from '@mastra/pg'
import type { Pool } from 'pg'

const host = '127.0.0.1'
const agentId = 'personalAssistant'

// CLI 启动 worker 时会直接调用 init()，绕过 disableInit。表结构只由后端维护。
class StudioStorage extends MastraCompositeStore {
  override async init() {}
}

// Studio 默认用 Agent ID 筛选会话，业务后端按用户保存。仅在本地列表中解除默认筛选。
class StudioMemory extends MemoryPG {
  override listThreads(args: Parameters<MemoryPG['listThreads']>[0]) {
    if (args.filter?.resourceId !== agentId) return super.listThreads(args)
    const { resourceId, ...filter } = args.filter
    return super.listThreads({ ...args, filter })
  }
}

// Studio 的筛选与聚合使用 POST，其他写入操作（包括删除链路）不对外提供。
const queryPaths = [
  /^\/api\/observability\/traces\/query\/(fields|values)$/,
  /^\/api\/observability\/(threads|traces|spans)\/query$/,
  /^\/api\/observability\/(traces|spans)\/aggregate$/,
  /^\/api\/observability\/(metrics|scores|feedback)\/(aggregate|breakdown|timeseries|percentiles)$/,
]

export function createLocalStudio(
  target: 'obs' | 'app',
  pool: Pool,
  schemaName = 'mastra',
) {
  const port = target === 'obs' ? 4198 : 4199
  const origin = `http://${host}:${port}`
  const storage = new StudioStorage({
    id: `local-studio-${target}`,
    disableInit: true,
    default: new InMemoryStore(),
    domains:
      target === 'app'
        ? { memory: new StudioMemory({ pool, schemaName }) }
        : {
            observability: new ObservabilityStoragePostgresVNext({
              pool,
              schemaName,
            }),
          },
  })
  const server: ServerConfig = {
    host,
    port,
    cors: { origin },
    middleware: async (c, next) => {
      const source = c.req.header('origin')
      if (source && source !== origin) return c.body(null, 403)
      const { method, path } = c.req
      if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next()
      if (
        target === 'obs' &&
        method === 'POST' &&
        queryPaths.some(pattern => pattern.test(path))
      )
        return next()
      return c.body(null, 405)
    },
  }
  if (target === 'app') {
    const personalAssistant = new Agent({
      id: agentId,
      name: '业务会话（只读）',
      instructions: '仅查看历史会话',
      // Agent 需要模型元数据，查看历史记录无需接入真实模型。
      model: new MockLanguageModelV4({ modelId: 'read-only' }),
      memory: new Memory({ storage }),
    })
    return new Mastra({ server, storage, agents: { personalAssistant } })
  }
  return new Mastra({
    server,
    storage,
    // Studio 根据默认观测实例启用视图。查看进程自身的事件不回写观测库。
    observability: new Observability({
      configs: {
        default: {
          serviceName: 'local-studio',
          exporters: [new ConsoleExporter()],
        },
      },
    }),
  })
}
