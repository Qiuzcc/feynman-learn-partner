# AppSidebar 与会话列表职责拆分设计

- 日期：2026-12-11
- 状态：已确认
- 范围：`apps/web` 全局侧栏结构调整
- 类型：纯重构，不改变产品行为和视觉表现

## 1. 背景

当前 `src/features/chat/thread-sidebar.tsx` 中的 `ThreadSidebar` 由 `AppShell` 持久渲染，chat、知识库和设置页面共享同一个侧栏。它不仅包含会话列表，还包含：

- 应用标题和桌面端窗口控制区占位；
- 知识库、设置等全局导航；
- 主题切换；
- 新建、选择、重命名和删除会话；
- 会话分组、选中态和行内编辑状态。

因此，`ThreadSidebar` 这一名称只描述了其中的会话部分，无法准确表达其全局侧栏职责。与此同时，全局外壳与 chat 领域交互位于同一模块，使全局导航测试也必须准备会话数据和 callbacks。

现有架构允许 `AppShell` 组合 chat 侧栏，本次不推翻这一约定，而是把组合边界进一步收紧：`app` 可以组合 feature，但全局侧栏展示组件本身不依赖 feature。

## 2. 设计目标

1. 让组件名称和目录准确表达职责。
2. 将全局应用外壳与 chat 领域组件分离。
3. 保持 `AppShell` 作为数据与组件的组合层，不改变现有数据流。
4. 让 `AppSidebar` 不 import 任何 `features/*` 模块。
5. 让会话列表可以脱离 Router 和全局导航独立测试。
6. 完整保留现有 UI、路由、交互、可访问性和布局持久化行为。

## 3. 非目标

本次不做以下事项：

- 不调整侧栏文案、图标、顺序、宽度、样式或 DOM 视觉结构。
- 不修改会话创建、选择、重命名、删除及 `pending` 的业务语义。
- 不修改 `ConversationsProvider`、chat API、路由定义或 `conversation-groups.ts`。
- 不修改 `react-resizable-panels` 的 Panel ID、布局存储 key 或折叠逻辑。
- 不把产品级 `AppSidebar` 放入 `components/ui`。
- 不引入导航 registry、插件系统、动态 Section 配置或通用 Schema。
- 不顺带抽取行组件、重命名表单组件或自定义 hooks；只有后续出现独立复用需求时再处理。

## 4. 方案比较

### 方案 A：仅改名并移动文件

将 `ThreadSidebar` 整体改为 `app/app-sidebar.tsx`。

优点是改动最小；缺点是全局外壳仍直接包含会话业务，测试和依赖仍然混合，只解决命名问题。

### 方案 B：拆分为全局框架与 chat 内容组件，本次采用

`AppSidebar` 负责全局框架，通过 slots 接收 chat 内容；`NewConversationButton` 和 `ConversationList` 留在 `features/chat`；`AppShell` 负责取数并组合三者。

该方案同时解决命名、目录、依赖和测试边界问题，且不需要引入额外抽象层。

### 方案 C：建立可注册侧栏框架

由各 feature 动态注册导航项和侧栏区块。

当前只有少数固定入口，该方案会增加配置、注册顺序和类型约束等复杂度，收益不足，本次不采用。

## 5. 总体结构

目标文件结构：

```text
apps/web/src/
├── app/
│   ├── app-shell.tsx
│   ├── app-shell.test.tsx
│   ├── app-sidebar.tsx
│   └── app-sidebar.test.tsx
│
└── features/chat/
    ├── new-conversation-button.tsx
    ├── new-conversation-button.test.tsx
    ├── conversation-list.tsx
    ├── conversation-list.test.tsx
    ├── conversation-groups.ts
    └── conversations-provider.tsx
```

组合关系：

```text
AppShell
├── useConversations()
├── AppSidebar
│   ├── primaryAction: NewConversationButton
│   ├── 知识库导航
│   ├── children: ConversationList
│   ├── ThemeSwitch
│   └── 设置导航
├── WorkspaceSeparator
└── WorkspaceLayoutProvider
    └── Outlet
```

依赖方向：

```text
app/app-shell
    ├── app/app-sidebar
    └── features/chat/*

app/app-sidebar
    ├── components/*
    ├── lib/*
    └── @tanstack/react-router

features/chat/*
    ├── components/*
    └── lib/*
```

禁止出现：

- `app/app-sidebar.tsx` import `features/*`；
- `features/chat/*` import `app/*`；
- `components/*` import `features/*` 或 `app/*`。

## 6. 组件设计

### 6.1 `AppSidebar`

