import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

configure({ reactStrictMode: true })

afterEach(() => {
  cleanup()
})

class TestResizeObserver implements ResizeObserver {
  constructor(_callback: ResizeObserverCallback) {}

  observe(_target: Element): void {}
  unobserve(_target: Element): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver = TestResizeObserver

if (!window.matchMedia) {
  window.matchMedia = query => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })
}

Element.prototype.scrollIntoView = () => {}

// jsdom 不执行动画，Base UI ScrollArea 测量滚动条时会查询正在运行的动画。
Element.prototype.getAnimations ??= () => []

// jsdom 没有布局：react-resizable-panels 在 pointerdown 时按矩形判定命中的分隔条并
// 把焦点交给它，而零尺寸下任何 pointerdown 都会被判为命中，导致 userEvent.type
// 打不进输入框。真实浏览器有布局，不会这样，这里让分隔条不抢焦点。
const nativeFocus = HTMLElement.prototype.focus
HTMLElement.prototype.focus = function patchedFocus(
  this: HTMLElement,
  options?: FocusOptions,
) {
  if (this.getAttribute('role') === 'separator') return
  nativeFocus.call(this, options)
}

// jsdom lacks SVG text measurement.
if (!('getComputedTextLength' in SVGElement.prototype))
  Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
    configurable: true,
    value: () => 30,
  })
