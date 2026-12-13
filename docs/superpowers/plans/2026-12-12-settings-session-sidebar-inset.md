# 设置页会话路由与桌面左栏开关让位实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 在同一 session 内记住设置页最后访问的二级路由，并修复桌面半屏且侧栏折叠时左栏开关被 macOS 红绿灯覆盖的问题。

**架构：** 设置路由通过 `sessionStorage` 缓存合法 pathname，`/settings` 重定向时优先恢复缓存；红绿灯让位通过共享 Hook 统一计算 `IS_DESKTOP && sidebarCollapsed && window.innerWidth < window.screen.width`，现有 `PageHeader` API 不变。

**技术栈：** React 19、TypeScript、TanStack Router、Vitest、Testing Library、Tailwind CSS 4、pnpm workspace。

**规格：** `docs/superpowers/specs/2026-12-12-settings-session-sidebar-inset-design.md`

## 全局约束

- 在当前工作区 inline 执行；不使用 worktree，不使用 subagent-driven-development。
- 设置路由缓存只使用 `sessionStorage`，key 固定为 `mastra-demo.settings-route`。
- 合法缓存路径固定为 `/settings/models`、`/settings/web-search`、`/settings/conversation`、`/settings/appearance`。
- `/settings` 无缓存或缓存非法时重定向到 `/settings/models`，使用 `replace: true`。
- 直接访问设置子路由优先于缓存，并更新缓存。
- 红绿灯让位条件固定为：`IS_DESKTOP && sidebarCollapsed && window.innerWidth < window.screen.width`。
- 全屏或侧栏展开时不增加左间距。
- 不编写 className、像素值或精确文案断言；使用行为测试和浏览器视觉验收。
- 每个任务单独提交，提交信息使用 Conventional Commits 中文格式。

## 审查重点

- session 中存在非法或过期设置路径：应安全回退模型管理，不能白屏或死循环。Task 1 覆盖非法缓存与存储异常。
- 直接访问设置深链接：深链接必须优先于旧缓存，并覆盖缓存。Task 1 覆盖直接路由更新缓存。
- 刷新 `/settings`：应恢复当前 session 最后访问的设置页。Task 1 覆盖无缓存与有缓存重定向。
- 桌面全屏且侧栏折叠：不应出现额外左间距。Task 2 真值表覆盖。
- 桌面半屏但侧栏展开：不应出现额外左间距；窗口尺寸变化后条件应实时更新。Task 2 覆盖真值表与 resize。

## 文件结构

- `apps/web/src/features/settings/settings-route-storage.ts`：合法设置路由的 sessionStorage 读写。
- `apps/web/src/features/settings/settings-route-storage.test.ts`：缓存校验、读写失败测试。
- `apps/web/src/routes/settings/route.tsx`：父路由记录当前合法设置 pathname。
- `apps/web/src/routes/settings/index.tsx`：`/settings` 优先恢复缓存。
- `apps/web/src/features/settings/settings-layout.test.tsx`：路由缓存集成测试。
- `apps/web/src/components/workspace/use-desktop-traffic-light-inset.ts`：桌面半屏侧栏折叠让位判断。
- `apps/web/src/components/workspace/use-desktop-traffic-light-inset.test.tsx`：真值表与 resize 测试。
- `apps/web/src/features/chat/chat-page.tsx`：复用共享让位判断。
- `apps/web/src/features/knowledge-base/knowledge-page.tsx`：复用共享让位判断。
- `apps/web/src/features/knowledge-base/document-page.tsx`：复用共享让位判断。
- `apps/web/src/features/settings/settings-layout.tsx`：设置页接入共享让位判断。

---

### Task 1: 设置页二级路由会话缓存

**文件：**
- 创建：`apps/web/src/features/settings/settings-route-storage.ts`
- 创建：`apps/web/src/features/settings/settings-route-storage.test.ts`
- 修改：`apps/web/src/routes/settings/route.tsx`
- 修改：`apps/web/src/routes/settings/index.tsx`
- 修改：`apps/web/src/features/settings/settings-layout.test.tsx`

**接口：**
- 使用：无。
- 产出：
  - `SETTINGS_ROUTE_STORAGE_KEY: string`，值为 `'mastra-demo.settings-route'`。
  - `getCachedSettingsRoute(): string | null`。
  - `rememberSettingsRoute(pathname: string): void`。

- [ ] **步骤 1：编写失败的缓存工具测试**

创建 `settings-route-storage.test.ts`，覆盖：