位置：`src/app/app-sidebar.tsx`。

职责：

- 渲染根 `<aside>`；
- 保留桌面端拖拽区和红绿灯占位；
- 渲染应用标题；
- 在上区依次放置 `primaryAction` 和知识库入口；
- 在中区放置 `children`；
- 在下区渲染主题切换和设置入口；
- 使用 `useLocation`、`useNavigate` 维护全局导航及 `aria-current`。

接口：

```ts
type AppSidebarProps = {
  primaryAction: ReactNode
  children: ReactNode
}
```

设计约束：

- `primaryAction` 位于原“新建会话”按钮的位置。
- `children` 位于原会话列表中区的位置。
- 中区继续由 `AppSidebar` 提供 `flex min-h-0 flex-1 flex-col` 容器，避免把全局布局责任转交给 chat。
- 保留 `sidebar-top`、`sidebar-middle`、`sidebar-bottom` 三个 testid。
- 不定义任何会话相关 props，不 import `Conversation` 或 `groupConversations`。
- 不读取 `useConversations`，数据接线和业务组合仍由 `AppShell` 完成。

`primaryAction` 和 `children` 只用于把现有两个固定区域解耦，不扩展成通用导航配置体系。

### 6.2 `NewConversationButton`

位置：`src/features/chat/new-conversation-button.tsx`。

职责：

- 渲染现有 `Plus` 图标和“新建会话”文案；
- 保留原有 Button 样式、点击行为和禁用行为。

接口沿用当前语义：

```ts
type NewConversationButtonProps = {
  pending: boolean
  onNew: () => void | Promise<void>
}
```

点击时仍以 `void onNew()` 调用，不新增错误处理、loading 文案或导航逻辑。

### 6.3 `ConversationList`

位置：`src/features/chat/conversation-list.tsx`。

职责：

- 渲染“会话”标题和数量；
- 使用 `groupConversations` 按日期分组；
- 渲染会话选择、选中态及操作按钮；
- 管理 `editingId`、`title` 和行内重命名；
- 保留删除确认和异步回调规则；
- 保留 `pending` 对会话行及操作按钮的禁用行为。

接口：

```ts
type ConversationListProps = {
  conversations: Conversation[]
  selectedId: string | null
  pending: boolean
  now?: Date
  onSelect: (threadId: string) => void | Promise<unknown>
  onRename: (threadId: string, title: string) => boolean | Promise<boolean>
  onDelete: (threadId: string) => void | Promise<void>
}
```

设计约束：

- `now` 继续只作为分组基准时间的测试注入点。
- 不使用 `useLocation` 或 `useNavigate`。
- 不读取 `useConversations`，继续通过 props 接收数据和操作。
- 保留 `nav aria-label="会话列表"`、各按钮 accessible name 和删除确认文案。
- 使用 `ConversationList` 而非 `ThreadList`，与 `Conversation`、`useConversations` 和界面“会话”的领域语言保持一致。

### 6.4 `AppShell`

`AppShell` 继续从 `useConversations()` 获取：

- `conversations`
- `loadedThreadId`
- `pending`
- `create`
- `select`
- `rename`
- `remove`

在原有 `ThreadSidebar` 的位置改为：

```tsx
<AppSidebar
  primaryAction={<NewConversationButton pending={pending} onNew={create} />}
>
  <ConversationList
    conversations={conversations}
    selectedId={loadedThreadId}
    pending={pending}
    onSelect={select}
    onRename={rename}
    onDelete={remove}
  />
</AppSidebar>
```

`AppShell` 的以下逻辑保持不变：

- Panel 尺寸和折叠；
- `sidebarCollapsed` 状态；
- `WorkspaceLayoutProvider`；
- `Outlet`；
- 布局持久化及 resize callbacks。

不将 `useConversations` 下沉到 `ConversationList`，避免隐藏数据依赖并削弱组件的可测试性。

## 7. 文件变更范围

| 操作 | 文件 | 说明 |
|---|---|---|
| 新增 | `src/app/app-sidebar.tsx` | 全局侧栏框架及全局导航 |
| 新增 | `src/app/app-sidebar.test.tsx` | 全局侧栏单元测试 |
| 新增 | `src/features/chat/new-conversation-button.tsx` | 新建会话按钮 |
| 新增 | `src/features/chat/new-conversation-button.test.tsx` | 点击及禁用测试 |
| 新增 | `src/features/chat/conversation-list.tsx` | 会话列表及会话交互 |
| 新增 | `src/features/chat/conversation-list.test.tsx` | 会话列表单元测试 |
| 修改 | `src/app/app-shell.tsx` | 替换导入并组合三个组件 |
| 修改 | `docs/superpowers/specs/2026-12-11-tanstack-router-src-reorganization-design.md` | 更新当前组合图、目标目录及 import 特例说明 |
| 删除 | `src/features/chat/thread-sidebar.tsx` | 职责已迁移 |
| 删除 | `src/features/chat/thread-sidebar.test.tsx` | 用例按职责迁移 |

