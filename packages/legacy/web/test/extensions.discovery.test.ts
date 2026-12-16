// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Discover from '~/components/extensions/Discover.vue'
import { DiscoverExtensionsResponseSchema } from '~/gen/harness/agent/v1/extensions_pb'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps pending and retry feedback with the catalog that started the page request', async () => {
  const previous = Promise.withResolvers<undefined>()
  const current = Promise.withResolvers<undefined>()
  const loadMore = vi.fn().mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise)
  for (const [key, value] of Object.entries({ computed, ref, watch, tt, useExtensionsStore: () => ({ loadMore }) })) vi.stubGlobal(key, value)
  const catalog = () => create(DiscoverExtensionsResponseSchema, { sections: [{ key: 'registry', nextCursor: 'more' }] })
  const view = mount(Discover, {
    props: { data: catalog(), section: 'registry', type: 'connectors', query: '', category: '', loading: false },
    global: {
      mocks: { tt },
      stubs: { UiButton: { template: '<button><slot /></button>' }, UiEmpty: true, UiIcon: true, UiNotice: true, ExtensionsCard: true }
    }
  })
  const button = () => view.get('[data-section="registry"] button')
  await button().trigger('click')
  expect(button().text()).toBe('Loading…')
  await view.setProps({ data: catalog() })
  expect(button().text()).toBe('Show more')
  await button().trigger('click')
  previous.reject(new Error('old request'))
  await flushPromises()
  expect(button().text()).toBe('Loading…')
  current.reject(new Error('try again'))
  await flushPromises()
  expect(button().text()).toBe('Try again')
  await view.setProps({ data: catalog() })
  expect(button().text()).toBe('Show more')
  view.unmount()
})
