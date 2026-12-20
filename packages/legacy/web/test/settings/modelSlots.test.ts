// @vitest-environment happy-dom
import SettingsScope from '~/components/settings/Scope.vue'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Slots from '~/components/settings/models/Slots.vue'
import ComposerModels from '~/components/composer/Models.vue'
import SettingsModelsPicker from '~/components/settings/models/Picker.vue'
import UiMenu from '../../modules/ui/components/overlay/menu/Menu.vue'
import UiMenuItem from '../../modules/ui/components/overlay/menu-item/MenuItem.vue'
import UiInput from '../../modules/ui/components/form/input/Input.vue'
import { MockProvidersApi } from '~~/test/fixtures/settings/providers'
import { emptySlots, type ModelSlots } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'

afterEach(() => vi.unstubAllGlobals())

async function setup(editable = true, advisor?: string) {
  const slots = { ...emptySlots(), main: 'one', plan: 'hidden' }
  const setSlots = vi.fn(async (next: ModelSlots) => next)
  const refreshModels = vi.fn()
  const store = { connected: true, getSlots: async () => ({ slots, editable, defaults: emptySlots() }), setSlots }
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt,
    useProvidersStore: () => store, useDeviceStore: () => ({ refreshModels })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Slots, {
    props: { providers: [] },
    slots: advisor ? { default: advisor } : {},
    global: {
      mocks: { tt },
      components: { SettingsScope },
      stubs: {
        UiTabs: true,
        UiSettingsRow: { template: '<div><slot /></div>' },
        UiNotice: { template: '<p role="alert"><slot /></p>' },
        SettingsModelsPicker: { props: ['modelValue'], template: '<button @click="$emit(\'update:modelValue\', \'two\')">{{ modelValue }}</button>' }
      }
    }
  })
  await flushPromises()
  return { wrapper, setSlots, refreshModels, slots }
}

it('keeps the defaults heading and description together above both tabs', async () => {
  const { wrapper } = await setup(true, 'Personal advisor')
  const tabs = wrapper.getComponent('ui-tabs-stub')
  const heading = wrapper.get('h3').element
  expect(heading.nextElementSibling?.textContent).toContain('advisor')
  expect(heading.parentElement?.nextElementSibling).toBe(tabs.element)
  tabs.vm.$emit('update:modelValue', 'server')
  await flushPromises()
  expect(wrapper.get('h3').element).toBe(heading)
  expect(wrapper.text()).not.toContain('Personal advisor')
  wrapper.unmount()
})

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

it('saves server defaults without an agent in the web client', async () => {
  const { wrapper, setSlots, refreshModels } = await setup()
  await wrapper.setProps({ serverOnly: true })
  await wrapper.get('button').trigger('click')
  await flushPromises()
  expect(setSlots).toHaveBeenCalledOnce()
  expect(refreshModels).not.toHaveBeenCalled()
  expect(wrapper.text()).not.toContain('advisor')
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

it('uses the chat search for server defaults and saves or clears a model', async () => {
  const api = new MockProvidersApi(true)
  const setSlots = vi.spyOn(api, 'setSlots')
  for (const [name, value] of Object.entries({
    computed, onMounted, ref, tt,
    useProvidersStore: () => api,
    useDeviceStore: () => ({}),
    useSessionStore: () => ({ models: [] })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Slots, {
    props: { providers: (await api.list()).providers },
    global: {
      components: { SettingsScope, SettingsModelsPicker, ComposerModels, UiMenu, UiMenuItem, UiInput },
      mocks: { tt },
      stubs: {
        UiSettingsRow: { template: '<div><slot /></div>' },
        UiNotice: true,
        UiIcon: true,
        UPopover: {
          props: ['open'],
          emits: ['update:open'],
          template: `<div><div @click="$emit('update:open', !open)"><slot /></div><slot v-if="open" name="content" /></div>`
        }
      }
    }
  })
  await flushPromises()
  const main = wrapper.get('button[aria-label="Default model"]')
  await main.trigger('click')
  expect(wrapper.getComponent(ComposerModels).props('scope')).toEqual({ kind: 'server' })
  const search = wrapper.get('input[aria-label="Search models"]')
  await search.setValue('haiku')
  expect(wrapper.findAll('[role="menuitemradio"]')).toHaveLength(1)
  await search.trigger('keydown.enter')
  await flushPromises()
  expect(setSlots).toHaveBeenCalledWith(expect.objectContaining({ main: 'claude-haiku' }))
  expect(main.text()).toContain('Claude Haiku')
  expect(wrapper.find('[role="menu"]').exists()).toBe(false)
  await main.trigger('click')
  await wrapper.get('[role="menuitemradio"]').trigger('click')
  await flushPromises()
  expect(setSlots).toHaveBeenLastCalledWith(expect.objectContaining({ main: '' }))
  wrapper.unmount()
})
