import { StrictMode } from 'react'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { MermaidProvider } from './provider'
import { MermaidBlock } from './block'
import { renderDiagram } from './engine'
const settings = vi.hoisted(() => ({ resolvedTheme: 'light' }))
vi.mock('next-themes', () => ({ useTheme: () => settings }))
vi.mock('./engine', () => ({
  renderDiagram: vi.fn(async () => ({ svg: '<svg/>', width: 100, height: 40 })),
}))
it('reuses memory on remount and only generates the requested theme', async () => {
  const scope = {
    origin: 'test',
    userId: 'a',
    signal: new AbortController().signal,
    kind: 'member' as const,
    epoch: 1,
  }
  const view = (show = true) => (
    <StrictMode>
      <MermaidProvider scope={scope}>
        {show && <MermaidBlock source="graph TD;A-->B" complete />}
      </MermaidProvider>
    </StrictMode>
  )
  const { rerender } = render(view())
  await screen.findByRole('img')
  fireEvent.click(screen.getByRole('button', { name: '放大查看' }))
  await screen.findByRole('dialog')
  rerender(view(false))
  rerender(view())
  expect(screen.getByRole('img')).toBeInTheDocument()
  expect(screen.queryByRole('status')).toBeNull()
  expect(renderDiagram).toHaveBeenCalledTimes(1)
  settings.resolvedTheme = 'dark'
  rerender(view())
  await waitFor(() => expect(renderDiagram).toHaveBeenCalledTimes(2))
  settings.resolvedTheme = 'light'
  rerender(view())
  expect(screen.getByRole('img')).toBeInTheDocument()
  expect(renderDiagram).toHaveBeenCalledTimes(2)
})
