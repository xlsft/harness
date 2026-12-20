// @vitest-environment happy-dom
import { createPinia, setActivePinia } from 'pinia'
import { useDraftImagesStore } from '~/stores/draftImages.store'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ComposerAnnotationToolbar from '~/components/composer/AnnotationToolbar.vue'
import AttachmentPreview from '~/components/composer/AttachmentPreview.vue'
import ImageViewer from '~/components/image/Viewer.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiModal from '~~/modules/ui/components/overlay/modal/Modal.vue'

enableAutoUnmount(afterEach)
beforeEach(() => {
  setActivePinia(createPinia())
  for (const [name, value] of Object.entries({ computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, tt, useToast: () => ({}) })) vi.stubGlobal(name, value)
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const global = {
  mocks: { tt },
  components: { UiModal, ComposerAnnotationToolbar, ComposerAttachmentPreview: AttachmentPreview },
  stubs: {
    teleport: true, UiMenu: true, UiMenuItem: true, UiButton: true, ComposerAnnotateGlyph: true,
    UiIconButton: { props: ['label'], template: '<button :aria-label="label">{{ label }}</button>' }
  }
}

it('omits the whole footer for a single image while keeping the close button', async () => {
  const url = ref('blob:single')
  vi.stubGlobal('useImageViewer', () => ({ url, close: vi.fn() }))
  const viewer = mount(ImageViewer, { attachTo: document.body, props: { session: createSessionState('s') }, global })
  await flushPromises()
  expect(viewer.get('img').attributes('src')).toBe(url.value)
  expect(viewer.get('[role=dialog]').text()).toBe('Close')
  expect(viewer.findAll('button')).toHaveLength(1)
})

it('focuses the gallery, keeps arrow navigation local and returns focus to the opener', async () => {
  const opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
  const url = ref('blob:first')
  function close() {
    url.value = ''
  }
  vi.stubGlobal('useImageViewer', () => ({ url, close }))
  const session = createSessionState('s')
  useDraftImagesStore().bind('s', vi.fn())
  session.items.push({
    kind: 'user', id: 'm', text: '', attachments: ['first', 'second'].map(name => ({
      name, url: `blob:${name}`, kind: 'image', mediaType: 'image/png', size: 1
    }))
  })
  const viewer = mount(ImageViewer, { attachTo: document.body, props: { session }, global })
  await flushPromises()
  expect(viewer.text()).toContain('1 of 2')
  expect(viewer.find('[role=toolbar]').exists()).toBe(false)
  const dialog = viewer.get('[role=dialog]')
  expect(document.activeElement).toBe(dialog.element)
  await dialog.trigger('keydown', { key: 'ArrowRight' })
  expect(viewer.get('img').attributes('alt')).toBe('second')
  await dialog.trigger('keydown', { key: 'ArrowLeft' })
  expect(viewer.get('img').attributes('alt')).toBe('first')
  await dialog.trigger('keydown', { key: 'Escape' })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(viewer.find('[role=dialog]').exists()).toBe(false)
  expect(document.activeElement).toBe(opener)
})

it('ignores clicks on the editing surface and dismisses a clean attachment on Escape', async () => {
  const file = new File([''], 'chart.png', { type: 'image/png' })
  const editor = mount(AttachmentPreview, { attachTo: document.body, props: { file, url: 'blob:image' }, global })
  await flushPromises()
  const dialog = editor.get('[role=dialog]')
  expect(document.activeElement).toBe(dialog.element)
  expect(editor.find('[aria-label=Edit]').exists()).toBe(false)
  const toolbar = editor.getComponent(ComposerAnnotationToolbar)
  expect(toolbar.props('tool')).toBeNull()
  await toolbar.get('[aria-label=Text]').trigger('click')
  await dialog.trigger('click')
  expect(editor.find('[role=toolbar]').exists()).toBe(true)
  const undo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
  dialog.element.dispatchEvent(undo)
  expect(undo.defaultPrevented).toBe(true)
  const popup = document.createElement('div')
  popup.setAttribute('data-reka-popper-content-wrapper', '')
  document.body.append(popup)
  await dialog.trigger('keydown', { key: 'Escape' })
  expect(editor.find('[role=dialog]').exists()).toBe(true)
  popup.remove()
  await dialog.trigger('keydown', { key: 'Escape' })
  expect(editor.find('[role=dialog]').exists()).toBe(false)
})

it('keeps tool selection in the editor and dismisses the menu before closing the preview', async () => {
  const file = new File([''], 'chart.png', { type: 'image/png' })
  const editor = mount(AttachmentPreview, { attachTo: document.body, props: { file, url: 'blob:image' }, global })
  await flushPromises()
  const toolbar = editor.getComponent(ComposerAnnotationToolbar)
  await toolbar.get('[aria-label=Text]').trigger('click')
  expect(toolbar.props('tool')).toBe('text')
  toolbar.vm.$emit('update:menu', 'color')
  await nextTick()
  expect(toolbar.props('menu')).toBe('color')
  await editor.get('[role=dialog]').trigger('keydown', { key: 'Escape' })
  expect(toolbar.props('menu')).toBeUndefined()
  expect(editor.find('[role=dialog]').exists()).toBe(true)
  await editor.setProps({ file: new File([''], 'other.png'), url: 'blob:other' })
  expect(editor.getComponent(ComposerAnnotationToolbar).props('tool')).toBeNull()
})
