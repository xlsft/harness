// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { workMenu } from '~/composables/files/useWorkMenu'
import Menu from '~/components/app/Context.vue'
import { openExternal } from '~~/modules/platform/desktop'
import { saveFile } from '~/lib/download'
import { tt } from '~~/modules/locales/runtime'

vi.mock('~~/modules/platform/desktop', () => ({ openExternal: vi.fn(), isDesktop: () => false }))
vi.mock('~/lib/download', () => ({ saveFile: vi.fn() }))
enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.replaceChildren()
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function createMenu(html: string, scope: 'transcript' | 'app' = 'transcript') {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  const add = vi.fn()
  const clipboard = { writeText: vi.fn(), write: vi.fn() }
  for (const [name, value] of Object.entries({
    useState: () => ref(), useSessionStore: () => ({ current: { meta: { cwd: '/repo' } } }),
    useSshStore: () => ({}), useShow: () => ({}),
    ref, watch, tt, useToast: () => ({ add }), navigator: { clipboard } })) vi.stubGlobal(name, value)
  const wrapper = mount(Menu, {
    props: scope === 'app' ? {} : { root },
    global: {
      mocks: { tt },
      stubs: {
        UiMenu: { name: 'UiMenu', props: ['preserveFocus'], template: '<div role="menu"><slot /></div>' },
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

it('preserves the native range while opening and clicking the selection command', async () => {
  const { root, wrapper, open } = createMenu('<p>one two</p>')
  const range = document.createRange()
  range.setStart(root.firstChild!.firstChild!, 4)
  range.setEnd(root.firstChild!.firstChild!, 7)
  const selection = window.getSelection()!
  selection.addRange(range)
  await open('p')
  expect(wrapper.getComponent({ name: 'UiMenu' }).props('preserveFocus')).toBe(true)
  const down = new MouseEvent('mousedown', { cancelable: true })
  wrapper.get('button').element.dispatchEvent(down)
  expect(down.defaultPrevented).toBe(true)
  expect(selection.getRangeAt(0)).toBe(range)
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(selection.getRangeAt(0)).toBe(range)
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
  expect(wrapper.findAll('button').map(item => item.text())).toEqual(['Copy link', 'Open in external browser'])
  await wrapper.findAll('button')[0]!.trigger('click')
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

it('copies the displayed link text and only opens web destinations externally', async () => {
  const { wrapper, open, clipboard } = createMenu('<a href="https://example.org/page"><span>Article</span></a><a href="#local">Jump</a>')
  await open('span')
  await wrapper.findAll('button')[1]!.trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith('Article')
  await flushPromises()
  await open('span')
  await wrapper.findAll('button')[2]!.trigger('click')
  expect(openExternal).toHaveBeenCalledWith('https://example.org/page')
  await flushPromises()
  await open('a:last-child')
  expect(wrapper.text()).not.toContain('Open in external browser')
})

it.each(['textarea', 'input'])('copies only the selection from a focused %s outside chat', async (tag) => {
  const { wrapper, root, open, clipboard } = createMenu('<textarea></textarea><input>', 'app')
  const field = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(tag)!
  field.value = 'one two three'
  field.focus()
  field.setSelectionRange(4, 7)
  expect(await open(tag)).toBe(true)
  expect(wrapper.getComponent({ name: 'UiMenu' }).props('preserveFocus')).toBe(true)
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith('two')
  expect(document.activeElement).toBe(field)
  expect(field.value).toBe('one two three')
  expect([field.selectionStart, field.selectionEnd]).toEqual([4, 7])
})

it('leaves passwords alone and offers paste without a selection', async () => {
  const { root, open, wrapper } = createMenu('<input type="password" value="secret"><textarea></textarea>', 'app')
  const password = root.querySelector('input')!
  password.focus()
  password.select()
  expect(await open('input')).toBe(false)
  root.querySelector('textarea')!.focus()
  expect(await open('textarea')).toBe(true)
  expect(wrapper.text()).toBe('Paste')
})

it('copies selected text outside the transcript without overriding ordinary clicks', async () => {
  const { root, open, wrapper, clipboard } = createMenu('<section>Settings</section>', 'app')
  expect(await open('section')).toBe(false)
  const range = document.createRange()
  range.selectNodeContents(root.firstElementChild!)
  window.getSelection()!.addRange(range)
  expect(await open('section')).toBe(true)
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith('Settings')
})

it('pastes only into the original unchanged draft', async () => {
  const { root, wrapper, open, clipboard } = createMenu('<textarea>draft</textarea>', 'app')
  const input = root.querySelector('textarea')!
  input.focus()
  input.setSelectionRange(0, 5)
  const command = vi.fn(() => true)
  Object.defineProperty(document, 'execCommand', { configurable: true, value: command })
  const pending = Promise.withResolvers<string>()
  Object.assign(clipboard, { readText: () => pending.promise })
  await open('textarea')
  expect(wrapper.findAll('button').map(item => item.text())).toEqual(['Copy selection', 'Cut', 'Paste', 'Select all'])
  await wrapper.findAll('button')[2]!.trigger('click')
  input.value = 'changed'
  pending.resolve('paste')
  await flushPromises()
  expect(command).not.toHaveBeenCalled()
  Reflect.deleteProperty(document, 'execCommand')
})

it('copies a unified patch and resolves its workspace path', async () => {
  const { root, wrapper, open, clipboard } = createMenu('<section>Change</section>', 'app')
  root.addEventListener('contextmenu', event => workMenu.patch(event, 'src/a.ts', [
    { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-old', '+new'] }
  ]))
  await open('section')
  expect(wrapper.findAll('button').map(item => item.text())).toEqual(['Copy changes', 'Open file', 'Copy path', 'Copy relative path'])
  await wrapper.get('button').trigger('click')
  expect(clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('-old\n+new'))
})
