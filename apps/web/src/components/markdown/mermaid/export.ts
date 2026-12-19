import type { Diagram } from './cache'

export function svgBlob(diagram: Diagram) {
  return new Blob([diagram.svg], { type: 'image/svg+xml;charset=utf-8' })
}
async function rasterize(diagram: Diagram) {
  const url = URL.createObjectURL(svgBlob(diagram))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const { width, height } = diagram
    const scale = Math.min(
      2,
      8192 / Math.max(width, height),
      Math.sqrt(16_000_000 / (width * height)),
    )
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Canvas unavailable')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        b => (b ? resolve(b) : reject(Error('PNG export failed'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function downloadDiagram(
  format: 'mmd' | 'svg' | 'png',
  source: string,
  diagram?: Diagram,
) {
  let blob: Blob
  if (format === 'mmd')
    blob = new Blob([source], { type: 'text/plain;charset=utf-8' })
  else {
    if (!diagram) throw Error('No diagram')
    blob = format === 'png' ? await rasterize(diagram) : svgBlob(diagram)
  }
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = 'diagram.' + format
  try {
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
