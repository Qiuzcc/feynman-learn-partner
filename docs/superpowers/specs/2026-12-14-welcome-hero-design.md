# 新会话欢迎页 Hero（方案 D）设计文档

日期：2026-12-14
状态：已批准（2026-12-14）
原型：`docs/superpowers/prototypes/2026-12-14-welcome-hero-prototypes.html`（方案 D 区块，含标题栏移除后的形态）

## 意图与原因

新会话欢迎页目前只有一句「今天有什么可以帮你？」，没有传达产品定位（费曼学习法）和使用流程。用户容易误以为「整理大纲、输出文档」要自己手动完成，而实际上这两步由 slash 命令 `/生成知识文档` 触发的 workflow 自动执行。本次在输入框上方加入一套文案 + 流程元素，把「用户做什么、命令做什么」讲清楚。

## 用户已确认的决定

- 采用方案 D「极简单行：命令即流程」，四方案对比后选定（轻量、命令胶囊与真实 slash 交互一一对应）。
- Hero 只有三层：主标题、副标题、单行流程。**不加**「你负责好奇和讲述，中间交给一条命令」这行小字（原型迭代中已删除）。
- 新会话页**去掉标题栏**（PageHeader），只保留左栏开关，改为对话区左上角悬浮按钮。
- 免责小字「内容由大模型生成，请注意甄别」在新会话页**不显示**；已有会话标题栏保留，小字不受影响。

## 目标

1. 新会话（草稿）视图展示 Hero：
   - 主标题：`费曼学习法 · 从问题到理解`
   - 副标题：`把好奇变成结构化知识，再用自己的话讲清楚`
   - 流程行：`提问 → [/生成知识文档：大纲 → 文档，自动完成] → 费曼复述`
2. 草稿视图不渲染 PageHeader；左栏开关以悬浮按钮保留，功能不变。
3. 桌面端能力不回退：窗口拖拽区、红绿灯让位逻辑保留。

## 非目标 / 反目标

- 不改已有会话页（标题栏、免责小字、右侧知识文档开关均照旧）。
- 不改建议问题（ThreadSuggestions）、输入框、slash 弹层逻辑。
- 不做插图（方案 C 的品牌插图是后续方向，本次不实现）。
- 不改其它页面（知识库、设置）的 PageHeader。
- 反目标：Hero 把输入框明显下压、或让用户误以为流程四步都要手动执行。

## 方案（已考虑过的备选）

- A 四步流水线 + 分组框：分工最直白，但元素重、横向占宽大。
- B 双泳道：空间分工最强，但高度最大，偏「说明图」，适合首次引导而非常驻。
- C 文案 + 插图 + 命令胶囊：品牌感最强，但插图需随主题维护。
- **D 极简单行（选定）**：高度最小（约 110px）、命令胶囊即真实交互对象、窄屏天然适配。用户经原型对比后选定。

## 改动设计

### 1. Hero 组件（`apps/web/src/features/chat/assistant-ui/elements/thread.aui.tsx`）

替换 `ThreadWelcome` 的内容（渲染时机不变：`isNewChatView` 为真时，位于 viewport 内容区、composer 上方；沿用现有 `fade-in slide-in-from-bottom-1 animate-in duration-200` 入场动画）。

结构与样式（Tailwind，全部走主题 token，浅/暗自动适配）：

```
<div aui-thread-welcome-root mb-6 flex flex-col items-center gap-1 px-2 text-center>
  <p 主标题>费曼学习法 · 从问题到理解</p>        ← text-title font-semibold tracking-tight
  <p 副标题>把好奇变成结构化知识，再用自己的话讲清楚</p> ← text-meta text-muted-foreground
  <ol aria-label="使用流程" mt-4 flex flex-wrap items-center justify-center gap-2 text-meta font-medium>
    <li>提问</li>            ← lucide MessageCircleQuestion size-4 text-primary + 文案
    <li aria-hidden>→</li>   ← lucide ArrowRight size-3.5 text-muted-foreground
    <li 命令胶囊>
      <code>/生成知识文档</code>  ← font-mono text-caption font-semibold bg-primary-soft text-primary
                                    border border-primary/25 rounded-md px-1.5 py-0.5
      <span>大纲 → 文档，自动完成</span> ← text-caption text-muted-foreground font-normal
    </li>
    <li aria-hidden>→</li>
    <li>费曼复述</li>          ← lucide Mic size-4 text-primary + 文案
  </ol>
</div>
```

