import { expect, it, vi } from 'vitest'
import {
  observeMermaidHosts,
  renderMermaidMarker,
  type MermaidHost,
} from './mermaid-host'

it('keeps diagram source inert and leaves other languages to Crepe', () => {
  const code = '<img src=x onerror="alert(1)"> & ```'
  expect(renderMermaidMarker('ts', code)).toBeNull()
  expect(renderMermaidMarker('latex', code)).toBeNull()
  const marker = renderMermaidMarker(' MERMAID ', code)!
  expect(marker.textContent).toBe(code)
  expect(marker.children).toHaveLength(0)
  expect(renderMermaidMarker('mermaid', '')).not.toBeNull()
})

it('tracks identical blocks independently and discards replaced and detached previews', async () => {
  const root = document.createElement('div')
  const block = document.createElement('div')
  block.className = 'milkdown-code-block'
  block.innerHTML =
    '<div class="codemirror-host hidden"></div><div class="preview-panel"><div class="preview"></div></div>'
  block.querySelector('.preview')!.append(renderMermaidMarker('mermaid', 'A')!)
  const twin = block.cloneNode(true) as HTMLElement
  root.append(block, twin)
  let hosts: MermaidHost[] = []
  const publish = vi.fn((next: MermaidHost[]) => {
    hosts = next
  })
  const stop = observeMermaidHosts(root, publish)
  expect(hosts).toHaveLength(2)
  expect(hosts[0].id).not.toBe(hosts[1].id)
  const target = hosts[0].target
  target.append(document.createElement('div'))
  await Promise.resolve()
  expect(publish).toHaveBeenCalledOnce()
  block
    .querySelector('.preview')!
    .replaceChildren(renderMermaidMarker('mermaid', 'B')!)
  twin.remove()
  await Promise.resolve()
  expect(hosts.map(h => h.source)).toEqual(['B'])
  expect(hosts[0].target).toBe(target)
  block.querySelector('.preview')!.replaceChildren()
  await Promise.resolve()
  expect(hosts).toHaveLength(0)
  stop()
  publish.mockClear()
  root.append(twin)
  await Promise.resolve()
  expect(publish).not.toHaveBeenCalled()
})
