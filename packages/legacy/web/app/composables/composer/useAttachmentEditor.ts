import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { createFilePreview } from '~/lib/files/preview'
import { attachmentMediaType } from '~/lib/session/attachments'
import { COLORS, drawsSomething, flatten, nextStep, savedName, savedType, STROKES, type Point, type Shape, type Tool } from '~/lib/session/annotate'

const EDITOR_QUALITY = 0.92
// Match the textarea's 1.25 line height when painting its first line.
const EDITOR_TEXT_LEADING = 0.125

/**
 * Draw on a single attachment in image pixels. Only committed shapes enter the undo history and export.
 * @param source The original file and its thumbnail URL, owned by the composer.
 * @returns Stage bindings, drawing controls and an export operation. Save returns null on encoding failure
 * or undefined when there is no edit to save, another export is pending or the image changed during export.
 */
export function useAttachmentEditor(source: { file: File, url: string }) {
  const stage = ref<HTMLElement | null>(null)
  const canvas = ref<HTMLCanvasElement | null>(null)
  const textInput = ref<HTMLTextAreaElement | null>(null)
  const image = shallowRef<HTMLImageElement>()
  const bounds = shallowRef<DOMRectReadOnly>()
  const tool = ref<Tool | null>('pen')
  const color = ref<string>(COLORS[0]!.value)
  const stroke = ref<number>(1)
  const shapes = shallowRef<Shape[]>([])
  const textBox = ref<{ at: Point, value: string }>()
  const saving = ref<boolean>(false)
  let preview: ReturnType<typeof createFilePreview> | undefined
  let draft: Extract<Shape, { width: number }> | undefined

  const dirty = computed<boolean>(() => shapes.value.length > 0)
  const size = computed<{ width: number, height: number }>(() => ({
    width: image.value?.naturalWidth ?? 0, height: image.value?.naturalHeight ?? 0
  }))
  const fit = computed<{ width: number, height: number } | undefined>(() => {
    const { width, height } = size.value
    if (!width || !height || !bounds.value?.width) return
    const ratio = Math.min(1, bounds.value.width / width, bounds.value.height / height)
    return { width: Math.round(width * ratio), height: Math.round(height * ratio) }
  })
  const scale = computed<number>(() => fit.value ? size.value.width / fit.value.width : 1)
  const thickness = computed<number>(() => STROKES[stroke.value]!)
  const textSize = computed<number>(() => (12 + thickness.value * 2) * scale.value)

  function repaint() {
    const context = canvas.value?.getContext('2d')
    if (!context || !image.value) return
    flatten(context, image.value, size.value, draft ? [...shapes.value, draft] : shapes.value)
  }

  function point(event: PointerEvent): Point {
    const rect = canvas.value!.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) * size.value.width / rect.width,
      y: (event.clientY - rect.top) * size.value.height / rect.height
    }
  }

  function commit(shape: Shape) {
    if (drawsSomething(shape)) shapes.value = [...shapes.value, shape]
    else repaint()
  }

  const methods = {
    start(event: PointerEvent) {
      const kind = tool.value
      if (!kind) return
      const at = point(event)
      if (kind === 'text') {
        textBox.value = { at, value: '' }
        nextTick(() => textInput.value?.focus())
        return
      }
      const ink = color.value
      if (kind === 'step') {
        commit({ kind, color: ink, at, n: nextStep(shapes.value), radius: (10 + thickness.value) * scale.value })
        return
      }
      canvas.value!.setPointerCapture(event.pointerId)
      const width = Math.max(1, Math.round(thickness.value * scale.value))
      draft = kind === 'pen' ? { kind, color: ink, width, points: [at] } : { kind, color: ink, width, from: at, to: at }
      repaint()
    },
    move(event: PointerEvent) {
      if (!draft) return
      if (draft.kind === 'pen') draft.points.push(point(event))
      else draft.to = point(event)
      repaint()
    },
    finish() {
      if (!draft) return
      const shape = draft
      draft = undefined
      commit(shape)
    },
    commitText() {
      const box = textBox.value
      textBox.value = undefined
      if (!box) return
      const family = stage.value ? getComputedStyle(stage.value).fontFamily : 'monospace'
      const size = textSize.value
      const at = { x: box.at.x, y: box.at.y + size * EDITOR_TEXT_LEADING }
      commit({ kind: 'text', color: color.value, at, text: box.value, size, font: `${size}px ${family}` })
    },
    undo() {
      shapes.value = shapes.value.slice(0, -1)
    },
    async save() {
      const current = preview
      const el = canvas.value
      if (!current?.active || !el || saving.value) return
      methods.commitText()
      if (!dirty.value) return
      // Each commit and undo replaces the shape list. A pending stroke or text box is newer too.
      const exported = shapes.value
      const file = source.file
      saving.value = true
      try {
        draft = undefined
        repaint()
        const type = savedType(attachmentMediaType(file))
        const blob = await new Promise<Blob | null>(resolve => el.toBlob(resolve, type, EDITOR_QUALITY))
        if (!current.active || shapes.value !== exported || draft || textBox.value) return
        return blob && new File([blob], savedName(file.name, blob.type), { type: blob.type })
      } catch {
        // A browser may throw synchronously instead of delivering a null blob.
        if (current.active) return null
      } finally {
        if (current.active) saving.value = false
      }
    }
  }

  watch([stage, () => source.file, () => source.url], ([element, , url], _, cleanup) => {
    if (!element) return
    const current = createFilePreview(cleanup)
    preview = current
    const img = new Image()
    img.onload = () => {
      if (current.active) image.value = img
    }
    // The composer owns the thumbnail URL and may still display it after this modal closes.
    img.src = url
    bounds.value = element.getBoundingClientRect()
    const observer = new ResizeObserver(([entry]) => {
      if (current.active && entry) bounds.value = entry.contentRect
    })
    observer.observe(element)
    cleanup(() => {
      img.onload = null
      observer.disconnect()
      image.value = undefined
      bounds.value = undefined
      draft = undefined
      shapes.value = []
      textBox.value = undefined
      saving.value = false
    })
  })
  watch([canvas, shapes], repaint, { flush: 'post' })

  return { stage, canvas, textInput, tool, color, stroke, size, fit, scale, textSize, textBox, dirty, saving, ...methods }
}
