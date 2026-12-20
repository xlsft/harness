// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Selection from '~/components/transcript/message/Selection.vue'
import TranscriptMessageComment from '~/components/transcript/message/Comment.vue'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiIconButton from '../modules/ui/components/element/icon-button/IconButton.vue'
import { useAnnotationsStore } from '~/stores/annotations.store'
import type { Annotation } from '~/lib/session/annotations'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([true, false])('adds, edits and removes a highlighted reply with side chat enabled %s', async (sideChat) => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  const store = useAnnotationsStore()
  const notes = ref<Annotation[]>([])
  const startSideChat = vi.fn()
  store.bind({
    session: 'one',
    read: () => notes.value,
    write: (next) => { notes.value = next },
    focus: vi.fn()
  })
  for (const [name, value] of Object.entries({ computed, nextTick, useTemplateRef, ref, watch, tt })) vi.stubGlobal(name, value)
  vi.stubGlobal('useQuoteRequests', () => ({ startSideChat }))
  vi.stubGlobal('useDictation', () => ({ state: ref('idle') }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useNow', () => ref(new Date()))
  const root = document.createElement('div')
  root.innerHTML = '<p data-passage="first">Selected text</p>'
  document.body.append(root)
  const range = document.createRange()
  range.selectNodeContents(root.firstElementChild!)
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 500))
  vi.spyOn(root.firstElementChild!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 200))
  const rect = new DOMRect(60, 80, 120, 20)
  vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList)
  vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(rect)
  const selection = window.getSelection()!
  const wrapper = mount(Selection, {
    props: { root, session: 'one', sideChat },
    global: {
      mocks: { tt },
      components: { TranscriptMessageComment, UiButton, UiIconButton, UiInput },
      stubs: { teleport: true, UiIcon: true, UTooltip: { template: '<slot />' } }
    }
  })
  async function measure() {
    await nextTick()
    vi.runOnlyPendingTimers()
    await nextTick()
  }
  async function select() {
    selection.addRange(range.cloneRange())
    document.dispatchEvent(new PointerEvent('pointerup'))
    await measure()
  }
  try {
    await select()
    root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 2 }))
    root.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 2 }))
    await measure()
    expect(selection.toString()).toBe('Selected text')
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    selection.removeAllRanges()
    await select()
    const menu = wrapper.get('[role="menu"]')
    expect(menu.classes()).toEqual(expect.arrayContaining(['fixed', 'overflow-hidden', '-translate-x-1/2', '-translate-y-[calc(100%+8px)]', 'text-[12.5px]']))
    expect(menu.attributes('style')).toContain('left: 120px')
    expect(menu.attributes('style')).toContain('top: 80px')
    const items = menu.findAll('[role="menuitem"]')
    expect(items.map(item => item.text())).toEqual(sideChat ? ['Start a side chat', 'Reply'] : ['Reply'])
    for (const item of items) {
      expect(item.classes()).toEqual(expect.arrayContaining(['min-h-8', 'px-3', 'text-strong', 'focus-visible:-outline-offset-2!']))
      expect(item.classes()).not.toContain('inline-flex')
    }
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(selection.toString()).toBe('Selected text')
    await items.at(-1)!.trigger('click')
    await measure()
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    expect(wrapper.get('[role="dialog"]').text()).not.toContain('Start a side chat')
    expect(wrapper.get('.overflow-hidden').findAll('span.absolute')).toHaveLength(1)
    expect(wrapper.get('input').attributes('placeholder')).toBe('Optional comment')
    expect(wrapper.get('input').attributes('aria-label')).toBe('Optional comment')
    expect(wrapper.get('[role="dialog"]').text()).not.toContain('Optional comment')
    expect(wrapper.find('[aria-label="Cancel"]').exists()).toBe(false)
    root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await measure()
    expect(notes.value).toEqual([])
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    await select()
    await wrapper.findAll('[role="menuitem"]').at(-1)!.trigger('click')
    await measure()
    await wrapper.get('input').setValue('check')
    await wrapper.get('input').trigger('keydown', { key: 'Enter', isComposing: true })
    expect(notes.value).toHaveLength(0)
    await wrapper.get('[aria-label="Save"]').trigger('click')
    await measure()
    expect(notes.value).toEqual([{ quote: 'Selected text', comment: 'check' }])
    const badge = wrapper.get('[aria-label="Annotation 1"]')
    expect(badge.attributes('style')).toContain('left: 180px')
    expect(wrapper.find('span.absolute').exists()).toBe(false)
    await badge.trigger('mouseenter')
    expect(wrapper.find('span.absolute').exists()).toBe(true)
    await badge.trigger('mouseleave')
    await badge.trigger('click')
    await wrapper.get('input').setValue('ignore')
    await wrapper.get('input').trigger('keydown', { key: 'Escape' })
    expect(notes.value[0]!.comment).toBe('check')
    const card = document.createElement('button')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(250, 450, 100, 40))
    store.open(0, card)
    await measure()
    const popup = wrapper.get('[role="dialog"]').element.parentElement!
    expect(popup.style.left).toBe('300px')
    expect(popup.style.top).toBe('438px')
    await wrapper.get('input').setValue('edited')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    await measure()
    expect(notes.value[0]!.comment).toBe('edited')
    await wrapper.get('[aria-label="Annotation 1"]').trigger('click')
    await wrapper.get('[aria-label="Delete"]').trigger('click')
    await measure()
    expect(notes.value).toEqual([])
    expect(wrapper.find('span.absolute').exists()).toBe(false)
    await select()
    root.dispatchEvent(new Event('scroll'))
    await measure()
    expect(wrapper.find('[role="menu"]').exists()).toBe(false)
    expect(selection.toString()).toBe('Selected text')
    selection.removeAllRanges()
    if (sideChat) {
      await select()
      await wrapper.findAll('button').find(button => button.text() === 'Start a side chat')!.trigger('click')
      expect(startSideChat).toHaveBeenCalledWith('Selected text')
      expect(notes.value).toEqual([])
    }
  } finally {
    wrapper.unmount()
    selection.removeAllRanges()
    root.remove()
  }
})

