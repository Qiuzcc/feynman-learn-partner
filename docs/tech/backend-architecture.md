# Agent 后端架构

`apps/agent` 为 Web 和 Electron 提供统一的业务接口。后端采用模块化单体架构，接口、业务服务和 AI 能力运行在同一个 Node.js 进程中，模块之间通过函数调用协作。

## 一、架构全景

### 1.1 整体架构

> 一次请求进入后端后，哪些模块会参与处理？

![Agent 后端分层架构，左侧为接口、业务服务、AI 运行时和 AI 能力，右侧为跨模块支撑，底部为进程外依赖](https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227190504602.svg)

图中按职责分层。请求经过接口校验后，由业务服务根据操作选择执行路径。

| 用户操作           | 主要执行路径                                                  |
| ------------------ | ------------------------------------------------------------- |
| 查询知识文档       | 文档服务按当前用户的资源归属查询业务库                        |
| 实时语音转写       | 语音服务管理音频传输和识别服务连接                            |
| 从对话生成知识文档 | 文档服务管理任务，运行时选择模型，Mastra 工作流分阶段生成内容 |

前两条路径无需启动 Agent 或工作流。客户端、Caddy 与后端之间的部署关系见[项目架构设计](./architecture.md#四运行架构与部署拓扑)。

### 1.2 技术选型

| 技术                     | 在后端解决的问题                                                              |
| ------------------------ | ----------------------------------------------------------------------------- |
| Node.js + TypeScript     | 在同一进程内组合服务，向前端导出接口类型                                      |
| Hono + Zod               | 注册 HTTP 路由，在运行时校验请求与响应，生成 OpenAPI 描述                     |
| Better Auth              | 管理正式用户与游客的登录会话，为业务身份解析提供依据                          |
| Mastra                   | 组织对话智能体、工具和记忆，支持工作流暂停与恢复                              |
| PostgreSQL + Drizzle ORM | 用表结构、约束和事务管理业务数据。Mastra 通过存储适配器持久化记忆和工作流状态 |

### 1.3 模块划分与职责边界

> 新增一项 AI 功能时，接口、业务规则、模型选择和生成逻辑分别写在哪里？

| 模块                                      | 核心问题                         | 以知识文档生成为例                                       |
| ----------------------------------------- | -------------------------------- | -------------------------------------------------------- |
| [api](../../apps/agent/src/api)           | 如何接收请求并返回结果？         | 校验请求参数，解析资源所有者，返回任务 ID                |
| [services](../../apps/agent/src/services) | 当前用户能否执行，任务如何推进？ | 校验会话归属，申请执行权，登记任务并保存结果             |
| [runtime](../../apps/agent/src/runtime)   | 本次执行可以使用哪些 AI 资源？   | 绑定大纲和正文的模型配置，构建各阶段的请求上下文         |
| [mastra](../../apps/agent/src/mastra)     | AI 任务具体如何完成？            | 提取对话历史，生成大纲和正文，等待用户确认并调用保存逻辑 |

**为什么单独设置 `runtime`？** 同一个工作流可以由不同用户发起，游客和正式用户的凭据来源不同，大纲与正文也可能使用不同模型。将资源选择集中到运行时，工作流就能复用同一套生成和审阅步骤。

- **应用启动时**，[mastra.ts](../../apps/agent/src/runtime/mastra.ts) 装配智能体、工作流、记忆和存储，并注入模型创建、文档保存等能力。
- **请求执行时**，[runtime.ts](../../apps/agent/src/runtime/runtime.ts) 根据用户、会话和任务阶段解析资源，构建请求上下文。

### 1.4 核心模块协作机制

> 点击「生成知识文档」后，为什么接口很快返回，用户却可以分两次审阅内容？

[文档服务](../../apps/agent/src/services/document/workflow.ts) 登记任务后即可返回 `runId`。客户端用它查询进度、提交审阅结果。[工作流](../../apps/agent/src/mastra/workflows/knowledge-doc.ts) 在大纲和正文生成后分别暂停，两次确认都恢复同一个任务。

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as API
    participant S as 文档服务
    participant R as AI 运行时
    participant W as Mastra 工作流
    C->>A: 提交会话 ID
    A->>S: 解析用户身份，发起生成
    S->>S: 申请执行权，检查归属和已有任务
    S->>R: 绑定大纲与正文模型配置
    R-->>S: 返回两阶段的模型引用
    S->>S: 登记任务，准备大纲阶段上下文
    S-->>A: runId
    A-->>C: 201 Created，返回任务 ID
    S->>W: 启动工作流
    W->>W: 提取历史，生成大纲并暂停
    C->>A: 提交确认后的大纲
    A->>S: 按 runId 恢复任务
    S->>R: 解析正文模型，构建请求上下文
    S->>W: 传入大纲，恢复执行
    W->>W: 生成正文并暂停
    C->>A: 提交确认后的正文
    A->>S: 按 runId 恢复任务
    S->>W: 传入正文，恢复执行
    W->>S: 调用注入的保存逻辑
    S-->>W: 返回文档 ID 和保存时间
```

图中省略了进度轮询和两次恢复请求的响应（202 Accepted）。**任务 ID 和文档 ID 对应不同的生命周期。** 前者在任务登记时产生，后者在用户确认正文、文档保存成功后可用。

### 1.5 代码组织与依赖关系

顶层目录按技术职责划分，`services` 内部再按业务领域组织。排查问题时，可以从对应的业务目录进入。

```text
apps/agent/src/
├── bootstrap.ts            # 监控初始化
├── main.ts                 # 服务启动与关闭
├── api/                    # 服务装配、中间件、路由、OpenAPI 与 RPC 类型
├── services/               # 业务服务
│   ├── conversation/       # 对话、消息与分支
│   ├── context/            # 上下文用量与压缩
│   ├── document/           # 知识文档与生成任务
│   ├── retelling/          # 复述会话与评估报告
│   ├── speech/             # 实时语音识别
│   ├── settings/           # 模型、服务商与凭据
│   ├── guest/              # 游客额度与数据清理
│   └── execution/          # 执行权、租约与并发控制
├── runtime/                # 应用级装配与请求级资源解析
├── mastra/                 # agents、workflows、tools、memory、models、storage
├── auth/                   # 认证与资源所有者解析
├── schemas/                # 数据结构与校验规则
├── db/                     # 连接池、Drizzle 与表结构
├── config/                 # 环境变量与公共服务配置
├── observability/          # 日志、追踪与观测数据清理
└── cli/                    # 运维命令
```

**源码依赖与请求顺序是两个视角。** 下图箭头从引用方指向被引用方，仅展示与文档生成相关的部分静态导入。

```mermaid
flowchart TD
    API["api/routes/workflows.ts"] --> S["services/document/workflow.ts"]
    API --> R["runtime/runtime.ts"]
    S -->|类型| R
    S --> W["mastra/workflows/knowledge-doc.ts"]
    M["runtime/mastra.ts"] --> W
    W -->|会话异常与类型| C["services/conversation/conversation-service.ts"]
```

例如，文档服务引用工作流定义，工作流也会引用会话服务中的异常类型。按目录看，`services` 和 `mastra` 存在双向依赖。判断具体文件是否形成循环，需要继续追踪导入链。

## 二、应用启动与依赖装配

后端采用显式依赖注入（Explicit Dependency Injection）的方式组织应用启动过程。由启动入口统一创建应用所需的基础设施和核心组件，再通过函数参数将依赖传递给各业务模块。

### 2.1 后端启动流程

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225160155823.png" alt="image-20261225160155759" style="zoom:50%;" />

### 2.2 依赖装配

整个后端的依赖装配主要由三个文件完成。

| 文件                | 核心函数                 | 装配职责                                   |
| ------------------- | ------------------------ | ------------------------------------------ |
| `main.ts`           | `main()`                 | 初始化应用配置与数据库连接池               |
| `api/server.ts`     | `startBackend()`         | 创建 Web 服务，组装业务模块并注册路由      |
| `runtime/mastra.ts` | `createBackendStorage()` | 组装 AI 运行时、智能体、工作流、记忆与存储 |

### 2.3 应用级依赖&请求级依赖

项目的依赖装配还需要区分两个生命周期：

| 生命周期 | 创建时机       | 典型对象                                                              |
| -------- | -------------- | --------------------------------------------------------------------- |
| 应用级   | 后端启动时     | Hono、Better Auth、数据库连接池、Mastra、Agent、Workflow 定义、Memory |
| 请求级   | 处理具体请求时 | 用户身份、会话信息、模型绑定、服务凭据、RequestContext、执行代次      |

例如，个人学习助手 `personalAssistant` 在应用启动时创建，多个用户可以共享同一个 Agent 实例。具体使用哪个模型、哪份 API Key、哪个会话的记忆，则在请求执行期间根据上下文动态确定。

```typescript
createPersonalAssistant({
  memory,
  model: async ({ requestContext }) =>
    (await runtime.resolveGeneration(requestContext)).model,
  getSearchClient: runtime.getRequestSearchClient,
})
```

这里传入的是动态模型解析函数，实际模型的选择延迟到请求执行阶段。

这一机制使系统能够在复用 AI 组件的同时，支持不同用户、不同会话使用各自的 AI 服务配置。

## 三、身份认证与访问控制

> 身份认证和访问控制模块要回答 4 个问题：
>
> 1. 你是谁？
> 2. 你在当前业务系统中是什么身份？
> 3. 你能否访问这个接口？
> 4. 你能否操作这条具体数据？

Better Auth 负责用户认证和登录会话管理，项目自身在此基础上实现了业务身份解析、游客工作区管理、接口访问控制以及用户数据隔离。

### 3.1 Auth 机制的架构

项目采用基于 Session Cookie 的身份认证机制，通过 Better Auth 管理用户身份和登录会话，并通过 Hono 中间件统一处理业务请求的访问控制。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225221027042.png" alt="image-20261225221026449" style="zoom: 39%;" />

整个认证体系主要由以下模块组成：

| 模块                                                                | 职责                                                                         |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [auth/auth.ts](apps/agent/src/auth/auth.ts)                         | 创建 Better Auth 实例，配置认证方式、Session、Cookie、数据库适配器与认证钩子 |
| [auth/identity.ts](apps/agent/src/auth/identity.ts)                 | 将认证会话转换为业务身份 `Owner`                                             |
| [api/middleware/access.ts](apps/agent/src/api/middleware/access.ts) | 统一处理接口访问控制、身份校验与游客权限限制                                 |
| [api/server.ts](apps/agent/src/api/server.ts)                       | 将 Better Auth 和访问控制中间件装配到 Hono 应用                              |
| [services/guest](apps/agent/src/services/guest)                     | 管理游客工作区、有效期、使用额度及数据清理                                   |

### 3.2 Better Auth 与 Hono 集成

Better Auth 在项目中通过两个入口与 Hono 集成。

- **HTTP Handler**，处理注册、登录、退出等认证请求。
- **Server API**，供后端主动查询和校验当前用户的登录会话。

第一步：创建 Better Auth 实例，在 `auth/auth.ts` 中，通过 `createAuth()` 工厂函数创建 Better Auth 实例。

第二步：将认证接口挂载到 Hono，在 [api/server.ts](apps/agent/src/api/server.ts) 中完成装配。

```typescript
const app = new OpenAPIHono()

const auth = createAuth({
  ...options,
  db: options.pools.db,
})

const requireOwner = mountAccessControl(app, auth)

app.on(['GET', 'POST'], '/auth/*', c => auth.handler(c.req.raw))
```

Hono 接收到匹配的认证请求后，将原始 Web `Request` 对象交给 Better Auth 的 `handler`，由 Better Auth 完成认证操作并生成 `Response`。

项目无需逐个实现注册、登录、退出等基础认证接口。

| 接口                         | 功能             |
| ---------------------------- | ---------------- |
| `POST /auth/sign-up/email`   | 邮箱注册         |
| `POST /auth/sign-in/email`   | 邮箱登录         |
| `POST /auth/sign-out`        | 退出登录         |
| `GET /auth/get-session`      | 获取当前登录会话 |
| `GET /auth/list-sessions`    | 获取登录会话列表 |
| `POST /auth/revoke-session`  | 撤销指定会话     |
| `POST /auth/change-password` | 修改密码         |
| `POST /auth/update-user`     | 修改用户信息     |

这些接口由 Better Auth 实现，项目通过访问控制中间件限制实际允许访问的认证接口范围。

### 3.3 Better Auth 如何完成身份验证

以邮箱密码登录为例：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225222929340.png" alt="image-20261225222929290" style="zoom:50%;" />

Better Auth 通过以下四张核心数据表管理认证数据：

| 数据表              | 职责                                 |
| ------------------- | ------------------------------------ |
| `auth.user`         | 保存用户基本信息及匿名身份标识       |
| `auth.account`      | 保存认证账户信息及密码哈希等认证凭据 |
| `auth.session`      | 保存登录会话、用户关联关系及过期时间 |
| `auth.verification` | 保存验证相关信息                     |

### 3.4 游客匿名账号

项目基于 Better Auth 的 Anonymous 插件实现游客匿名认证。当用户首次访问应用且没有有效登录会话时，前端自动申请游客工作区。后端创建匿名用户及登录会话，使游客无需手动注册即可使用应用，

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225230942838.png" alt="image-20261225230942790" style="zoom:50%;" />

并且，游客同样拥有真实的用户记录、登录会话和独立的数据空间。因此游客与注册用户可以复用大部分业务逻辑和数据隔离机制。

|                      | 注册用户（Member）   | 游客（Anonymous）     |
| -------------------- | -------------------- | --------------------- |
| 认证方式             | 邮箱和密码           | Better Auth 匿名认证  |
| 是否拥有独立用户 ID  | 是                   | 是                    |
| 是否拥有独立 Session | 是                   | 是                    |
| 是否拥有独立数据空间 | 是                   | 是                    |
| AI 服务来源          | 个人配置             | 部署者提供的公共服务  |
| 资源使用限制         | 个人服务配置         | 个人及全站公共额度    |
| 工作区有效期         | 不受游客过期策略限制 | 连续 7 天未活跃后失效 |

### 3.5 统一访问控制

项目通过 `mountAccessControl()` 向 Hono 注册全局访问控制中间件。

```typescript
const requireOwner = mountAccessControl(app, auth)
```

该函数同时完成两件事情：

1. 通过 `app.use()` 注册访问控制中间件。
2. 返回 `requireOwner()` 函数，供各业务模块获取经过校验的身份。

对于普通的受保护业务请求，校验流程如下：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225223745939.png" alt="image-20261225223745891" style="zoom:40%;" />

访问控制主要包含五个层次：

| 控制机制         | 解决的问题                                     | 承包方                    |
| ---------------- | ---------------------------------------------- | ------------------------- |
| 请求来源检查     | 请求是否来自允许的客户端来源                   | cors 中间件               |
| 接口白名单       | 当前路径及 HTTP 方法是否允许对外开放           | mountAccessControl 中间件 |
| Session 身份校验 | 当前请求属于哪个用户                           | mountAccessControl 中间件 |
| 身份权限校验     | 游客或正式用户是否允许执行该操作               | mountAccessControl 中间件 |
| 资源归属校验     | 当前用户是否有权操作指定的会话、文档或复述记录 | 业务代码                  |

### 3.6 认证身份到业务身份 Owner

Better Auth 能够提供当前登录用户及 Session 信息，而业务模块还需要知道当前用户是否为游客、应该访问哪份 AI 记忆，以及当前工作区是否仍然有效。

因此，项目定义了统一的业务身份对象 `Owner`。

```typescript
export type Owner = Readonly<{
  userId: string // 用户唯一标识，用途：	业务数据归属与权限校验
  resourceId: string // Mastra 资源标识，用途：对话记忆与用户工作记忆隔离
  kind: 'member' | 'anonymous' // 身份类型，用途：区分正式用户和游客
}>
```

身份解析由 [auth/identity.ts](apps/agent/src/auth/identity.ts) 中的 `resolveIdentity()` 完成，

```typescript
export async function resolveIdentity(
  auth: Auth,
  headers: Headers,
): Promise<Owner | null> {
  const session = await auth.api.getSession({ headers })

  return session ? ownerById(auth.ownerDb, session.user.id) : null
}
```

后端调用 Server API，从请求头中的 Cookie 解析并校验登录会话；随后，`ownerById()` 查询用户信息与游客工作区状态，构造业务身份，

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225225243253.png" alt="image-20261225225243192" style="zoom:40%;" />

这一层设计使业务模块能够统一依赖 `Owner`，而不是直接依赖 Better Auth 的内部数据结构。

### 3.7 Auth 如何服务其它模块

Auth 模块通过依赖注入的方式向业务模块提供身份解析能力，

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261225225652063.png" alt="image-20261225225652010" style="zoom:40%;" />

第一步：应用启动时注入身份解析能力，

```typescript
const requireOwner = mountAccessControl(app, auth)
mountSettings(app, requireOwner, ...)
mountDocuments(app, requireOwner, db)
...
```

业务路由依赖一个统一的函数签名：

```typescript
type RequireOwner = (headers: Headers) => Promise<Owner>
```

第二步：请求到达时获取业务身份，以知识文档模块为例：

```typescript
app.use('*', async (c, next) => {
  const owner = await requireOwner(c.req.raw.headers)

  c.set('store', documentsFor(owner, db))

  await next()
})
```

业务路由获取 `Owner` 后，创建绑定当前身份的文档服务实例，并保存到 Hono 请求上下文中。

第三步：业务服务使用身份限制数据访问，文档服务查询数据时，同时使用文档 ID 和用户 ID 作为查询条件：

```typescript
db.select()
  .from(knowledgeDocuments)
  .where(
    and(
      eq(knowledgeDocuments.id, id),
      eq(knowledgeDocuments.userId, owner.userId),
    ),
  )
```

### 3.8 WebSocket 身份校验

实时语音复述使用 WebSocket。由于浏览器 WebSocket API 无法自由设置自定义请求头，项目将身份校验分为三个阶段：

| 阶段              | 校验内容                                                   |
| ----------------- | ---------------------------------------------------------- |
| 建立连接          | 校验请求路径、Origin、Cookie 和实际登录身份                |
| 首条 `start` 消息 | 校验 `expectedUserId`、复述会话归属及版本                  |
| 连接存续期间      | 每隔 30 秒重新校验原会话身份，避免已失效的会话持续使用服务 |

## 四、AI 运行时与模型动态选择

> 如何根据不同用户、不同会话动态选择模型、凭据和工具？

项目采用**应用级组件复用**与**请求级上下文隔离**相结合的方式实现 AI 资源的动态选择。

Agent、Workflow、Memory 等组件在应用启动时完成初始化。

当用户请求到达后，由 Runtime 根据用户身份、会话配置和业务场景，动态解析本次执行所需的模型、凭据、推理参数及工具，并通过 Mastra 提供的 `RequestContext` 传递运行上下文。

以用户发送一条对话消息为例，

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226002914642.png" alt="image-20261226002914553" style="zoom:40%;" />

### 4.1 用户身份与会话解析

请求到达后，后端首先通过 Better Auth 解析登录会话，通过调用 `requireOwner`方法（该方法在`/api/service.ts`挂载路由时以依赖的形式注入）构建当前请求的资源所有者对象 `Owner`，

```typescript
type Owner = {
  userId: string
  resourceId: string
  kind: 'member' | 'anonymous'
}
```

随后，后端根据请求携带的 `threadId` 获取会话，并检查会话的 `resourceId` 是否与当前用户一致。

只有通过身份与会话归属校验后，才能继续解析 AI 运行资源

### 4.2 模型动态选择

项目通过 `Binding` 对象描述会话与模型之间的绑定关系，

```typescript
type Binding = {
  modelEntryId: string //	模型配置记录 ID，决定使用哪个模型
  connectionId: string // 	模型服务连接 ID，决定通过哪套服务配置访问这个模型，一套服务配置可以对应多个模型，比如 deepseek 的配置可以对应 deepseek-flash、deepseek-pro
  reasoningLevel?: ReasoningLevel // 推理强度
  contextUsageLimit: number | null // 上下文用量限制
}
```

创建会话或切换模型时，后端会将模型绑定信息保存到 Mastra Thread 的 `metadata.runtimeConfig` 中。

后续请求通过 [runtime.bindModel()](apps/agent/src/runtime/runtime.ts) 解析当前会话使用的模型。

模型选择策略：

| 业务场景         | 模型选择规则                                             |
| ---------------- | -------------------------------------------------------- |
| 登录用户创建会话 | 优先使用用户指定的模型，否则使用用户默认模型             |
| 登录用户继续对话 | 优先使用会话已绑定的模型，未绑定时使用用户默认模型       |
| 登录用户切换模型 | 校验模型归属，更新会话绑定信息                           |
| 游客对话         | 使用部署者配置的公共模型                                 |
| 知识文档生成     | 优先使用工作流各阶段独立配置的模型，未配置时沿用会话模型 |
| 复述评估         | 使用用户默认模型或游客公共模型，并检查结构化输出能力     |

### 4.3 服务密钥动态解析

会话中仅保存模型及连接的引用信息。实际执行时，后端调用`runtiime.resolveModel`根据用户身份和模型绑定关系获取对应的服务凭据。

| 配置项       | 登录用户           | 游客                     |
| ------------ | ------------------ | ------------------------ |
| 模型来源     | 用户个人模型配置   | 部署者公共模型配置       |
| API Key 来源 | 数据库中的加密凭据 | 服务端环境配置           |
| 搜索服务来源 | 用户个人搜索配置   | 部署者公共搜索配置       |
| 模型选择权限 | 可自主选择         | 公共配置只读             |
| 服务额度     | 使用个人服务额度   | 受个人与全站公共额度限制 |

- 对于登录用户，后端根据 `userId`、`modelEntryId` 和 `connectionId` 查询模型记录及连接配置，校验资源归属、服务商与接口地址的一致性，并解密对应的 API Key。

- 对于游客，后端校验游客工作区和公共模型绑定关系，从服务端配置中读取公共服务凭据。

最终通过模型适配器创建可供 Agent 使用的模型实例。

```typescript
createRuntimeModel(config, apiKey, fetchImpl)
```

### 4.4 构建运行上下文

在 `resolveModel` 中完成模型配置和能力校验、会话执行权申请和必要的额度检查后，Runtime 为本次请求创建独立的 `RequestContext`。

当前项目中实际传入的核心数据结构如下：

```typescript
type RuntimeRequest = {
  owner: Owner // 标识当前用户及资源归属
  binding: Binding // 保存本次执行使用的模型绑定配置
  threadId: string // 标识当前会话
  generation: number // 标识本次任务的执行代次，防止过期任务继续执行关键操作
  guest?: GuestOperation // 携带游客额度预留、服务受限状态及搜索禁用选项
}
```

后端通过 Mastra 的 `RequestContext` 封装这些信息。

```typescript
function requestContext(input: RuntimeRequest) {
  const context = new RequestContext()

  context.set('backend-runtime-context', input)

  return context
}
```

聊天请求中的调用方式：

```typescript
const requestContext = runtime.requestContext({
  owner,
  binding,
  threadId: thread.id,
  generation: execution.generation,
  guest,
})
```

这里有一个重要的设计细节，**运行上下文中保存的是用户身份、模型引用和执行信息，API Key 由服务端在需要时解析。**

### 4.5 AI 能力的动态解析

Agent、Memory 和 Tools 在执行过程中，可以通过 `RequestContext` 获取当前请求对应的运行资源。

| 运行资源   | 核心方法                     | 解析内容                                |
| ---------- | ---------------------------- | --------------------------------------- |
| 模型实例   | `resolveGeneration()`        | 模型配置、API Key、模型实例与供应商参数 |
| 推理参数   | `reasoningProviderOptions()` | 不同供应商对应的推理强度参数            |
| 记忆模型   | `resolveRequestModel()`      | 当前请求对应的记忆处理模型              |
| 上下文配置 | `memoryOptions()`            | 当前会话的上下文压缩阈值                |
| 搜索工具   | `getRequestSearchClient()`   | 搜索供应商、凭据与服务客户端            |
| 执行有效性 | `assertRequest()`            | 检查当前执行代次是否仍然有效            |

以 Agent 的创建过程为例：

```typescript
createPersonalAssistant({
  memory,

  model: async ({ requestContext }) =>
    (await runtime.resolveGeneration(requestContext)).model,

  getSearchClient: runtime.getRequestSearchClient,
})
```

Agent 初始化时注册动态解析函数，在实际执行时根据请求上下文获取模型。

联网搜索与网页抓取也采用类似机制。工具定义在应用启动时注册，具体的搜索服务客户端在工具被调用时获取。

因此，即使多个用户同时访问同一个 Agent，也可以根据各自的请求上下文独立解析模型、凭据和工具服务。

### 总览

| 设计维度 | 应用级共享                | 请求级独立                       |
| -------- | ------------------------- | -------------------------------- |
| 智能体   | Agent 实例、系统提示词    | 当前消息与执行上下文             |
| 模型     | 模型适配器、解析函数      | 模型选择、API Key、推理参数      |
| 记忆     | Memory 实例、记忆处理机制 | resourceId、threadId、上下文配置 |
| 工具     | 工具定义与执行逻辑        | 搜索供应商、凭据、调用权限与额度 |
| 工作流   | Workflow 定义             | runId、阶段模型、执行状态        |
| 执行控制 | 执行管理服务              | 执行权、执行代次、取消信号       |

## 五、Agent、Workflow 与 Tools

> 为什么对话用 Agent、知识文档生成用 workflow

项目基于 Mastra 框架构建 AI 能力，通过 Agent 处理开放式推理任务，通过 Workflow 编排具有明确执行步骤的业务流程，通过 Tools 扩展大语言模型与外部系统交互的能力。

### 5.1 整体协作关系

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226160429493.png" alt="image-20261226160428871" style="zoom:50%;" />

项目中存在两条主要的 AI 执行链路：

- **对话学习链路**：由个人学习助手主导，根据用户问题自主决定是否调用工具，并结合记忆生成回答。
- **知识文档生成链路**：由工作流主导，按照预定义步骤调用知识文档编辑助手，并在关键节点等待用户确认。

两条链路通过会话记忆实现数据共享，用户主动发起知识文档生成。

### 5.2 Agent 智能体

项目目前定义了两个职责不同的智能体，

| Agent ID               | 名称             | 核心职责                                 | 生命周期                     |
| ---------------------- | ---------------- | ---------------------------------------- | ---------------------------- |
| `personalAssistant`    | 个人学习助手     | 多轮对话、知识讲解、工具调用、个性化学习 | 应用启动时创建，全局复用     |
| `knowledge-doc-writer` | 知识文档编辑助手 | 根据会话记录生成知识大纲与 Markdown 正文 | 工作流执行生成步骤时按需创建 |

个人学习助手是用户日常对话的主要入口，具备记忆、工具调用和动态模型选择能力；其核心特点是具备自主决策能力。例如用户询问某项技术的最新进展时，Agent 可以根据问题决定是否进行联网搜索、读取相关网页，并综合获取的信息生成回答。

知识文档编辑助手是工作流内部使用的专用智能体，负责将多轮对话整理为结构化的知识文档，在每次执行生成任务时生成。

_「知识文档编辑助手」当前只定义了单次模型调用，实际上没有必要注册 Agent 实例，从本质上说，Agent 是对大语言模型调用的进一步封装，提供了围绕模型构建智能应用所需的一系列能力（Tool、Memory 等）。此处直接调用模型即可满足需求，可以作为后续优化项_

### 5.3 Workflow 工作流

项目目前定义了一个知识文档生成工作流 `knowledge-doc`。

该工作流负责将一段对话转换为经过用户审阅确认的知识文档，包含四个执行步骤和两个人工审阅节点。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226161317362.png" alt="image-20261226161317276" style="zoom:40%;" />

| Step ID             | 职责                                                   | 是否调用大模型 |
| ------------------- | ------------------------------------------------------ | -------------- |
| `extract-history`   | 校验会话归属，读取历史消息并整理为会话文本             | 否             |
| `generate-outline`  | 调用编辑助手生成大纲，暂停并等待用户确认               | 是             |
| `generate-document` | 根据会话记录和确认后的大纲生成正文，暂停并等待用户确认 | 是             |
| `save-document`     | 调用文档服务，将最终确认的内容写入知识库               | 否             |

### 5.4 Tools 工具

目前通过 Tools 扩展 Agent 的外部信息获取和记忆管理能力。

| Tool ID               | 名称         | 来源                             | 职责                         |
| --------------------- | ------------ | -------------------------------- | ---------------------------- |
| `web-search`          | 联网搜索     | 项目自定义                       | 根据关键词搜索互联网信息     |
| `web-fetch`           | 网页抓取     | 项目自定义                       | 获取指定网页的标题与正文     |
| `updateWorkingMemory` | 工作记忆更新 | Mastra Memory 内置，项目扩展校验 | 更新用户姓名、偏好与学习主题 |

两个搜索工具通过统一的 `SearchClient` 接口访问底层搜索服务，具体供应商由 Runtime 根据当前用户配置动态解析。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226161537271.png" alt="image-20261226161537209" style="zoom:50%;" />

`updateWorkingMemory` 由 Mastra Memory 提供，项目通过继承 `Memory` 并重写相关方法，对工具的输入校验和提示词进行定制。

| 用户资料字段                    | 是否允许 Agent 更新    |
| ------------------------------- | ---------------------- |
| `name` 用户姓名                 | 是                     |
| `preferences` 学习偏好          | 是                     |
| `learningTopics` 学习主题       | 是                     |
| `learningProgress` 复述学习进度 | 否，由复述业务服务维护 |

### 5.5 Agent 和 Workflow 的选型

|          | Agent                | Workflow               |
| -------- | -------------------- | ---------------------- |
| 核心职责 | 推理与决策           | 流程编排               |
| 执行路径 | 模型动态决定         | 代码预先定义           |
| 执行状态 | 通过上下文与记忆维护 | 通过工作流运行状态维护 |
| 人工介入 | 多轮对话             | 暂停与恢复             |
| 项目实例 | 个人学习助手         | 知识文档生成           |

- **开放式、多轮推理任务**，使用 Agent
- **步骤明确、需要状态管理与人工介入的任务**，使用 Workflow
- **输入输出明确、单次推理即可完成的任务**，直接调用模型

## 六、对话记忆与上下文管理

项目基于 Mastra Memory 构建对话记忆系统，通过消息历史（Message History）、观察式记忆（Observational Memory）和工作记忆（Working Memory）三种机制，分别实现原始对话持久化、长对话上下文压缩和跨会话个性化记忆。

### 6.1 记忆架构

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226164510149.png" alt="image-20261226164510046" style="zoom:50%;" />

### 6.2 记忆机制与作用范围

| 记忆机制             | 保存内容                                   | 作用范围            | 更新方式                     |
| -------------------- | ------------------------------------------ | ------------------- | ---------------------------- |
| Message History      | 用户消息、AI 回复、工具调用等原始消息      | 会话级 `threadId`   | 对话过程中持续写入           |
| Observational Memory | 从历史对话中提炼的事实、决策与上下文信息   | 会话级 `threadId`   | 达到压缩阈值或主动触发       |
| Working Memory       | 用户资料、学习偏好、学习主题与近期学习进度 | 用户级 `resourceId` | Agent 工具调用及业务服务更新 |

三种记忆均通过 Mastra 的 PostgreSQL 存储适配器持久化。

#### 持久化的消息历史

消息历史负责保存原始对话记录，是整个对话记忆系统的基础数据。

主要包括：

- 用户发送的消息。
- AI 生成的回复。
- 工具调用及执行结果。
- 消息时间、Token 用量等元数据。

#### 观察式记忆

随着对话持续进行，原始消息占用的 Token 数量不断增加。如果每次请求都携带完整的历史记录，最终将会触及模型上下文窗口限制。

Mastra 提供了两种「模型上下文」（指发送给 LLM 的全部内容）用量管理策略，一种是`lastMessages: x`，只发送最近 x 条消息给模型，但这不仅容易丢失聊天历史信息，而且会破坏 Prompt Cache（或者说 KV Cache）的稳定从而导致成本和延迟上升。因此本项目采用的是第二种策略，Observational Memory（观察式记忆）模型。

该机制包含两个核心阶段：

- **Observation（观察）**：从原始对话消息中提炼具有持续价值的信息。
- **Reflection（反思）**：对不断累积的观察记录进行进一步整合与压缩。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226170731537.png" alt="image-20261226170731456" style="zoom:45%;" />

**① Observation 观察阶段**

假设用户与 AI 进行了以下对话：

> 用户：我想学习 React，目前已经掌握了 JavaScript。
> AI：建议先从组件、Props 和 State 开始学习。
> 用户：组件和 Props 我已经学过了，接下来重点学习 Hooks。
> AI：好的，我们可以从 useState 开始。
> 用户：请尽量使用函数组件举例。

经过观察阶段后，可以提炼出类似以下信息（示意）：

```
- 用户已掌握 JavaScript 基础。
- 用户已学习 React 组件与 Props。
- 当前学习目标为 React Hooks。
- 下一步准备学习 useState。
- 用户偏好使用函数组件进行讲解。
```

后续推理可以使用提炼后的观察记录延续此前对话，从而降低历史消息的 Token 占用。

**② Reflection 反思阶段**

随着观察记录不断累积，观察记录本身也会逐渐占用大量上下文空间。

Reflector 会进一步整合已有观察记录，例如合并重复信息、更新已经发生变化的事实、归纳阶段性结论，减少冗余信息。

通过两级压缩机制，使长时间对话能够在有限的上下文预算内持续进行。

模型上下文的组成元素最多可能包括：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226170557062.png" alt="image-20261226170557000" style="zoom:45%;" />

Reflection 和 Observation 在逻辑上可以分开理解，在 Mastra 实现中，反思结果与后续新增的观察记录共同构成 `activeObservations`，统一注入模型上下文。

#### 工作记忆（全局记忆）

保存具有长期价值、可以跨会话复用的用户信息。当前项目的工作记忆数据结构如下：

```typescript
type UserProfile = {
  name?: string
  preferences?: string[]
  learningTopics?: string[]

  learningProgress?: Record<
    string,
    {
      title: string
      summary: string
      reportId: string
      completedAt: string
    }
  >
}
```

| 字段               | 保存内容                 | 更新来源     |
| ------------------ | ------------------------ | ------------ |
| `name`             | 用户姓名或称呼           | Agent        |
| `preferences`      | 学习习惯与回答偏好       | Agent        |
| `learningTopics`   | 正在学习的主题           | Agent        |
| `learningProgress` | 已完成复述的学习进度摘要 | 复述业务服务 |

例如，用户在某次对话中告诉助手：

> 我是一名前端开发工程师，希望你以后尽量通过 TypeScript 代码解释编程概念。

Agent 可以调用 `updateWorkingMemory` 工具，将相关偏好写入工作记忆。即使用户创建新的对话，助手仍然可以利用这些信息进行个性化回答。

**学习进度与工作记忆的联动**，当用户完成一次费曼复述后，后端会将最终评估报告中的学习进度同步到工作记忆。

为了控制工作记忆的规模，当前项目采取如下策略是只保留最近的一批概要信息，具体如下：

- 按知识文档 ID 维护学习进度。
- 每篇文档仅保留最近一次完成的复述摘要。
- 最多保留最近五篇文档的学习进度。

### 6.3 上下文压缩策略

**Mastra 自动压缩使用本地 Token 估算机制**，Mastra Observational Memory 内部实现了一个 `TokenCounter`，使用基于 `tokenx` 的启发式算法估算 Token 数量。

它会根据文本类型、语言、字符数量、消息结构等因素进行估算。

| 统计对象     | 统计方式                              |
| ------------ | ------------------------------------- |
| 中文文本     | 按字符特征估算，普通汉字约 1 Token/字 |
| 英文文本     | 根据单词、字符长度等特征估算          |
| 工具调用     | 估算工具名称、调用参数等内容          |
| 工具返回结果 | 估算返回的数据内容                    |
| 消息角色     | 估算 role 字段                        |
| 消息结构     | 每条消息增加约 3.8 Token 开销         |
| 会话结构     | 非空消息集合增加 24 Token 开销        |
| 观察记录     | 对观察记录文本进行 Token 估算         |

另外，Mastra 还会分别统计未经压缩的消息用量与已生成的观察记录用量，

| 统计指标       | 变量                    | 统计内容                                 |
| -------------- | ----------------------- | ---------------------------------------- |
| 待观察消息用量 | `pendingTokens`         | 当前会话中尚未被观察的原始消息           |
| 观察记录用量   | `observationTokenCount` | 当前有效的观察记录，包含已整合的反思结果 |

这意味着 Mastra 自动压缩关注的是各类记忆自身的规模，并没有直接统计完整的 LLM 上下文用量；而且「系统提示词」、「系统提示词」、「工具定义」没有进统计范围。也就是说：**Mastra 的估算与模型供应商统计的 Token 用量一定会有误差**

因此项目在 Mastra 自动观察机制的基础上，额外实现了响应结束时的主动压缩，作为自动压缩“失灵”时的兜底。

另外，也提供了手动压缩，供用户主动调用。

|          | 触发时机                                      | 实现机制                    |
| -------- | --------------------------------------------- | --------------------------- |
| 自动压缩 | 未压缩消息达到观察阈值                        | Mastra Observational Memory |
| 主动压缩 | 本轮最后一次模型调用的 Token 用量达到会话预算 | 后端拦截流式响应结束事件    |
| 手动压缩 | 用户主动点击压缩上下文                        | `POST /context/compact`     |

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226172435741.png" alt="image-20261226172435689" style="zoom:50%;" />

### 6.4 上下文用量展示

在 6.3 节中提到

> Mastra Observational Memory 内部实现了一个 `TokenCounter`，使用基于 `tokenx` 的启发式算法估算 Token 数量

因此，从 Mastra 内部获取的当前上下文用量和真实用量之间大概率存在差异，所以在系统上下文用量的统计上，也存在两套统计机制 —— 以模型供应商返回用量为主，以 Mastra 内部统计数据为兜底辅助。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226174216117.png" alt="image-20261226174215988" style="zoom:45%;" />

| 优先级 | 数据来源                     | 计算方式                                | 数据性质     |
| ------ | ---------------------------- | --------------------------------------- | ------------ |
| 1      | 消息元数据 `contextEstimate` | 压缩后写入的估算值                      | 估算值       |
| 2      | 消息元数据 `steps`           | 最后一次模型调用的输入与输出 Token 之和 | 模型实际用量 |
| 3      | `/context/usage` 接口        | 未压缩消息 Token + 观察记录 Token       | 估算值       |

**正常对话时，使用模型返回的 Token Usage**

后端在处理流式响应时，通过 AI SDK 获取每一步模型调用的 Token 用量，并写入消息元数据（重启后依然可以读取）。

前端读取逻辑如下：

```typescript
const steps = metadata?.steps
const usage = steps.at(-1)?.usage

const used = usage.inputTokens + usage.outputTokens
```

**上下文压缩后，使用观察引擎的估算值**

假设最后一次模型调用使用了 100,000 Tokens，用户随后执行上下文压缩。

此时，原始模型调用返回的 Usage 已经无法反映压缩后的上下文规模，需要重新估算。

后端通过 [context-service.ts (line 74)](apps/agent/src/services/context/context-service.ts#L74) 获取观察引擎状态：

```typescript
const status = await engine.getStatus({
  threadId,
  resourceId,
})
```

随后计算：

```typescript
const contextEstimate =
  status.pendingTokens + status.record.observationTokenCount
```

前端会优先使用新的 `contextEstimate`，并在界面上通过「约」标识估算值。

### 6.5 聊天侧栏与整理操作

[侧栏服务](../../apps/agent/src/services/conversation/sidebar.ts) 在同一只读可重复读事务中生成首屏。所有请求从身份上下文取得用户及资源范围。旧 `GET /conversations` 保持原响应。

| 路径                                                    | 用途                                                                                                                  |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /conversations/organization/sidebar`               | 四次查询读取全部置顶、目录摘要、未分组首屏和全局最近 ID。目录的 `count` 排除置顶，`totalCount` 计入保留原归属的置顶。 |
| `GET /conversations/organization/threads`               | 省略 `folderId` 读取日期区。目录页先检查归属，无需重新计数。默认 30 条，上限 100 条，多读一条判断是否有下一页。       |
| `GET、PUT /conversations/:threadId/organization`        | 单查摘要与归属，或显式设置置顶状态、移动到文件夹或日期区。                                                            |
| `POST /conversations/organization/folders`              | 创建单层目录。                                                                                                        |
| `PATCH、DELETE /conversations/organization/folders/:id` | 重命名或解散目录，保留线程及其消息。                                                                                  |

[存储查询](../../apps/agent/src/mastra/storage/conversation-sidebar.ts) 先限定用户、分区和非置顶条件，再按更新时间、线程 ID 双降序读取。游标含版本、用户、分区与微秒边界，每次请求重新校验。跨页期间的写入由客户端刷新相关分区处理。只有旧服务返回明确的纯文本 `404 Not Found` 时，新客户端才回退到全量列表并隐藏整理入口。超时、身份失败和服务异常不触发降级。
