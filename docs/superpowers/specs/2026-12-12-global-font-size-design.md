# 全局字号管理与三档调整设计

- 日期：2026-12-12
- 状态：待评审
- 范围：`apps/web`
- 分支：`feat/theme-style-adjustment`

## 1. 背景与目标

当前 Web 端没有统一的全局字号管理：

- `apps/web/src/globals.css` 只定义了颜色、圆角和动画等 token，没有显式管理字号 token。
- `html` 没有设置 `font-size`，实际使用浏览器默认的 `16px` 作为根字号。
- 组件主要依赖 Tailwind 默认的 `text-xs`、`text-sm`、`text-base` 等 `rem` 刻度。
- 代码中仍有 22 处 `text-[10px]`、`text-[11px]`、`text-[13px]` 等任意值字号，绕过统一刻度。
- 消息正文和用户气泡没有显式字号类，依赖浏览器默认继承。
- 设置页只有模型管理、Web Search 和会话配置，没有外观设置。

本次目标：

1. 建立可见、可维护的全局字号 token 体系。
2. 提供“小 / 标准 / 大”三档固定字号调整。
3. 字号偏好即时生效并持久化，刷新页面不闪烁。
4. 收敛现有任意值字号，防止后续继续产生分散定义。
5. 保持现有视觉风格、字体族和明暗主题不变。

## 2. 非目标

- 不引入字体族切换、自定义字号滑块、行距调整或第四档字号。
- 不修改 Agent、数据库、HTTP 契约或桌面端原生窗口配置。
- 不将字号偏好同步到服务端；与主题一致，仅保存在当前浏览器。
- 不重画现有页面布局，不修改品牌配色和圆角体系。
- 第一阶段不主动让 Milkdown Crepe 编辑器跟随三档字号，编辑器保持独立。
- 不根据屏幕宽度自动切换字号档位。

## 3. 核心决策

- 使用根 `html { font-size }` 百分比缩放，而不是为每个字号 token 增加 `calc(var(--font-scale) * ...)`。
- 三档数值建议为：
  - 小：`90%`
  - 标准：`100%`，默认
  - 大：`110%`
- 存储 key 使用 `mastra-demo.font-size`，与现有 `mastra-demo.theme` 命名一致。
- 通过 `<html data-font-size="small | standard | large">` 表达档位，具体百分比由 CSS 集中映射。
- 用户在设置页选择后立即应用并自动保存，不增加额外“保存”按钮。
- 使用 warn 级 ESLint 规则限制新的 `text-[...]` 任意值字号，不引入 Tailwind lint 插件。

## 4. 方案比较

### 方案 A：根字号百分比缩放，本次采用

通过修改根元素 `font-size` 影响全站 `rem` 单位。

优点：

- 改动集中，一个状态即可影响全站。
- 文字、行高以及 `rem` 间距、圆角、容器尺寸同步缩放，减少只放大文字造成的挤压和裁切。
- Tailwind、assistant-ui、Streamdown 和 shadcn 内部使用的 `text-sm`、`text-xs` 等工具类都能自然生效。

代价：

- 效果接近整体轻微缩放，而不是只放大文字。
- 写死的 `px` 尺寸不会缩放，需要在大档下检查图标、面板和固定宽度容器。

### 方案 B：`--font-scale` 逐 token 计算

定义 `--font-scale`，再将每个字号 token 改为 `calc(var(--font-scale) * 原值)`。

优点：只影响文字，不影响布局尺寸。

缺点：

- 需要覆盖所有字号 token，第三方组件新增或内部硬编码的字号容易漏掉。
- 行高和容器尺寸不缩放时，大字号更容易出现裁切。
- 长期形成两套字号来源，不符合统一管理目标。

### 方案 C：仅调整内容容器字号

只在聊天或设置内容区设置 `font-size`。

优点：影响范围小。

缺点：侧栏、设置页、弹窗和知识库页面无法统一，不能称为全局字号管理。

## 5. 字号 token 设计

在 `apps/web/src/globals.css` 的 `@theme inline` 中显式声明项目使用的字号刻度，使默认刻度成为仓库内可审查的单一事实来源。

至少包含：