it.each(['insert', 'save', 'cancel'])('appends dictation to an existing comment on %s and preserves the draft on cancellation', async (action) => {
  const state = ref<string>('idle')
  const levels = ref<number[]>([0, 1])
  const stop = vi.fn(async () => {
    state.value = 'idle'
    return 'more'
  })
  for (const [name, value] of Object.entries({ computed, nextTick, useTemplateRef, ref, watch, tt })) vi.stubGlobal(name, value)
  vi.stubGlobal('useDictation', () => ({
    state, levels, startedAt: ref<number>(1000), stop,
    start() {
      state.value = 'recording'
    }
  }))
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useNow', () => ref<number>(9000))
  const editor = mount(TranscriptMessageComment, {
    props: { editing: true, comment: 'original' },
    global: {
      mocks: { tt },
      components: { UiIconButton, UiInput },
      stubs: { UiIcon: true, UTooltip: { template: '<slot />' } }
    }
  })
  try {
    await editor.get('input').setValue('already edited')
    await editor.get('[aria-label="Voice"]').trigger('click')
    expect(editor.text()).toContain('0:08')
    expect(editor.get('[aria-label="Insert the text"]').classes()).toEqual(expect.arrayContaining(['size-7', 'border-transparent', 'text-muted']))
    expect(editor.get('[aria-label="Save"]').classes()).toEqual(expect.arrayContaining(['size-7', 'bg-accent']))
    expect(editor.find('[aria-label="Cancel recording"]').exists()).toBe(false)
    expect(editor.findAll('span[style]').map(bar => bar.attributes('style'))).toEqual(['height: 2px;', 'height: 24px;'])
    levels.value = [1, 0]
    await nextTick()
    expect(editor.get('span[style]').attributes('style')).toBe('height: 24px;')
    if (action === 'cancel') await editor.get('[role="dialog"]').trigger('keydown', { key: 'Escape' })
    else await editor.get(action === 'insert' ? '[aria-label="Insert the text"]' : '[aria-label="Save"]').trigger('click')
    await nextTick()
    await nextTick()
    expect(stop).toHaveBeenCalledExactlyOnceWith(action !== 'cancel')
    expect(editor.get('input').element.value).toBe(action === 'cancel' ? 'already edited' : 'already edited more')
    expect(editor.emitted('save')).toEqual(action === 'save' ? [['already edited more']] : undefined)
  } finally {
    editor.unmount()
  }
})
