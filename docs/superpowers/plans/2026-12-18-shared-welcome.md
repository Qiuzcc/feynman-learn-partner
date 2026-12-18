# 共享欢迎页实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区逐任务实施。

**目标：** 游客与登录态共用新会话视觉，恢复 Thread 默认欢迎区。
**架构：** React 展示层独立于 assistant-ui 运行时。Assistant 通过现有插槽注入欢迎区。
**技术栈：** React、TypeScript、Tailwind、Vitest
**规格：** [共享欢迎页设计](../specs/2026-12-18-shared-welcome-design.md)

## 全局约束

保留滚动、响应式断点、登录衔接与草稿。以下源码路径相对 apps/web/src，命令从 apps/web 执行。

## 审查重点

默认插槽不含业务流程。已有消息隐藏欢迎区。游客选择推荐不发送。清空输入恢复推荐。受限工具只唤起登录。

### Task 1：欢迎区注入

文件位于 features/chat，涉及 components/assistant.tsx、assistant-ui/elements/{thread-welcome,slash-command}.aui.tsx 和新增 components/welcome-hero.tsx、knowledge-doc-command.ts。
- [x] 在 assistant.test.tsx 检查 expect(props.components?.Welcome).toBeTypeOf('function')，在 thread-welcome.test.tsx 检查默认无流程。
- [x] 运行 pnpm test assistant.test thread-welcome，确认缺失注入和默认展示业务流程。
- [x] 提取 WelcomeHero() 和命令常量，迁移流程测试，恢复默认实现并注入。
- [x] 运行 pnpm test assistant.test thread-welcome welcome-hero chat-runtime-integration，确认通过。
- [x] 提交 refactor(web): 通过欢迎区插槽注入费曼学习流程

### Task 2：共享布局与游客交互

修改 features/auth/guest-home.tsx 和 features/chat 下的 pages/chat-page.tsx、assistant-ui/elements 中的 thread、composer、attachment、model-selector、thread-suggestions。共享展示模块放在 components/chat。
- [ ] 在 features/auth/guest-flow.test.tsx 验证推荐回填 expect(input).toHaveValue(prompt)、隐藏和恢复、附件登录。
- [ ] 运行 pnpm test guest-flow，确认缺少推荐及附件。
- [ ] 提取共享布局、工具栏样式、推荐行和顶部开关，游客直接使用 WelcomeHero，保留原生表单。
- [ ] 运行 pnpm test、pnpm typecheck 和 lint，检查窄屏及桌面布局。
- [ ] 提交 feat(web): 统一游客与新会话布局和输入体验
