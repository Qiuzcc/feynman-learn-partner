const RESOURCE_ID_KEY = 'mastra-demo.resource-id'
const SELECTED_THREAD_ID_KEY = 'mastra-demo.selected-thread-id'
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function getOrCreateResourceId(
  storage: Storage = window.localStorage,
): string {
  const stored = storage.getItem(RESOURCE_ID_KEY)
  if (stored && UUID_PATTERN.test(stored)) return stored

  const resourceId = crypto.randomUUID()
  storage.setItem(RESOURCE_ID_KEY, resourceId)
  return resourceId
}

export function getSelectedThreadId(
  storage: Storage = window.localStorage,
): string | null {
  return storage.getItem(SELECTED_THREAD_ID_KEY)
}

export function setSelectedThreadId(
  threadId: string | null,
  storage: Storage = window.localStorage,
): void {
  if (threadId === null) {
    storage.removeItem(SELECTED_THREAD_ID_KEY)
    return
  }
  storage.setItem(SELECTED_THREAD_ID_KEY, threadId)
}
