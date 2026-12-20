// @vitest-environment happy-dom
// XH-32: the composer field and its quote mirror share one scroll box, so the caret can never
// drift away from the visible text; selected text stays visible while the field's own text is transparent.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAnnotationsStore } from '~/stores/annotations.store'
import UiAnnotationCard from '../modules/ui/components/data/annotation-card/AnnotationCard.vue'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiIconButton from '../modules/ui/components/element/icon-button/IconButton.vue'
import ComposerBox from '~/components/composer/Box.vue'
import ArtifactsContext from '~/components/artifacts/Context.vue'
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

function mountBox(text: string, sessionId?: string) {
  wrapper = mount(ComposerBox, {
    props: {
      sessionId,
      commands: [],
      suggest: async () => [],
      placeholder: 'Message agent',
      cwd: '/tmp',
      text,
      files: [],
      suggestion: ''
    },
    global: {
      components: { UiAnnotationCard, UiButton, ArtifactsContext, UPopover: PopoverStub, UTooltip: PopoverStub, UiIconButton },
      stubs: { UiIcon: true, UModal: true, ComposerMenus: true, UiMenuItem: true, EnvironmentDirectoryPicker: true, ComposerAttachmentThumb: true, ComposerAttachmentPreview: true },
      mocks: { tt }
    }
  })
  return wrapper
}

describe('the quote mirror and the caret', () => {
  it('scrolls the field and the mirror in one box, so they cannot drift apart', async () => {
    const box = mountBox('> quoted line\n' + 'a long reply that wraps\n'.repeat(20))
    await flushPromises()
    const textarea = box.get('textarea')
    const scroller = textarea.element.parentElement!
    // The scroll box caps the field at 8 lines; the field itself never scrolls on its own.
    expect(scroller.className).toContain('overflow-y-auto')
    expect(scroller.className).toContain('max-h-[167px]')
    expect(textarea.classes()).toContain('overflow-hidden')
    // The mirror lives in the same scroll box as the field.
    const mirror = scroller.querySelector('div[aria-hidden="true"]')
    expect(mirror).not.toBeNull()
    expect(mirror!.className).not.toContain('overflow')
    expect(mirror!.className).not.toContain('max-h')
  })

  it('keeps selected text visible while the field text is transparent', async () => {
    const box = mountBox('> quoted line\nplain reply')
    await flushPromises()
    const textarea = box.get('textarea')
    expect(textarea.classes()).toContain('text-transparent')
    expect(textarea.classes()).toContain('selection:text-strong')
    expect(textarea.classes()).toContain('selection:bg-accent/40')
  })

  it('shows the field text itself when nothing is quoted', async () => {
    const box = mountBox('plain reply')
    await flushPromises()
    const textarea = box.get('textarea')
    expect(textarea.classes()).toContain('text-strong')
    expect(textarea.classes()).not.toContain('text-transparent')
    const mirror = textarea.element.parentElement!.querySelector('div[aria-hidden="true"]')
    expect(mirror?.classList.contains('invisible')).toBe(true)
    await box.setProps({ text: 'plain reply\n\n' })
    expect(mirror?.textContent).toBe('plain reply\n\n\u200b')
    expect(textarea.element.style.height).toBe('')
    expect(textarea.element.parentElement!.classList.contains('overscroll-y-none')).toBe(true)
  })
})

it('accepts files across the window once and leaves internal drags alone', async () => {
  const box = mountBox('draft')
  const data = new DataTransfer()
  function drag(type: string) {
    const event = new DragEvent(type, { cancelable: true, bubbles: true })
    Object.defineProperty(event, 'dataTransfer', { value: data })
    document.body.dispatchEvent(event)
    return event.defaultPrevented
  }
  data.setData('text/plain', 'card')
  expect(drag('dragover')).toBe(false)
  data.items.add(new File(['notes'], 'notes.txt'))
  expect(drag('dragover')).toBe(true)
  await nextTick()
  expect(box.text()).toContain('to attach')
  expect(drag('drop')).toBe(true)
  await nextTick()
  expect(box.emitted('update:files')).toEqual([[[expect.objectContaining({ name: 'notes.txt' })]]])
  expect(box.find('textarea').exists()).toBe(true)
  box.unmount()
  wrapper = undefined
  expect(drag('dragover')).toBe(false)
})

it('keeps artifact context separate from the editable question and removes it independently', async () => {
  const reference = '> Artifact art_123 · v2 · Орбита · демо\n> First\n> Second'
  const box = mountBox(reference + '\n\nQuestion')
  const field = box.get('textarea')
  expect(field.element.value).toBe('Question')
  expect(field.classes()).not.toContain('text-transparent')
  const card = box.getComponent(ArtifactsContext)
  expect(card.text()).toContain('Орбита · демо')
  expect(card.text()).toContain('First\nSecond')
  expect(card.text()).not.toContain('art_123')
  await field.setValue('New question')
  expect(box.emitted('update:text')?.at(-1)).toEqual([reference + '\n\nNew question'])
  await card.get('button').trigger('click')
  expect(box.emitted('update:text')?.at(-1)).toEqual(['New question'])
})

it('retains the existing question when a whole artifact is added to a draft', async () => {
  const box = mountBox('My question\n\n> Artifact art_123 · v1 · Sales\n\n')
  expect(box.get('textarea').element.value).toBe('My question')
  await box.getComponent(ArtifactsContext).get('button').trigger('click')
  expect(box.emitted('update:text')?.at(-1)).toEqual(['My question'])
})

it('can submit an attached selection without an additional question', async () => {
  const box = mountBox('> Artifact art_123 · v1 · Sales\n> Total\n\n')
  const field = box.get('textarea')
  expect(field.element.value).toBe('')
  await field.trigger('keydown', { key: 'Enter' })
  expect(box.emitted('submit')).toHaveLength(1)
})

it('keeps annotations outside the field and submits them without additional text', async () => {
  setActivePinia(createPinia())
  const store = useAnnotationsStore()
  const box = mountBox('draft', 'session')
  await flushPromises()
  expect(store.session).toBe('session')
  const note = { quote: 'selected', comment: 'check' }
  store.update([note])
  await box.setProps({ text: box.emitted('update:text')!.at(-1)![0] as string })
  expect(box.get('textarea').element.value).toBe('draft')
  expect(box.get('button[title="selected"]').text()).toContain('check')
  await box.get('button[title="selected"]').trigger('click')
  expect(store.edit?.index).toBe(0)
  expect(store.edit?.trigger).toBe(box.get('button[title="selected"]').element)
  await box.get('textarea').setValue('')
  await box.setProps({ text: box.emitted('update:text')!.at(-1)![0] as string })
  expect(store.notes).toEqual([note])
  await box.get('textarea').trigger('keydown', { key: 'Enter' })
  expect(box.emitted('submit')).toHaveLength(1)
  await box.setProps({ text: '' })
  expect(store.notes).toEqual([])
  expect(box.find('button[title="selected"]').exists()).toBe(false)
})
