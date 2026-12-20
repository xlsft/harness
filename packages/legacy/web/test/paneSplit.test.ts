// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { SplitterPanel } from 'reka-ui'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Index from '~/pages/index.vue'
import { createSessionState } from '~/lib/session/reducer'

vi.mock('~/composables/settings/useSettingsRead', () => ({ useSettingsRead: vi.fn() }))
vi.mock('~/composables/panes/usePaneLayout', () => ({
  usePaneWorkspace: () => ({
    panes: ref(['browser']), tree: ref({ kind: 'pane', pane: 'browser' }), width: ref(0)
  })
}))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('restores the split from the right chevron without replacing the pane', async () => {
  const media = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => media)
  const current = createSessionState('split')
  current.meta.title = 'Review'
  for (const [name, value] of Object.entries({
    computed, useTemplateRef, useSessionStore: () => ({ current }),
    useStylesStore: () => ({ view: vi.fn() }), useRoute: () => ({ query: {} }),
    useShowRequests: vi.fn(), useSlashActions: vi.fn(), useShortcuts: vi.fn()
  })) vi.stubGlobal(name, value)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800))
  const wrapper = mount(Index, {
    global: {
      mocks: { tt: String },
      stubs: {
        UDashboardGroup: { template: '<div><slot /></div>' },
        PageFrame: { template: '<div><slot name="workspace" /></div>' },
        PageHeader: { template: '<header><slot /></header>' },
        UiIconButton: { template: '<button />' },
        UiIcon: true, AppSidebar: true, SessionFrame: true, SessionCreate: true,
        SessionHeader: true, TranscriptFrame: true, RemoteNotice: true, ComposerFrame: true,
        AccountCloud: true, UiSplitHandle: true, PaneLayout: true, PaneHost: true
      }
    }
  })
  try {
    await nextTick()
    const chat = wrapper.getComponent(SplitterPanel).vm
    const pane = wrapper.get('pane-layout-stub').element
    chat.resize(110)
    await nextTick()
    expect(chat.getSize()).toBe(0)
    expect(wrapper.get('#main').attributes()).toHaveProperty('inert')
    expect(wrapper.text()).toContain('Review')
    await wrapper.get('button[icon="right"]').trigger('click')
    expect(chat.getSize()).toBeGreaterThanOrEqual(320)
    expect(wrapper.find('button[icon="right"]').exists()).toBe(false)
    expect(wrapper.get('pane-layout-stub').element).toBe(pane)

    chat.resize(0)
    await nextTick()
    media.dispatchEvent(Object.assign(new Event('change'), { matches: false }))
    await nextTick()
    expect(wrapper.find('pane-host-stub').exists()).toBe(true)
    expect(wrapper.find('#panes').exists()).toBe(false)
    expect(wrapper.get('#main').attributes()).not.toHaveProperty('inert')
  } finally {
    wrapper.unmount()
  }
})
