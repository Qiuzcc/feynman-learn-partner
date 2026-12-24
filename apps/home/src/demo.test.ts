// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest'
import { mountDemo } from './demo'
import html from '../index.html?raw'
const image = () => document.querySelector<HTMLImageElement>('#demo img')!
const click = (id: string) => document.getElementById(id)!.click()
const load = () => image().dispatchEvent(new Event('load'))
const tick = () => vi.advanceTimersByTime(10000)
let cleanup: () => void
function setup(reduced = false) {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  document.body.innerHTML = new DOMParser().parseFromString(
    html,
    'text/html',
  ).body.innerHTML
  cleanup = mountDemo(document.querySelector('#demo')!)
}
afterEach(() => {
  cleanup?.()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
it('starts still, waits for each load, pauses, stops at the report and replays', () => {
  setup()
  tick()
  expect(image().src).toContain('transcript')
  click('tour')
  tick()
  expect(image().src).toContain('listening')
  load()
  click('play')
  tick()
  expect(image().src).toContain('listening')
  click('play')
  for (const frame of [
    'partial',
    'transcript',
    'segment',
    'assessment',
    'report',
  ]) {
    tick()
    expect(image().src).toContain(frame)
    load()
  }
  tick()
  expect(image().src).toContain('report')
  click('play')
  expect(image().src).toContain('listening')
})
it('ignores old frames, recovers from failure and cleans up', () => {
  setup()
  click('tour')
  const old = image()
  click('next')
  old.dispatchEvent(new Event('load'))
  tick()
  expect(image().src).toContain('partial')
  image().dispatchEvent(new Event('error'))
  expect(document.querySelector('#retry')?.hasAttribute('hidden')).toBe(false)
  click('retry')
  load()
  expect(image().src).toContain('partial')
  click('prev')
  expect(document.querySelector<HTMLButtonElement>('#prev')!.disabled).toBe(
    true,
  )
  click('tour')
  load()
  cleanup()
  tick()
  expect(image().src).toContain('listening')
})
it('keeps reduced motion manual', () => {
  setup(true)
  click('tour')
  load()
  tick()
  expect(image().src).toContain('listening')
  click('next')
  load()
  tick()
  expect(image().src).toContain('partial')
  click('prev')
  expect(image().src).toContain('listening')
})
it('starts the voice sequence from the beginning when playing the poster', () => {
  setup()
  click('play')
  expect(image().src).toContain('listening')
})

it('keeps both earlier screenshots in place and pauses while inspecting a frame', () => {
  setup()
  const shots = document.querySelectorAll<HTMLButtonElement>('.shot')
  expect(shots).toHaveLength(3)
  const dialog = document.querySelector('dialog')!
  dialog.showModal = vi.fn()
  click('tour')
  load()
  shots[2]!.click()
  tick()
  expect(dialog.showModal).toHaveBeenCalled()
  expect(dialog.querySelector('img')!.src).toContain('listening')
  expect(image().src).toContain('listening')
  expect(shots[0]!.querySelector('img')!.src).toContain('chat')
  expect(shots[1]!.querySelector('img')!.src).toContain('note')
})
