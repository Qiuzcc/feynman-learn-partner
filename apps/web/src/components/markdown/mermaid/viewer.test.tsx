import { render, screen, fireEvent } from '@testing-library/react'
import { it, expect, vi } from 'vitest'
import { DiagramViewer } from './viewer'
import { WorkspaceMask } from '@/components/workspace/workspace-mask'
it('keeps inline wheel native and releases overlays on masking', async () => {
  vi.spyOn(URL, 'revokeObjectURL')
  const value = { svg: '<svg/>', width: 40, height: 20 }
  const view = (masked: boolean) => (
    <WorkspaceMask.Provider value={masked}>
      <DiagramViewer source="A" diagram={value} onActivate={vi.fn()} />
    </WorkspaceMask.Provider>
  )
  const { rerender, unmount } = render(view(false))
  const img = screen.getByRole('img')
  expect(fireEvent.wheel(img, { deltaY: 100 })).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '放大查看' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  rerender(view(true))
  rerender(view(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(img).toBeInTheDocument()
  unmount()
  expect(URL.revokeObjectURL).toHaveBeenCalled()
})
