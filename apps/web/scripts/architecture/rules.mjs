// 目录表达职责，只有跨职责引用需要在这里声明。
const chatDependencies = new Map([
  ['pages', ['components', 'conversations', 'integrations', 'runtime']],
  [
    'runtime',
    ['components', 'conversations', 'messages', 'chat-actions-context'],
  ],
  ['components', ['assistant-ui', 'conversations', 'messages']],
  ['assistant-ui', ['messages', 'chat-actions-context']],
  ['integrations', ['conversations']],
  ['conversations', ['messages']],
  ['messages', []],
  ['chat-actions-context', []],
])

export function chatLayer(file) {
  if (!file.startsWith('features/chat/')) return undefined
  return file.split('/')[2]?.replace(/\.[cm]?[jt]sx?$/, '')
}

export function webModule(file) {
  const [dir, name] = file.split('/')
  if (dir === 'features') return 'features/' + name
  // 路由树、路由和应用入口共同完成应用组装。
  if (['app', 'routes', 'routeTree.gen.ts', 'main.tsx'].includes(dir))
    return 'app'
  return dir
}

export function forbiddenReason(from, to) {
  const source = webModule(from)
  const target = webModule(to)
  if (
    ['components', 'hooks', 'lib'].includes(source) &&
    (target === 'app' || target.startsWith('features/'))
  ) {
    return '共享代码禁止依赖业务或应用入口'
  }
  if (source.startsWith('features/') && target === 'app') {
    return '功能模块禁止依赖应用入口和路由'
  }
  if (
    source !== target &&
    target === 'features/chat' &&
    source.startsWith('features/')
  ) {
    return '其他功能禁止依赖聊天内部实现，请在上层组合'
  }
  const a = chatLayer(from)
  const b = chatLayer(to)
  if (a && b && a !== b && !chatDependencies.get(a)?.includes(b)) {
    return `chat 禁止 ${a} → ${b}，请由共同上层协调`
  }
  if (
    a === 'assistant-ui' &&
    to.startsWith('features/settings/models/use-model-options')
  ) {
    return '聊天界面禁止直接操作模型缓存，请注入回调'
  }
}
