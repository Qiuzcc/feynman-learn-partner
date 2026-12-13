# 语义字号系统实现计划

> **面向代理式工作者：** 必需子技能：使用 superpowers:executing-plans，逐任务实现此计划。步骤使用复选框（`- [ ]`）语法进行跟踪。

**目标：** 建立 `text-title / text-body / text-meta / text-caption` 语义字号，迁移主界面典型元素，并用 warn 级 lint 防止原始尺寸类回潮。

**架构：** 语义 token 在 `globals.css` 中引用现有尺寸 token，保留单一数值来源；应用外壳、聊天、知识库、知识文档和设置页按语义迁移；assistant-ui 复杂工具组件通过 ESLint flat config 局部 override 保留尺寸刻度。

**技术栈：** React 19、TypeScript、Tailwind CSS 4、Vite、Vitest、Testing Library、ESLint 9、pnpm workspace。

**规格：** `docs/superpowers/specs/2026-12-12-semantic-typography-design.md`

## 全局约束

- 在当前工作区 inline 执行；不使用 worktree，不使用 subagent-driven-development。
- 语义刻度固定为：`text-title` 18px/28px、`text-body` 16px/24px、`text-meta` 14px/20px、`text-caption` 12px/16px。
- 语义 token 必须引用现有 `--text-lg / --text-base / --text-sm / --text-xs`，不复制数值。
- 保持 90% / 100% / 110% 三档全局字号不变。
- 不修改字体族、颜色、字重规则或间距系统。
- 不迁移 assistant-ui 复杂工具组件和 Markdown 标题层级，使用 lint 例外隔离。
- 每个产生代码改动的任务单独提交，提交信息使用 Conventional Commits 中文格式。

## 审查重点

- 侧栏入口与会话标题必须与消息正文同为 16px，不能继续停留在 14px。Task 1 用浏览器计算样式验证。
- 页面标题必须明显大于正文，统一为 18px。Task 1 验证会话页头与知识库页头。
- 共享 Button、Textarea 不能保留响应式字号突变。Task 1 验证默认按钮 16px、Textarea 各视口 16px。
- 主业务代码新增原始 `text-sm / text-base` 必须触发 warn，复杂工具组件例外不能产生误报。Task 6 用 ESLint stdin 探针验证。
- 标题和侧栏放大后，小档与大档都不能出现裁切或横向溢出。Task 6 做三档视觉验收。

## 文件结构

- `apps/web/src/globals.css`：语义字号 token。
- `apps/web/src/components/ui/button.tsx`：共享按钮语义字号。
- `apps/web/src/components/ui/textarea.tsx`：移除响应式字号突变。
- `apps/web/src/components/ui/dialog.tsx`：对话框标题与说明语义字号。
- `apps/web/src/components/ui/avatar.tsx`：头像主次文字语义字号。
- `apps/web/src/components/theme/theme-switch.tsx`：主题切换弱提示字号。
- `apps/web/src/app/app-sidebar.tsx`：应用标题与侧栏入口。
- `apps/web/src/features/chat/conversation-list.tsx`：会话分组与标题。
- `apps/web/src/components/workspace/page-header.tsx`：页面标题与副标题。
- `apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`：聊天主界面字号。
- `apps/web/src/features/chat/landing-page.tsx`：聊天加载错误提示。
- `apps/web/src/features/knowledge-base/document-list.tsx`：知识库列表与控件。
- `apps/web/src/features/knowledge-base/document-editor.tsx`：知识文档编辑控件。
- `apps/web/src/features/knowledge-base/document-page.tsx`：知识文档状态与错误。
- `apps/web/src/features/knowledge-base/confirm-dialog.tsx`：确认对话框。
- `apps/web/src/features/knowledge-doc/knowledge-doc-panel.tsx`：知识文档面板。
- `apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx`：知识文档交换区。
- `apps/web/src/features/settings/settings-tabs.tsx`：设置标签。
- `apps/web/src/features/settings/appearance-settings.tsx`：外观设置。
- `apps/web/src/features/settings/conversation-settings.tsx`：会话设置。
- `apps/web/src/features/settings/model-settings.tsx`：模型设置。
- `apps/web/src/features/settings/web-search-settings.tsx`：Web Search 设置。
- `apps/web/src/features/settings/add-model-dialog.tsx`：添加模型对话框。
- `apps/web/eslint.config.mjs`：语义字号 lint 与 assistant-ui 例外。

