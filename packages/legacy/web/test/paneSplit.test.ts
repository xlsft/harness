// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { SplitterPanel } from 'reka-ui'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import UiSplitHandle from '~~/modules/ui/components/layout/split-handle/SplitHandle.vue'
import SessionHeader from '~/components/session/Header.vue'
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

it.each([0, 1000])('restores the split after mounting at %i pixels without replacing the pane', async (width) => {
  const media = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => media)
  const togglePane = vi.fn()
  const current = createSessionState('split')
  current.meta.title = 'Review'
  for (const [name, value] of Object.entries({
    ref, computed, useTemplateRef,
    usePanes: () => ({ menu: ref(), isOpen: (pane: string) => pane === 'browser', togglePane }), useSessionStore: () => ({ current }),
    useStylesStore: () => ({ view: vi.fn() }), useRoute: () => ({ query: {} }),
    useShowRequests: vi.fn(), useSlashActions: vi.fn(), useShortcuts: vi.fn()
  })) vi.stubGlobal(name, value)
  const observers = new Set<() => void>()
  vi.stubGlobal('ResizeObserver', class extends ResizeObserver {
    constructor(private callback: ResizeObserverCallback) {
      super(callback)
    }

    observe(element: Element) {
      observers.add(() => this.callback([{
        target: element, contentRect: element.getBoundingClientRect(),
        borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: []
      }], this))
    }
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, width, 800))
  const wrapper = mount(Index, {
    attachTo: document.body,
    global: {
      components: { SessionHeader, UiSplitHandle },
      mocks: { tt: String },
      stubs: {
        UDashboardGroup: { template: '<div><slot /></div>' },
        PageFrame: { template: '<div><slot name="workspace" /></div>' },
        PageHeader: { template: '<header><slot /></header>' },
        UiIconButton: { template: '<button />' },
        UiIcon: true, AppSidebar: true, SessionFrame: true, SessionCreate: true,
        SessionTitle: true, ComposerTools: true,
        UiMenu: { template: '<div><slot name="trigger" /></div>' }, TranscriptFrame: true, RemoteNotice: true, ComposerFrame: true,
        AccountCloud: true, PaneLayout: true, PaneHost: true
      }
    }
  })
  try {
    await nextTick()
    if (!width) {
      for (const notify of observers) notify()
      await nextTick()
      expect(wrapper.find('#main').exists()).toBe(false)
      width = 1000
    }
    for (const notify of observers) notify()
    await nextTick()
    const chat = wrapper.getComponent(SplitterPanel).vm
    const pane = wrapper.get('pane-layout-stub').element
    const handle = wrapper.get('[role="separator"]')
    await handle.trigger('mousedown', { clientX: 600, clientY: 300, buttons: 1 })
    await handle.trigger('mousemove', { clientX: 5, clientY: 300, buttons: 1 })
    await handle.trigger('mouseup', { clientX: 5, clientY: 300 })
    await nextTick()
    expect(chat.getSize()).toBe(0)
    expect(wrapper.get('#main').attributes()).toHaveProperty('inert')
    expect(getComputedStyle(wrapper.get('#panes').element).pointerEvents).not.toBe('none')
    const header = wrapper.get('#panes header')
    expect(header.get('h1').text()).toBe('Review')
    expect(header.find('ui-icon-stub[name="chat"]').exists()).toBe(false)
    expect(handle.classes()).toContain('opacity-0')
    expect(header.get('button[icon="globe"]').attributes('active')).toBe('true')
    await header.get('button[icon="terminal"]').trigger('click')
    expect(togglePane).toHaveBeenCalledWith('terminal')
    await wrapper.get('button[icon="right"]').trigger('click')
    expect(handle.classes()).not.toContain('opacity-0')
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
