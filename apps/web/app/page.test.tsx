import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import Home from './page'

vi.mock('@/components/chat/conversation-workspace', () => ({
  ConversationWorkspace: () => <div>Conversation workspace</div>,
}))

describe('chat page', () => {
  it('mounts the complete conversation workspace', async () => {
    render(<Home />)

    expect(
      await screen.findByText('Conversation workspace'),
    ).toBeInTheDocument()
  })
})