---

### Task 1: 建立语义 token 并迁移应用外壳与共享控件

**文件：**
- 修改：`apps/web/src/globals.css`
- 修改：`apps/web/src/components/ui/button.tsx`
- 修改：`apps/web/src/components/ui/textarea.tsx`
- 修改：`apps/web/src/components/ui/dialog.tsx`
- 修改：`apps/web/src/components/ui/avatar.tsx`
- 修改：`apps/web/src/components/theme/theme-switch.tsx`
- 修改：`apps/web/src/app/app-sidebar.tsx`
- 修改：`apps/web/src/features/chat/conversation-list.tsx`
- 修改：`apps/web/src/components/workspace/page-header.tsx`

**接口：**
- 使用：无。
- 产出：Tailwind 语义类 `text-title`、`text-body`、`text-meta`、`text-caption`，供后续任务使用。

- [ ] **步骤 1：在 `globals.css` 增加语义 token**

在现有字号 token 后增加：

```css
--text-title: var(--text-lg);
--text-title--line-height: var(--text-lg--line-height);
--text-body: var(--text-base);
--text-body--line-height: var(--text-base--line-height);
--text-meta: var(--text-sm);
--text-meta--line-height: var(--text-sm--line-height);
--text-caption: var(--text-xs);
--text-caption--line-height: var(--text-xs--line-height);
```

- [ ] **步骤 2：迁移共享 UI**

- `Button` 基础类：`text-sm` → `text-body`。
- `Button` 的 `xs` / `sm`：`text-xs` → `text-meta`。
- `Textarea`：`text-base md:text-sm` → `text-body`。
- `DialogContent`：`text-sm` → `text-meta`。
- `DialogTitle`：`text-base` → `text-title`。
- `DialogDescription`：`text-sm` → `text-meta`。
- `AvatarFallback` / `AvatarGroupCount`：`text-sm` → `text-meta`，小头像 `text-xs` → `text-caption`。
- `ThemeSwitch` 增加 `text-caption`，覆盖共享按钮的 `text-meta`。

- [ ] **步骤 3：迁移应用外壳**

- `AppSidebar` 应用标题：`text-sm` → `text-title`。
- 知识库入口：`text-sm` → `text-body`。
- `ConversationList` 的「会话」标签、数量、时间分组：`text-xs` → `text-caption`。
- 会话重命名输入框：`text-sm` → `text-body`。
- 保存/取消改名按钮：`text-xs` → `text-meta`。
- 会话标题：`text-sm` → `text-body`。
- `PageHeader` 标题：`text-sm` → `text-title`。
- `PageHeader` 副标题：`text-xs` → `text-caption`。

- [ ] **步骤 4：运行现有测试与类型检查**

```bash
pnpm --filter web test app-sidebar.test.tsx conversation-list.test.tsx page-header.test.tsx theme-switch.test.tsx
pnpm --filter web typecheck
```

预期：测试与类型检查通过。

- [ ] **步骤 5：浏览器验证语义字号**

启动开发服务器，在标准档检查：

- 应用标题「费曼学习搭档」为 18px。
- 侧栏知识库入口、会话标题、新建会话按钮为 16px。
- 「会话」标签、时间分组、主题切换为 12px。
- 设置页页头标题为 18px。
- 默认 Button 为 16px，Textarea 为 16px。

- [ ] **步骤 6：提交**

