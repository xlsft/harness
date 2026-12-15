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
})
