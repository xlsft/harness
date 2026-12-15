// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import BrowserPane from '~/components/browser/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '../modules/ui/components/form/input/Input.vue'

const url = 'https://example.org/private'
const editing = ref(false)
const address = ref('')
const go = vi.fn()
vi.mock('~/composables/panes/usePanes', () => ({ usePanes: () => ({ closePane: vi.fn() }) }))
vi.mock('~/composables/browser/useSessionBrowser', () => ({
  useSessionBrowser: () => ({ view: {}, navigation: {}, tab: ref({ url }), state: ref({}), address, editing, go })
}))

afterEach(() => {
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
      components: { UiInput },
      stubs: {
        UiPanel: { template: '<div><slot name="actions"/><slot name="toolbar"/></div>' },
        UiMenu: { template: '<div><slot /></div>' },
        UiMenuItem: { template: '<button><slot /></button>' },
        UiButton: true, UiTabs: true, UiIconButton: true, UiIcon: true, UiEmpty: true, UiMark: true, BrowserPreviewBar: true
      }
    }
  })
  return { wrapper, add }
}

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
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(copy).toHaveBeenCalledWith(url)
  expect(add).toHaveBeenCalledWith(expect.objectContaining({ color: 'error' }))
  expect(JSON.stringify(add.mock.calls)).not.toContain(url)
  wrapper.unmount()
})
