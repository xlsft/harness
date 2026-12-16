// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Slots from '~/components/settings/models/Slots.vue'
import { emptySlots, type ModelSlots } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

async function setup(editable = true) {
  const slots = { ...emptySlots(), main: 'one', plan: 'hidden' }
  const setSlots = vi.fn(async (next: ModelSlots) => next)
  const refreshModels = vi.fn()
  const store = { connected: true, getSlots: async () => ({ slots, editable, defaults: emptySlots() }), setSlots }
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt,
    useProvidersStore: () => store, useDeviceStore: () => ({ refreshModels })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Slots, {
    props: { providers: [] },
    global: {
      mocks: { tt },
      stubs: {
        UiSettingsRow: { template: '<div><slot /></div>' },
        UiNotice: { template: '<p role="alert"><slot /></p>' },
        SettingsModelsPicker: { props: ['modelValue'], template: '<button @click="$emit(\'update:modelValue\', \'two\')">{{ modelValue }}</button>' }
      }
    }
  })
  await flushPromises()
  return { wrapper, setSlots, refreshModels, slots }
}

it('serializes default model changes through catalog refresh and retains hidden slots', async () => {
  const { wrapper, setSlots, refreshModels, slots } = await setup()
  const refresh = Promise.withResolvers<undefined>()
  refreshModels.mockReturnValueOnce(refresh.promise)
  const main = wrapper.get('button')
  const first = main.trigger('click')
  await main.trigger('click')
  await first
  await flushPromises()
  expect(setSlots).toHaveBeenCalledExactlyOnceWith({ ...slots, main: 'two' })
  expect(refreshModels).toHaveBeenCalledOnce()
  expect(main.attributes('disabled')).toBeDefined()
  refresh.resolve(undefined)
  await flushPromises()
  expect(main.attributes('disabled')).toBeUndefined()
  wrapper.unmount()
})

it('restores the previous selection on failure and allows retry', async () => {
  const { wrapper, setSlots, refreshModels } = await setup()
  setSlots.mockRejectedValueOnce(new Error('Unavailable'))
  const main = wrapper.get('button')
  await main.trigger('click')
  await flushPromises()
  expect(main.text()).toBe('one')
  expect(wrapper.get('[role=alert]').text()).toBe('Unavailable')
  expect(refreshModels).not.toHaveBeenCalled()
  await main.trigger('click')
  await flushPromises()
  expect(main.text()).toBe('two')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  wrapper.unmount()
})

it('keeps the server defaults read-only for non-editors', async () => {
  const { wrapper } = await setup(false)
  expect(wrapper.find('button').exists()).toBe(false)
  expect(wrapper.text()).toContain('one')
  wrapper.unmount()
})
