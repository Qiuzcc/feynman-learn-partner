import type { Request, Diagram } from './cache'
import { validateSvg } from './svg'
const loadMermaid = () => import('mermaid')
export async function preloadMermaid(): Promise<void> {
  await loadMermaid()
}

let serial = 0
// The runtime holds the shared engine slot across initialization and rendering.
export async function renderDiagram(input: Request): Promise<Diagram> {
  const { default: mermaid } = await loadMermaid()
  mermaid.initialize({
    theme: input.theme === 'dark' ? 'dark' : 'default',
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    suppressErrorRendering: true,
    secure: [
      'secure',
      'securityLevel',
      'startOnLoad',
      'maxTextSize',
      'suppressErrorRendering',
      'maxEdges',
      'htmlLabels',
      'theme',
      'dompurifyConfig',
      'themeCSS',
    ],
  })
  const { svg } = await mermaid.render('diagram-' + ++serial, input.source)
  const result = validateSvg(svg)
  if (!result) throw Error('Invalid diagram')
  return result
}
