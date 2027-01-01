import { useEffect, useMemo } from 'react'
import type { ChatRuntimeRegistry } from './runtime-store'
export type { ChatRuntimeRecord, ChatRuntimeRegistry } from './runtime-store'
import { useStore } from 'zustand'
import { createRuntimeStore, MAX_CONCURRENT_RUNS } from './runtime-store'
export { MAX_CONCURRENT_RUNS }
export const RUN_LIMIT_MESSAGE = `已有 ${MAX_CONCURRENT_RUNS} 个会话正在生成，请稍候`

export function useRuntimeStore(signal?: AbortSignal) {
  const store = useMemo(() => createRuntimeStore(signal), [signal])
  useEffect(() => store.mount(), [store])
  return store
}
export function useChatRuntimeRegistry(
  signal?: AbortSignal,
): ChatRuntimeRegistry {
  return useStore(useRuntimeStore(signal))
}