- 命令胶囊：`inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-dashed border-primary/45 bg-primary-soft/45 px-3 py-1`。虚线语义 =「这一段打包自动执行」。
- 命令名不硬编码：从 `slash-command.aui.tsx` 导出 `KNOWLEDGE_DOC_COMMAND_LABEL = '生成知识文档'`（现 `KNOWLEDGE_DOC_ITEM.label` 改为引用该常量），Hero 中渲染为 `/` + 常量，保证与 slash 弹层文案永远一致。
- 图标 `aria-hidden`；流程用有序列表承载语义，箭头列表项 `aria-hidden` 且不参与朗读编号（用 `role="presentation"` 或 list-style none + 显式序号省略，实现取简单者）。
- 窄屏：`flex-wrap` 自然换行，不做断点特判。
- 输入框有文字时 Hero 不隐藏（与现有 welcome 行为一致；只有建议问题会隐藏）。

### 2. 草稿视图去标题栏（`apps/web/src/features/chat/chat-page.tsx`）

- `isDraft`（`loadedThreadId === DRAFT_THREAD_ID`，已有变量）为真时不渲染 `PageHeader`，改为渲染悬浮左栏开关：
  - 定位基准：对话列容器（现 `flex h-full min-w-0 flex-col`）需加 `relative`，悬浮开关与拖拽条都绝对定位在它内。
  - 复用现有 `PanelToggle side="left"`（自带 `no-drag`、aria-label、hover 态），包一层绝对定位容器：`absolute top-2.5 left-2.5 z-20`（10px，与原型一致）。
  - `reserveTrafficLights`（桌面窗口化 + 侧栏折叠，已有 hook）为真时容器改 `left-20`（80px，与 PageHeader 让位规则一致）。
- 拖拽区：草稿视图在对话列顶部渲染一条绝对定位拖拽条 `absolute inset-x-0 top-0 h-10 z-10 [-webkit-app-region:drag]`，替代 PageHeader 承担的窗口拖拽职责。草稿视图内容垂直居中、顶部无内容，遮挡风险可接受；开关 z-20 在拖拽条之上且自身 no-drag。
- 首条消息发出后 `loadedThreadId` 变为真实 id → `isDraft` 为假 → PageHeader（标题 + 免责小字 + 左右开关）恢复，悬浮开关与拖拽条卸载。此切换无需额外状态。
- 草稿视图没有右侧知识文档开关（现状即如此，`canShowDocPanel` 为假），不需要补。

### 3. 免责小字

按用户决定：草稿视图不显示（随 PageHeader 一起消失）；不迁移到其它位置。`PageHeader` 组件本身不改，其它使用方不受影响。

## 约束

- 遵循现有 assistant-ui 槽位结构，Hero 只改 `ThreadWelcome`，不动 `ThreadComponents` 覆盖机制。
- 样式只用主题 token（primary / primary-soft / muted-foreground 等），禁止写死颜色，保证暗色主题正确。
- 桌面拖拽区 / 红绿灯让位不回退（上面第 2 节已覆盖）。

## 测试计划

遵循项目 TDD 规范：断言行为与契约，不锁定样式类名、尺寸；两句营销文案不做逐字快照断言。

1. `chat-page.test.tsx` 补充：
   - 草稿视图：`queryByTestId('page-header')` 为 null；左栏开关（按 aria-label「收起会话栏」）存在，点击触发 `onToggleSidebar`。
   - 非草稿视图：page-header 照常渲染（现有用例回归）。
   - 桌面窗口化 + 侧栏折叠的草稿视图：开关让位类生效（沿用现有 traffic-light 测试手法）。
2. Thread welcome 测试（新增或就近扩展现有 thread 测试）：
   - 新会话视图渲染 `aria-label="使用流程"` 的列表，含「提问」「费曼复述」两个步骤项与命令胶囊；命令名断言引用 `KNOWLEDGE_DOC_COMMAND_LABEL` 常量（契约：与 slash 弹层一致）。
   - 有消息后 welcome 不渲染（现有行为回归）。
3. 手动验证：浅/暗主题、窄窗口换行、桌面端拖拽与红绿灯让位、首条消息发出后标题栏恢复。

## 留给构建者的内容

- 流程行语义标签细节（ol/li 的 aria 处理）按最简单可访问实现取舍。
- 悬浮开关与拖拽条可内联在 ChatPage，也可抽小组件，以 diff 最小为准。
- 若现有 welcome 相关测试断言了「今天有什么可以帮你？」，随文案替换同步更新断言方式（改为结构/角色断言）。