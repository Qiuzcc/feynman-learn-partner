const frames = [
  ['listening', '合上笔记，试着用自己的话讲给 AI 听。'],
  ['partial', '边讲边看字幕，第一年的利息都是 5 元。'],
  ['transcript', '第二年分别是 5 元和 5.25 元。你能解释差距吗？'],
  ['segment', '结束本段，核对转写。有识别错误时可以修正。'],
  ['assessment', '提交评估后，等待 AI 分析这次讲解。'],
  ['report', '报告指出遗漏的原因：第一年的 5 元利息也产生了利息。'],
] as const
const assets = import.meta.glob<string>('./media/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})
const initial = 2
const last = frames.length - 1

export function mountDemo(root: HTMLElement) {
  const events = new AbortController()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const controls = root.querySelector('figcaption')!
  const play = root.querySelector<HTMLButtonElement>('#play')!
  const prev = root.querySelector<HTMLButtonElement>('#prev')!
  const next = root.querySelector<HTMLButtonElement>('#next')!
  const retry = root.querySelector<HTMLButtonElement>('#retry')!
  const caption = root.querySelector('#caption')!
  const zoom = document.querySelector('dialog')!
  const shots = document.querySelectorAll<HTMLButtonElement>('.shot')
  play.hidden = controls.hidden = false
  let poster = true
  let index = initial
  let playing = false
  let ready = false
  let timer: number | undefined
  let image = root.querySelector('img')!
  function refresh() {
    window.clearTimeout(timer)
    caption.textContent =
      index + 1 + ' / ' + frames.length + '　' + frames[index]![1]
    prev.disabled = index === 0
    next.disabled = index === last
    play.textContent = playing
      ? 'Ⅱ　暂停演示'
      : index === last
        ? '↻　再看一次'
        : poster
          ? '▶　播放复述示例'
          : '▶　继续播放'
    if (playing && ready)
      timer = window.setTimeout(() => show(index + 1, true), 3200)
  }
  function observe(img: HTMLImageElement) {
    function finish(ok: boolean) {
      if (image !== img || events.signal.aborted) return
      ready = ok
      retry.hidden = ok
      if (!ok) playing = false
      refresh()
    }
    img.onload = () => finish(true)
    img.onerror = () => finish(false)
    if (img.complete) finish(img.naturalWidth > 0)
  }
  function show(at: number, auto = false) {
    const frame = frames[at]
    if (!frame) return
    poster = false
    index = at
    playing = auto && index < last
    ready = false
    retry.hidden = true
    const [name, description] = frame
    const replacement = new Image(1080, 720)
    replacement.alt = description
    replacement.src = assets['./media/' + name + '.webp']!
    image.replaceWith(replacement)
    image = replacement
    refresh()
    observe(image)
  }
  function bind(el: Element, action: () => void) {
    el.addEventListener('click', action, { signal: events.signal })
  }
  for (const shot of shots) {
    shot.disabled = false
    bind(shot, () => {
      playing = false
      refresh()
      const selected = shot.querySelector('img')!
      const name =
        shot.closest('section') === root
          ? frames[index]![0]
          : shot.closest('section')!.id
      const large = zoom.querySelector('img')!
      const mobile = matchMedia('(max-width: 680px)').matches
      zoom.classList.toggle('mobile', mobile)
      large.src = mobile
        ? assets['./media/' + name + '-mobile.webp']!
        : selected.src
      large.alt = selected.alt
      zoom.showModal()
    })
  }
  bind(zoom, () => zoom.close())
  bind(document.getElementById('tour')!, () => {
    show(0, !reduced.matches)
  })
  bind(prev, () => show(index - 1))
  bind(next, () => show(index + 1))
  bind(retry, () => show(index))
  bind(play, () => {
    if (poster || index === last || !retry.hidden) {
      show(poster || index === last ? 0 : index, true)
      return
    }
    playing = !playing
    refresh()
  })
  refresh()
  observe(image)
  return () => {
    events.abort()
    window.clearTimeout(timer)
    play.hidden = controls.hidden = retry.hidden = true
    for (const shot of shots) shot.disabled = true
  }
}