```css
@theme inline {
  --text-2xs: 0.625rem;
  --text-2xs--line-height: 1rem;
  --text-xs: 0.75rem;
  --text-xs--line-height: calc(1 / 0.75);
  --text-sm: 0.875rem;
  --text-sm--line-height: calc(1.25 / 0.875);
  --text-base: 1rem;
  --text-base--line-height: calc(1.5 / 1);
  --text-lg: 1.125rem;
  --text-lg--line-height: calc(1.75 / 1.125);
  --text-xl: 1.25rem;
  --text-xl--line-height: calc(1.75 / 1.25);
  --text-2xl: 1.5rem;
  --text-2xl--line-height: calc(2 / 1.5);
}
```

说明：

- `text-2xs` 用于承接现有 `10px` 小标签，避免全部放大到 `12px`。
- 不新增“标题 / 正文 / 辅助文字”等语义字号层，继续使用 Tailwind 尺寸刻度，避免与组件库内部类名形成两套体系。
- 字号值保持当前默认比例，仅增加显式声明和 `text-2xs`。

根字号映射：

```css
:root {
  font-size: 100%;
}

:root[data-font-size='small'] {
  font-size: 90%;
}

:root[data-font-size='standard'] {
  font-size: 100%;
}

:root[data-font-size='large'] {
  font-size: 110%;
}
```

## 6. 字号偏好运行时

新增 `apps/web/src/components/appearance/font-size-provider.tsx`。

职责：

- 定义 `FontSizePreference = 'small' | 'standard' | 'large'`。
- 导出 `FONT_SIZE_STORAGE_KEY = 'mastra-demo.font-size'`。
- 提供 `useFontSize()`，返回当前档位和设置方法。
- 读取 `localStorage` 时校验值，非法值或缺失值回退到 `standard`。
- 设置档位时同步更新 React 状态、`document.documentElement.dataset.fontSize` 和 `localStorage`。
- `localStorage` 不可用时静默回退到当前会话内状态，不阻断应用启动。

在 `apps/web/src/app/app.tsx` 中挂载：

```text
ThemeProvider
└── FontSizeProvider
    └── RouterProvider
```

不引入新的状态管理依赖。

## 7. 首帧初始化

在 `apps/web/index.html` 现有主题初始化脚本中追加字号初始化：

1. 读取 `mastra-demo.font-size`。
2. 仅接受 `small`、`standard`、`large`。
3. 在首帧前写入 `document.documentElement.dataset.fontSize`。
4. 缺失或非法值写入 `standard`。

约束：

- 存储 key 必须与 `FONT_SIZE_STORAGE_KEY` 一致。
- 首帧脚本不能依赖 React 或主 bundle。
- 初始化逻辑需要被测试覆盖，避免主题脚本重构时误删字号逻辑。

## 8. 设置页外观标签

### 8.1 路由

新增 `/settings/appearance`，默认 `/settings` 仍重定向到 `/settings/models`。

```text
/settings/models       → 模型管理
/settings/web-search   → Web Search
/settings/conversation → 会话配置
/settings/appearance   → 外观
```

新增：

- `apps/web/src/features/settings/appearance-settings.tsx`
- `apps/web/src/routes/settings/appearance.tsx`

更新：

- `settings-tabs.tsx` 的标签列表。
- `settings-layout.tsx` 的路由与 tab panel 索引。
- 设置路由和键盘导航测试。

### 8.2 页面结构

- 页面标题：`外观`。
- 说明文案：`调整整个应用的显示比例，设置会自动保存。`
- 一个简洁卡片，包含：
  - 标签：`字号`
  - 三档分段选择：`小`、`标准`、`大`
  - 当前档位说明或轻量自动保存反馈

不增加：

- 保存按钮。
- 实时像素数展示。
- 滑块、预览区或复杂主题卡片。
- 与字号无关的外观设置。

### 8.3 交互与可访问性

- 使用原生 `radio` 输入实现分段选择，保证键盘方向键和屏幕阅读器语义。
- 当前档位通过 `checked` 和视觉选中态表达。
- 点击后立即应用，不等待表单提交。
- 反馈使用 `aria-live="polite"`，文案简短，例如“已切换为大字号”。
- 焦点样式沿用现有 `focus-visible` 规范。
- 大档下设置页自身仍可完整阅读和操作。

## 9. 现有字号收敛

将现有 22 处 `text-[...]` 归并到 token：

| 当前写法 | 目标 |
| --- | --- |
| `text-[10px]` | `text-2xs` |
| `text-[11px]` | `text-xs` |
| `text-[13px]` | `text-sm` |
| `text-[13.5px]` | `text-sm` |
| `text-[0.8rem]` | `text-xs` |

消息区域显式化：

