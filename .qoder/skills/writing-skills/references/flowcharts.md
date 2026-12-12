# 技能中的流程图

属于 superpowers:writing-skills。

## 流程图使用

```dot
digraph when_flowchart {
    "需要展示信息吗？" [shape=diamond];
    "我可能出错的决策？" [shape=diamond];
    "使用 Markdown" [shape=box];
    "小型内联流程图" [shape=box];

    "需要展示信息吗？" -> "我可能出错的决策？" [label="是"];
    "我可能出错的决策？" -> "小型内联流程图" [label="是"];
    "我可能出错的决策？" -> "使用 Markdown" [label="否"];
}
```

**仅在以下情况使用流程图：**

- 不明显的决策点
- 你可能过早停止的流程循环
- “何时使用 A 而不是 B”的决策

**绝不将流程图用于：**

- 参考资料，使用表格、列表
- 代码示例，使用 Markdown 代码块
- 线性指令，使用编号列表
- 没有语义的标签（step1、helper2）

graphviz 风格规则见本目录中的 `graphviz-conventions.dot`。

**为用户可视化：** 在 writing-skills 目录中使用 `render-graphs.js`，从该目录运行，将技能流程图渲染为 SVG：

```bash
node ./render-graphs.js ../some-skill           # 每个图表单独输出
node ./render-graphs.js ../some-skill --combine # 所有图表合并为一个 SVG
```