- 无缓存返回 `null`。
- 四个合法路径原样返回。
- 非法路径返回 `null`。
- `rememberSettingsRoute` 只写入合法路径。
- `sessionStorage.getItem` 抛错时返回 `null`。
- `sessionStorage.setItem` 抛错时不向上抛出。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test settings-route-storage.test.ts`

预期：失败，模块不存在。

- [ ] **步骤 3：实现 sessionStorage 工具**

创建 `settings-route-storage.ts`：

- 定义合法路径集合和存储 key。
- 读取时校验路径，异常回退 `null`。
- 写入时校验路径，异常静默忽略。
- 不修改 `localStorage`。

- [ ] **步骤 4：运行工具测试确认通过**

运行：`pnpm --filter web test settings-route-storage.test.ts`

预期：通过。

- [ ] **步骤 5：编写失败的路由集成测试**

更新 `settings-layout.test.tsx`：

- 无缓存访问 `/settings` 进入 `/settings/models`。
- 缓存 `/settings/appearance` 后访问 `/settings` 进入 `/settings/appearance`。
- 非法缓存访问 `/settings` 进入 `/settings/models`。
- 直接访问 `/settings/web-search` 后，缓存更新为 `/settings/web-search`。
- `sessionStorage` 不可用时仍进入 `/settings/models`。

- [ ] **步骤 6：运行路由测试确认失败**

运行：`pnpm --filter web test settings-layout.test.tsx`

预期：新增缓存用例失败。

- [ ] **步骤 7：接入路由缓存**

修改 `routes/settings/route.tsx`：

- 在父路由 `beforeLoad` 中调用 `rememberSettingsRoute(location.pathname)`。
- `/settings` 本身不是合法缓存路径，工具会忽略。

修改 `routes/settings/index.tsx`：

- 读取 `getCachedSettingsRoute()`。
- 有缓存时 `redirect({ to: cached, replace: true })`。
- 无缓存时保持跳转 `/settings/models`。

- [ ] **步骤 8：运行测试与类型检查**

```bash
pnpm --filter web test settings-route-storage.test.ts settings-layout.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 9：提交**

```bash
git add apps/web/src/features/settings/settings-route-storage.ts apps/web/src/features/settings/settings-route-storage.test.ts apps/web/src/routes/settings/route.tsx apps/web/src/routes/settings/index.tsx apps/web/src/features/settings/settings-layout.test.tsx
git commit -m "feat(web): 缓存设置页二级路由"
```

---

### Task 2: 桌面半屏侧栏折叠让位

**文件：**
- 创建：`apps/web/src/components/workspace/use-desktop-traffic-light-inset.ts`
- 创建：`apps/web/src/components/workspace/use-desktop-traffic-light-inset.test.tsx`
- 修改：`apps/web/src/features/chat/chat-page.tsx`
- 修改：`apps/web/src/features/knowledge-base/knowledge-page.tsx`
- 修改：`apps/web/src/features/knowledge-base/document-page.tsx`
- 修改：`apps/web/src/features/settings/settings-layout.tsx`

**接口：**
- 使用：Task 1 不涉及本任务接口。
- 产出：`useDesktopTrafficLightInset(sidebarCollapsed: boolean): boolean`。

- [ ] **步骤 1：编写失败的 Hook 测试**

创建 `use-desktop-traffic-light-inset.test.tsx`，覆盖：

- 非桌面构建返回 `false`。
- 桌面全屏返回 `false`。
- 桌面半屏但侧栏展开返回 `false`。
- 桌面半屏且侧栏折叠返回 `true`。
- 窗口从半屏变为全屏、从全屏变为半屏时，Hook 随 resize 更新。

测试通过 mock `@/lib/config` 的 `IS_DESKTOP` 和 `window.innerWidth`、`window.screen.width` 控制条件，不断言 className 或像素值。

- [ ] **步骤 2：运行测试确认失败**

运行：`pnpm --filter web test use-desktop-traffic-light-inset.test.tsx`

预期：失败，Hook 不存在。

- [ ] **步骤 3：实现共享 Hook**

创建 `use-desktop-traffic-light-inset.ts`：

- 使用 `useSyncExternalStore` 订阅 `resize`。
- 快照函数返回 `window.innerWidth < window.screen.width`。
- 非桌面构建直接返回 `false`。
- 最终返回 `IS_DESKTOP && sidebarCollapsed && isWindowed`。

- [ ] **步骤 4：运行 Hook 测试确认通过**

运行：`pnpm --filter web test use-desktop-traffic-light-inset.test.tsx`

预期：通过。

- [ ] **步骤 5：接入四个页面**

修改以下文件，移除直接导入 `IS_DESKTOP`，改用 `useDesktopTrafficLightInset(sidebarCollapsed)`：

- `chat-page.tsx`
- `knowledge-page.tsx`
- `document-page.tsx`
- `settings-layout.tsx`

将 `PageHeader` 的 `reserveTrafficLights` 设置为 Hook 返回值。`settings-layout.tsx` 原本缺失该属性，本任务补齐。

- [ ] **步骤 6：运行相关测试与类型检查**

```bash
pnpm --filter web test use-desktop-traffic-light-inset.test.tsx chat-page.test.tsx knowledge-page.test.tsx document-page.test.tsx settings-layout.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 7：浏览器与桌面视觉验收**

- Web 标准视口下页面无异常。
- 桌面半屏且侧栏折叠时，左栏开关与红绿灯之间保留安全间距。
- 桌面全屏且侧栏折叠时，不出现额外左间距。
- 侧栏展开时，不出现额外左间距。
- 设置页、对话页、知识库页、文档页行为一致。

- [ ] **步骤 8：提交**

```bash
git add apps/web/src/components/workspace/use-desktop-traffic-light-inset.ts apps/web/src/components/workspace/use-desktop-traffic-light-inset.test.tsx apps/web/src/features/chat/chat-page.tsx apps/web/src/features/knowledge-base/knowledge-page.tsx apps/web/src/features/knowledge-base/document-page.tsx apps/web/src/features/settings/settings-layout.tsx
git commit -m "fix(web): 修正桌面半屏左栏开关让位"
```
