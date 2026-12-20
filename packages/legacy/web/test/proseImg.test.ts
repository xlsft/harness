// @vitest-environment happy-dom
import { createPinia, type Pinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, inject, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tt } from '~~/modules/locales/runtime'
import ProseImg from '~/components/prose/ProseImg.vue'

const openImage = vi.fn()
let pinia: Pinia
let wrapper: VueWrapper | undefined
let readSentFile: ReturnType<typeof vi.fn>

vi.mock('~/stores/session.store', () => ({
  useSessionStore: () => ({
    connectionVersion: 1,
    transport: { readSentFile },
    whenOpen: (_id: string, fn: () => unknown) => fn()
  })
}))

beforeEach(() => {
  openImage.mockClear()
  vi.stubGlobal('useImageViewer', () => ({ open: openImage }))
  vi.stubGlobal('tt', tt)
  pinia = createPinia()
  readSentFile = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', sha256: 'x' }))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('inject', inject)
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:mock'
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => undefined
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock')
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function show(props: { src: string, alt?: string }, sessionId: string | null = 'sess-1') {
  wrapper = mount(ProseImg, {
    props,
    global: {
      plugins: [pinia],
      mocks: { tt },
      provide: { 'md-session-id': ref(sessionId) },
      stubs: { UiIcon: true }
    }
  })
  return wrapper
}

// The component loads asynchronously; let its watch(immediate) settle.
const settle = () => new Promise(r => setTimeout(r, 0))

describe('markdown images (ProseImg)', () => {
  it('opens the rendered local image in the session viewer without another read', async () => {
    const box = show({ src: '/work/image.png' })
    await settle()
    expect(box.get('button').attributes('aria-label')).toBe('Open image')
    await box.get('img').trigger('click')
    expect(openImage).toHaveBeenCalledWith('blob:mock')
    expect(readSentFile).toHaveBeenCalledTimes(1)
  })

  it('keeps images outside a transcript passive', async () => {
    const box = show({ src: 'https://example.com/image.png' }, null)
    expect(box.find('button').exists()).toBe(false)
    await box.get('img').trigger('click')
    expect(openImage).not.toHaveBeenCalled()
  })

  it('renders a remote URL as it is, without reading anything', async () => {
    const box = show({ src: 'https://example.com/a.png', alt: 'a chart' })
    await settle()
    expect(box.get('img').attributes('src')).toBe('https://example.com/a.png')
    await box.get('button').trigger('click')
    expect(openImage).toHaveBeenCalledWith('https://example.com/a.png')
    expect(readSentFile).not.toHaveBeenCalled()
  })

  it('reads a local path through the session and shows a blob URL', async () => {
    const box = show({ src: '/work/proj/shot.png', alt: 'screenshot' })
    await settle()
    expect(readSentFile).toHaveBeenCalledWith('sess-1', '/work/proj/shot.png')
    expect(box.get('img').attributes('src')).toBe('blob:mock')
  })

  it('strips file:// from the path', async () => {
    const box = show({ src: 'file:///work/proj/pic.png' })
    await settle()
    expect(readSentFile).toHaveBeenCalledWith('sess-1', '/work/proj/pic.png')
    expect(box.find('img').exists()).toBe(true)
  })

  it('shows a compact chip when the read fails', async () => {
    readSentFile.mockRejectedValueOnce(new Error('[not_found] nope.png'))
    const box = show({ src: '/work/proj/nope.png', alt: 'missing chart' })
    await settle()
    expect(box.find('img').exists()).toBe(false)
    expect(box.get('.md-img-broken').text()).toContain('missing chart')
    expect(box.get('.md-img-broken').attributes('title')).toBe('/work/proj/nope.png')
  })

  it('does not read local paths without a session', async () => {
    const box = show({ src: '/work/proj/shot2.png' }, null)
    await settle()
    expect(readSentFile).not.toHaveBeenCalled()
    expect(box.find('.md-img-broken').exists()).toBe(true)
  })

  it('rejects a malformed file URI without reading its undecoded path', async () => {
    const box = show({ src: 'file:///a%ZZ.png' })
    await settle()
    expect(box.get('.md-img-broken').text()).toContain('a%ZZ.png')
    expect(readSentFile).not.toHaveBeenCalled()
  })

  it('reuses bytes across remounts and releases each view’s own URL', async () => {
    const first = show({ src: 'file:///work/a%20b.png' })
    await settle()
    first.unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
    const second = show({ src: '/work/a b.png' })
    await settle()
    expect(second.get('img').attributes('src')).toBe('blob:mock')
    expect(readSentFile).toHaveBeenCalledTimes(1)
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2)
    await second.setProps({ src: 'https://example.com/a.png' })
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })

  it('keeps the same path separate across sessions', async () => {
    const first = show({ src: 'chart.png' }, 'one')
    await settle()
    first.unmount()
    show({ src: 'chart.png' }, 'two')
    await settle()
    expect(readSentFile.mock.calls).toEqual([['one', 'chart.png'], ['two', 'chart.png']])
  })

  it('shares an in-flight read without creating a URL for an unmounted view', async () => {
    const pending = Promise.withResolvers<{ bytes: Uint8Array, mime: string }>()
    readSentFile.mockReturnValueOnce(pending.promise)
    const first = show({ src: 'chart.png' })
    first.unmount()
    const next = show({ src: 'chart.png' })
    pending.resolve({ bytes: new Uint8Array([1]), mime: 'image/png' })
    await settle()
    expect(next.get('img').attributes('src')).toBe('blob:mock')
    expect(readSentFile).toHaveBeenCalledTimes(1)
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
  })

  it('allows a failed read to be retried', async () => {
    readSentFile.mockRejectedValueOnce(new Error('Missing'))
    const first = show({ src: 'chart.png' })
    await settle()
    first.unmount()
    const next = show({ src: 'chart.png' })
    await settle()
    expect(next.get('img').attributes('src')).toBe('blob:mock')
    expect(readSentFile).toHaveBeenCalledTimes(2)
  })
})
