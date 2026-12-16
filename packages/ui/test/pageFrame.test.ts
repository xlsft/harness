// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import PageFrame from '~/components/page/Frame.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps navigation mounted while the page loads and registers shortcuts once', async () => {
  const shortcuts = vi.fn()
  vi.stubGlobal('useShortcuts', shortcuts)
  const loading = Promise.withResolvers<string>()
  const page = defineComponent({
    async setup() {
      const text = await loading.promise
      return () => h('article', text)
    }
  })
  const wrapper = mount(PageFrame, {
    slots: { default: () => h(page) },
    global: {
      stubs: {
        UDashboardGroup: { template: '<main><slot /></main>' },
        AppSidebar: { template: '<nav />' },
        PageHeader: { template: '<header />' },
        UiLoader: { template: '<progress />' }
      }
    }
  })
  const sidebar = wrapper.get('nav').element
  expect(wrapper.get('main').attributes('storage-key')).toBe('harness-layout-2')
  expect(wrapper.find('progress').exists()).toBe(true)
  loading.resolve('Ready')
  await flushPromises()
  expect(wrapper.find('progress').exists()).toBe(false)
  expect(wrapper.get('article').text()).toBe('Ready')
  expect(wrapper.get('nav').element).toBe(sidebar)
  expect(shortcuts).toHaveBeenCalledOnce()
  wrapper.unmount()
})
