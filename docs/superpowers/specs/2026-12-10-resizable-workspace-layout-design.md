# 三栏布局改用 react-resizable-panels 设计

## 意图

对话工作区的三栏（会话列表 / 对话 / 知识文档）目前写死宽度：侧栏 `w-72`，文档面板 `w-[480px]`，中间自适应；桌面端还压着一条系统标题栏。结果是长文档或窄屏时用户无法调整、文档面板固定 480px 挤压对话区、窗口顶部多占一截高度。

目标：三栏可拖拽、可折叠、布局被记住；窗口顶部那一条改成应用自己的对话区列头（会话标题 + 免责小字），桌面端去掉系统标题栏，三栏直接顶到窗口边缘。

## 目标

- 三栏由 `react-resizable-panels` 的 `Group` / `Panel` / `Separator` 组成，可拖拽、可用方向键调整。
- 工作区没有全局顶栏；三栏各自 48px 列头、等高对齐、占满窗口高度。
- 对话区列头：左端开关（管会话栏）、居中「会话标题 + 内容由大模型生成，请注意甄别」、右端开关（管知识文档栏）。
- 左右两栏可折叠（`collapsedSize: 0`），折叠后由列头两端的同一个开关展开。
- 用户拖拽/折叠后的布局写入 `localStorage`，刷新后恢复。
- 桌面端去掉系统标题栏（macOS `hiddenInset`），红绿灯浮在侧栏列头左上角。
- 知识文档面板底部动作收窄为细底栏 + 右对齐小按钮。

## 非目标

- 不改知识文档的挂载语义：`knowledgeDocOpen` 仍由斜杠命令控制，"关闭"仍是卸载面板。
- 不改侧栏 `New conversation` 的尺寸与样式。
- 不做移动端抽屉式布局，不做布局预设。
- 不改对话区内部的虚拟列表与分页。

## 现状

- 布局容器在 `conversation-workspace.tsx`：`div.flex.h-dvh` 里并排 `ThreadSidebar`、`main`、条件渲染的 `KnowledgeDocPanel`。
- 宽度写死在子组件：`thread-sidebar.tsx` 的 `w-72 shrink-0`、`knowledge-doc-panel.tsx` 的 `w-[480px] shrink-0`；高度写死 `h-dvh`（还有 `app/assistant.tsx`）。
- 对话区没有自己的列头，`Thread` 直接顶满；桌面端只有系统标题栏。
- 库版本 `react-resizable-panels@4.27.2`：`Group` / `Panel` / `Separator`，附带 `useDefaultLayout` 持久化 hook 与 `usePanelRef` 命令式 API（`collapse()` / `expand()` / `isCollapsed()`）。

## 方案

1. **在 `ConversationWorkspace` 内直接包 `Group`**（选中）：只改布局容器、两处子组件的宽度类名，再补一个列头组件。改动面小、回归风险低。
2. **抽出独立的 `WorkspaceLayout` 组件**：结构更内聚，但当前只有一个使用方，多一层 props 没有收益，不采用。

## 设计细节

### 结构

```
<div className="relative h-dvh min-w-0">
  <Group orientation="horizontal" defaultLayout onLayoutChanged>
    <Panel id="sidebar" …>          <ThreadSidebar />          </Panel>
    <WorkspaceSeparator />
    <Panel id="chat" …>
      <div className="flex h-full min-w-0 flex-col">
        <ChatHeader
          title={选中会话标题}
          leading={<PanelToggle side="left" … />}
          trailing={<PanelToggle side="right" … />}
        />
        <main className="relative flex min-h-0 min-w-0 flex-1">…Assistant…</main>
      </div>
    </Panel>
    {知识文档已打开 && (
      <>
        <WorkspaceSeparator />
        <Panel id="knowledge-doc" …> <KnowledgeDocPanel /> </Panel>
      </>
    )}
  </Group>
</div>
```

### 尺寸约束

| Panel | defaultSize | minSize | maxSize | 其他 |
|---|---|---|---|---|
| `sidebar` | `272`（px） | `200` | `480` | `collapsible`、`collapsedSize={0}`、`groupResizeBehavior="preserve-pixel-size"` |
| `chat` | 自动 | `360` | — | 默认 `preserve-relative-size`，窗口变化由它吸收 |
| `knowledge-doc` | `480`（px） | `320` | `"60%"` | 同上可折叠、`preserve-pixel-size` |

数字是像素、字符串是百分比（v4 取值规则），默认用像素避免 SSR 抖动。

### 列头

