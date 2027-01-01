import { LoadingSequence, LoadingSpinner } from './feedback'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createAsyncView } from './async-view'

const Loaded = ({ name }: { name: string }) => <input aria-label={name} />
it('shares the module but never holds on to stale caller props', async () => {
  const pending = Promise.withResolvers<{ default: typeof Loaded }>()
  const load = vi.fn(() => pending.promise)
  const { View, preload } = createAsyncView(load, 'test')
  const request = preload()
  expect(preload()).toBe(request)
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

it('tries again on first visit after an unattended failure', async () => {
  const load = vi
    .fn(async () => ({ default: Loaded }))
    .mockRejectedValueOnce(Error('offline'))
  const { View, preload } = createAsyncView(load, 'test')
  await expect(preload()).rejects.toThrow('offline')
  render(<View name="current" />)
  expect(await screen.findByLabelText('current')).toBeVisible()
  expect(load).toHaveBeenCalledTimes(2)
})

it('keeps a failed foreground join local until the user retries', async () => {
  const pending = Promise.withResolvers<{ default: typeof Loaded }>()
  const load = vi
    .fn(async () => ({ default: Loaded }))
    .mockReturnValueOnce(pending.promise)
  const { View, preload } = createAsyncView(load, 'test')
  const request = preload()
  render(<View name="current" />)
  pending.reject(Error('offline'))
  await expect(request).rejects.toThrow()
  await screen.findByRole('alert')
  expect(load).toHaveBeenCalledTimes(1)
  await preload()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  expect(await screen.findByLabelText('current')).toBeVisible()
  expect(load).toHaveBeenCalledTimes(2)
})

it('全屏入口加载失败后提供刷新入口并允许用户取消', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    const { View } = createAsyncView(
      async () => {
        throw new Error('offline')
      },
      'test',
      'startup',
    )
    render(<View />)
    fireEvent.click(await screen.findByRole('button', { name: '刷新页面' }))
    expect(confirm).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert')).toBeVisible()
  } finally {
    confirm.mockRestore()
  }
})

it('starts loading immediately but waits 200ms before showing feedback', async () => {
  vi.useFakeTimers()
  try {
    const pending = Promise.withResolvers<{ default: typeof Loaded }>()
    const load = vi.fn(() => pending.promise)
    const { View } = createAsyncView(load, 'test')
    render(<View name="current" />)
    await act(() => vi.advanceTimersByTimeAsync(199))
    expect(load).toHaveBeenCalledOnce()
    expect(screen.queryByRole('status')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByRole('status')).toBeVisible()
    await act(async () => pending.resolve({ default: Loaded }))
    expect(screen.queryByRole('status')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('shares the delay across consecutive loading stages and resets on navigation', async () => {
  vi.useFakeTimers()
  try {
    const stage = (id: string, label: string) => (
      <LoadingSequence key={id}>
        <LoadingSpinner key={label} label={label} />
      </LoadingSequence>
    )
    const view = render(stage('a', 'data'))
    await act(() => vi.advanceTimersByTimeAsync(150))
    view.rerender(stage('a', 'module'))
    await act(() => vi.advanceTimersByTimeAsync(50))
    expect(screen.getByRole('status')).toHaveTextContent('module')
    view.rerender(stage('a', 'editor'))
    expect(screen.getByRole('status')).toHaveTextContent('editor')
    view.rerender(stage('b', 'data'))
    expect(screen.queryByRole('status')).toBeNull()
    view.unmount()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
