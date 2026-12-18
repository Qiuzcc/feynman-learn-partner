const CHAT_PATH_PATTERN = /^\/chat\/(.+)$/

/** `/chat/<id>` → `<id>`；其它路径返回 null。 */
export function parseChatThreadId(pathname: string): string | null {
  return CHAT_PATH_PATTERN.exec(pathname)?.[1] ?? null
}

/**
 * 历史实现不解码 pathname（memory 与 hash 都返回原始编码），而 Router 对
 * params 编码一次。这里解码一次还原 id，解码失败（如裸 `%`）退回原值。
 */
export function decodePathname(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}
