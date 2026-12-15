import type { AssistantRuntime } from '@assistant-ui/react'

export function collapseVisibleThreadPath(runtime: AssistantRuntime): void {
  const messages = runtime.thread.getState().messages
  if (!messages || messages.length === 0) return

  runtime.thread.import({
    headId: messages.at(-1)?.id ?? null,
    messages: messages.map((message, index) => ({
      parentId: index === 0 ? null : (messages[index - 1]?.id ?? null),
      message,
    })),
  })
}
