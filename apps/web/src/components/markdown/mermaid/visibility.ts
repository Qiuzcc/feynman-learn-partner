type Zone = 'visible' | 'near' | 'none'
type Listener = (scrolling: boolean) => void
const containers = new WeakMap<
  EventTarget,
  { listeners: Set<Listener>; moving: boolean; stop: () => void }
>()
function track(root: HTMLElement | Window, listener: Listener) {
  let tracker = containers.get(root)
  if (!tracker) {
    let timer: number | undefined
    const listeners = new Set<Listener>()
    const state = {
      listeners,
      moving: false,
      stop: () => {
        root.removeEventListener('scroll', scroll)
        root.removeEventListener('scrollend', end)
        clearTimeout(timer)
      },
    }
    function set(value: boolean) {
      if (state.moving === value) return
      state.moving = value
      listeners.forEach(fn => fn(value))
    }
    function end() {
      set(false)
    }
    function scroll() {
      set(true)
      if (!('onscrollend' in root)) {
        clearTimeout(timer)
        timer = window.setTimeout(end, 150)
      }
    }
    root.addEventListener('scroll', scroll, { passive: true })
    root.addEventListener('scrollend', end)
    containers.set(root, state)
    tracker = state
  }
  const current = tracker
  current.listeners.add(listener)
  listener(current.moving)
  return () => {
    current.listeners.delete(listener)
    if (!current.listeners.size) {
      current.stop()
      containers.delete(root)
    }
  }
}

export function watchVisibility(
  target: HTMLElement,
  notify: (zone: Zone, scrolling: boolean) => void,
  overscanPx = 300,
) {
  let root = target.parentElement
  while (root && !/auto|scroll/.test(getComputedStyle(root).overflowY))
    root = root.parentElement
  let visible = typeof IntersectionObserver === 'undefined',
    near = false,
    moving = false,
    stopped = false
  function publish() {
    if (!stopped) notify(visible ? 'visible' : near ? 'near' : 'none', moving)
  }
  const unsubscribe = track(root ?? window, value => {
    moving = value
    publish()
  })
  function observe(margin: number) {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      records => {
        const last = records.at(-1)
        if (!last) return
        if (margin) near = last.isIntersecting
        else visible = last.isIntersecting
        publish()
      },
      { root, rootMargin: margin + 'px 0px' },
    )
    observer.observe(target)
    return observer
  }
  const inside = observe(0),
    close = observe(overscanPx)
  return () => {
    stopped = true
    inside?.disconnect()
    close?.disconnect()
    unsubscribe()
  }
}
