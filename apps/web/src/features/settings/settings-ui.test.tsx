import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { SettingsActions } from './settings-ui'

it('keeps recovery separate from form submission and announces feedback once', async () => {
  const user = userEvent.setup()
  const submit = vi.fn(e => e.preventDefault())
  const reset = vi.fn()
  render(
    <form onSubmit={submit}>
      <SettingsActions
        feedback={<p role="alert">{'错误'.repeat(80)}</p>}
        secondary={
          <button type="button" onClick={reset}>
            取消
          </button>
        }
        primary={<button type="submit">提交</button>}
      />
    </form>,
  )
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  const [cancel, save] = screen.getAllByRole('button')
  await user.click(cancel!)
  expect(reset).toHaveBeenCalledOnce()
  expect(submit).not.toHaveBeenCalled()
  await user.click(save!)
  expect(submit).toHaveBeenCalledOnce()
})
