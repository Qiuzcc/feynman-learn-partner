# 前后端 API 与界面一致性设计

项目通过两种方式减少重复定义。普通 HTTP 接口从后端路由推导前端类型，并用同一份结构定义校验数据。Web 和 Electron 共用 React 界面，由主题变量、语义字号和组件统一外观。

| 改动目标                         | 优先修改的位置               | 如何检查                          |
| -------------------------------- | ---------------------------- | --------------------------------- |
| 修改接口字段、参数或状态码       | 后端 Zod Schema 和 Hono 路由 | [契约校验与测试](#契约校验与测试) |
| 调整品牌色、文字颜色或暗色主题   | 全局 CSS 变量                | [色彩与主题](#色彩与主题)         |
| 调整标题、正文或说明文字的大小   | 语义字号与根字号             | [字号与排版](#字号与排版)         |
| 统一按钮、弹窗或表单的外观和交互 | 通用组件或功能内的共享组件   | [组件与交互](#组件与交互)         |

## 前后端 API 如何保持一致

### 一份路由定义的三种用途

普通 HTTP 接口以 [Hono 路由定义](../../apps/agent/src/api/routes)为起点。`createRoute` 声明请求方法、路径、参数、请求体和各状态码的响应结构，`OpenAPIHono` 将定义与处理函数绑定。同一份定义供运行时校验、前端类型推导和本地 API 文档使用。

```mermaid
flowchart TB
    Route["Hono 路由与 Zod Schema"]
    Route --> Server["请求校验与响应校验"]
    Route --> RPC["提取已注册路由的类型"]
    RPC --> Types["生成 TypeScript 声明"]
    Types --> Client["Web 与桌面端共用的 Hono 客户端"]
    Route --> Spec["生成 OpenAPI 3.1 文档"]
    Spec --> Docs["本地 Scalar 接口文档"]
```

- **运行时校验。** 后端通过 `c.req.valid(...)` 读取校验后的参数和请求体。使用 [output 和 statusOutput](../../apps/agent/src/api/openapi.ts) 的处理函数会按对应状态码的 Schema 校验返回值。校验失败时抛出 `InvalidOutput`，日志记录操作名、状态码和出错字段路径。
- **编译时检查。** [rpc.ts](../../apps/agent/src/api/rpc.ts) 从路由工厂的返回类型提取各组接口，合并为 `AppType`。[声明生成配置](../../apps/agent/tsconfig.rpc.json)将类型输出到 `apps/agent/.rpc/`。Web 通过 [`@agent-rpc` 别名](../../apps/web/tsconfig.json)导入类型，用 [`hc<AppType>`](../../apps/web/src/lib/http/rpc.ts) 创建客户端。浏览器无需加载后端实现。
- **接口文档。** [开发后端](../../apps/agent/dev/api-docs.ts)从已挂载的路由生成 [OpenAPI JSON](http://127.0.0.1:4111/openapi.json)，由 [Scalar](http://127.0.0.1:4111/docs) 展示。前端类型直接来自 Hono 路由，生成类型时无需启动后端或下载 OpenAPI 文件。

### 示例：收藏知识文档

用户点击收藏时，前端调用 `PATCH /knowledge-docs/{id}/favorite`。沿着这个接口可以看到一次字段变更会影响哪些代码。

**后端声明请求与响应。** [路由定义](../../apps/agent/src/api/routes/documents.routes.ts)中的关键字段如下，省略了说明、示例和公共错误响应。

```ts
const params = z.object({ id: z.string() })
const documentResult = z.strictObject({ document: detail })

export const favorite = createRoute({
  ...operation('知识文档', 'favorite', '设置收藏'),
  method: 'patch',
  path: '/knowledge-docs/{id}/favorite',
  middleware: acceptJson,
  request: { body: body(z.object({ favorite: z.boolean() })), params },
  responses: { 200: json(documentResult, '已更新的收藏状态') },
})
```

[处理函数](../../apps/agent/src/api/routes/documents.ts)通过 `c.req.valid('param').id` 和 `c.req.valid('json').favorite` 取得文档 ID 与收藏状态，调用业务服务，再用 `output(spec.favorite, ...)` 校验返回的文档。

**前端使用推导出的类型。** 将[知识库客户端](../../apps/web/src/features/knowledge-base/api.ts)中的辅助函数展开后，调用过程如下。

```ts
import { readJson, workspaceClient } from '@/lib/http/rpc'
import type { Scope } from '@/lib/workspace'

export async function setFavorite(scope: Scope, id: string, favorite: boolean) {
  const client = workspaceClient(scope)
  const response = await client['knowledge-docs'][':id'].favorite.$patch({
    param: { id: encodeURIComponent(id) },
    json: { favorite },
  })
  const result = await readJson(response, scope.signal)
  return result.document
}
```

若把请求写成 `json: { favorite: 'true' }`，TypeScript 会指出字符串与布尔类型不匹配。若后端把成功响应中的 `document` 改名，重新生成声明后，前端的 `result.document` 也会报错。多个页面都需要的类型可以在 [rpc-types.ts](../../apps/web/src/lib/http/rpc-types.ts) 中通过 `InferRequestType`、`InferResponseType` 提取。

### 流式接口如何保持一致

| 通信方式       | 前后端共用的约定                                                                                                     | 校验位置                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 普通 HTTP      | 路由、方法、请求参数和分状态码的响应                                                                                 | 后端 Zod 校验，前端 Hono RPC 类型检查                                                                                                                                                                                |
| 聊天消息流     | AI SDK 的 UI 消息流协议                                                                                              | [后端聊天路由](../../apps/agent/src/api/routes/chat.ts)校验请求并创建流式响应，[前端传输层](../../apps/web/src/features/chat/runtime/chat-transport.ts)通过 assistant-ui 和 AI SDK 消费消息                          |
| 复述 WebSocket | `StreamAppType` 描述连接路由，[共享 Zod Schema](../../packages/contracts/src/retelling-stream.ts) 描述控制消息和事件 | [后端](../../apps/agent/src/api/routes/retelling-stream.ts)解析 `start`、`stop` 等控制消息，[前端](../../apps/web/src/features/retelling/stream.ts)解析 `ready`、`partial`、`confirmed` 等事件。二进制音频帧单独处理 |

例如，复述新增一种服务端事件时，需要同步修改共享 Schema、后端发送逻辑和前端事件处理。只修改 HTTP 路由声明无法约束连接建立后传输的消息。

### 工作区切换时，怎样避免请求用错身份

例如，用户在标签页 A 打开文档，又在标签页 B 切换账号。浏览器可能已经更新了 Cookie，A 中的页面仍属于旧账号。服务端需要同时核对当前会话与页面预期的身份。

| 边界                                                               | 客户端发送什么                                                    | 如何处理                                                                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [工作区 HTTP 请求](../../apps/web/src/lib/http/workspace-fetch.ts) | 携带 Cookie 和 `X-Expected-User-Id`                               | 仅发往当前工作区的服务地址。收到 401 或 `409 identity_changed` 时通知工作区复核身份 |
| [复述 WebSocket](../../packages/contracts/src/retelling-stream.ts) | 连接后的 `start` 消息带上 `expectedUserId`、`revision` 和操作类型 | 后端校验身份和会话修订号，拒绝过期操作                                              |
| 请求取消                                                           | 用 `AbortSignal.any()` 合并调用方与工作区的取消信号               | 用户取消或工作区释放都可以终止前端请求。已提交的后台任务有独立的取消接口            |

预期用户 ID 只用于发现身份变化。后端根据已验证的会话确定用户，并继续检查资源归属。请求排查可参考[请求关联](observability-design.md#请求关联)，只有启用后端遥测且路由匹配时才会生成 `X-Request-Id`。

### 契约校验与测试

在项目根目录执行以下命令。开发时，`pnpm dev` 会先生成 RPC 声明，再监听后端类型变化。

```bash
# 重新生成 RPC 声明并检查前端调用
pnpm typecheck:web

# 同时检查共享包、后端、Web 和桌面端
pnpm typecheck
```

[前端类型测试](../../apps/web/src/lib/http/rpc.type-test.ts)用 `@ts-expect-error` 固定不应通过的调用，例如把收藏状态传成字符串、从冲突响应中读取成功字段。如果类型意外放宽，TypeScript 会报告预期错误没有发生。[后端输出测试](../../apps/agent/src/api/openapi.test.ts)覆盖响应校验，[OpenAPI 集成测试](../../apps/agent/tests/integration/api/openapi.integration.ts)核对实际注册的路由、文档路径和响应定义。

**检查边界。** TypeScript 检查当前源码使用的声明，无法确认线上运行的前后端是否属于兼容版本。前端的 `readJson` 负责处理错误状态和解析 JSON，并不会逐字段执行 Zod 校验。拆分发布时，尤其要考虑旧版桌面端仍在使用的字段和状态码。

## 色彩、字号与 UI 风格如何保持一致

### 色彩与主题

[globals.css](../../apps/web/src/globals.css) 在 `:root` 中定义浅色主题，在 `.dark` 中覆盖同名变量，再通过 Tailwind 的 `@theme inline` 将变量映射为工具类。页面只需表达颜色用途，主题切换时由 CSS 选择对应色值。

| 用途               | 组件中的写法                         | 对应变量                            |
| ------------------ | ------------------------------------ | ----------------------------------- |
| 页面背景与正文     | `bg-background text-foreground`      | `--background`、`--foreground`      |
| 卡片背景与内容     | `bg-card text-card-foreground`       | `--card`、`--card-foreground`       |
| 主操作按钮         | `bg-primary text-primary-foreground` | `--primary`、`--primary-foreground` |
| 辅助说明           | `text-muted-foreground`              | `--muted-foreground`                |
| 键盘焦点与错误提示 | `ring-ring`、`text-destructive`      | `--ring`、`--destructive`           |

例如，`bg-primary` 在浅色主题下使用 `#1d4ed8`，暗色主题下使用 `#a5b4fc`。调整主色时，应同时检查两套主题中的前景色、悬停效果和焦点状态。

[ThemeProvider](../../apps/web/src/components/theme/theme-provider.tsx) 通过 `next-themes` 管理浅色、暗色和跟随系统三种选择，默认跟随系统。[index.html](../../apps/web/index.html) 在 React 首次渲染前读取 `mastra-demo.theme` 和 `mastra-demo.font-size`，提前设置根元素的主题与字号，减少刷新时的样式跳变。修改存储键时，需要同步调整这段脚本和对应的 Provider。

### 字号与排版

项目将**内容层级**和**用户偏好的显示比例**分开处理。组件按用途选择语义字号，全局样式定义字号与行高。即使两个角色当前大小相同，也可以独立调整。

| 语义类         | 常见用途                       |
| -------------- | ------------------------------ |
| `text-hero`    | 欢迎语、知识文档主标题         |
| `text-page`    | 知识库、学习概览等页面的主标题 |
| `text-stat`    | 学习概览中的统计数字           |
| `text-title`   | 区域标题、设置页标题           |
| `text-body`    | 正文、输入框、常规按钮         |
| `text-meta`    | 辅助说明、表单反馈、小型按钮   |
| `text-caption` | 标签、简短注释                 |

用户在[外观设置](../../apps/web/src/features/settings/appearance-settings.tsx)选择字号后，[FontSizeProvider](../../apps/web/src/components/appearance/font-size-provider.tsx) 更新 `<html>` 的 `data-font-size` 并保存偏好。小、标准、大分别把根字号设为 `90%`、`100%`、`110%`。使用 `rem` 的文字和尺寸随之缩放，固定像素尺寸保持不变。

部分标题还需要适配窄屏。例如，知识库使用 `library-heading text-page`，在全局样式中通过容器查询调整字号。这种写法保留了标题的语义和全局缩放行为。

### 组件与交互

通用组件、页面布局和功能内的共享组件分别处理不同范围的重复样式。

| 复用范围 | 实现                                                                                                                    | 统一的内容                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 基础控件 | [Button](../../apps/web/src/components/ui/button.tsx)、[Dialog](../../apps/web/src/components/ui/dialog.tsx)            | 按钮变体、尺寸、圆角、键盘焦点、禁用状态和弹窗结构 |
| 工作区   | [AppShell](../../apps/web/src/app/app-shell.tsx)、[PageHeader](../../apps/web/src/components/workspace/page-header.tsx) | 侧栏、窄屏抽屉、页头布局及桌面窗口控件的预留空间   |
| 设置模块 | [SettingsPage、SettingsCard 和 SettingsActions](../../apps/web/src/features/settings/settings-ui.tsx)                   | 内容宽度、卡片间距、标题说明、反馈位置和操作区布局 |

例如，下面的设置卡片复用现有组件。页面只选择按钮用途、文案和交互状态，控件自身提供主题颜色、焦点样式与禁用反馈。

```tsx
import { Button } from '@/components/ui/button'
import { SettingsActions, SettingsCard } from '@/features/settings/settings-ui'

export function SaveCard({ saving }: { saving: boolean }) {
  return (
    <SettingsCard title="会话配置">
      <p className="text-meta text-muted-foreground">设置将用于新会话。</p>
      <SettingsActions
        primary={
          <Button type="submit" disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        }
      />
    </SettingsCard>
  )
}
```

`Button` 通过 `class-variance-authority` 组合 `variant` 和 `size`。[cn](../../apps/web/src/lib/utils.ts) 将语义字号注册为独立的字号类组，因此 `cn('text-title text-primary', 'text-body')` 得到 `text-primary text-body`。后传入的字号覆盖原字号，同时保留文字颜色。

### 自动检查与人工验收

[ESLint 配置](../../apps/web/eslint.config.mjs)通过 `better-tailwindcss/no-restricted-classes` 对普通组件中的 `text-sm`、`text-[13px]` 等写法给出警告。部分明确列出的 assistant-ui 组件允许标准字号，仍会检查任意值字号。[排版规则测试](../../apps/web/scripts/typography.test.ts)覆盖这些例外，[类名合并测试](../../apps/web/src/lib/utils.test.ts)检查字号和颜色能否独立覆盖。

```bash
# 检查 Web 模块依赖和 ESLint 规则
pnpm --filter web lint

# 运行字号规则、主题、显示比例和类名合并相关测试
pnpm --filter web exec vitest run scripts/typography.test.ts src/components/theme src/components/appearance src/lib/utils.test.ts
```

字号规则的级别是警告，也不会禁止所有硬编码颜色。提交界面改动前，建议在浅色和暗色主题下切换三档字号，检查窄屏换行、文字截断、键盘焦点、禁用态和错误提示。涉及页头或窗口布局时，还应检查 Electron 桌面端。
