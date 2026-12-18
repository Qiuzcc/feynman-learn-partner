import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { ContextUsageIndicator } from './context-usage.aui'
import { ImageZoom } from './image'
import { ThreadHarness } from './test/thread-harness'

const components = {
  Welcome: () => <ImageZoom src="/sample.png">预览</ImageZoom>,
  ComposerContextUsage: () => (
    <ContextUsageIndicator
      signal={new AbortController().signal}
      contextUsageLimit={128_000}
      onCompact={async () => 'empty'}
    />
  ),
}

it('hides the usage panel and trigger when overlays are disabled', async () => {
  const user = userEvent.setup()
  const { rerender } = render(
    <ThreadHarness initialMessages={[]} components={components} />,
  )
  await user.click(screen.getByRole('button', { name: /上下文用量/ }))
  expect(screen.getByRole('meter')).toBeInTheDocument()

  rerender(
    <ThreadHarness
      initialMessages={[]}
      components={components}
      overlaysDisabled
    />,
  )
  expect(screen.queryByRole('meter')).toBeNull()
  expect(screen.queryByRole('button', { name: /上下文用量/ })).toBeNull()

  rerender(<ThreadHarness initialMessages={[]} components={components} />)
  expect(screen.getByRole('meter')).toBeInTheDocument()
})

it('hides the zoom preview and releases scroll lock while overlays are disabled', async () => {
  const user = userEvent.setup()
  const overflow = document.body.style.overflow
  const { rerender } = render(
    <ThreadHarness initialMessages={[]} components={components} />,
  )
  await user.click(screen.getByRole('button', { name: '点击放大图片' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(document.body.style.overflow).toBe('hidden')

  rerender(
    <ThreadHarness
      initialMessages={[]}
      components={components}
      overlaysDisabled
    />,
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe(overflow)

  rerender(<ThreadHarness initialMessages={[]} components={components} />)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})
