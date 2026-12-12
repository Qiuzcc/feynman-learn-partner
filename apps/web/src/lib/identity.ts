const RESOURCE_ID_KEY = 'mastra-demo.resource-id'
const SELECTED_THREAD_ID_KEY = 'mastra-demo.selected-thread-id'
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

let fallbackResourceId: string | null = null

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function readItem(storage: Storage | null, key: string): string | null {
  if (!storage) return null
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function writeItem(storage: Storage | null, key: string, value: string): void {
  if (!storage) return
  try {
    storage.setItem(key, value)
  } catch {
    // 存储不可用时保留会话内状态。
  }
}

function removeItem(storage: Storage | null, key: string): void {
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    // 存储不可用时无需清理。
  }
}

export function getOrCreateResourceId(storage?: Storage): string {
  const target = resolveStorage(storage)
  const stored = readItem(target, RESOURCE_ID_KEY)
  if (stored && UUID_PATTERN.test(stored)) return stored

  const resourceId = fallbackResourceId ?? crypto.randomUUID()
  fallbackResourceId = resourceId
  writeItem(target, RESOURCE_ID_KEY, resourceId)
  return resourceId
}

export function getSelectedThreadId(storage?: Storage): string | null {
  return readItem(resolveStorage(storage), SELECTED_THREAD_ID_KEY)
}

export function setSelectedThreadId(
  threadId: string | null,
  storage?: Storage,
): void {
  const target = resolveStorage(storage)
  if (threadId === null) {
    removeItem(target, SELECTED_THREAD_ID_KEY)
    return
  }
  writeItem(target, SELECTED_THREAD_ID_KEY, threadId)
}
