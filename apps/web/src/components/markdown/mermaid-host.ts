export type MermaidHost = {
  id: number
  target: HTMLElement
  source: string
  editing: boolean
}

export function renderMermaidMarker(language: string, content: string) {
  if (language.trim().toLowerCase() !== 'mermaid') return null
  const marker = document.createElement('span')
  marker.dataset.mermaidSource = ''
  marker.hidden = true
  marker.textContent = content
  return marker
}

export function observeMermaidHosts(
  root: HTMLElement,
  publish: (hosts: MermaidHost[]) => void,
) {
  const markerSelector = '.preview > [data-mermaid-source]'
  const hosts = new Map<HTMLElement, MermaidHost>()
  let serial = 0

  function sync(block: HTMLElement) {
    const previous = hosts.get(block)
    const marker = root.contains(block)
      ? block.querySelector<HTMLElement>(markerSelector)
      : null
    const code = block.querySelector('.codemirror-host')
    if (!marker || !code) {
      if (!previous) return false
      previous.target.remove()
      hosts.delete(block)
      return true
    }

    // 只在 Mermaid 首次显示或返回只读时收起源码，保留 LaTeX 自己的默认值。
    const editing = !code.classList.contains('hidden')
    const readOnly = root.hasAttribute('data-readonly')
    if (editing && (!previous || readOnly)) {
      block.querySelector<HTMLButtonElement>('.preview-toggle-button')?.click()
    }
    const source = marker.textContent ?? ''
    const target = previous?.target ?? document.createElement('div')
    // PreviewPanel 每次更新都清洗并覆盖 .preview 的内容，Portal 必须挂在它旁边。
    const preview = marker.parentElement!
    if (target.parentElement !== preview.parentElement) {
      target.dataset.mermaidHost = ''
      preview.after(target)
    } else if (previous?.source === source && previous.editing === editing) {
      return false
    }
    hosts.set(block, { id: previous?.id ?? ++serial, target, source, editing })
    return true
  }

  const observer = new MutationObserver(records => {
    const blocks = new Set<HTMLElement>()
    for (const { target, addedNodes, removedNodes, type } of records) {
      if (!(target instanceof HTMLElement)) continue
      if (target === root && type === 'attributes') {
        hosts.forEach((_, block) => blocks.add(block))
        continue
      }
      if (type === 'attributes' && !target.matches('.codemirror-host')) continue
      if (target.closest('[data-mermaid-host], .cm-editor')) continue
      const block = target.closest<HTMLElement>('.milkdown-code-block')
      if (block) {
        blocks.add(block)
        continue
      }
      for (const node of [...addedNodes, ...removedNodes]) {
        if (!(node instanceof HTMLElement)) continue
        if (node.matches('.milkdown-code-block')) blocks.add(node)
        node
          .querySelectorAll<HTMLElement>('.milkdown-code-block')
          .forEach(el => blocks.add(el))
      }
    }
    let changed = false
    for (const block of blocks) if (sync(block)) changed = true
    if (changed) publish([...hosts.values()])
  })
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributeFilter: ['class', 'data-readonly'],
  })
  root.querySelectorAll<HTMLElement>('.milkdown-code-block').forEach(sync)
  if (hosts.size) publish([...hosts.values()])
  return () => {
    observer.disconnect()
    for (const host of hosts.values()) host.target.remove()
    hosts.clear()
  }
}
