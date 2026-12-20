import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import {
  chatLayer,
  forbiddenReason,
  projectImportPath,
  webModule,
} from './rules.mjs'

type Edge = { from: string; to: string; line: number }

function specifier(node: ts.Node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
    return node.moduleSpecifier
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal
  if (ts.isExternalModuleReference(node)) return node.expression
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
  )
    return node.arguments[0]
}

function collectEdges(root: string, violations: string[]) {
  const config = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
  if (config.error) throw new Error(String(config.error.messageText))
  const { options, errors } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    root,
  )
  if (errors.length) throw new Error(String(errors[0].messageText))
  const src = join(root, 'src')
  const local = (file: string) => relative(src, file).split(sep).join('/')
  const files = ts.sys
    .readDirectory(src, [
      '.ts',
      '.tsx',
      '.mts',
      '.cts',
      '.js',
      '.jsx',
      '.mjs',
      '.cjs',
    ])
    .filter(
      file => !/(^|\/)(__tests__|test)\/|\.(spec|test)\./.test(local(file)),
    )
  if (!files.length) throw new Error('未找到 Web 生产源码')
  const sources = new Set(files.map(local))
  const edges: Edge[] = []
  for (const file of files) {
    const from = local(file)
    const source = ts.createSourceFile(
      file,
      ts.sys.readFile(file)!,
      ts.ScriptTarget.Latest,
    )
    function visit(node: ts.Node) {
      const value = specifier(node)
      if (value && ts.isStringLiteralLike(value)) {
        const name = value.text.split(/[?#]/)[0]
        const line =
          source.getLineAndCharacterOfPosition(value.getStart(source)).line + 1
        const resolved = ts.resolveModuleName(
          name,
          file,
          options,
          ts.sys,
        ).resolvedModule
        const to =
          resolved && !resolved.isExternalLibraryImport
            ? local(resolved.resolvedFileName)
            : undefined
        const targetPath = to ?? projectImportPath(from, name)
        const agentPath =
          targetPath && /^(?:\.\.\/)*(?:apps\/)?agent(?:\/|$)/.test(targetPath)
        if (name === '@agent-rpc' || agentPath) {
          const declarationOnly =
            name === '@agent-rpc' &&
            from.startsWith('lib/http/') &&
            ts.isImportDeclaration(node) &&
            node.importClause?.isTypeOnly
          if (!declarationOnly)
            violations.push(
              `仅 lib/http 可通过 @agent-rpc 引用 Agent 类型  ${from}:${line} → ${name}`,
            )
        }
        if (!to || !sources.has(to)) {
          const target = to ?? projectImportPath(from, name)
          const reason = target && forbiddenReason(from, target)
          if (reason) violations.push(`${reason}  ${from}:${line} → ${target}`)
        }
        if (!resolved) {
          const isLocal = /^(\.|@\/)/.test(name)
          const asset = /\.(css|json|svg|png|jpe?g|webp|gif|woff2?|wasm)$/.test(
            name,
          )
          if (isLocal && !asset)
            violations.push(`${from}:${line} 无法解析本地引用 ${name}`)
        } else if (to) {
          if (sources.has(to)) {
            edges.push({ from, to, line })
            // TypeScript 优先解析声明，Vite 执行同名 JS，两条路径都要检查。
            if (/\.d\.[cm]?ts$/.test(to)) {
              const implementation = to.replace(/\.d\.([cm]?)ts$/, '.$1js')
              if (sources.has(implementation))
                edges.push({ from, to: implementation, line })
            }
          } else if (!to.startsWith('../') && !to.endsWith('.json')) {
            violations.push(`${from}:${line} 生产代码禁止引用测试文件 ${to}`)
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return edges
}

function describe({ from, to, line }: Edge) {
  return `${from}:${line} → ${to}`
}

// 保留每条聚合边的一处源码位置，沿 DFS 回边还原闭合路径。
function cycles(
  edges: Edge[],
  label: string,
  group: (file: string) => string | undefined,
) {
  const graph = new Map<string, Map<string, Edge>>()
  for (const edge of edges) {
    const a = group(edge.from)
    const b = group(edge.to)
    if (!a || !b || (a === b && edge.from !== edge.to)) continue
    if (!graph.has(a)) graph.set(a, new Map())
    graph.get(a)!.set(b, edge)
  }
  const errors: string[] = []
  const visited = new Set<string>()
  const path: string[] = []
  function visit(a: string) {
    const start = path.indexOf(a)
    if (start >= 0) {
      const loop = path.slice(start).concat(a)
      const evidence = loop
        .slice(1)
        .map((b, i) => describe(graph.get(loop[i])!.get(b)!))
      errors.push(`${label} ${loop.join(' → ')}\n  ${evidence.join('\n  ')}`)
      return
    }
    if (visited.has(a)) return
    visited.add(a)
    path.push(a)
    for (const b of graph.get(a)?.keys() ?? []) visit(b)
    path.pop()
  }
  for (const a of graph.keys()) visit(a)
  return errors
}

export function checkDependencies(root: string): string[] {
  const violations: string[] = []
  const edges = collectEdges(root, violations)
  for (const edge of edges) {
    const reason = forbiddenReason(edge.from, edge.to)
    if (reason) violations.push(`${reason}  ${describe(edge)}`)
  }
  return [
    ...violations,
    ...cycles(edges, '文件循环', file => file),
    ...cycles(edges, '模块循环', webModule),
    ...cycles(edges, 'chat 目录循环', chatLayer),
  ]
}
