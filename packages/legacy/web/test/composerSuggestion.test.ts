// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiIconButton from '../modules/ui/components/element/icon-button/IconButton.vue'
import type { MenuOption } from '~/utils/composer'
import ComposerBox from '~/components/composer/Box.vue'
import { tt } from '~~/modules/locales/runtime'

const PopoverStub = defineComponent({
  setup(_, { slots }) {
    return () => h('div', slots.default?.())
  }
})

let wrapper: VueWrapper | undefined

beforeEach(() => {
  for (const [name, fn] of Object.entries({ ref, computed, watch, nextTick, onMounted, onBeforeUnmount, shallowRef })) vi.stubGlobal(name, fn)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('useNow', () => ref(new Date()))
  vi.stubGlobal('useDictation', () => ({ state: ref('idle'), levels: ref([]), startedAt: ref(0), start: vi.fn(), stop: vi.fn() }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('defineShortcuts', vi.fn())
  vi.stubGlobal('composerFile', (file: File) => ({ file }))
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  vi.unstubAllGlobals()
})

function mountBox(text = '', commands: MenuOption[] = []) {
  wrapper = mount(ComposerBox, {
    props: {
      commands,
      suggest: async () => [],
      placeholder: 'Message agent',
      cwd: '/tmp',
      text,
      files: [],
      suggestion: 'Run the focused tests'
    },
    global: {
      components: { UPopover: PopoverStub, UTooltip: PopoverStub, UiIconButton },
      stubs: { UiIcon: true, UModal: true, ComposerMenus: true, UiMenuItem: true, EnvironmentDirectoryPicker: true, ComposerAttachmentThumb: true, ComposerAttachmentPreview: true },
      mocks: { tt }
    }
  })
  return wrapper
}

describe('next-prompt ghost text', () => {
  it('accepts the suggestion on Tab', async () => {
    const box = mountBox()
    expect(box.text()).toContain('Run the focused tests')
    expect(box.get('textarea').attributes('placeholder')).toBe('')
    await box.get('textarea').trigger('keydown', { key: 'Tab' })
    await flushPromises()
    expect(box.emitted('update:text')?.at(-1)).toEqual(['Run the focused tests'])
    expect(box.emitted('update:suggestion')?.at(-1)).toEqual([''])
  })

  it('accepts on ArrowRight and on the right button', async () => {
    let box = mountBox()
    await box.get('textarea').trigger('keydown', { key: 'ArrowRight' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['Run the focused tests'])
    box.unmount()

    box = mountBox()
    await box.get('button[aria-label="Insert suggestion"]').trigger('click')
    expect(box.emitted('update:text')?.at(-1)).toEqual(['Run the focused tests'])
    expect(box.emitted('update:suggestion')?.at(-1)).toEqual([''])
  })

  it('dismisses on Escape and on any input without inserting text', async () => {
    let box = mountBox()
    await box.get('textarea').trigger('keydown', { key: 'Escape' })
    expect(box.emitted('update:suggestion')?.at(-1)).toEqual([''])
    expect(box.emitted('update:text')).toBeUndefined()
    box.unmount()

    box = mountBox()
    await box.get('textarea').setValue('another prompt')
    expect(box.emitted('update:suggestion')?.at(-1)).toEqual([''])
    expect(box.emitted('update:text')?.at(-1)).toEqual(['another prompt'])
  })
})

describe('composer menu navigation', () => {
  it.each([
    ['ArrowUp', 'Tab', '/last '],
    ['ArrowDown', 'Enter', '/second '],
    ['Home', 'Enter', '/first '],
    ['End', 'Tab', '/first ']
  ])('handles %s then %s while keeping text editing keys native', async (key, select, expected) => {
    const box = mountBox('/', ['first', 'second', 'last'].map(name => ({ key: name, label: '/' + name, detail: '' })))
    const input = box.get('textarea')
    const event = new KeyboardEvent('keydown', { key, cancelable: true })
    input.element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(key.startsWith('Arrow'))
    await input.trigger('keydown', { key: select })
    expect(box.emitted('update:text')?.at(-1)).toEqual([expected])
    expect(box.emitted('submit')).toBeUndefined()
  })

  it('submits the literal mention when Enter precedes suggestions', async () => {
    const box = mountBox('see @alpha')
    const pending = Promise.withResolvers<MenuOption[]>()
    await box.setProps({ suggest: () => pending.promise })
    await box.get('textarea').trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toHaveLength(1)
    expect(box.emitted('update:text')).toBeUndefined()
    pending.resolve([])
  })

  it('discards old mention rows while the token or source changes', async () => {
    const box = mountBox('see @a')
    const input = box.get('textarea')
    const old = Promise.withResolvers<MenuOption[]>()
    const current = Promise.withResolvers<MenuOption[]>()
    const rows = [{ key: 'alpha', label: 'alpha', detail: '' }]
    await box.setProps({ suggest: async (query: string) => query === 'a' ? rows : old.promise })
    await flushPromises()
    await input.setValue('see @b')
    await input.trigger('keydown', { key: 'Tab' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['see @b'])

    await box.setProps({ suggest: () => current.promise })
    old.resolve(rows)
    await flushPromises()
    await input.trigger('keydown', { key: 'Tab' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['see @b'])
    current.resolve([{ key: 'src/beta', label: 'beta', detail: 'src' }])
    await flushPromises()
    await input.trigger('keydown', { key: 'Tab' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['see @src/beta '])
  })

  it.each(['/Users/xlsft/Projects', '/help/', '//comment', '/.config'])('submits %s literally on Enter', async (path) => {
    const box = mountBox(path, [{ key: 'help', label: '/help', detail: '' }])
    const input = box.get('textarea')
    expect(input.classes()).not.toContain('text-accent')
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toHaveLength(1)
  })

  it('keeps a selectable command after the slash list shrinks', async () => {
    const first = { key: 'one', label: '/one', detail: '' }
    const box = mountBox('/', [first, { key: 'two', label: '/two', detail: '' }])
    const input = box.get('textarea')
    await input.trigger('keydown', { key: 'ArrowDown' })
    await box.setProps({ commands: [first] })
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['/one '])
    expect(box.emitted('submit')).toBeUndefined()
  })

  it('picks only from the active menu and leaves Shift+Enter to the editor', async () => {
    const box = mountBox('/', [{ key: 'help', label: '/help', detail: '' }])
    const input = box.get('textarea')
    await box.setProps({ suggest: async () => [{ key: 'agent:review', label: 'review', detail: '' }] })
    await input.setValue('ask @r')
    await flushPromises()
    const newline = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true })
    input.element.dispatchEvent(newline)
    expect(newline.defaultPrevented).toBe(false)
    await input.trigger('keydown', { key: 'Tab' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['ask @review '])

    await input.setValue('ask /h')
    await input.trigger('keydown', { key: 'Tab' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['ask /h'])
    await input.setValue('/h')
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['/help '])
    expect(box.emitted('submit')).toBeUndefined()
  })

  it('runs an action row without inserting its label, then dismisses with Escape', async () => {
    const box = mountBox('see @')
    const run = vi.fn()
    await box.setProps({ suggest: async () => [{ key: 'choose-folder', label: 'Choose folder', detail: '', run }] })
    await flushPromises()
    const input = box.get('textarea')
    await input.trigger('keydown', { key: 'Enter' })
    expect(run).toHaveBeenCalledOnce()
    expect(box.emitted('update:text')).toBeUndefined()
    await input.trigger('keydown', { key: 'Escape' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['see '])
    expect(box.emitted('submit')).toBeUndefined()
  })

  it('leaves composition keys to the IME even when commands are selectable', async () => {
    const box = mountBox('/', [{ key: 'help', label: '/help', detail: '' }])
    const input = box.get('textarea')
    for (const key of ['Enter', 'ArrowDown', 'Tab', 'Escape']) {
      const event = new KeyboardEvent('keydown', { key, isComposing: true, cancelable: true })
      input.element.dispatchEvent(event)
      expect(event.defaultPrevented, key).toBe(false)
    }
    expect(box.emitted('update:text')).toBeUndefined()
    expect(box.emitted('submit')).toBeUndefined()
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('update:text')?.at(-1)).toEqual(['/help '])
  })
})

describe('composer field lifetime and submission', () => {
  it('shares submission guards across Enter, queue and send controls', async () => {
    const box = mountBox('draft')
    const input = box.get('textarea')
    await box.setProps({ busy: true, files: [{ name: 'notes', size: 2, progress: 15 }] })
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toBeUndefined()
    expect(box.get('button[aria-label="Queue"]').attributes('disabled')).toBeDefined()
    await box.setProps({ busy: false, files: [], sending: true })
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toBeUndefined()
    await box.setProps({ sending: false })
    await input.trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(box.emitted('submit')).toHaveLength(1)
  })

  it('submits attachments alone only in message mode', async () => {
    const box = mountBox()
    const input = box.get('textarea')
    await box.setProps({ files: [{ name: 'notes', size: 2 }], mode: 'shell' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toBeUndefined()
    await box.setProps({ mode: 'normal' })
    await input.trigger('keydown', { key: 'Enter' })
    expect(box.emitted('submit')).toHaveLength(1)
  })

  it('reconnects size observation when a drop target replaces the field', async () => {
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      observe = observe
      disconnect = disconnect
    })
    const box = mountBox('draft')
    await nextTick()
    const first = box.get('textarea').element
    expect(observe).toHaveBeenCalledWith(first)
    const data = new DataTransfer()
    data.items.add(new File(['note'], 'note.txt'))
    const event = new DragEvent('dragenter')
    Object.defineProperty(event, 'dataTransfer', { value: data })
    window.dispatchEvent(event)
    await nextTick()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(box.find('.border-dashed').exists()).toBe(true)
    window.dispatchEvent(new DragEvent('dragleave'))
    await nextTick()
    const next = box.get('textarea').element
    expect(next).not.toBe(first)
    expect(observe).toHaveBeenLastCalledWith(next)
    box.unmount()
    expect(disconnect).toHaveBeenCalledTimes(2)
  })

  it('does not activate an input mode on a partial composition', async () => {
    const box = mountBox()
    await box.setProps({ hasMemory: true, hasShell: true })
    const input = box.get('textarea')
    input.element.value = '#'
    input.element.dispatchEvent(new InputEvent('input', { isComposing: true, bubbles: true }))
    expect(box.emitted('update:mode')).toBeUndefined()
    await input.setValue('!')
    expect(box.emitted('update:mode')?.at(-1)).toEqual(['shell'])
    await input.trigger('keydown', { key: 'Backspace' })
    expect(box.emitted('update:mode')?.at(-1)).toEqual(['normal'])
  })
})

it('shows the transcription placeholder only while the recorder is transcribing', async () => {
  const state = ref('idle')
  vi.stubGlobal('useDictation', () => ({ state, levels: ref([]), startedAt: ref(0), start: vi.fn(), stop: vi.fn() }))
  const box = mountBox()
  await box.setProps({ suggestion: '' })
  const placeholder = () => box.get('textarea').attributes('placeholder')
  expect(placeholder()).toBe('Message agent')
  state.value = 'transcribing'
  await nextTick()
  expect(placeholder()).toBe('Transcribing…')
  state.value = 'idle'
  await nextTick()
  expect(placeholder()).toBe('Message agent')
})
