# GitHub issues

`gh` 已安装且已认证时使用它，它会处理认证、速率限制和 JSON。回退到使用 curl 访问公共 API，再回退到让用户打开的 URL。

## 搜索

```bash
gh search issues --repo obra/superpowers --limit 10 "<terms>" \
  --json number,state,title --jq '.[] | "\(.number)\t\(.state)\t\(.title)"'
```

没有 `gh` 时（未认证，每分钟 10 个请求）：

```bash
curl -s -H "Accept: application/vnd.github+json" \
  "https://api.github.com/search/issues?q=repo:obra/superpowers+is:issue+<url-encoded terms>&per_page=10" \
  | jq -r '.items[] | "\(.number)\t\(.state)\t\(.title)"'
```

没有 curl 时，提供 `https://github.com/obra/superpowers/issues?q=<terms>`。

## 提交 issue

把填写好的 `templates/issue.md` 写入工作区，并展示确切文本。批准后：

```bash
gh issue create --repo obra/superpowers --title "<title>" --body-file <path> \
  --label bug --label automated-issue-report
```

当报告者没有推送权限时，GitHub 会静默丢弃标签，因此标签只对协作者生效；模板页脚仍会将该 issue 标记为技能提交。`gh` 无法附加文件：issue 创建后，把报告包路径给用户，让其通过浏览器附加。

没有 `gh` 时，提供 `bug_report.md` 模板的预填链接，它可为任何报告者应用 `bug` 标签：

```
https://github.com/obra/superpowers/issues/new?template=bug_report.md&title=<url-encoded title>&body=<url-encoded body>
```

GitHub 会拒绝超过约 8,000 个字符的 URL；超过后，只发送带标题的链接，并告诉用户从文件粘贴正文。
