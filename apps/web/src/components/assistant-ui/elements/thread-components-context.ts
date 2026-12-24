import {
  type MessagePrimitive,
  type ToolCallMessagePartComponent,
} from '@assistant-ui/react'

import {
  createContext,
  type ComponentType,
  type PropsWithChildren,
  type ReactNode,
} from 'react'

export type ThreadGroupPart = MessagePrimitive.GroupedParts.GroupPart

/**
 * Optional component overrides for the thread. `AssistantMessage` and
 * `Welcome` replace whole sections; the message slots override tool calls,
 * part groups, and the pending indicator. Tool UIs registered
 * by name (toolkit `render`, `useAssistantDataUI`) take precedence over
 * `ToolFallback`. When `TaskGroup` is set, tool calls that carry a nested
 * conversation and have no registered UI render through it instead of the
 * tool group; without it they render like any other tool call.
 * `composerExtra` renders in the composer's action row beside the attach
 * button. `ComposerContextUsage` renders at the end of that row, before the
 * dictation and send controls.
 */
export type ThreadComponents = {
  Mermaid?: ComponentType<{
    source: string
    complete: boolean
    scrolling?: boolean
    overscanPx?: number
  }>
  AssistantMessage?: ComponentType | undefined
  Welcome?: ComponentType | undefined
  Indicator?: ComponentType | undefined
  ToolFallback?: ToolCallMessagePartComponent | undefined
  ProcessGroup?:
    ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>> | undefined
  ToolGroup?:
    ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>> | undefined
  ReasoningGroup?:
    ComponentType<PropsWithChildren<{ group: ThreadGroupPart }>> | undefined
  TaskGroup?: ComponentType<{ group: ThreadGroupPart }> | undefined
  ComposerNotice?: ComponentType<{ focusInput: () => void }>
  composerExtra?: ReactNode
  ComposerContextUsage?: ComponentType<{ disabled: boolean }> | undefined
  ExchangeTail?: ComponentType<{ messageId: string | null }> | undefined
}

export const EMPTY_COMPONENTS: ThreadComponents = {}

export const ThreadComponentsContext =
  createContext<ThreadComponents>(EMPTY_COMPONENTS)
