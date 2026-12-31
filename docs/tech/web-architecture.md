# Web 前端架构

`apps/web` 是系统的前端应用，基于 React、TypeScript、Vite 和 TanStack Router 构建，采用面向业务功能的模块化单页应用架构，同时为浏览器和 Electron 桌面端提供统一的业务界面。

前端按照技术职责划分顶层模块，在业务功能模块内部按照业务领域组织代码，通过工作区管理用户身份相关的状态和运行时生命周期。

[架构全景](#一架构全景) · [应用运行机制](#二应用运行机制) · [状态管理与数据流](#三状态管理与数据流)

## 一、架构全景

### 1.1 整体架构

> 这个应用是由什么组成的，各部分承担什么职责，它们如何共同构成一个完整的应用？

`apps/web` 是费曼学习搭档的前端应用，基于 React、TypeScript 和 Vite 构建，采用面向业务功能的模块化单页应用架构。

前端围绕智能对话、知识管理和费曼复述三项核心业务能力构建，为浏览器和 Electron 桌面端提供统一的业务界面，通过 HTTP 和 WebSocket 与 Agent 后端通信。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226222240489.png" alt="image-20261226222240426" style="zoom:45%;" />

_上图按照逻辑职责划分应用的组成部分，各区域的排列顺序不代表源码依赖方向。_

前端整体架构具有以下几个特点。

**1️⃣ 面向业务功能的模块化设计**

前端以业务功能作为主要的模块划分单位，每个业务模块自行组织相关的页面、组件、状态管理、接口调用和业务逻辑。

不同业务模块根据自身复杂度采用不同的内部结构。智能对话模块进一步划分为会话管理、消息处理、聊天运行时等子模块，知识库模块则围绕文档列表、详情、编辑和导入导出组织代码。

跨业务复用的界面组件和基础能力统一沉淀到共享模块。

**2️⃣ 以工作区为边界管理业务状态**

工作区（Workspace）是前端管理用户相关数据、状态和运行资源的基本单元。

应用在完成身份验证后，为当前游客或正式用户建立工作区。工作区通过 `Scope` 描述当前服务地址、身份类型、用户标识、工作区代次及资源取消信号。

会话管理、聊天运行时、知识文档生成、复述评估等业务能力在工作区内运行。**工作区随身份变化而切换**，相关请求、订阅和运行实例也随之释放。

**3️⃣ 页面与业务运行时的生命周期分离**

前端将页面展示与需要持续运行的业务过程分开管理。

路由负责决定当前展示的页面，聊天运行时和需要跨页面存续的业务任务则由工作区统一挂载，各业务模块维护自身的运行状态。

**4️⃣ Web 与桌面端复用业务实现**

浏览器和 Electron 桌面端共用同一套 React 应用、路由、业务逻辑和组件体系。

Web 应用通过构建配置和平台适配逻辑处理资源路径、服务地址、窗口布局、离线状态及监控接入等环境差异。Electron 负责窗口管理、系统权限、原生能力和应用打包。

### 1.2 技术选型

> 使用什么技术构建？

| 技术领域      | 主要技术                                    | 核心职责                                     |
| ------------- | ------------------------------------------- | -------------------------------------------- |
| 开发语言      | TypeScript                                  | 静态类型检查、业务模型定义与前后端类型共享   |
| UI 框架       | React 19                                    | 组件化开发、声明式渲染与交互状态管理         |
| 构建工具      | Vite                                        | 开发服务器、模块热更新、代码分割与多环境构建 |
| 路由管理      | TanStack Router                             | 类型安全的文件路由、页面导航与路由参数管理   |
| 状态管理      | React Hooks、Context、useSyncExternalStore  | 局部状态管理、跨组件状态共享与外部状态订阅   |
| UI 组件       | shadcn/ui、Base UI、Lucide React            | 基础交互组件、无障碍交互与图标               |
| 样式体系      | Tailwind CSS 4、CSS Variables               | 原子化样式、设计令牌、主题与响应式布局       |
| 对话交互      | assistant-ui、AI SDK                        | 聊天运行时、消息管理、流式响应与对话界面     |
| 长列表渲染    | TanStack Virtual                            | 对话消息虚拟化与长列表渲染优化               |
| Markdown 渲染 | Streamdown、KaTeX、Mermaid                  | 流式 Markdown、数学公式、代码块与图表渲染    |
| Markdown 编辑 | Milkdown Crepe、CodeMirror                  | 富文本编辑与代码块编辑                       |
| 网络通信      | Hono RPC Client、Fetch、WebSocket           | 类型安全的接口调用、流式传输与音频实时通信   |
| 可观测性      | 阿里云 ARMS RUM                             | 前端异常、页面访问与性能监控                 |
| 工程质量      | ESLint、Vitest、Testing Library、Playwright | 代码规范、架构约束、组件行为与浏览器测试     |

### 1.3 模块划分

> 各模块如何分工与协作？

#### 职责边界

| 模块                       | 核心职责                                           | 职责边界                                           |
| -------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| `app/`                     | 全局依赖装配、工作区生命周期、应用布局、跨业务协调 | 具体业务逻辑由对应功能模块实现                     |
| `routes/`                  | 路由定义、参数解析、导航与重定向                   | 页面实现和业务状态由功能模块管理                   |
| `features/auth/`           | 身份验证、匿名身份创建、登录、注册与退出           | 提供认证状态和操作入口，业务运行时由各功能模块管理 |
| `features/chat/`           | 会话管理、消息处理、聊天运行时与对话页面           | 通过其他模块提供的能力接入模型配置和知识文档生成   |
| `features/knowledge-doc/`  | 知识文档生成、步骤管理、预览与草稿编辑             | 由外部提供关联会话标识及面板操作                   |
| `features/knowledge-base/` | 文档检索、收藏、导入导出、编辑与删除               | 管理独立知识库页面，文档生成流程由知识文档模块负责 |
| `features/retelling/`      | 学习概览、录音采集、实时转写、草稿与评估报告       | 页面导航与跨业务生命周期协调由应用层负责           |
| `features/settings/`       | 账户、AI 服务、模型选项、外观及其他偏好设置        | 管理配置与可用选项，具体业务模块决定如何使用配置   |
| `components/`              | 跨业务复用的界面组件与交互能力                     | 不引用具体业务实现和应用入口                       |
| `lib/`                     | 网络通信、存储、环境配置、通用工具与类型           | 不持有具体业务页面状态，不依赖业务模块和应用入口   |

#### 源码依赖关系

**顶层模块依赖关系**

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226223928713.png" alt="image-20261226223928634" style="zoom:50%;" />

**业务模块内部依赖关系**

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226223959412.png" alt="image-20261226223959338" style="zoom:50%;" />

_图中仅展示 `features/` 内部不同业务模块之间的直接源码依赖，省略了各模块对共享组件和基础库的引用_

当前业务模块之间的依赖具有以下特点：

- **智能对话是多个业务能力的集成入口。** 对话模块直接使用模型配置、知识文档生成及身份认证相关能力。
- **身份认证提供可复用的认证交互能力。** 多个业务模块复用登录入口、公共服务异常反馈等功能。
- **知识库管理保持独立。** 知识库通过共享的工作区上下文获取身份信息，通过 HTTP 客户端访问后端文档服务，当前没有直接引用其他业务模块。
- **知识文档生成与知识库管理相互独立。** 两者围绕相同的知识文档资源提供不同的业务能力，通过后端数据服务和共享的 Markdown 组件实现数据与界面能力复用。

需要区分源码依赖与运行时依赖。例如，`knowledge-base` 当前没有直接引用 `auth`，但其运行仍依赖身份认证建立的工作区环境。

#### 跨模块协作方式

前端主要通过直接引用、上下文共享和上层组装三种方式实现跨模块协作。

**（1）直接引用**

当两个模块之间存在明确且稳定的单向业务依赖时，由使用方直接引用提供方的能力。

以聊天模型选择为例：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226224505351.png" alt="image-20261226224505297" style="zoom:50%;" />

设置模块负责维护模型配置、提供可用模型选项及刷新能力，聊天模块负责决定当前会话使用哪个模型。

**（2）上下文共享**

对于多个业务模块共同依赖、且具有明确生命周期的状态，通过 React Context 和 Provider 统一提供。

以工作区身份信息为例：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226224627269.png" alt="image-20261226224627212" style="zoom:50%;" />

各业务模块通过 `useWorkspaceScope()` 获取当前工作区作用域，使用其中的用户标识、服务地址和取消信号发起业务请求。

**（3）上层组装与回调注入**

当两个模块需要相互协作，同时又需要**避免双向源码依赖**时，由共同的上层负责组装，通过参数或回调传递所需能力。

例如，对话与知识文档生成之间的协作：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261226224945030.png" alt="image-20261226224944973" style="zoom:50%;" />

`KnowledgeDocBridge` 从会话管理模块获取当前会话标识，将其与打开文档面板的回调一起传递给知识文档模块。

知识文档模块可以根据会话标识执行文档生成，并在需要时调用回调请求打开面板。整个过程保持了知识文档模块对聊天内部实现的独立性。

类似的协作方式还包括应用层向复述评估模块提供页面导航能力，以及聊天运行时向业务组件注入消息操作能力。

### 1.4 代码组织

> 这些设计如何落实到代码中？

Web 应用按照**技术职责划分顶层目录**，在 `features` 内部进一步按照**业务功能组织代码**。

```
apps/web/
├── src/
│   ├── main.tsx                    # 应用入口、React 挂载与监控初始化
│   ├── globals.css                 # 全局样式与设计令牌
│   │
│   ├── app/                        # 应用组装
│   │   ├── app.tsx                 # 根组件
│   │   ├── router.tsx              # 路由实例
│   │   ├── app-shell.tsx           # 应用整体布局
│   │   ├── app-sidebar.tsx         # 侧栏与业务导航
│   │   ├── page-loaders.ts         # 异步页面加载
│   │   ├── providers/              # 全局与工作区 Provider
│   │   ├── workspace/              # 工作区生命周期与资源预加载
│   │   └── telemetry/              # 前端监控与异常采集
│   │
│   ├── routes/                     # 文件路由
│   │   ├── __root.tsx              # 根路由与工作区入口
│   │   ├── index.tsx               # 首页
│   │   ├── chat/                   # 对话路由
│   │   ├── knowledge/              # 知识库路由
│   │   ├── retellings/             # 费曼复述路由
│   │   └── settings/               # 设置路由
│   ├── routeTree.gen.ts            # 自动生成的路由树
│   │
│   ├── features/                   # 业务功能
│   │   ├── auth/                   # 身份认证与登录会话
│   │   ├── chat/                   # 智能对话
│   │   ├── knowledge-doc/          # 对话关联的知识文档生成
│   │   ├── knowledge-base/         # 知识库与文档管理
│   │   ├── retelling/              # 费曼复述与学习评估
│   │   └── settings/               # 账户、AI 服务与偏好设置
│   │
│   ├── components/                 # 共享界面组件
│   │   ├── ui/                     # 基础 UI 组件
│   │   ├── assistant-ui/           # 通用对话组件
│   │   ├── markdown/               # Markdown 渲染与编辑
│   │   ├── workspace/              # 工作区共享布局与控件
│   │   ├── theme/                  # 主题管理
│   │   ├── appearance/             # 字号与外观
│   │   └── mascots/                # 吉祥物组件
│   │
│   ├── lib/                        # 基础能力
│   │   ├── http/                   # HTTP 客户端与请求封装
│   │   ├── storage/                # 本地存储
│   │   ├── workspace.ts            # 工作区作用域定义
│   │   ├── config.ts               # 运行环境配置
│   │   └── utils.ts                # 通用工具函数
│   │
│   └── test/                       # 共享测试环境与辅助代码
│
├── scripts/
│   └── architecture/               # 架构依赖规则与自动化检查
├── index.html                      # HTML 入口
├── vite.config.ts                  # 构建配置
├── vitest.config.ts                # 测试配置
├── eslint.config.mjs               # 代码规范与依赖约束
└── tsconfig.json                   # TypeScript 配置
```

业务模块内部根据实际复杂度进一步拆分。以当前最复杂的智能对话模块为例：

```
features/chat/
├── pages/              # 对话页面与知识文档双栏布局
├── components/         # 聊天业务组件与交互逻辑
├── conversations/      # 会话列表、导航、草稿与运行记录
├── messages/           # 消息结构、历史分页与消息转换
├── runtime/            # 聊天运行时、请求传输与实例管理
└── integrations/       # 对话与其他业务功能的集成
```

共享组件与业务组件也按照职责进行区分。例如，`components/assistant-ui` 提供可复用的消息列表、输入框和消息操作等界面能力，`features/chat/components` 负责接入当前会话、模型配置和具体业务操作。**共享组件与业务逻辑解耦，共享组件所需的业务状态与行为由上层注入。**

## 二、应用运行机制

Web 应用采用客户端渲染（CSR）模式，浏览器或 Electron 加载静态资源后，由 React 在客户端完成应用初始化、页面渲染和后续交互。

应用运行过程中，以身份认证确定当前用户，以工作区组织用户相关的业务状态和运行资源，以路由决定当前展示的页面。不同层级的运行资源具有独立的生命周期。

### 2.1 应用启动与初始化

> 从浏览器加载 HTML 到应用首次可交互，经历了什么？

应用启动过程主要分为六个阶段：

| 阶段                | 主要工作                                             |
| ------------------- | ---------------------------------------------------- |
| 1. 页面初始化       | 加载 HTML，恢复本地主题与字号设置                    |
| 2. React 应用初始化 | 创建 React 根节点，初始化监控与异常捕获机制          |
| 3. 全局依赖装配     | 挂载全局 Provider，初始化身份管理器与路由            |
| 4. 身份验证         | 检查当前登录会话，确认用户身份，必要时创建游客账号   |
| 5. 工作区初始化     | 建立工作区作用域，挂载业务 Provider 和运行时         |
| 6. 首屏页面加载     | 加载目标页面及业务数据，完成首屏渲染，启动空闲预加载 |

以用户访问应用首页、恢复已有登录会话为例，整体启动过程如下：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227002219360.png" alt="image-20261227002219277" style="zoom:50%;" />

_上图描述已有身份访问首页时的主要启动路径，省略了异常处理、身份切换及部分并行初始化过程。_

**全局依赖装配**

应用通过 React Context 和 Provider 组织跨组件共享的运行环境，并根据作用范围将 Provider 划分为应用级和工作区级两类。

下图展示了应用正常进入工作区后的核心组件树，省略了部分中间组件和布局容器。

```
StrictMode
└── App
    └── TelemetryProvider
        └── AppProviders
            └── ThemeProvider
                └── FontSizeProvider
                    └── SessionProvider
                        └── RouterProvider
                            └── WorkspaceGate
                                └── AuthContext.Provider
                                    └── WorkspaceProviders
                                        └── WorkspaceScopeProvider
                                            └── MermaidProvider
                                                └── ConversationsProvider
                                                    └── KnowledgeDocBridge
                                                        └── ChatRuntimeViewProvider
                                                            ├── ChatRuntimeHost
                                                            └── AssessmentProvider
                                                                └── WorkspacePreload
                                                                    └── AppShell
                                                                        ├── AppSidebar
                                                                        └── Outlet
```

**应用级 Provider**

应用级 Provider 在 React 应用启动时挂载，提供与具体工作区相对独立的全局能力。

| 组件                | 职责                                 |
| ------------------- | ------------------------------------ |
| `TelemetryProvider` | 提供前端监控运行时                   |
| `ThemeProvider`     | 管理明暗主题与系统主题偏好           |
| `FontSizeProvider`  | 管理全局字号设置                     |
| `SessionProvider`   | 管理身份验证、登录会话与工作区作用域 |
| `RouterProvider`    | 管理路由匹配、页面导航与路由状态     |

**工作区级 Provider 与运行组件**

工作区相关组件在身份验证完成后挂载，为当前用户提供业务运行环境。

| 组件                      | 职责                                       |
| ------------------------- | ------------------------------------------ |
| `WorkspaceScopeProvider`  | 提供当前工作区作用域                       |
| `MermaidProvider`         | 管理工作区内的 Mermaid 图表渲染能力        |
| `ConversationsProvider`   | 管理会话列表、当前会话、草稿及聊天运行记录 |
| `KnowledgeDocBridge`      | 连接当前会话与知识文档生成模块             |
| `ChatRuntimeViewProvider` | 管理聊天运行时与页面渲染目标之间的连接     |
| `ChatRuntimeHost`         | 挂载当前活动及后台运行中的聊天实例         |
| `AssessmentProvider`      | 管理复述评估任务及相关交互                 |
| `WorkspacePreload`        | 根据首屏就绪状态调度资源预加载             |
| `AppShell`                | 提供应用整体布局、侧栏及路由页面容器       |

工作区相关组件挂载在具体业务页面之上，使跨页面共享的业务状态和运行实例能够独立于页面路由持续存在。

### 2.2 身份认证与工作区

> 应用如何为不同用户建立独立的运行环境？

#### 身份模型

Web 应用支持游客和正式用户两种身份。

| 身份类型 | 标识        | 建立方式                                     |
| -------- | ----------- | -------------------------------------------- |
| 游客     | `anonymous` | 用户首次访问支持游客体验的公开入口时自动创建 |
| 正式用户 | `member`    | 用户注册或登录后建立                         |

游客同样具有独立的用户标识、服务端登录会话和工作区。两种身份复用应用的核心运行机制，具体业务能力和访问权限由身份类型及后端服务策略共同决定。

前端通过三个核心对象完成身份与工作区管理。

| 核心对象             | 所在位置                                | 主要职责                                       |
| -------------------- | --------------------------------------- | ---------------------------------------------- |
| `Session`            | `features/auth/session.ts`              | 管理身份验证、认证状态、工作区作用域及身份变化 |
| `WorkspaceGate`      | `app/workspace/workspace-gate.tsx`      | 根据身份状态和导航意图决定应用的展示内容       |
| `WorkspaceProviders` | `app/providers/workspace-providers.tsx` | 为已验证的身份装配业务状态与运行时             |

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227005434233.png" alt="image-20261227005434185" style="zoom:50%;" />

#### 登录会话管理

`Session` 是独立于 React 组件的身份管理对象，由 `SessionProvider` 创建并持有。

React 组件通过 `useSession()` 获取身份状态及相关操作，内部使用 `useSyncExternalStore` 订阅 `Session` 的状态变化。

身份管理器维护以下五种主要状态：

| 状态          | 含义                                     | 对应界面行为                                 |
| ------------- | ---------------------------------------- | -------------------------------------------- |
| `checking`    | 正在验证身份、创建游客账号或重新连接     | 展示准备状态，必要时遮蔽已有工作区           |
| `ready`       | 当前身份已确认                           | 挂载或恢复工作区                             |
| `signedOut`   | 当前无有效身份、会话已过期或游客创建失败 | 根据入口决定创建游客账号或展示登录与恢复入口 |
| `signingOut`  | 正在退出登录                             | 释放原工作区，展示退出状态或重试入口         |
| `unavailable` | 身份服务或必要的本地存储不可用           | 展示异常提示或桌面离线页面                   |

主要状态转换关系如下：

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227005513420.png" alt="image-20261227005513354" style="zoom:50%;" />

#### 身份验证流程

应用启动时，`Session` 首先检查本地是否存在尚未完成的退出操作，随后通过后端接口确认当前身份。

正常的身份验证包含两次接口调用：

| 接口                    | 用途                                       |
| ----------------------- | ------------------------------------------ |
| `GET /auth/get-session` | 根据登录 Cookie 获取当前认证会话和用户信息 |
| `GET /identity`         | 从业务后端确认当前用户标识和身份类型       |

前端对认证会话与业务身份进行一致性检查，验证通过后建立工作区作用域。

如果当前不存在有效登录会话，应用根据用户访问的入口决定后续行为。

<img src="https://qiuzcc-typora-images.oss-cn-shenzhen.aliyuncs.com/images/20261227005540016.png" alt="image-20261227005539969" style="zoom:40%;" />

#### 工作区与作用域

工作区（Workspace）表示当前用户在前端应用中的业务运行环境。

应用使用 `Scope` 描述一个工作区的身份信息和生命周期边界。

```typescript
export type Scope = Readonly<{
  origin: string
  kind: 'anonymous' | 'member'
  userId: string
  epoch: number
  signal: AbortSignal
  onInvalid?: () => void
}>
```

| 字段        | 含义                                             |
| ----------- | ------------------------------------------------ |
| `origin`    | 当前工作区连接的后端服务地址                     |
| `kind`      | 当前身份类型                                     |
| `userId`    | 当前用户唯一标识                                 |
| `epoch`     | 当前应用实例内的工作区代次，每次新建工作区时递增 |
| `signal`    | 工作区生命周期取消信号                           |
| `onInvalid` | 身份失效时触发重新验证的回调                     |

`Session` 在建立工作区时创建 `Scope` 和对应的 `AbortController`，通过 `WorkspaceScopeProvider` 向工作区内的业务组件提供作用域。

### 2.3 路由与页面管理

> 用户访问一个地址时，应用如何决定展示什么内容？

[路由实例](../../apps/web/src/app/router.tsx) 使用 TanStack Router 的 Hash History。以 `#/knowledge/42` 为例，浏览器和 Electron 都从 `#` 后读取页面路径，匹配[文件路由](../../apps/web/src/routes) 中的 `/knowledge/$documentId`，得到文档 ID `42`。

```mermaid
flowchart TD
    URL["地址变化"] --> Router{"路由树匹配"}
    Router -->|未知路径| Home["替换为首页 /"]
    Home --> Gate
    Router -->|已匹配| Gate{"WorkspaceGate<br/>工作区是否就绪？"}
    Gate -->|否| Entry["根据身份和入口展示准备、登录或恢复界面"]
    Gate -->|是| Shell{"AppShell 选择布局"}
    Shell -->|复述详情且未离线| Full["独立页面"]
    Shell -->|其他页面| Main["侧栏 + 内容区"]
```

**入口决定能否自动创建游客。** 仅当会话检查结果为 `signedOut` 且原因为 `empty` 时，以下入口会自动创建游客。直接打开文档、对话或复述详情时，无会话的用户需先登录。

| 入口                        | 工作区就绪后的行为                                               |
| --------------------------- | ---------------------------------------------------------------- |
| `/`                         | 尝试恢复上次对话，找不到时选择列表第一条，列表为空时打开草稿     |
| `/chat/new`                 | 打开草稿，首次发送时才创建服务端会话                             |
| `/knowledge`、`/retellings` | 展示对应列表，初始化对话列表时无需加载聊天记录                   |
| `/settings`                 | 正式用户恢复上次有效的设置页，默认进入 AI 服务。游客进入外观设置 |
| `/settings/appearance`      | 直接进入外观设置。游客访问其他设置子页时会回到这里，并弹出登录框 |

**当前会话可以在侧栏已加载范围之外。** [对话导航](../../apps/web/src/features/chat/conversations/use-conversation-navigation.ts) 按 URL、上次位置、服务端最近会话的顺序解析首次目标。缓存未命中时按 ID 单查，不扫描分页。明确的新建地址直接打开草稿。读取历史返回 403、404 时打开草稿，其他加载错误保留重试入口。

[侧栏状态](../../apps/web/src/features/chat/conversations/sidebar-state.ts) 按工作区保存摘要、置顶顺序和目录计数。日期区和每个目录分别管理 ID、游标、错误与请求版本。日期区滚动续页，目录展开时读取，之后可手动加载更多。整理操作使相关分区失效，旧响应不能覆盖新归属。窗口重新聚焦时刷新快照，折叠偏好留在本机。分页缓存与运行时登记独立，离开缓存不会中断生成或触发删除逻辑。

[目录草稿](../../apps/web/src/features/chat/conversations/use-draft-conversation.ts) 把目标绑定到草稿运行时。首次创建取得真实 ID 后再移动，失败时只重试归档，不重复创建或发送。

### 2.4 生命周期管理

> 应用中的不同资源何时创建、何时保留、何时销毁？

[工作区组件树](../../apps/web/src/app/providers/workspace-providers.tsx) 把聊天运行时和页面放在不同分支。用户从对话切到知识库时，路由出口替换页面，生成中的对话仍可继续接收消息。

```mermaid
flowchart TD
    Session["SessionProvider · 应用级"] --> Gate["WorkspaceGate"]
    Gate --> W["WorkspaceProviders · 按 epoch 挂载"]
    W --> C["ConversationsProvider · 会话列表与运行时登记"]
    C --> H["ChatRuntimeHost"]
    C --> A["AssessmentProvider · 复述评估"]
    H --> Active["当前对话"]
    H --> Running["其他仍在生成的对话"]
    A --> Shell["AppShell"]
    Shell --> Outlet["Outlet · 当前路由页面"]
```

图中省略了部分中间组件。[ChatRuntimeHost](../../apps/web/src/features/chat/runtime/chat-runtime-host.tsx) 只挂载当前对话和仍在运行的对话。后台对话生成结束后，若它仍未被选中，对应的运行时组件就会卸载。

| 事件                             | 保留与释放                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------- |
| 切换页面                         | 保留工作区。离开的页面清理自己的请求、定时器和订阅                               |
| 重新验证身份或身份服务暂时不可用 | 已挂载的工作区被隐藏并禁止交互，保留虚拟消息列表的测量尺寸，暂停预加载           |
| 验证通过且 `epoch` 未变          | 解除遮蔽，继续使用原组件树                                                       |
| 退出或更换身份                   | `Session` 释放旧作用域并中止关联请求。新工作区使用新的 `epoch`，重新创建业务状态 |

[工作区入口](../../apps/web/src/app/workspace/workspace-gate.tsx) 依据**已匹配的路由**判断页面是否切换完成。换账号时，即使地址栏已回到首页，也要等旧页面离开路由出口，才能挂载新账号的工作区。

## 三、状态管理与数据流

### 3.1 状态分类与归属

> 一份状态放在哪里，取决于谁需要读取它，以及它应该保留多久。

| 状态           | 管理位置                                                          | 示例与边界                                                 |
| -------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| 身份           | `Session` + `useSyncExternalStore`                                | 在应用内共享验证结果，切换页面不重新创建身份管理器         |
| 导航           | TanStack Router                                                   | 当前页面、目标对话或文档 ID，支持前进、后退与直接访问      |
| 跨页面业务状态 | 工作区内的 Provider                                               | 对话列表、当前运行时、复述评估流程，随工作区重建           |
| 对话运行状态   | 每个 `ConversationRuntimeSlot` 内的聊天运行时                     | 消息流和生成状态按对话隔离                                 |
| 页面交互       | 组件或业务 Hook                                                   | 知识库搜索输入、加载状态与错误提示                         |
| 访问位置       | [工作区存储](../../apps/web/src/lib/storage/workspace-storage.ts) | 上次对话写入 `localStorage`，设置子页写入 `sessionStorage` |

访问位置按 `[后端地址, 用户 ID, 位置类型]` 分开保存。写入失败时回退到内存。释放游客工作区时清除这两类位置，正式用户可在存储有效期内恢复。

### 3.2 状态管理策略

> 新增功能时，如何确定状态放在哪一层？

- **先确定共享范围。** 仅当前页面使用的状态留在组件或 Hook 中。需要跨页面持续运行的任务，由共同的上层 Provider 持有，页面只订阅和触发操作。
- **分开管理导航目标与已加载内容。** URL 表达用户要看的对象，业务状态记录已加载的对象。两者短暂不一致时，[对话路由](../../apps/web/src/routes/chat/$threadId.tsx) 隐藏旧内容并禁用交互，保留运行时。
- **把并发控制留在发起操作的地方。** 例如草稿创建中的 Promise 存在 `useRef` 中，同一草稿的并发调用复用一次请求，无需触发界面更新。

以对话为例，三个标识分别回答不同的问题。

| 标识                | 回答的问题               | 草稿首次发送前后                                             |
| ------------------- | ------------------------ | ------------------------------------------------------------ |
| 路由参数 `threadId` | 用户要打开哪个对话？     | `new` → 服务端会话 ID                                        |
| `loadedThreadId`    | 当前已加载哪个对话？     | 创建成功且草稿仍活跃时更新，可早于路由提交                   |
| `runtimeKey`        | 哪个运行时负责接收消息？ | 同一草稿沿用原键，例如 `draft:1`，绑定真实 ID 时无需重新挂载 |

### 3.3 数据流转与同步

#### 草稿首次发送

[草稿管理](../../apps/web/src/features/chat/conversations/use-draft-conversation.ts) 将创建会话和切换当前页面分开处理。假设用户发送后立即选中另一条对话，创建结果仍需写入列表，同时应保留用户的新选择。

```mermaid
sequenceDiagram
    participant R as 草稿运行时
    participant D as 草稿管理
    participant S as 服务端
    participant W as 工作区
    R->>D: 首次发送，传入 runtimeKey
    D->>S: 创建会话，携带草稿模型配置
    S-->>D: 返回真实会话 ID
    alt 工作区已释放
        D-->>R: 中止操作
    else 工作区仍有效
        D->>W: 绑定会话 ID，更新会话列表
        opt 该运行时仍是当前对话
            D->>W: 更新已加载 ID、访问位置并替换草稿地址
        end
        D-->>R: 返回会话 ID，继续发送
    end
```

#### 异步结果与身份同步

请求返回时，查询条件、页面和账号都可能已经变化。各层分别检查自己负责的范围。

| 场景                 | 处理机制                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 连续输入搜索词       | [知识库页面](../../apps/web/src/features/knowledge-base/knowledge-page.tsx) 对输入做 250 ms 防抖，响应写入前检查取消信号、请求键和刷新版本 |
| 页面离开或工作区释放 | [workspaceFetch](../../apps/web/src/lib/http/workspace-fetch.ts) 合并调用方和工作区的取消信号，任一方取消即可中止请求                      |
| 请求期间用户身份改变 | 请求携带 Cookie 和 `X-Expected-User-Id`。收到 401 或带有 `identity_changed` 的 409 时，触发身份复核                                        |
| 其他标签页切换账号   | [Session](../../apps/web/src/features/auth/session.ts) 收到同一后端的 `BroadcastChannel` 身份通知后，重新向服务端验证身份                  |

跨标签页通知只触发身份复核。对话列表、消息和知识库内容由各自的业务模块加载与更新。前后端如何共享接口类型，参见[前后端 API 与界面一致性设计](./consistency.md)。
