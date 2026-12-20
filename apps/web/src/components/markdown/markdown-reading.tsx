const normalize = (value: string) => value.trim().replace(/\s+/g, ' ')

export function matchesTitle(first: Element | null, title: string) {
  return (
    !!first &&
    /^H[1-6]$/.test(first.tagName) &&
    normalize(first.textContent ?? '') === normalize(title)
  )
}

export function firstContent(body: Element) {
  return (
    Array.from(body.children).find(
      el =>
        !el.matches('.ProseMirror-widget,.prosemirror-virtual-cursor') &&
        !(
          el.matches('p') &&
          !el.textContent?.trim() &&
          !el.querySelector('img,[data-type]')
        ),
    ) ?? null
  )
}

// Crepe renders HTML as non-editable text atoms. Only decorate their presentation:
// never replace the atom, interpret the HTML or send a transaction to the editor.
function disclosure(atom: HTMLElement, text: string) {
  const label = '图片识别文字'
  const expand = (open: boolean) => {
    atom.setAttribute('aria-expanded', String(open))
    atom.setAttribute('aria-label', open ? label + '，' + text : label)
  }
  const toggle = () => expand(atom.getAttribute('aria-expanded') !== 'true')
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggle()
    }
  }
  atom.dataset.ocr = text
  atom.tabIndex = 0
  atom.setAttribute('role', 'button')
  expand(false)
  atom.addEventListener('click', toggle)
  atom.addEventListener('keydown', key)
  return () => {
    atom.removeEventListener('click', toggle)
    atom.removeEventListener('keydown', key)
    for (const name of [
      'role',
      'tabindex',
      'aria-label',
      'aria-expanded',
      'data-ocr',
    ])
      atom.removeAttribute(name)
  }
}

function decorate(
  body: Element,
  title: string,
  onMatch?: (value: boolean) => void,
) {
  const dispose: Array<() => void> = []
  const hide = (node: Element) => {
    node.setAttribute('hidden', '')
    dispose.push(() => node.removeAttribute('hidden'))
  }
  const first = firstContent(body)
  const matched = matchesTitle(first, title)
  onMatch?.(matched)
  if (first && matched) hide(first)
  for (const paragraph of body.querySelectorAll(
    'p:has(span[data-type="html"])',
  )) {
    const fonts: HTMLElement[] = []
    for (const atom of paragraph.querySelectorAll<HTMLElement>(
      'span[data-type="html"]',
    )) {
      const raw = atom.dataset.value ?? ''
      const note =
        /^<!--\s*这是一张图片[，,]\s*ocr\s*内容为\s*[:：]?\s*([\s\S]*?)\s*-->$/i.exec(
          raw,
        )
      if (note?.[1] && paragraph.textContent?.trim() === raw) {
        dispose.push(disclosure(atom, note[1]))
      } else if (
        /^<font(?:\s+style\s*=\s*(?:"[^"]*"|'[^']*'))?\s*>$/i.test(raw)
      ) {
        fonts.push(atom)
      } else if (/^<\/font\s*>$/i.test(raw)) {
        const open = fonts.pop()
        if (open) {
          hide(open)
          hide(atom)
        }
      }
    }
  }
  return () => dispose.forEach(undo => undo())
}

export function observeReading(
  root: HTMLElement,
  title: string,
  onMatch?: (value: boolean) => void,
) {
  let undo: (() => void) | undefined
  const sync = () => {
    const body = root.querySelector('.milkdown > .ProseMirror')
    if (!body) return
    undo?.()
    undo = decorate(body, title, onMatch)
  }
  const observer = new MutationObserver(changes => {
    if (
      changes.some(
        change =>
          change.target === root ||
          (change.target instanceof Element &&
            change.target.matches('.milkdown, .ProseMirror')),
      )
    )
      sync()
  })
  observer.observe(root, { childList: true, subtree: true })
  sync()
  return () => {
    observer.disconnect()
    undo?.()
  }
}
