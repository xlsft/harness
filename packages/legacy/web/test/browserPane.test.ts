// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import BrowserPane from '~/components/browser/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiPanel from '../modules/ui/components/layout/panel/Panel.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'

const dock = ref<import('~/lib/browser/connection').BrowserDock>()
const url = 'https://example.org/private'
const editing = ref(false)
const address = ref('')
const go = vi.fn()
const tabs = ref<{ id: string, url: string }[]>([])
const toggleDevTools = vi.fn()
const closeTab = vi.fn()
const closePane = vi.fn()
const stopBrowser = vi.fn(async () => true)
vi.mock('~/composables/panes/usePanes', () => ({ usePanes: () => ({ closePane }) }))
vi.mock('~/composables/browser/useSessionBrowser', () => ({
  useSessionBrowser: () => ({
    realChrome: ref(false),
    dock, inspector: { canvas: ref() },
    view: { frame: ref({ width: 600, height: 600 }), canvas: ref(), stage: ref(), drawn: ref({ width: 0, height: 0 }) },
    navigation: { closeTab, toggleDevTools },
    tabs, stopBrowser,
    tab: ref({ url }),
    state: ref({}),
    address, editing, go
  })
}))

afterEach(() => {
  dock.value = undefined
  tabs.value = []
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountBrowser() {
  const add = vi.fn()
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useSessionStore', () => ({}))
  vi.stubGlobal('useToast', () => ({ add }))
  const wrapper = mount(BrowserPane, {
    props: { session: createSessionState('one'), menu: 'settings' },
    global: {
      mocks: { tt },
      components: { UiInput, UiPanel },
      stubs: {
        UiMenu: { props: ['open', 'label'], template: '<div v-if="open" role="menu" :aria-label="label"><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' },
        UiButton: true, UiNotice: true, UiTabs: { name: 'UiTabs', emits: ['close'], template: '<div />' }, UiIconButton: true, UiIcon: true, UiEmpty: true, UiMark: true, BrowserPreviewBar: true
      }
    }
  })
  return { wrapper, add }
}

it('overlays the page on the native DevTools placeholder in the same pane', () => {
  dock.value = { id: 'tools', x: 200, y: 0, width: 600, height: 600, outerWidth: 800, outerHeight: 600 }
  const { wrapper } = mountBrowser()
  const [tools, page] = wrapper.findAll('canvas')
  expect(tools!.isVisible()).toBe(true)
  expect(page!.isVisible()).toBe(true)
  expect(page!.element.parentElement?.style.left).toBe('25%')
  expect(page!.element.parentElement?.style.width).toBe('75%')
  wrapper.unmount()
})

it('edits the browser address until blur and navigates on Enter', async () => {
  const { wrapper } = mountBrowser()
  const input = wrapper.get('input')
  await input.trigger('focus')
  expect(editing.value).toBe(true)
  await input.setValue(url)
  expect(address.value).toBe(url)
  await input.trigger('keydown', { key: 'Enter' })
  expect(go).toHaveBeenCalledOnce()
  await input.trigger('blur')
  expect(editing.value).toBe(false)
  wrapper.unmount()
})

it('shows clipboard failures without leaking the browser address', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error(url))
  const { wrapper, add } = mountBrowser()
  await wrapper.get('[role=menu][aria-label="Browser settings"] button').trigger('click')
  expect(wrapper.find('[role=menu]').exists()).toBe(false)
  await flushPromises()
  expect(copy).toHaveBeenCalledWith(url)
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  expect(JSON.stringify(add.mock.calls)).not.toContain(url)
  wrapper.unmount()
})

it('stops the browser only when closing its last tab and keeps the pane on failure', async () => {
  tabs.value = [{ id: 'a', url }, { id: 'b', url }]
  const { wrapper } = mountBrowser()
  const strip = wrapper.getComponent({ name: 'UiTabs' })
  strip.vm.$emit('close', 'a')
  expect(closeTab).toHaveBeenCalledExactlyOnceWith('a')
  expect(stopBrowser).not.toHaveBeenCalled()
  tabs.value = [{ id: 'b', url }]
  stopBrowser.mockResolvedValueOnce(false)
  strip.vm.$emit('close', 'b')
  await flushPromises()
  expect(stopBrowser).toHaveBeenCalledOnce()
  expect(closePane).not.toHaveBeenCalled()
  strip.vm.$emit('close', 'b')
  await flushPromises()
  expect(closePane).toHaveBeenCalledExactlyOnceWith('browser')
  expect(closeTab).toHaveBeenCalledOnce()
  wrapper.unmount()
})

it('opens DevTools from the menu and handles shortcuts inside the browser pane', async () => {
  const { wrapper } = mountBrowser()
  await wrapper.findAll('[role=menu] button').find(button => button.text() === 'Chrome DevTools')!.trigger('click')
  expect(toggleDevTools).toHaveBeenCalledOnce()
  const input = wrapper.get('input')
  await input.trigger('keydown', { key: 'F12' })
  await input.trigger('keydown', { key: 'F12', repeat: true })
  await input.trigger('keydown', { code: 'KeyI', ctrlKey: true, shiftKey: true })
  await input.trigger('keydown', { code: 'KeyI', metaKey: true, altKey: true })
  await input.trigger('keydown', { code: 'KeyI', metaKey: true })
  expect(toggleDevTools).toHaveBeenCalledTimes(4)
  wrapper.unmount()
})
