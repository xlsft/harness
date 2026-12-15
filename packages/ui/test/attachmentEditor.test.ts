// @vitest-environment happy-dom
import { effectScope, nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useAttachmentEditor } from '~/composables/composer/useAttachmentEditor'

afterEach(() => vi.unstubAllGlobals())

async function setup() {
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect = disconnect
  })
  vi.stubGlobal('Image', class {
    naturalWidth = 800
    naturalHeight = 600
    onload?: () => void
    set src(_url: string) {
      this.onload?.()
    }
  })
  const stage = document.createElement('div')
  const canvas = document.createElement('canvas')
  const context = {
    save: vi.fn(), restore: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillText: vi.fn()
  }
  const encode = vi.fn<HTMLCanvasElement['toBlob']>()
  canvas.toBlob = encode
  canvas.setPointerCapture = vi.fn()
  Object.defineProperty(canvas, 'getContext', { value: () => context })
  stage.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400)
  canvas.getBoundingClientRect = () => new DOMRect(10, 20, 400, 300)
  const file = new File(['original'], 'chart.webp', { type: 'image/webp' })
  const scope = effectScope()
  const editor = scope.run(() => useAttachmentEditor({ file, url: 'blob:chart' }))!
  editor.stage.value = stage
  await nextTick()
  editor.canvas.value = canvas
  await nextTick()
  return { editor, context, encode, disconnect, scope }
}

it('maps a fitted canvas to image pixels and undoes only committed redactions', async () => {
  const { editor, context, scope, disconnect } = await setup()
  try {
    expect(editor.fit.value).toEqual({ width: 400, height: 300 })
    editor.tool.value = 'redact'
    const down = new PointerEvent('pointerdown', { clientX: 15, clientY: 25 })
    editor.start(down)
    editor.finish()
    expect(editor.dirty.value).toBe(false)
    editor.start(down)
    editor.move(new PointerEvent('pointermove', { clientX: 55, clientY: 65 }))
    expect(editor.dirty.value).toBe(false)
    editor.finish()
    await nextTick()
    expect(context.fillRect).toHaveBeenLastCalledWith(10, 10, 80, 80)
    expect(editor.dirty.value).toBe(true)
    context.fillRect.mockClear()
    editor.undo()
    await nextTick()
    expect(editor.dirty.value).toBe(false)
    expect(context.fillRect).not.toHaveBeenCalled()
  } finally {
    scope.stop()
  }
  expect(disconnect).toHaveBeenCalledOnce()
})

it('commits text before encoding, rejects duplicate saves and names the file after the actual format', async () => {
  const { editor, context, encode, scope } = await setup()
  try {
    editor.tool.value = 'text'
    editor.start(new PointerEvent('pointerdown', { clientX: 15, clientY: 25 }))
    editor.textBox.value!.value = 'Hello'
    const first = editor.save()
    expect(context.fillText).toHaveBeenCalledWith('Hello', 10, 15)
    expect(editor.textBox.value).toBeUndefined()
    expect(editor.saving.value).toBe(true)
    expect(await editor.save()).toBeUndefined()
    expect(encode).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 'image/webp', 0.92)
    encode.mock.calls[0]![0](null)
    expect(await first).toBeNull()
    expect(editor.saving.value).toBe(false)
    const retry = editor.save()
    encode.mock.calls[1]![0](new Blob(['edited'], { type: 'image/png' }))
    expect(await retry).toMatchObject({ name: 'chart.png', type: 'image/png' })
    editor.undo()
    expect(editor.dirty.value).toBe(false)
  } finally {
    scope.stop()
  }
})