```bash
git add apps/web/src/globals.css apps/web/src/components/ui/button.tsx apps/web/src/components/ui/textarea.tsx apps/web/src/components/ui/dialog.tsx apps/web/src/components/ui/avatar.tsx apps/web/src/components/theme/theme-switch.tsx apps/web/src/app/app-sidebar.tsx apps/web/src/features/chat/conversation-list.tsx apps/web/src/components/workspace/page-header.tsx
git commit -m "feat(web): 建立语义字号并统一应用外壳"
```

---

### Task 2: 迁移聊天主界面字号

**文件：**
- 修改：`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`
- 修改：`apps/web/src/features/chat/landing-page.tsx`

**接口：**
- 使用：Task 1 的语义字号类。
- 产出：聊天主界面使用语义字号，复杂工具组件不在本任务修改。

- [ ] **步骤 1：迁移消息与输入区域**

在 `thread.aui.tsx` 中：

- 用户消息气泡、Assistant Markdown 容器、 composer 输入框、消息编辑框：`text-base` → `text-body`。
- 欢迎建议、主要消息操作：`text-sm` → `text-body` 或 `text-meta`，主要操作使用 `text-body`，次要操作使用 `text-meta`。
- 消息元信息、分支选择、操作栏弱提示：`text-xs` → `text-caption`。
- 保留 `leading-relaxed`、`leading-6` 等现有行高覆盖。

- [ ] **步骤 2：迁移聊天加载错误**

`landing-page.tsx` 的错误提示：`text-sm` → `text-meta`。

- [ ] **步骤 3：运行聊天测试与类型检查**

```bash
pnpm --filter web test chat-page.test.tsx app-shell.test.tsx conversation-list.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 4：浏览器验证**

在标准档打开现有会话：

- 用户消息、Assistant 正文、输入框均为 16px。
- 消息操作项为 14px，弱提示为 12px。
- Markdown 标题层级保持原样。
- 大档下输入框和消息气泡无裁切。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx apps/web/src/features/chat/landing-page.tsx
git commit -m "refactor(web): 统一聊天主界面语义字号"
```

---

### Task 3: 迁移知识库页面

**文件：**
- 修改：`apps/web/src/features/knowledge-base/document-list.tsx`
- 修改：`apps/web/src/features/knowledge-base/document-editor.tsx`
- 修改：`apps/web/src/features/knowledge-base/document-page.tsx`
- 修改：`apps/web/src/features/knowledge-base/confirm-dialog.tsx`

**接口：**
- 使用：Task 1 的语义字号类。
- 产出：知识库列表、文档编辑和确认对话框使用语义字号。

- [ ] **步骤 1：迁移文档列表**

`document-list.tsx`：

- 分类标签、搜索框、排序、文档表格、空状态：`text-sm` → `text-body`。
- 文档数量：`text-sm` → `text-meta`。
- 加载、错误、空状态辅助文字：`text-sm` → `text-meta`。

- [ ] **步骤 2：迁移文档编辑与状态**

- `document-editor.tsx` 主按钮：`text-sm` → `text-body`。
- 次按钮、错误提示：`text-sm` → `text-meta`。
- `document-page.tsx` 加载、错误、返回按钮：`text-sm` → `text-meta` 或 `text-body`，返回主按钮使用 `text-body`。

- [ ] **步骤 3：迁移确认对话框**

`confirm-dialog.tsx`：

- 标题：`text-base` → `text-title`。
- 描述：`text-sm` → `text-meta`。
- 主按钮：`text-body`；取消按钮：`text-meta`。

- [ ] **步骤 4：运行知识库测试与类型检查**

