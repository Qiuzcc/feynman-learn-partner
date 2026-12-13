# 侧栏宽度记忆改为会话级存储 设计

## 意图

左右两侧栏（会话栏 / 知识文档面板）的宽度由 `useDefaultLayout` 持久化到 `localStorage`，跨应用重启保留。用户希望宽度记忆只在本次应用运行期间有效，关闭应用后重置，下次启动回到默认布局。

## 目标

- 拖拽后的宽度在本次运行期间保留：窗口内路由切换、页面刷新仍然生效。
- Electron 窗口销毁或应用退出后，宽度记忆自动清空，下次启动回到 `defaultSize`。
- 左右两侧栏行为一致，不改变现有尺寸约束（`sidebar` 272/200/480、`knowledge-doc` 480/320/60%）与折叠逻辑。
- `onlySaveAfterUserInteractions: true` 的语义保持不变：只有用户拖拽/点击折叠才写入。

## 非目标

- 不迁移或清理 `localStorage` 中已存在的 `react-resizable-panels:*` 旧数据（读不到即失效，残留无害）。
- 不持久化面板开合状态（`sidebarCollapsed` / `knowledgeDocOpen` 原本就是组件内 state）。
- 不改变布局组件结构，也不引入新的状态管理。

## 方案

1. **适配器底层换成 `sessionStorage`**（选中）：只改 `workspaceLayoutStorage` 一处，`app-shell.tsx` 与 `chat-page.tsx` 注入同一个实例，两栏同时生效。`sessionStorage` 按窗口会话隔离、Chromium 不落盘，刷新保留、窗口关闭/应用退出清空，正好对应"本次开启应用期间生效"。
2. **模块级内存 Map 保存布局**：刷新页面也会重置，比用户要求的"关闭后重置"更严格，且多窗口无法隔离，不采用。
3. **保留 `localStorage`，启动时显式清空布局 key**：需要额外枚举 key 且要可靠判定"应用冷启动"，复杂且易漏，不采用。

## 设计细节

- `apps/web/src/components/workspace/workspace-layout-storage.ts`：`LayoutStorage` 接口不变，读写目标由 `window.localStorage` 改为 `window.sessionStorage`，SSR 守卫（`typeof window === 'undefined'`）保留。
- 调用方零改动：`useDefaultLayout({ storage: workspaceLayoutStorage })` 两处继续复用。
- 语义边界：
  - 刷新 / Vite HMR 后的整页重载：保留（sessionStorage 属于同一 tab 会话）。
  - Electron 关闭窗口后重新打开、或退出应用再启动：清空。
  - 网页版同一浏览器新开标签页：新会话，互不影响。
- 存储内容不变：`react-resizable-panels:<id>:<panelIds>` 下存百分比布局对象。

## 测试

- `workspace-layout-storage.test.ts`：
  - 写入后能从 `sessionStorage` 读回；
  - 写入不会落到 `localStorage`；
  - 缺失 key 返回 `null`；
  - `window` 不存在时不抛错且返回 `null`；
  - `afterEach` 同时清理 `sessionStorage`。

## 风险

- 用户若期望"刷新也重置"，`sessionStorage` 不满足；已确认刷新需保留。
- 旧 `localStorage` 布局数据残留，不影响行为。
- 桌面端判断依赖 Chromium sessionStorage 不持久化的特性，Electron 升级不会改变该语义。
