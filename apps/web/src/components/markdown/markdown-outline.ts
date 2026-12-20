import { firstContent, matchesTitle } from './markdown-reading'

export type MarkdownHeading = {
  key: string
  level: number
  text: string
  element: HTMLElement
}

export function observeHeadings(
  root: HTMLElement,
  emit: (items: MarkdownHeading[]) => void,
  title?: string,
) {
  const keys = new WeakMap<HTMLElement, string>()
  let id = 0
  let frame = 0
  let previous: MarkdownHeading[] | undefined
  function update() {
    frame = 0
    const body = root.querySelector('.milkdown > .ProseMirror')
    if (!body) return
    const first = firstContent(body)
    const items: MarkdownHeading[] = []
    for (const node of body.children) {
      if (!(node instanceof HTMLElement) || !/^H[1-6]$/.test(node.tagName))
        continue
      if (title && first === node && matchesTitle(node, title)) continue
      const text = node.innerText?.trim() || node.textContent?.trim()
      if (!text) continue
      const key = keys.get(node) ?? String(++id)
      keys.set(node, key)
      items.push({
        key,
        text,
        level: Number(node.tagName.slice(1)),
        element: node,
      })
    }
    if (
      previous &&
      previous.length === items.length &&
      items.every(
        (item, i) =>
          previous![i].key === item.key && previous![i].text === item.text,
      )
    )
      return
    previous = items
    emit(items)
  }
  const observer = new MutationObserver(changes => {
    if (frame) return
    const relevant = changes.some(({ target }) => {
      const el = target instanceof Element ? target : target.parentElement
      return (
        el === root ||
        el?.matches('.milkdown,.ProseMirror') ||
        el?.closest('.ProseMirror > :is(h1,h2,h3,h4,h5,h6)')
      )
    })
    if (relevant) frame = requestAnimationFrame(update)
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  })
  update()
  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}