- 三栏列头统一 `h-12`（48px），底部 `border-b`，保证三栏顶部对齐。
- `ThreadSidebar` 新增列头：左侧「会话」标签；桌面构建下额外 `pl-20`，给红绿灯让位。
- `ChatHeader`：`leading` 开关、`min-w-0 flex-1` 的居中标题块、`trailing` 开关。标题 `text-sm font-medium`、副标题 `text-[11px] text-muted-foreground`，两者都 `truncate`。
- 会话栏折叠时，对话区列头左侧改 `pl-20`（`IS_DESKTOP` 且 `sidebarCollapsed`），避免红绿灯压住开关。
- `KnowledgeDocPanel` 列头由 `px-4 py-3` 改为 `h-12 px-4`，与其余两栏等高。

### 折叠与开关

- `PanelToggle`：两侧共用。左栏展开态 `ChevronsLeft`、折叠态 `ChevronsRight`；右栏镜像。`aria-label` 随状态在「收起/展开会话栏」「收起/展开知识文档面板」之间切换。
- `usePanelRef()` 拿到两侧 Panel 引用；`onResize` 里按 `panelSize.asPercentage <= 0` 设置折叠状态（React 对同值 setState 会 bail out，不会在拖拽中反复重渲染）。
- 点击开关：已折叠调 `expand()`，否则 `collapse()`。
- 收到知识文档命令打开面板时额外调 `docPanelRef.current?.expand()`，面板已经挂载但处于折叠态时能重新展开。
- 右端开关只在知识文档面板挂载期间渲染。

### 持久化

- `useDefaultLayout({ id: 'conversation-workspace', panelIds, onlySaveAfterUserInteractions: true, storage: workspaceLayoutStorage })`。
- `storage` 必须是带 SSR 守卫的适配器：hook 在渲染期就访问 `window.localStorage`，直接传 `window.localStorage` 会在服务端渲染抛 `ReferenceError: localStorage is not defined`（原型已验证）。
- `panelIds` 按当前实际挂载的栏计算：`['sidebar', 'chat']` 或 `['sidebar', 'chat', 'knowledge-doc']`，库按栏数分组存取。
- `onlySaveAfterUserInteractions: true`：只有用户拖拽/键盘调整落盘，初始挂载与窗口缩放不覆盖已有布局，工作区测试里"localStorage 只有两个 key"的断言不受影响。
- 只存宽度百分比，不存 `knowledgeDocOpen`。

### 桌面端去掉系统标题栏

- `apps/desktop/electron/main.ts` 的 `BrowserWindow` 加 `titleBarStyle: 'hiddenInset'` 与 `trafficLightPosition: { x: 16, y: 17 }`（macOS 生效，其他平台忽略）。
- 列头设 `[-webkit-app-region:drag]` 让窗口可拖动，开关按钮设 `[-webkit-app-region:no-drag]` 保证可点。
- `next.config.ts` 把构建期的 `DESKTOP_BUILD` 映射成 `NEXT_PUBLIC_DESKTOP_BUILD`，`lib/config.ts` 导出 `IS_DESKTOP`，网页版因此不留 80px 空档。

### 知识文档底部

底部从「`border-t p-4` + 全宽主色按钮」改为「`flex items-center justify-end border-t px-4 py-2` + `Button size="sm"`」，与列头 `ghost sm` 的"关闭"同层级；侧栏 `New conversation` 保持全宽不变。

### 测试

- 单元：`IS_DESKTOP` 构建期取值、`workspaceLayoutStorage` 的读写、`PanelToggle` 的标签切换、`ChatHeader` 的标题/副标题/插槽。
- 工作区：原有 15 个用例全部保持通过（含 localStorage 只有两个 key 的断言）；新增列头文案断言、分隔条数量断言、知识文档面板挂载/卸载断言。
- jsdom 没有真实布局、`ResizeObserver` 是空实现，所以像素与拖拽行为不在单测覆盖，靠浏览器验证。

## 风险

- **开关位置会移动**：开关长在对话区列头两端，会话栏折叠时左开关跟着对话区左边界左移约 190px。这是"开关放对话区列头两端"的必然结果，已与用户确认接受。
- 三栏同时存在且窗口 < 880px 时会被约束裁剪，属可接受。
- jsdom 下所有尺寸可能算成 0，折叠状态初始即为 true；断言不能依赖初始折叠状态。
- `hiddenInset` 只影响 macOS；Windows/Linux 仍带系统标题栏，列头的 `drag` 区域在无边框环境下才真正生效。

## 验收

- `pnpm --filter web test`、`pnpm --filter web typecheck`、`pnpm --filter web build` 通过。
- 浏览器：三栏可拖拽、键盘可调、两侧可折叠、刷新后宽度与折叠状态保持。
- 桌面（macOS）：无系统标题栏，红绿灯浮在侧栏列头，列头可拖动窗口，开关可点击。
