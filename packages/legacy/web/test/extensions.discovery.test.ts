// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch, reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Catalog from '~/components/extensions/Catalog.vue'
import { DiscoverExtensionsResponseSchema } from '~/gen/harness/agent/v1/extensions_pb'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps pending and retry feedback with the catalog that started the page request', async () => {
  const previous = Promise.withResolvers<undefined>()
  const current = Promise.withResolvers<undefined>()
  const loadMore = vi.fn().mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise)
  for (const [key, value] of Object.entries({ computed, ref, watch, reactive, tt, useExtensionsStore: () => ({ loadMore }) })) vi.stubGlobal(key, value)
  const catalog = () => create(DiscoverExtensionsResponseSchema, { sections: [{ key: 'registry', nextCursor: 'more' }] })
  const store = reactive({ loadMore, listings: { connectors: catalog() }, problems: [] })
  for (const [key, value] of Object.entries({ computed, reactive, ref, watch, tt, useExtensionsStore: () => store })) vi.stubGlobal(key, value)
  const view = mount(Catalog, {
    props: { selected: 'connectors', sort: '', query: '', loading: false, skills: [], plugins: [], connectors: [], hideInstalled: false },
    global: {
      mocks: { tt },
      stubs: { UiButton: { template: '<button><slot /></button>' }, UiEmpty: true, UiIcon: true, UiNotice: true, UiLoader: true }
    }
  })
  const button = () => view.get('button')
  await button().trigger('click')
  expect(button().attributes('disabled')).toBeDefined()
  store.listings.connectors = catalog()
  await flushPromises()
  expect(button().text()).toBe('Show more')
  await button().trigger('click')
  previous.reject(new Error('old request'))
  await flushPromises()
  expect(button().attributes('disabled')).toBeDefined()
  current.reject(new Error('try again'))
  await flushPromises()
  expect(button().text()).toBe('Try again')
  store.listings.connectors = catalog()
  await flushPromises()
  expect(button().text()).toBe('Show more')
  view.unmount()
})
