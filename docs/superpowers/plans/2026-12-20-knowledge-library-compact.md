# 知识库首页轻量列表实现计划

> **面向代理式工作者：** 使用 superpowers:executing-plans 在当前工作区按 Inline Execution 逐任务实现，使用复选框跟踪。

**目标**　落地方案二。通过一条带读书插画的矮横幅和紧随其后的文档列表，让用户在切换页面的瞬间区分知识库与费曼复述。

**架构**　KnowledgePage 负责工作区请求、篇数、导入和写操作。DocumentList 接收受控数据与回调，负责工具栏、结果状态和表格。ReadingMascot 只绘制装饰。沿用现有 API、工作区外壳和文档详情页。

**技术栈**　pnpm 11.28.5、React、TypeScript、Tailwind CSS 容器查询、lucide-react、TanStack Router、Vitest、Testing Library。

**规格**　[方案二设计](../specs/2026-12-20-knowledge-library-compact-design.md) · [交互原型](../prototypes/2026-12-20-knowledge-library.html#compact) · [桌面对照图](../prototypes/2026-12-20-knowledge-library-compact.png)

## 执行记录

三个任务分别提交为 `8b15729`、`d30f4e3` 和 `de99c46`。中等宽度下的时间列改为随字号缩放，避免大字号的完整创建日期在最后一个字换行。较长标题会更早显示省略号，悬停可查看全名。

- 全仓测试通过 1,127 项，含 Agent 245、Web 856、Desktop 26。Web 类型检查、依赖检查、Lint 和生产构建通过。保留已有的会话提供器 Hook 警告、构建分块提示与 jsdom 的 scrollTo 提示。
- Chromium 使用 Web 生产构建和模拟接口。1370 × 860、侧栏展开时，面板宽 1092px，知识库可见 7 个完整文档行。来回切换可通过通栏读书插画和双卡倾听插画区分两页。
- 侧栏收起后，在 891、890、761、760、571、570、381、380、320px 面板分别验证浅色标准字号和深色大字号。检查长标题、跨年时间、按排序显示时间、长错误与操作区，未发现横向溢出。
- 验证了键盘切换、清空回焦、收藏、导入和失败重试、编辑更新、删除取消与确认。延迟查询后切换模拟身份，新工作区未显示旧列表、篇数或错误。未连接真实后端或启动 Electron。

独立审查后的修复提交为 `8592091`。新增测试复现了删除和旧列表同批返回后，刷新失败导致已删除行和篇数恢复的问题。现在写入成功立即使旧列表请求失效。320px 大字号下另用连续英文标题和超长中文标题复现确认框溢出，修正后说明可滚动，取消与确认按钮均可见。

切换分类时沿用既有的收藏响应隔离规则。刷新有旧行的列表时，读屏会收到加载通知，慢网下暂未增加可见的刷新提示。

## 全局约束

- 每项以 `docs/superpowers/specs/2026-12-20-knowledge-library-compact-design.md` 为准，参照 `docs/superpowers/prototypes/2026-12-20-knowledge-library.html#compact`。切换页面时，知识库的通栏与读书插画应当和费曼复述的双卡与倾听插画明显不同。
- 开始前阅读 [项目规则](../../../AGENTS.md)、[Web 约定](../../../apps/web/AGENTS.md)和 [Web 架构](../../../apps/web/ARCHITECTURE.md)相关章节。记录 `git rev-parse HEAD` 与 `git status --short`。路径简写相对于 `apps/web/src/features/knowledge-base/`，命令从仓库根目录执行。执行完整计划时每项单独提交，只暂存本项改动，保留已有工作。
- L2 功能内调整。沿用现有 Button、PageHeader、PanelToggle、ConfirmDialog、主题变量及 cn。无新增依赖、L3 例外或跨功能导入。不改费曼复述、工作区、全局样式、编辑器、路由树、接口或数据库。原型仅作视觉参照，不引入演示控件、假数据和模拟读写逻辑。
- 固定 60px 顶栏下只有一个纵向滚动区。面板作为容器，内部最大宽 1192px，含两侧各 36px，顶部 32px、底部 64px。按面板宽度 ≤890 / 760 / 570 / 380px 逐级收紧。标准字号下横幅最小高 148px、距工具栏 28px，控件高 36px、距表格 16px，表头与行最小高 37 / 68px。字体跟随字号设置，内容可增高。
- 每项先在现有测试文件用已有夹具重现缺口，确认失败原因后再实现。用行为、可访问状态与调用参数验证逻辑，不断言样式类、像素或整段界面文案。渲染与首屏差异在浏览器核对。每项完成后重跑本项红灯命令，执行 `pnpm --filter web typecheck` 和 `git diff --check`，预期均退出 0。

## 审查重点

1. **页面辨识度**。遮住导航仍能分辨复述双卡和知识库通栏。Task 1 建立差异，Task 3 同窗切换、截图对照。
2. **总数可信度**。收藏、搜索不覆盖全库篇数，切身份、迟到响应和筛选中写入不留下错误数字。Task 1 用延迟响应和请求次数验证。
3. **筛选反馈**。防抖中不显示过期命中数，搜索无结果优先于收藏空态。Task 2 验证键盘、焦点、清除条件和请求参数。
4. **操作隔离**。刷新期间仍能操作已有行，收藏、删除不打开文档，删除取消不发请求。Task 2、3 运行排序并发、同行互斥及弹窗回归。
5. **空间不足**。侧栏展开、大字号、超长标题或错误信息不挤掉操作。Task 3 在每个断点两侧检查列、时间、焦点和横向溢出。

---

## 文件分工

| 文件 | 工作内容 | 任务 |
| --- | --- | --- |
| 新建 `reading-mascot.tsx` | 从已选原型提取独立读书插画 | 1 |
| 修改 `knowledge-page.tsx` | 布局、导入、全库计数和列表等待状态 | 1、2 |
| 修改 `knowledge-page.test.tsx` | 工作区、计数失效、筛选及刷新集成测试 | 1、2 |
| 修改 `document-list.tsx` | 移除嵌套滚动、重排工具栏和状态、重构表格 | 1、2、3 |
| 修改 `document-list.test.tsx` | 空态恢复、键盘、时间数据与行操作 | 2、3 |

### Task 1：建立知识库单横幅和唯一导入入口

**文件**　新建 `reading-mascot.tsx`，修改 `knowledge-page.tsx`、`knowledge-page.test.tsx`、`document-list.tsx`。

**接口**　新增纯展示组件 `ReadingMascot(): ReactElement`。保留 `KnowledgePage({ sidebarCollapsed, onToggleSidebar }: KnowledgePageProps): ReactElement` 与 `handleImport(file: File): Promise<void>`。页面内保存 `{ scope: Scope, count: number } | null`，Scope 沿用 `@/lib/workspace`。不向 DocumentList 传全库篇数。

- [x] **1. 为篇数和导入补失败测试。** 在 `knowledge-page.test.tsx` 中增加「切到空收藏仍显示全库篇数且不补发请求」，使用已有 document、renderRoute 和 apiMocks。

```tsx
const user = userEvent.setup()
apiMocks.listKnowledgeDocuments.mockResolvedValueOnce([document]).mockResolvedValueOnce([])
await renderRoute()
await screen.findByText('项目说明')
expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
await user.click(screen.getByRole('tab', { name: '收藏' }))
await waitFor(() => expect(screen.queryByText('项目说明')).not.toBeInTheDocument())
expect(screen.getByLabelText('文档总数')).toHaveTextContent('1')
expect(apiMocks.listKnowledgeDocuments).toHaveBeenCalledTimes(2)
```

- [x] **2. 补齐失效边界。** 用 `deferred<KnowledgeDocumentSummary[]>()` 挂起首个请求，断言无数量，返回空数组才显示 0。复用切换资源的 rerender 测试，让新工作区请求保持在途，验证旧总数立即消失、旧响应不能写回。扩展导入测试，验证全页只有一个入口、成功刷新后从 1 变 2。覆盖收藏中导入和确认删除，成功后隐藏总数，返回全部才恢复。失败保持前值。
- [x] **3. 确认红灯。** 运行 `pnpm --filter web test knowledge-page.test.tsx`，预期现有页面找不到文档总数。
- [x] **4. 提取读书插画。** 将原型 `const art` 中的 SVG 转为 JSX，保留 160 × 154 视图、书签和圆环。用 `useId()` 为 mint、page、cover、half 及其 url 和 href 引用生成一致前缀。装饰设置 aria-hidden、不可聚焦且不接收点击。不要引用复述页内部文件。
- [x] **5. 搭建首屏。** PageHeader 移除 trailing，保留左侧开关和桌面避让。main 建立滚动和查询容器。移除 DocumentList 的满高、内部滚动与外层重复边距。按规格放入圆角 16px 的蓝绿渐变横幅，内边距 24px 28px。左侧 h1「我的文档」与标注「文档总数」的数量同基线，间隔 12px。下隔 18px，迁入原文件输入和高 40px 的 Upload 主按钮，保留原 ref、重复提交保护、清空文件值与校验。插画宽 27%、最大 140px，右距 7%。≤760px 和 ≤380px 按规格缩小标题、边距和插画，保证按钮可达。
- [x] **6. 计算全库篇数。** 仅在列表成功且通过 active、scope.signal 检查后，对 `tab === 'recent' && !debouncedQuery.trim()` 保存返回长度。仅展示当前 scope 的值，显式区分 0 和未知。导入或删除成功后在同一工作区使计数失效，沿用 reloadVersion 刷新当前条件。删除等待中切换条件时仍需使旧总数失效，保留 currentRequestKey 对旧行更新的保护。收藏不清除总数。禁止额外计数查询。
- [x] **7. 验证。** 重跑第 3 步及全局检查，再运行 `pnpm --filter web test import-markdown document-list` 和 `pnpm --filter web check:deps`。确认计数、文件限制、失败重试、侧栏和导入互斥均通过。
- [x] **8. 提交。**

```sh
git add apps/web/src/features/knowledge-base/{reading-mascot.tsx,knowledge-page.tsx,knowledge-page.test.tsx,document-list.tsx}
git commit -m "feat(knowledge): 将导入和全库篇数集中到知识库横幅"
```

### Task 2：统一筛选工具栏与列表反馈

**文件**　修改 `document-list.tsx`、`document-list.test.tsx`、`knowledge-page.tsx`、`knowledge-page.test.tsx`。依赖 Task 1 的单滚动区和计数。

**接口**　保留 `DocumentList(props: DocumentListProps): ReactElement`。分类、排序、搜索分别调用 `onTabChange(tab: 'recent' | 'favorites'): void`、`onSortChange(sort: 'recent' | 'created'): void`、`onQueryChange(query: string): void`。页面传入 `loading: boolean`、`error: string | null` 和 `documents: KnowledgeDocumentSummary[]`。组件只持有焦点所需的 ref。

- [x] **1. 写空态恢复的失败测试。** 在 `document-list.test.tsx` 增加「收藏内搜索无结果时只清除关键词并回焦」。

```tsx
const user = userEvent.setup()
const props = renderList({ documents: [], tab: 'favorites', query: '合同', sort: 'created' })
await user.click(screen.getByRole('button', { name: '清空搜索' }))
expect(props.onQueryChange).toHaveBeenCalledWith('')
expect(props.onTabChange).not.toHaveBeenCalled()
expect(props.onSortChange).not.toHaveBeenCalled()
expect(screen.getByRole('searchbox')).toHaveFocus()
```

- [x] **2. 补分类和结果测试。** 无关键词且收藏为空时点击「查看全部文档」只触发 `onTabChange('recent')`。全库为空不出现第二个导入入口。用左右方向键切换分类并验证选中状态和焦点。扩展 `knowledge-page.test.tsx` 的 250ms 测试，先取得一次筛选结果，再改词，249ms 期间无旧命中数，250ms 后按新词查询。用 deferred 验证迟到响应不能覆盖新结果，失败只有 alert、无空态。切分类并选创建时间后，验证请求同时保留查询词与排序。
- [x] **3. 确认红灯。** 运行 `pnpm --filter web test document-list.test.tsx knowledge-page.test.tsx`，预期缺少空态按钮和分类键盘行为。
- [x] **4. 重排工具栏。** 保留 tablist、tab 和 aria-selected，分段底座内距 3px，活动项用主题背景和主色，收藏配空心星。界面「最近」改为「全部文档」，值仍为 recent。活动项为 Tab 停靠点，方向键移动焦点并选中。右侧顺序为原生排序选择、带 Search 图标的搜索框，间隔 10px、圆角 10px、搜索宽 220px 可缩。保留「排序方式」「搜索文档」可访问名称。≤570px 时右侧两项另起一行，允许搜索列收窄。
- [x] **5. 区分输入、请求和结果。** 保持服务端查询与 250ms 防抖。传给列表的 loading 包含 `query !== debouncedQuery` 和请求未完成两种情况。将 reloadVersion 纳入列表完成标识，保持写操作使用的 requestKey 只标识工作区与查询条件。请求结束仍检查 active 和 scope.signal。成功且已稳定时，按搜索、收藏、全库顺序决定显示命中数、收藏数或省略反馈。只用一个礼貌播报区域，避免重复朗读。切换条件时清除上一查询的失败提示，保留当前操作的错误反馈。
- [x] **6. 完成状态分支。** 首次加载显示隐藏于读屏的占位行与可读 status。刷新保留已渲染的行和操作。失败提示允许任意断行，已有文档仍可重试操作。仅在无错误、无等待且列表为空时显示一个空态。有效搜索词优先，清空并用 input ref 回焦。空收藏可回到全部。空库配书本与支持格式说明。导入后不主动重置分类、搜索和排序。
- [x] **7. 验证。** 重跑第 3 步及全局检查，尤其确认切换排序后仍能在旧行执行收藏、删除，旧列表响应不会恢复已删除的文档。
- [x] **8. 提交。**

```sh
git add apps/web/src/features/knowledge-base/{knowledge-page.tsx,knowledge-page.test.tsx,document-list.tsx,document-list.test.tsx}
git commit -m "feat(knowledge): 统一文档筛选栏和加载空态反馈"
```

### Task 3：实现响应式文档行并验收跨页差异

**文件**　修改 `document-list.tsx`、`document-list.test.tsx`。依赖 Task 1 的面板容器、Task 2 的受控排序与结果区。回归运行同目录的 knowledge-page、confirm-dialog、document-page、document-editor 以及 `apps/web/src/app/app-shell.test.tsx`、`apps/web/src/features/retelling/overview-page.test.tsx`。

**接口**　保留 `onOpen?: (document: KnowledgeDocumentSummary) => void`，`onToggleFavorite` 和 `onDelete` 同签名且必传。沿用 `pendingDocumentIds?: ReadonlySet<string>`。在组件文件内定义 `formatCreated(value: string): string` 和 `formatVisited(value: string, now = new Date()): string`，不导出到公共模块。

- [x] **1. 写行操作失败测试。** 在 `document-list.test.tsx` 增加「已收藏行可感知选中状态，键盘操作不会打开文档」。

```tsx
const user = userEvent.setup()
const saved = { ...document, favorite: true }
const onOpen = vi.fn()
const props = renderList({ documents: [saved], onOpen })
const star = screen.getByRole('button', { name: /取消收藏/, pressed: true })
star.focus()
await user.keyboard('{Enter}')
expect(props.onToggleFavorite).toHaveBeenCalledWith(saved)
await user.click(screen.getByRole('button', { name: /删除/ }))
expect(props.onDelete).toHaveBeenCalledWith(saved)
expect(onOpen).not.toHaveBeenCalled()
```

- [x] **2. 覆盖可访问性与时间来源。** 用长标题验证完整打开名称、Enter 只打开一次。传入包含该 id 的 pending 集合，验证星标与删除同时禁用、另一行不受影响。检查两种时间的 `dateTime` 保留服务端原值，分别以 created 和 recent 排序渲染，验证标题下的时间来源随排序切换。用浏览器验证实际显示哪一列。
- [x] **3. 确认红灯。** 运行 `pnpm --filter web test document-list.test.tsx`，预期现有星标没有 pressed 状态，日期缺少 time 语义。
- [x] **4. 重构语义表格。** 保留 table、thead、th scope 和固定布局，外框圆角 14px，浅表头、细分隔线、行悬停底色与清晰键盘焦点。桌面两侧留 20px、列距 24px，创建、访问、操作内容宽 150 / 156 / 80px，列宽计入内边距。标题列使用剩余空间。FileText 与完整标题共用一个打开按钮，底托 34 × 38px，间距 12px，文字单行省略、悬停显示全名。无 onOpen 时保留文本展示。两个操作各有 34px 点击区，星标同步 aria-pressed 和金色填充，删除在悬停或聚焦强调，保留事件隔离和禁用逻辑。
- [x] **5. 处理本地日期和收窄。** 使用本地年月日判断今天和昨天，昨天用本地日历减一天，跨年优先判断昨天。其余日期跨年加年份，访问时间用 24 小时制。创建时间显示完整年月日。≤890px 收至 115 / 124 / 68px、列距 14px，两个按钮可去间距。≤760px 同时隐藏创建表头和数据格。≤570px 再隐藏访问列，标题下展示与排序相应的「创建」或「访问」时间，两侧内距 12px。表头、行和辅助技术可见内容保持一致。
- [x] **6. 执行回归。** 重跑第 3 步，再从仓库根目录执行下列命令。逐项确认退出 0，记录基线已有提示，排查新警告或失败。

```sh
pnpm --filter web test src/features/knowledge-base app-shell overview-page
pnpm --filter web check:deps
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web test
pnpm --filter web build
git diff --check
```

- [x] **7. 浏览器验收。** 使用 `pnpm dev` 与本地测试账号，或以 Web 构建和拦截接口的模拟数据复现。只操作测试文档。记录窗口、面板宽度、主题和结果，保留同窗两页截图。下表全部通过后再提交。

| 场景 | 操作与通过条件 |
| --- | --- |
| 首屏辨识 | 1370 × 860，侧栏约 278px，标准字号，9 篇文档。在 `#/retellings` 与 `#/knowledge` 间往返。遮住导航，仍能区分倾听双卡与读书通栏。对照方案二截图，知识库约有 7 行完整可见，只有一个导入入口、一个纵向滚动区 |
| 面板响应 | 侧栏展开与收起，实测面板 891/890、761/760、571/570、381/380 和 320px。分列与折行按规格变化，长标题不挤压按钮，长错误可读，面板无横向滚动 |
| 视觉与键盘 | 深浅主题、标准及大字号，检查插画与标题间距、选中态、截断、Tab 顺序、方向键、焦点环。检查今天、昨天、跨年和两种排序下的窄屏时间 |
| 状态与写入 | 空库导入 .md 与 .markdown，验证非法文件、重复提交和失败重试。收藏中搜索、清空、取消最后一条收藏、回全部。筛选中导入保持条件，命中数与总数不会混用 |
| 导航与安全 | 打开文档、编辑保存、返回列表。删除先取消再确认，检查默认焦点和保留复述记录的说明。延迟请求后切换工作区，旧数据与提示不进入新身份 |

- [x] **8. 提交并核对范围。** 检查暂存区只含本项改动，提交后用 `git status --short` 和 `git log -3 --oneline` 复核。

```sh
git add apps/web/src/features/knowledge-base/{document-list.tsx,document-list.test.tsx}
git commit -m "feat(knowledge): 优化响应式文档行与时间展示"
```
