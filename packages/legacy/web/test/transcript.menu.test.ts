// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Menu from '~/components/transcript/Menu.vue'
import { saveFile } from '~/lib/download'
import { tt } from '~~/modules/locales/runtime'

vi.mock('~/lib/download', () => ({ saveFile: vi.fn() }))
enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.replaceChildren()
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function createMenu(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  const add = vi.fn()
  const clipboard = { writeText: vi.fn(), write: vi.fn() }
  for (const [name, value] of Object.entries({ ref, watch, tt, useToast: () => ({ add }), navigator: { clipboard } })) vi.stubGlobal(name, value)
  const wrapper = mount(Menu, {
    props: { root },
    global: {
      mocks: { tt },
      stubs: {
        UiMenu: { template: '<div role="menu"><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' }
      }
    }
  })
  async function open(selector: string) {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    root.querySelector(selector)!.dispatchEvent(event)
    await nextTick()
    return event.defaultPrevented
  }
  return { root, wrapper, open, add, clipboard }
}

it('keeps the selection visible during menu focus and releases the highlight on dismissal', async () => {
  const highlights = new Map<string, Set<Range>>()
  vi.stubGlobal('CSS', { highlights })
  vi.stubGlobal('Highlight', class extends Set<Range> {
    constructor(range: Range) {
      super([range])
    }
  })
  const { root, wrapper, open } = createMenu('<p>one two</p>')
  const range = document.createRange()
  range.setStart(root.firstChild!.firstChild!, 4)
  range.setEnd(root.firstChild!.firstChild!, 7)
  const selection = window.getSelection()!
  selection.addRange(range)
  await open('p')
  selection.removeAllRanges()
  expect(Array.from(highlights.get('transcript-selection')!, String)).toEqual(['two'])
  await wrapper.get('button').trigger('focus')
  expect(selection.toString()).toBe('two')
  root.dispatchEvent(new Event('scroll'))
  await nextTick()
  expect(highlights.size).toBe(0)
  expect(selection.toString()).toBe('two')
})

it('copies the selected range before focus changes, ignores editors and strips code gutters', async () => {
  const { root, wrapper, open, clipboard } = createMenu('<p>one two</p><textarea></textarea><pre><span class="select-none">1</span>  run()</pre>')
  expect(await open('textarea')).toBe(false)
  const range = document.createRange()
  range.setStart(root.firstChild!.firstChild!, 4)
  range.setEnd(root.firstChild!.firstChild!, 7)
  window.getSelection()!.addRange(range)
  expect(await open('p')).toBe(true)
  window.getSelection()!.removeAllRanges()
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith('two')
  await flushPromises()
  await open('pre')
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenLastCalledWith('  run()')
})

it('copies a link from its favicon and dismisses on scroll', async () => {
  const { root, wrapper, open, clipboard } = createMenu('<a href="https://example.org/"><img data-favicon></a>')
  await open('img')
  expect(wrapper.text()).toBe('Copy link')
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith('https://example.org/')
  await flushPromises()
  await open('a')
  root.dispatchEvent(new Event('scroll'))
  await nextTick()
  expect(wrapper.find('button').exists()).toBe(false)
})

it('writes PNG bytes during the gesture and saves the original file without its path', async () => {
  const { wrapper, open, clipboard } = createMenu('<img src="blob:preview" data-filename="/tmp/lake.png">')
  const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c => c.charCodeAt(0))
  vi.stubGlobal('fetch', async () => new Response(bytes))
  vi.stubGlobal('ClipboardItem', class {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  })
  await open('img')
  expect(wrapper.findAll('button').map(item => item.text())).toEqual(['Copy image', 'Save image'])
  await wrapper.get('button').trigger('click')
  const blob = await clipboard.write.mock.calls[0]![0][0].data['image/png']
  expect(blob.type).toBe('image/png')
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)
  await flushPromises()
  await open('img')
  await wrapper.findAll('button')[1]!.trigger('click')
  await vi.waitFor(() => expect(saveFile).toHaveBeenCalledOnce())
  const [name, load] = vi.mocked(saveFile).mock.calls[0]!
  expect(name).toBe('lake.png')
  expect(await load()).toEqual(bytes)
})

it('reports unavailable image access without exposing the source', async () => {
  const { wrapper, open, add } = createMenu('<img src="https://example.org/image?ticket=private">')
  vi.stubGlobal('fetch', async () => new Response('', { status: 403 }))
  await open('img')
  await wrapper.findAll('button')[1]!.trigger('click')
  await flushPromises()
  expect(add).toHaveBeenCalledWith({ title: 'Could not save the image', color: 'error' })
  expect(saveFile).not.toHaveBeenCalled()
})
