import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ThreadWelcome } from './thread.aui'
import { KNOWLEDGE_DOC_COMMAND_LABEL } from './slash-command.aui'

describe('ThreadWelcome', () => {
  it('renders the learning flow with the slash command capsule', () => {
    render(<ThreadWelcome />)

    const flow = screen.getByRole('list', { name: '使用流程' })
    expect(within(flow).getByText('提问')).toBeInTheDocument()
    expect(within(flow).getByText('费曼复述')).toBeInTheDocument()
    expect(
      within(flow).getByText(`/${KNOWLEDGE_DOC_COMMAND_LABEL}`),
    ).toBeInTheDocument()
  })
})