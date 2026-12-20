import { useTemplateRef, watch } from 'vue'

const STREAM_FADE_MS = 280
const STREAM_STEPS = 14
let sheet: CSSStyleSheet | undefined

// Each highlight name represents one opacity shared by all concurrent streams.
function registerHighlights() {
  if (sheet) return
  sheet = new CSSStyleSheet()
  const rules = Array.from({ length: STREAM_STEPS }, (_, step) => {
    const progress = (step + 1) / (STREAM_STEPS + 1)
    const opacity = Math.round(100 * progress * (2 - progress))
    return `::highlight(h-stream-${step}) { color: color-mix(in srgb, var(--stream-ink, var(--color-text)) ${opacity}%, transparent); }`
  })
  sheet.replaceSync(rules.join('\n'))
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

/** Fade new text in the stream template ref without changing Vue's text nodes.
 * @param streaming Whether the response is still being generated.
 */
export function useStream(streaming: () => boolean) {
  const root = useTemplateRef<HTMLElement>('stream')
  watch(root, (element, _, cleanup) => {
    if (!element || !streaming() || !globalThis.CSS?.highlights || !globalThis.Highlight || !document.adoptedStyleSheets
      || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return

    registerHighlights()
    let text = ''
    let frame: number | undefined
    const pieces: { start: number, end: number, at: number, range?: StaticRange, name?: string }[] = []
    const methods = {
      clear(piece: typeof pieces[number]) {
        if (!piece.name || !piece.range) return
        const group = CSS.highlights.get(piece.name)
        group?.delete(piece.range)
        if (!group?.size) CSS.highlights.delete(piece.name)
        piece.name = undefined
      },
      paint() {
        frame = undefined
        const now = performance.now()
        for (const piece of pieces) {
          const step = Math.floor((now - piece.at) * STREAM_STEPS / STREAM_FADE_MS)
          const name = 'h-stream-' + step
          if (piece.name === name) continue
          methods.clear(piece)
          if (!piece.range || step >= STREAM_STEPS) continue
          if (!CSS.highlights.has(name)) CSS.highlights.set(name, new Highlight())
          CSS.highlights.get(name)!.add(piece.range)
          piece.name = name
        }
        while (pieces.length && !pieces[0]!.name) pieces.shift()
        if (pieces.length) frame = requestAnimationFrame(methods.paint)
        else if (!streaming()) observer.disconnect()
      },
      update() {
        const next = element.textContent
        if (frame !== undefined) cancelAnimationFrame(frame)
        for (const piece of pieces) methods.clear(piece)
        if (!next.startsWith(text)) pieces.length = 0
        else if (next.length > text.length) pieces.push({ start: text.length, end: next.length, at: performance.now() })
        text = next

        // Vue and MDC can replace text nodes. Resolve only the still-fading suffix.
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
        let end = text.length
        let node = walker.lastChild() as Text | null
        for (let i = pieces.length - 1; i >= 0 && node; i--) {
          const piece = pieces[i]!
          const endContainer: Text = node
          const endOffset = piece.end - end + node.length
          while (piece.start < end - node.length) {
            end -= node.length
            node = walker.previousNode() as Text
          }
          piece.range = new StaticRange({ startContainer: node, startOffset: piece.start - end + node.length, endContainer, endOffset })
        }
        methods.paint()
      }
    }
    const observer = new MutationObserver(methods.update)
    observer.observe(element, { childList: true, subtree: true, characterData: true })
    methods.update()
    const stop = watch(streaming, (active) => {
      if (!active && !pieces.length && frame === undefined) frame = requestAnimationFrame(methods.paint)
    })
    cleanup(() => {
      stop()
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      for (const piece of pieces) methods.clear(piece)
    })
  }, { flush: 'post' })
}
