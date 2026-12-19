import DOMPurify from 'dompurify'
import type { Diagram } from './cache'

const svgNS = 'http://www.w3.org/2000/svg'
// Check decoded CSS and attributes, never text labels (e.g. a CSS lesson).
const externalReference = /\\|@import|url\s*\((?!\s*['"]?#[\w.:-]+['"]?\s*\))/i
const allowed =
  /^(?:fill(?:-opacity|-rule)?|stroke(?:-width|-opacity|-dasharray|-dashoffset|-linecap|-linejoin)?|color|opacity|font(?:-family|-weight|-size|-style)?|text-anchor|dominant-baseline|alignment-baseline|white-space|visibility|display|marker-(?:end|start|mid)|background-color|paint-order|rx|ry)$/

// Rebuild only drawing declarations. Never copy a stylesheet into the page.
function declarations(style: CSSStyleDeclaration) {
  const values: string[] = []
  for (let i = 0; i < style.length; i++) {
    const key = style[i],
      value = style.getPropertyValue(key)
    if (
      allowed.test(key) &&
      !/[<>{};@\\]|(?:var|env|image|attr|expression)\s*\(/i.test(value)
    )
      values.push(key + ':' + value.trim())
  }
  return values.join(';')
}
function stylesheet(text: string) {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text)
  return Array.from(sheet.cssRules)
    .map(rule => {
      if (!('selectorText' in rule)) return ''
      const { selectorText, style } = rule as CSSStyleRule
      return /^[\w\s.#:>+~,*\-()[\]="']+$/.test(selectorText)
        ? selectorText + '{' + declarations(style) + '}'
        : ''
    })
    .join('\n')
}

export function validateSvg(raw: string): Diagram | null {
  try {
    if (/<!doctype|<\?/i.test(raw)) return null
    const root = new DOMParser().parseFromString(
      raw,
      'image/svg+xml',
    ).documentElement
    if (root.localName !== 'svg' || root.namespaceURI !== svgNS) return null
    const parts = root
      .getAttribute('viewBox')
      ?.trim()
      .split(/[\s,]+/)
      .map(Number)
    if (parts && (parts.length !== 4 || !parts.every(Number.isFinite)))
      return null
    const width =
      parts?.[2] ?? Number(root.getAttribute('width')?.replace(/px$/, ''))
    const height =
      parts?.[3] ?? Number(root.getAttribute('height')?.replace(/px$/, ''))
    if (!(
      width > 0 &&
      height > 0 &&
      Number.isFinite(width) &&
      Number.isFinite(height)
    ))
      return null
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (
        el.namespaceURI !== svgNS ||
        /^(script|foreignObject|animate.*|set|image|iframe|a)$/i.test(
          el.localName,
        )
      )
        return null
      for (const a of Array.from(el.attributes)) {
        if (
          externalReference.test(a.value) ||
          /^on/i.test(a.localName) ||
          (a.localName === 'href' && !/^#[\w.:-]+$/.test(a.value))
        )
          return null
      }
      if (el.localName === 'style') {
        const css = el.textContent ?? ''
        if (externalReference.test(css)) return null
        el.textContent = stylesheet(css)
      }
      if (el.hasAttribute('style'))
        el.setAttribute('style', declarations((el as SVGElement).style))
    }
    root.setAttribute('width', String(width))
    root.setAttribute('height', String(height))
    const safe = DOMPurify.sanitize(
      new XMLSerializer().serializeToString(root),
      {
        USE_PROFILES: { svg: true, svgFilters: true },
        RETURN_DOM_FRAGMENT: true,
      },
    )
    const node = safe?.firstElementChild
    if (!node || node.localName !== 'svg') return null
    const svg = new XMLSerializer().serializeToString(node)
    return svg.startsWith('<svg') ? { svg, width, height } : null
  } catch {
    return null
  }
}
