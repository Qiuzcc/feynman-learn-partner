import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import {
  MessageMinimapPreview,
  MessageMinimapTrack,
  type MessageMinimapTrackProps,
} from './message-minimap.aui'

const bars = [
  { id: 'u1', turnIndex: 0, messageIndex: 0, turnCount: 1 },
  { id: 'u2', turnIndex: 1, messageIndex: 2, turnCount: 1 },
  { id: 'u3', turnIndex: 2, messageIndex: 4, turnCount: 1 },
]

function trackProps(
  overrides: Partial<MessageMinimapTrackProps> = {},
): MessageMinimapTrackProps {
  return {
    bars,
    selectedId: null,
    onSelect: vi.fn(),
    onPreview: vi.fn(),
    onPreviewClose: vi.fn(),
    ...overrides,
  }
}

describe('MessageMinimapTrack', () => {
  it('renders one button per bar and selects by message index', () => {
    const onSelect = vi.fn()
    const { getAllByRole } = render(
      <MessageMinimapTrack {...trackProps({ onSelect, selectedId: 'u2' })} />,
    )

    const buttons = getAllByRole('button')
    expect(buttons).toHaveLength(3)
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(buttons[1]!)
    expect(onSelect).toHaveBeenCalledWith(2)
  })

  it('keeps button identity when equivalent bars are recreated', () => {
    const { getAllByRole, rerender } = render(
      <MessageMinimapTrack {...trackProps()} />,
    )
    const first = getAllByRole('button')[0]

    rerender(
      <MessageMinimapTrack
        {...trackProps({ bars: bars.map(bar => ({ ...bar })) })}
      />,
    )

    expect(getAllByRole('button')[0]).toBe(first)
  })

  it('keeps the selected button after earlier turns are prepended', () => {
    const { getAllByRole, rerender } = render(
      <MessageMinimapTrack {...trackProps({ selectedId: 'u1' })} />,
    )

    rerender(
      <MessageMinimapTrack
        {...trackProps({
          bars: [
            { id: 'u0', turnIndex: 0, messageIndex: 0, turnCount: 1 },
            ...bars.map(bar => ({ ...bar, turnIndex: bar.turnIndex + 1 })),
          ],
          selectedId: 'u1',
        })}
      />,
    )

    const selected = getAllByRole('button').filter(
      button => button.getAttribute('aria-pressed') === 'true',
    )
    expect(selected).toHaveLength(1)
    expect(selected[0]?.getAttribute('data-turn-id')).toBe('u1')
  })

  it('requests a preview on hover and focus', () => {
    const onPreview = vi.fn()
    const { getAllByRole } = render(
      <MessageMinimapTrack {...trackProps({ onPreview })} />,
    )
    const button = getAllByRole('button')[0]!

    fireEvent.mouseEnter(button)
    fireEvent.focus(button)

    expect(onPreview).toHaveBeenCalledTimes(2)
    expect(onPreview).toHaveBeenCalledWith(bars[0])
  })
})

describe('MessageMinimapPreview', () => {
  it('renders only the user summary and model summary blocks', () => {
    const { container } = render(
      <MessageMinimapPreview
        userSummary="用户摘要"
        modelSummary="模型摘要"
        top={12}
        onClose={vi.fn()}
      />,
    )

    expect(container.firstElementChild?.children).toHaveLength(2)
    expect(container.querySelectorAll('hr, [data-preview-label]')).toHaveLength(
      0,
    )
  })
})
