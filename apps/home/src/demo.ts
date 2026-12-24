const frames = [
  ['chat', '从一个问题开始，输入 / 选择「生成知识文档」。'],
  ['note', '查看笔记，比较第二年的计息本金：100 元和 105 元。'],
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
const start = 2
const initial = 4
const last = frames.length - 1

export function mountDemo(root: HTMLElement) {
  const events = new AbortController()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const controls = document.createElement('div')
  controls.className = 'controls'
  controls.innerHTML =
    '<button id="prev" aria-label="上一步">‹</button><button id="play">播放</button><button id="next" aria-label="下一步">›</button>'
  const tabs = document.createElement('div')
  tabs.className = 'tabs'
  tabs.innerHTML =
    '<button id="chat">01　对话学习</button><button id="note">02　知识笔记</button><button id="voice">03　语音复述</button>'
  const retry = document.createElement('button')
  retry.id = 'retry'
  retry.textContent = '图片未加载，点击重试'
  retry.hidden = true
  root.prepend(tabs)
  root.querySelector('figcaption')!.append(controls)
  root.querySelector('figure')!.after(retry)
  const caption = root.querySelector<HTMLElement>('#caption')!
  caption.setAttribute('aria-live', 'polite')
  const play = controls.querySelector('button#play')!
  const prev = controls.querySelector<HTMLButtonElement>('#prev')!
  const next = controls.querySelector<HTMLButtonElement>('#next')!
  let poster = true
  let index = initial
  let playing = false
  let ready = false
  let timer: number | undefined
  let picture = root.querySelector('picture')!
  function refresh() {
    window.clearTimeout(timer)
    tabs
      .querySelectorAll('button')
      .forEach((el, i) =>
        el.setAttribute('aria-pressed', String(i === Math.min(index, start))),
      )
    prev.disabled = index === 0
    next.disabled = index === last
    play.textContent = playing ? '暂停' : index === last ? '重播' : '播放'
    if (playing && ready)
      timer = window.setTimeout(() => show(index + 1, true), 3200)
  }
  function observe(target: HTMLPictureElement) {
    const img = target.querySelector('img')!
    function finish(ok: boolean) {
      if (picture !== target || events.signal.aborted) return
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
    caption.textContent = description
    const replacement = document.createElement('picture')
    const source = document.createElement('source')
    source.media = '(max-width: 680px)'
    source.srcset = assets['./media/' + name + '-mobile.webp']!
    const img = new Image(1080, 720)
    img.alt = description
    replacement.append(source, img)
    img.src = assets['./media/' + name + '.webp']!
    picture.replaceWith(replacement)
    picture = replacement
    refresh()
    observe(picture)
  }
  function bind(el: Element, action: () => void) {
    el.addEventListener('click', action, { signal: events.signal })
  }
  tabs.querySelectorAll('button').forEach((button, i) =>
    bind(button, () => {
      show(i === start ? initial : i)
      poster = i === start
    }),
  )
  bind(document.getElementById('tour')!, () => {
    show(start, !reduced.matches)
  })
  bind(prev, () => show(index - 1))
  bind(next, () => show(index + 1))
  bind(retry, () => show(index))
  bind(play, () => {
    if (poster || index === last || !retry.hidden) {
      show(poster || index === last ? start : index, true)
      return
    }
    playing = !playing
    refresh()
  })
  refresh()
  observe(picture)
  return () => {
    events.abort()
    window.clearTimeout(timer)
    tabs.remove()
    controls.remove()
    retry.remove()
  }
}
