// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Images from '~/components/settings/models/Images.vue'
import SettingsModelsImageRoles from '~/components/settings/models/ImageRoles.vue'
import { MockImagesApi } from '~/lib/images/mock'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function setup(images: MockImagesApi, device?: { imageModel: string }) {
  const refreshDeviceSettings = vi.fn()
  const updateDeviceSettings = vi.fn()
  const readCatalog = vi.fn(async () => [{ providers: [] }, { presets: [] }])
  const list = vi.fn(async () => ({ providers: [{ id: 'host', enabled: true, kind: 'openai' }], disabledByPolicy: false }))
  const read = vi.fn(async () => ({ imageModel: '' }))
  for (const [key, value] of Object.entries({
    tt, computed, onMounted, ref,
    useImagesStore: () => Object.assign(images, { connected: true }), useProvidersStore: () => ({ readCatalog }), useModelsStore: () => ({ list }),
    usePreferencesStore: () => ({ read }), useSessionStore: () => ({ deviceSettings: device, refreshDeviceSettings, updateDeviceSettings })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(Images, {
    props: { serverOnly: !device },
    global: {
      components: { SettingsModelsImageRoles, UiButton, UiField, UiInput },
      mocks: { tt },
      stubs: {
        UiSettingsSection: { template: '<section><slot /></section>' },
        UiSettingsRow: { template: '<div><slot /></div>' }, UiIcon: true, UiSelect: true,
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiToggle: true, UiNotice: true, UiMonogram: true
      }
    }
  })
  return { wrapper, refreshDeviceSettings, updateDeviceSettings, readCatalog, list, read }
}

it('keeps an image price draft when a competing role update holds the form lock', async () => {
  const images = new MockImagesApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.update>>>()
  const update = vi.spyOn(images, 'update').mockReturnValueOnce(pending.promise)
  const { wrapper } = setup(images)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Price')
  const price = 'input[inputmode=decimal]'
  await wrapper.get('input[inputmode=decimal]').setValue('0.12')
  await Promise.all([wrapper.get('[aria-label="Who may use it"] button').trigger('click'), click('Save price')])
  expect(update).toHaveBeenCalledExactlyOnceWith('gpt-image', { roles: ['user'] })
  pending.resolve({ ...(await images.settings()).models[0]!, roles: ['user'] })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(price).element.value).toBe('0.12')
  await click('Save price')
  await flushPromises()
  expect(update).toHaveBeenLastCalledWith('gpt-image', { pricing: { perImage: 0.12, input: 5, output: 40 } })
  expect(wrapper.find(price).exists()).toBe(false)
})

it('keeps a device model draft when removing a server model and refreshes only affected choices', async () => {
  const images = new MockImagesApi()
  const settings = vi.spyOn(images, 'settings')
  const { wrapper, refreshDeviceSettings, updateDeviceSettings, readCatalog, list, read } = setup(images, { imageModel: 'local:host/team/original' })
  await flushPromises()
  const selector = '[aria-label="Local image model"]'
  expect(wrapper.get<HTMLInputElement>(selector).element.value).toBe('team/original')
  await wrapper.get(selector).setValue(' team/changed ')
  await wrapper.get('[aria-label="Remove GPT Image"]').trigger('click')
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(selector).element.value).toBe(' team/changed ')
  expect(settings).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenCalledTimes(2)
  expect(readCatalog).toHaveBeenCalledOnce()
  expect(refreshDeviceSettings).toHaveBeenCalledOnce()
  expect(list).toHaveBeenCalledOnce()
  await wrapper.findAll('button').find(button => button.text() === 'Save')!.trigger('click')
  expect(updateDeviceSettings).toHaveBeenCalledExactlyOnceWith({ imageModel: 'local:host/team/changed' })
})

it('loads server model rows without querying user or device preferences in server-only settings', async () => {
  const { wrapper, refreshDeviceSettings, list, read } = setup(new MockImagesApi())
  await flushPromises()
  expect(wrapper.text()).toContain('GPT Image')
  expect(read).not.toHaveBeenCalled()
  expect(refreshDeviceSettings).not.toHaveBeenCalled()
  expect(list).not.toHaveBeenCalled()
})

it('keeps edits typed while the device override is being cleared', async () => {
  const { wrapper, updateDeviceSettings } = setup(new MockImagesApi(), { imageModel: 'local:host/team/original' })
  await flushPromises()
  const pending = Promise.withResolvers<undefined>()
  updateDeviceSettings.mockReturnValueOnce(pending.promise)
  await wrapper.findAll('button').find(button => button.text() === 'Clear')!.trigger('click')
  expect(updateDeviceSettings).toHaveBeenCalledExactlyOnceWith({ imageModel: '' })
  const selector = '[aria-label="Local image model"]'
  await wrapper.get(selector).setValue('team/new')
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(selector).element.value).toBe('team/new')
})