明确不修改：

- `src/features/chat/conversations-provider.tsx`
- `src/features/chat/api.ts`
- `src/features/chat/conversation-groups.ts`
- `src/routes/*`
- `src/components/workspace/*`
- `src/components/theme/*`

其他历史设计文档保留原文，不做批量替换。

## 8. 测试设计

### 8.1 `AppSidebar` 单元测试

使用 Router 测试工具，传入简单的 slot 占位内容，覆盖：

1. 渲染应用标题、知识库、主题切换和设置。
2. `primaryAction` 出现在上区，`children` 出现在中区。
3. 点击知识库后进入 `/knowledge`，并设置 `aria-current="page"`。
4. 点击设置后进入 `/settings`，并设置 `aria-current="page"`。
5. 三个全局区域仍然存在。

这些测试不再构造 `Conversation[]`，也不提供会话 callbacks，从测试层面验证全局侧栏已脱离 chat。

### 8.2 `NewConversationButton` 单元测试

覆盖：

1. 点击后调用一次 `onNew`。
2. `pending=true` 时按钮禁用。

### 8.3 `ConversationList` 单元测试

迁移现有会话相关用例：

1. 显示会话数量。
2. 按今天、昨天、更早分组，并隐藏空分组。
3. 操作按钮保持可访问，只让选中行的操作常显。
4. 选择会话时调用 `onSelect`。
5. 空标题不提交；有效标题调用 `onRename`；失败后保持编辑态。
6. 删除前要求确认，确认后调用 `onDelete`。
7. `pending=true` 时禁用会话选择和行操作。

拆分后该组件不再依赖 Router，测试改用普通 Testing Library `render`，不再渲染 `LocationProbe`。

### 8.4 `AppShell` 集成测试

保留现有集成测试，不用单元测试替代，继续验证：

- 新建会话按钮确实连接到 provider 的 `create`；
- 会话选择和运行中切换行为不变；
- 知识库、设置路由仍由持久侧栏进入；
- chat、知识库、设置页面共享侧栏；
- 侧栏折叠和布局持久化不变。

若组件接口和 DOM 保持不变，`app-shell.test.tsx` 原则上无需修改断言；只有确实受文件结构影响的导入或 mock 才允许调整。

## 9. 行为保持与风险控制

### 布局风险

中区涉及 `flex-1`、`min-h-0` 和滚动容器，抽取时必须保留原 class 及层级，避免列表无法滚动或侧栏被内容撑高。

### 交互风险

- 保留 `submitRename` 中空标题直接返回的行为。
- 保留 `onRename` 返回 `false` 时不退出编辑态的行为。
- 保留删除确认及 `pending` 禁用规则。
- 保留 `aria-current` 和按钮 accessible name。

### 组合风险

slots 只改变组件组合方式，不改变 React 树中各区域的相对顺序。`AppShell` 仍持有同一个 provider 数据快照，不引入额外状态副本。

### 回滚

本次没有数据迁移、API 变化或路由变化。若出现问题，可以按文件恢复 `ThreadSidebar` 和原 `AppShell` 组合，不需要回滚数据或存储。

## 10. 验收标准

1. 代码中不再存在 `ThreadSidebar` 或 `thread-sidebar` 引用。
2. `AppSidebar` 不 import 任何 `features/*`，且不包含会话业务文案或类型。
3. `ConversationList` 不依赖 Router、全局导航或 `useConversations`。
4. chat、知识库和设置页面仍显示同一全局侧栏。
5. 新建、选择、重命名、删除、主题切换和全局导航行为与重构前一致。
6. 侧栏滚动、折叠、宽度和布局持久化与重构前一致。
7. 以下命令全部通过：

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
```

8. 手动冒烟检查桌面端红绿灯占位，以及 chat → 知识库 → 设置之间切换时的侧栏选中态。

## 11. 实施边界

实施时按“先迁移测试，再抽组件，最后更新组合与文档”的顺序进行，每个步骤只移动既有逻辑，不顺带修复其他问题或调整视觉。该重构是一个小型、单一主题的结构调整，不需要拆成多个并行开发任务。