- `apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx` 中 assistant message content 增加 `text-base`。
- 同文件 user message content 增加 `text-base`。
- 保留现有 `leading-relaxed` 等行高行为。

完成后搜索确认 `apps/web/src` 中不再存在 `text-[...]` 字号类。确需保留的例外必须使用带原因说明的 `eslint-disable-next-line`，不静默绕过。

## 10. 防回潮 lint

在 `apps/web/eslint.config.mjs` 增加内置 `no-restricted-syntax` 规则，级别为 `warn`。

匹配目标：

- 字符串字面量中的 `text-[...]`。
- 模板字符串 raw 内容中的 `text-[...]`。

规则目的：

- 提示开发者优先使用 `text-2xs`、`text-xs`、`text-sm` 等 token。
- 不阻塞特殊场景，但要求例外有明确注释。
- 不引入额外 Tailwind ESLint 插件。

## 11. Milkdown 与固定像素约束

Milkdown Crepe 当前拥有独立样式体系，本阶段不新增“跟随全局字号”的产品能力。

实施时需检查：

- 如果 Crepe 样式使用 `px`，保持现状。
- 如果根字号缩放意外影响编辑区，增加局部固定字号隔离，确保三档切换不改变编辑器排版。
- 编辑器只读预览与编辑模式行为一致。

同时检查已知不随根字号缩放的 `px` 值：

- `size-[18px]`、`size-[22px]` 等图标容器。
- 内容区 `max-w-[880px]`。
- 设置页 `px-[42px]`。
- 可调整面板 `minSize={360}`。

这些值不强制改为 `rem`，但必须在大档下确认无遮挡、溢出或点击区域失真。

## 12. 文件边界

建议新增：

```text
apps/web/src/components/appearance/
└── font-size-provider.tsx

apps/web/src/features/settings/
└── appearance-settings.tsx

apps/web/src/routes/settings/
└── appearance.tsx
```

建议修改：

```text
apps/web/index.html
apps/web/src/app/app.tsx
apps/web/src/globals.css
apps/web/eslint.config.mjs
apps/web/src/features/settings/settings-tabs.tsx
apps/web/src/features/settings/settings-layout.tsx
apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx
```

依赖方向：

- `routes/settings/appearance.tsx` 只负责路由和组件组合。
- `appearance-settings.tsx` 负责外观设置 UI。
- `FontSizeProvider` 不依赖设置页或路由。
- `globals.css` 不依赖 React 状态，只消费 `data-font-size`。

## 13. 测试与验收

### 13.1 自动化测试

新增或更新：

- 字号 Provider：
  - 无存储值时默认 `standard`。
  - 合法存储值正确读取。
  - 非法值回退到 `standard`。
  - 切换后更新 `data-font-size` 和 `localStorage`。
- 首帧脚本：
  - 三档均在 React 挂载前写入正确的 `data-font-size`。
  - 缺失或非法值回退到 `standard`。
- 设置页：
  - `/settings/appearance` 可直接访问。
  - 外观标签选中态与路由一致。
  - 三档选项正确回显。
  - 点击选项即时更新 Provider 和存储。
  - 键盘导航覆盖新增标签。
- 现有聊天和设置测试无回归。

### 13.2 视觉验收

在以下场景分别检查小、标准、大三档：

- 会话列表与侧栏。
- 用户消息气泡和 assistant Markdown 正文。
- 代码块、表格、引用和列表。
- 设置页四个标签及表单内容。
- 知识库列表与知识文档编辑页。
- 弹窗、Tooltip、头像和文件附件。
- 窄屏布局。
- 明暗主题。
- 桌面壳内加载的 Web 内容。

重点确认：

- 大档无文字裁切、按钮文案溢出或面板遮挡。
- 小档仍保持可读性。
- 刷新、深链进入和路由切换时无字号闪烁。
- Milkdown 编辑器排版不随三档意外变化。

### 13.3 质量命令

- `pnpm --filter web test`
- `pnpm --filter web typecheck`
- `pnpm --filter web lint`
- `pnpm --filter web build`

## 14. 实施顺序

1. 显式字号 token 与根字号 CSS 映射。
2. 字号 Provider、应用挂载和首帧初始化。
3. 外观设置页与路由接入。
4. 收敛 22 处任意值字号，消息正文显式 `text-base`。
5. 增加 warn 级 lint、自动化测试和视觉验收。

每一步完成后保持 Web 应用可运行，并按项目约定单独提交。