```bash
pnpm --filter web test knowledge-page.test.tsx document-list.test.tsx document-page.test.tsx document-editor.test.tsx confirm-dialog.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 5：浏览器验证**

- 知识库页头标题为 18px。
- 搜索、排序、分类、表格和空状态为 16px。
- 文档数量为 14px。
- 确认对话框标题为 18px，说明为 14px。

- [ ] **步骤 6：提交**

```bash
git add apps/web/src/features/knowledge-base/document-list.tsx apps/web/src/features/knowledge-base/document-editor.tsx apps/web/src/features/knowledge-base/document-page.tsx apps/web/src/features/knowledge-base/confirm-dialog.tsx
git commit -m "refactor(web): 统一知识库语义字号"
```

---

### Task 4: 迁移知识文档面板

**文件：**
- 修改：`apps/web/src/features/knowledge-doc/knowledge-doc-panel.tsx`
- 修改：`apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx`

**接口：**
- 使用：Task 1 的语义字号类。
- 产出：知识文档面板标题、正文、步骤和状态使用语义字号。

- [ ] **步骤 1：迁移面板标题与主操作**

`knowledge-doc-panel.tsx`：

- 面板标题：改为 `text-title`。
- 主要操作按钮：改为 `text-body`。
- 步骤说明、状态摘要：改为 `text-meta`。
- 时间、序号、弱提示：改为 `text-caption`。
- 高密度数字徽标保留 `text-2xs`。

- [ ] **步骤 2：迁移交换区**

`knowledge-doc-exchange.tsx`：

- 区域标题与主要正文：`text-sm` / `text-base` → `text-title` / `text-body`。
- 辅助说明与次要按钮：`text-sm` → `text-meta`。
- 10px/11px 标签：改为 `text-caption`；确需高密度徽标时保留 `text-2xs`。

- [ ] **步骤 3：运行知识文档测试与类型检查**

```bash
pnpm --filter web test knowledge-doc-panel.test.tsx knowledge-doc-exchange.test.tsx knowledge-doc-steps.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 4：浏览器验证**

打开会话知识文档面板，确认：

