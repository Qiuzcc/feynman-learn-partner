# 设置页会话路由与桌面左栏开关让位设计

- 日期：2026-12-12
- 状态：待评审
- 范围：`apps/web`
- 分支：`feat/theme-style-adjustment`

## 1. 背景与目标

设置页当前通过 URL 驱动二级标签，但 `/settings` 固定重定向到 `/settings/models`，导致从侧栏重新进入设置页时丢失上次选中的分类。

桌面端侧栏折叠后，内容区左栏开关会接近 macOS 红绿灯。现有让位逻辑只在对话、知识库和文档页生效，且没有区分全屏与半屏。

本次目标：

1. 在同一个浏览器 session 内记住最后访问的设置二级路由。
2. 保留直接深链接、浏览器前进/后退和刷新行为。
3. 仅在“桌面端 + 非全屏/半屏 + 侧栏折叠”时给页头增加红绿灯安全左间距。
4. 让设置页、对话页、知识库页和文档页使用同一判断。

## 2. 非目标

- 不把设置路由缓存到 `localStorage`，不跨 session 保留。
- 不改变设置页标签顺序、路由路径或键盘交互。
- 不在全屏桌面模式增加左间距。
- 不在侧栏展开时增加左间距。
- 不修改 Electron 主进程的红绿灯位置。

## 3. 设置路由会话缓存

新增 `apps/web/src/features/settings/settings-route-storage.ts`：

- 使用 `sessionStorage`，key 为 `mastra-demo.settings-route`。
- 只接受 `/settings/models`、`/settings/web-search`、`/settings/conversation`、`/settings/appearance`。
- 读取失败、非法值或空值返回 `null`。
- 写入失败静默忽略，不影响路由。

修改 `apps/web/src/routes/settings/index.tsx`：

- 访问 `/settings` 时优先重定向到 session 缓存。
- 没有合法缓存时重定向到 `/settings/models`。
- 使用 `replace: true`，不产生额外历史记录。

修改设置父路由或布局：

- 当前 pathname 是合法设置子路由时，写入 session 缓存。
- 直接访问子路由优先于缓存，并更新缓存。
- 标签选中态继续由 URL pathname 派生，不引入第二套选中状态。

## 4. 桌面红绿灯让位条件

新增共享 Hook `apps/web/src/components/workspace/use-desktop-traffic-light-inset.ts`：

```ts
useDesktopTrafficLightInset(sidebarCollapsed: boolean): boolean
```

返回条件固定为：

```text
IS_DESKTOP && sidebarCollapsed && window.innerWidth < window.screen.width
```

说明：

- `window.innerWidth < window.screen.width` 作为非全屏/半屏判定。
- 监听窗口 `resize`，状态变化时重新计算。
- 非桌面构建直接返回 `false`。
- 全屏或侧栏展开时返回 `false`。

修改以下页面，将现有 `IS_DESKTOP && sidebarCollapsed` 替换为该 Hook：

- `features/chat/chat-page.tsx`
- `features/knowledge-base/knowledge-page.tsx`
- `features/knowledge-base/document-page.tsx`
- `features/settings/settings-layout.tsx`

`PageHeader` 继续通过现有 `reserveTrafficLights` 属性应用 `pl-20`，不改变组件 API。

## 5. 测试策略

### 设置路由缓存

- `/settings` 无缓存时进入模型管理。
- `/settings` 有合法缓存时进入缓存页面。
- 非法缓存回退模型管理。
- 直接访问设置子路由时更新缓存。
- `sessionStorage` 不可用时仍能进入模型管理。
- 现有标签点击、键盘导航和直接路由测试继续通过。

### 红绿灯让位 Hook

覆盖以下真值表：

| 桌面端 | 非全屏 | 侧栏折叠 | 结果 |
| --- | --- | --- | --- |
| 否 | 任意 | 任意 | `false` |
| 是 | 否 | 任意 | `false` |
| 是 | 是 | 否 | `false` |
| 是 | 是 | 是 | `true` |

窗口尺寸变化后重新计算；不编写 className 或像素值断言，使用浏览器/桌面端视觉验收确认 `pl-20` 生效且无遮挡。

## 6. 验收标准

- 同一 session 内，从设置页离开后再次从侧栏进入，恢复最后选中的二级标签。
- 刷新 `/settings` 恢复缓存；直接访问 `/settings/web-search` 等深链接仍正确。
- 浏览器前进/后退行为不变。
- 新 session 不继承上次设置路由。
- 桌面半屏且侧栏折叠时，左栏开关不被红绿灯覆盖。
- 桌面全屏或侧栏展开时，不出现额外左间距。
- Web 测试、类型检查、lint、构建和 Prettier 通过。
