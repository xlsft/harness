// @vitest-environment happy-dom
import { createPinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, inject, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProseImg from '~/components/prose/ProseImg.vue'

let wrapper: VueWrapper | undefined
let readSentFile: ReturnType<typeof vi.fn>

vi.mock('~/stores/session.store', () => ({
  useSessionStore: () => ({
    transport: { readSentFile },
    whenOpen: (_id: string, fn: () => unknown) => fn()
  })
}))

beforeEach(() => {
  readSentFile = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), mime: 'image/png', sha256: 'x' }))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  vi.stubGlobal('inject', inject)
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:mock'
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
      plugins: [createPinia()],
      provide: { 'md-session-id': ref(sessionId) },
      stubs: { UiIcon: true }
    }
  })
  return wrapper
}

// The component loads asynchronously; let its watch(immediate) settle.
const settle = () => new Promise(r => setTimeout(r, 0))

describe('markdown images (ProseImg)', () => {
  it('renders a remote URL as it is, without reading anything', async () => {
    const box = show({ src: 'https://example.com/a.png', alt: 'a chart' })
    await settle()
    expect(box.get('img').attributes('src')).toBe('https://example.com/a.png')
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
})