- 面板标题为 18px。
- 正文和主要按钮为 16px。
- 步骤说明为 14px，弱提示为 12px。
- 大档下步骤条和操作按钮无裁切。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/knowledge-doc/knowledge-doc-panel.tsx apps/web/src/features/knowledge-doc/knowledge-doc-exchange.tsx
git commit -m "refactor(web): 统一知识文档面板语义字号"
```

---

### Task 5: 迁移设置页

**文件：**
- 修改：`apps/web/src/features/settings/settings-tabs.tsx`
- 修改：`apps/web/src/features/settings/appearance-settings.tsx`
- 修改：`apps/web/src/features/settings/conversation-settings.tsx`
- 修改：`apps/web/src/features/settings/model-settings.tsx`
- 修改：`apps/web/src/features/settings/web-search-settings.tsx`
- 修改：`apps/web/src/features/settings/add-model-dialog.tsx`

**接口：**
- 使用：Task 1 的语义字号类。
- 产出：设置页标题、说明、标签和表单控件使用语义字号。

- [ ] **步骤 1：迁移页面标题与说明**

- 各设置页 `h1`：`text-lg` → `text-title`。
- 页面说明：`text-sm` → `text-meta`。
- 顶部标签：`text-sm` → `text-body`。

- [ ] **步骤 2：迁移表单与状态**

- 主要输入框、选择器、主按钮：`text-sm` → `text-body`。
- 字段标签：`text-sm` → `text-body`。
- 帮助文字、状态摘要：`text-xs` / `text-sm` → `text-meta` / `text-caption`。
- 外观设置 radio：`text-sm` → `text-body`；反馈状态：`text-xs` → `text-caption`。
- 添加模型对话框标题：`text-title`；说明与次要控件：`text-meta`。

- [ ] **步骤 3：运行设置页测试与类型检查**

```bash
pnpm --filter web test settings-layout.test.tsx appearance-settings.test.tsx conversation-settings.test.tsx model-settings.test.tsx web-search-settings.test.tsx add-model-dialog.test.tsx
pnpm --filter web typecheck
```

预期：通过。

- [ ] **步骤 4：浏览器验证**

- 四个设置页标题均为 18px。
- 标签、输入框、主按钮为 16px。
- 说明为 14px，弱提示为 12px。
- 大档下标签栏可横向滚动，表单不溢出。

- [ ] **步骤 5：提交**

```bash
git add apps/web/src/features/settings/settings-tabs.tsx apps/web/src/features/settings/appearance-settings.tsx apps/web/src/features/settings/conversation-settings.tsx apps/web/src/features/settings/model-settings.tsx apps/web/src/features/settings/web-search-settings.tsx apps/web/src/features/settings/add-model-dialog.tsx
git commit -m "refactor(web): 统一设置页语义字号"
```

---

### Task 6: 增加语义字号 lint 并完成视觉回归

**文件：**
- 修改：`apps/web/eslint.config.mjs`

**接口：**
- 使用：Task 1–5 的语义字号迁移结果。
- 产出：主业务代码禁止直接使用原始尺寸类，复杂 assistant-ui 组件保留明确例外。

- [ ] **步骤 1：扩展基础 lint 规则**

在现有 `no-restricted-syntax` 中增加：

- `Literal[value=/text-(2xs|xs|sm|base|lg|xl|2xl)/]`
- `TemplateElement[value.raw=/text-(2xs|xs|sm|base|lg|xl|2xl)/]`

提示文案固定为：`请使用 text-title / text-body / text-meta / text-caption 语义字号`。

保留现有 `text-[...]` 任意值限制。

- [ ] **步骤 2：增加 assistant-ui 局部例外**

为以下文件增加 flat config override，仅保留任意值字号限制，关闭原始尺寸类限制：

- `src/features/chat/assistant-ui/elements/markdown-text.tsx`
- `src/features/chat/assistant-ui/elements/tool-fallback.aui.tsx`
- `src/features/chat/assistant-ui/elements/tool-group.aui.tsx`
- `src/features/chat/assistant-ui/elements/reasoning.tsx`
- `src/features/chat/assistant-ui/elements/file.tsx`
- `src/features/chat/assistant-ui/elements/image.tsx`
- `src/features/chat/assistant-ui/elements/media-player.tsx`
- `src/features/chat/assistant-ui/elements/surfaces.tsx`
- `src/features/chat/assistant-ui/elements/context-usage.aui.tsx`
- `src/features/chat/assistant-ui/elements/virtual-message-list.tsx`
- `src/features/chat/assistant-ui/elements/follow-up-suggestions.aui.tsx`
- `src/features/chat/assistant-ui/elements/slash-command.aui.tsx`

`thread.aui.tsx` 不在例外中。

- [ ] **步骤 3：运行 lint 探针**

主业务探针：

```bash
pnpm --filter web exec eslint --stdin --stdin-filename src/semantic-font-probe.ts <<'EOF'
const className = "text-sm"
EOF
```

预期：出现语义字号 warn，退出码 0。

例外探针：

```bash
pnpm --filter web exec eslint --stdin --stdin-filename src/features/chat/assistant-ui/elements/tool-group.aui.tsx <<'EOF'
const className = "text-sm"
EOF
```

预期：不出现语义字号 warn。

- [ ] **步骤 4：运行完整质量门禁**

```bash
pnpm --filter web test
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web build
pnpm exec prettier --check docs/superpowers/specs/2026-12-12-semantic-typography-design.md docs/superpowers/plans/2026-12-12-semantic-typography.md apps/web/src apps/web/index.html apps/web/eslint.config.mjs
```

预期：测试、类型检查、构建、Prettier 通过；lint 无 error，仅有既有 warning。

- [ ] **步骤 5：三档视觉回归**

在浏览器中依次选择小、标准、大，检查：

- 侧栏入口、会话标题、消息正文、输入框保持 16px 基准并同步缩放。
- 页面标题保持 18px 基准并同步缩放。
- 设置页、知识库、知识文档面板无裁切或横向溢出。
- Markdown 标题和复杂工具组件样式未变化。
- 明暗主题下均正常。

- [ ] **步骤 6：提交**

```bash
git add apps/web/eslint.config.mjs
git commit -m "feat(web): 增加语义字号防回潮规则"
```
