import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createAsyncView } from './async-view'

const Loaded = ({ name }: { name: string }) => <input aria-label={name} />
it('shares the module but never holds on to stale caller props', async () => {
  const pending = Promise.withResolvers<{ default: typeof Loaded }>()
  const load = vi.fn(() => pending.promise)
  const { View, preload } = createAsyncView(load, 'test')
  const request = preload()
  const first = render(<View name="old" />)
  first.unmount()
  pending.resolve({ default: Loaded })
  await request
  render(<View name="current" />)
  expect(screen.getByRole('textbox', { name: 'current' })).toBeVisible()
  expect(load).toHaveBeenCalledTimes(1)
})
it('allows retry after failed import without resetting its siblings', async () => {
  const load = vi
    .fn(async () => ({ default: Loaded }))
    .mockRejectedValueOnce(Error('offline'))
    .mockRejectedValueOnce(Error('offline'))
  const { View } = createAsyncView(load, 'test')
  render(
    <>
      <input aria-label="draft" />
      <View name="current" />
    </>,
  )
  const draft = screen.getByLabelText('draft')
  fireEvent.change(draft, { target: { value: 'keep' } })
  for (let n = 0; n < 2; n++) {
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
  }
  expect(await screen.findByLabelText('current')).toBeVisible()
  expect(draft).toHaveValue('keep')
  expect(load).toHaveBeenCalledTimes(3)
})

it('uses a single pending import and renders the latest props in every slot', async () => {
  const pending = Promise.withResolvers<{ default: typeof Loaded }>()
  const load = vi.fn(() => pending.promise)
  const { View } = createAsyncView(load, 'test')
  const tree = (name: string) => (
    <>
      <View name="reasoning" />
      <View name={name} />
    </>
  )
  const view = render(tree('partial'))
  view.rerender(tree('final'))
  pending.resolve({ default: Loaded })
  expect(await screen.findByLabelText('final')).toBeVisible()
  expect(screen.getByLabelText('reasoning')).toBeVisible()
  expect(screen.queryByLabelText('partial')).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
})
