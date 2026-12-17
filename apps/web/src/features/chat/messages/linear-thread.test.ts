import type { AssistantRuntime } from '@assistant-ui/react'
import { describe, expect, it, vi } from 'vitest'

import { collapseVisibleThreadPath } from './linear-thread'

describe('collapseVisibleThreadPath', () => {
  it('imports the visible messages as a single linear branch', () => {
    const messages = [
      { id: 'u1', role: 'user', content: [] },
      { id: 'a1', role: 'assistant', content: [] },
      { id: 'u2', role: 'user', content: [] },
      { id: 'a2', role: 'assistant', content: [] },
    ]
    const importRepository = vi.fn()
    const runtime = {
      thread: {
        getState: () => ({ messages }),
        import: importRepository,
      },
    } as unknown as AssistantRuntime

    collapseVisibleThreadPath(runtime)

    expect(importRepository).toHaveBeenCalledWith({
      headId: 'a2',
      messages: [
        { parentId: null, message: messages[0] },
        { parentId: 'u1', message: messages[1] },
        { parentId: 'a1', message: messages[2] },
        { parentId: 'u2', message: messages[3] },
      ],
    })
  })

  it('does not import an empty repository', () => {
    const importRepository = vi.fn()
    const runtime = {
      thread: {
        getState: () => ({ messages: [] }),
        import: importRepository,
      },
    } as unknown as AssistantRuntime

    collapseVisibleThreadPath(runtime)

    expect(importRepository).not.toHaveBeenCalled()
  })
})
