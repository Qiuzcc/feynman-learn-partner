import type { mountRetellingStream } from './routes/retelling-stream'
import type { contextRoutes } from './routes/chat'
import type { conversationRoutes } from './routes/conversations'
import type { reportRoutes, retellingRoutes } from './routes/retellings'
import type { workflowRoutes } from './routes/workflows'
import type { documentRoutes } from './routes/documents'
import type { settingsRoutes } from './routes/settings'
import type { Hono } from 'hono'
import type { ExtractSchema } from 'hono/types'
import type { guestRoutes } from './routes/guest.routes'
import type { publicRoutes, identityRoutes } from './routes/system.routes'

// 仅导出实际路由工厂推导的协议，不将数据库、运行时或应用实例传给 Web。
type Routes<F extends (...args: never[]) => unknown> = ExtractSchema<
  ReturnType<F>
>
export type AppType = Hono<
  {},
  Routes<typeof guestRoutes> &
    Routes<typeof publicRoutes> &
    Routes<typeof identityRoutes> &
    Routes<typeof settingsRoutes> &
    Routes<typeof documentRoutes> &
    Routes<typeof workflowRoutes> &
    Routes<typeof retellingRoutes> &
    Routes<typeof reportRoutes> &
    Routes<typeof conversationRoutes> &
    Routes<typeof contextRoutes>
>
export type StreamAppType = ReturnType<typeof mountRetellingStream>['routes']
