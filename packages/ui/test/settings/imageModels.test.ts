// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Images from '~/components/settings/models/Images.vue'
import SettingsModelsImageAdd from '~/components/settings/models/ImageAdd.vue'
import SettingsModelsImageRow from '~/components/settings/models/ImageRow.vue'
import SettingsModelsImageRoles from '~/components/settings/models/ImageRoles.vue'
import { MockImagesApi } from '~~/test/fixtures/settings/images'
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
      components: { SettingsModelsImageAdd, SettingsModelsImageRow, SettingsModelsImageRoles, UiButton, UiField, UiInput },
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

it('discards the previous creation draft and omits access roles for personal providers', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  catalog.providers[1]!.personal = true
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const add = vi.spyOn(images, 'add')
  const { wrapper } = setup(images)
  await flushPromises()
  const buttons = wrapper.findAll('button').filter(button => button.text() === 'Add model')
  await buttons[0]!.trigger('click')
  await wrapper.get('form input').setValue('shared')
  await wrapper.get('form [aria-pressed]').trigger('click')
  await buttons[1]!.trigger('click')
  const form = wrapper.get('form')
  expect(form.find('[aria-pressed]').exists()).toBe(false)
  expect(form.get<HTMLInputElement>('input').element.value).toBe('')
  await form.get('input').setValue(' mine ')
  await form.get('input[inputmode=decimal]').setValue('0')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledExactlyOnceWith({
    providerId: 'gemini', upstreamModel: 'mine', name: undefined, roles: undefined, pricing: { perImage: 0, input: 0, output: 0 }
  })
})

it('keeps a single price editor across providers including rows whose provider was removed', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  catalog.models.push({ ...catalog.models[0]!, id: 'old', name: 'Legacy', providerId: 'removed', pricing: null, personal: true })
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const { wrapper } = setup(images)
  await flushPromises()
  expect(wrapper.text()).toContain('Legacy')
  expect(wrapper.findAll('[aria-label="Who may use it"]')).toHaveLength(1)
  const prices = wrapper.findAll('button').filter(button => button.text() === 'Price')
  await prices[0]!.trigger('click')
  await wrapper.get('input[inputmode=decimal]').setValue('3')
  await prices[1]!.trigger('click')
  const fields = wrapper.findAll<HTMLInputElement>('input[inputmode=decimal]')
  expect(fields.map(field => field.element.value)).toEqual(['0', '0', '0'])
})

it('keeps later edits when the first image price save finishes', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.update>>>()
  const update = vi.spyOn(images, 'update').mockReturnValueOnce(pending.promise)
  const { wrapper } = setup(images)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Price')
  const field = 'input[inputmode=decimal]'
  await wrapper.get(field).setValue('0.1')
  await click('Save price')
  await wrapper.get(field).setValue('0.2')
  const pricing = { perImage: 0.1, input: 5, output: 40 }
  expect(update).toHaveBeenCalledExactlyOnceWith('gpt-image', { pricing })
  pending.resolve({ ...catalog.models[0]!, pricing })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(field).element.value).toBe('0.2')
  await click('Save price')
  await flushPromises()
  expect(update).toHaveBeenLastCalledWith('gpt-image', { pricing: { ...pricing, perImage: 0.2 } })
  expect(wrapper.find(field).exists()).toBe(false)
})

it('applies confirmed role and default changes without writing into the catalog response', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const { wrapper } = setup(images)
  await flushPromises()
  const role = '[aria-label="Who may use it"] button'
  await wrapper.get(role).trigger('click')
  await flushPromises()
  expect(wrapper.get(role).attributes('aria-pressed')).toBe('true')
  expect(catalog.models[0]!.roles).toEqual([])
  wrapper.getComponent('[aria-label="Server default image model"]').vm.$emit('update:modelValue', '')
  await flushPromises()
  expect(catalog.defaultModel).toBe('gpt-image')
})

it('retires an image price draft when a removed model id is reused', async () => {
  const { wrapper } = setup(new MockImagesApi())
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Price')
  const price = 'input[inputmode=decimal]'
  await wrapper.get(price).setValue('7')
  await wrapper.get('[aria-label="Remove GPT Image"]').trigger('click')
  await flushPromises()
  await click('Add model')
  await wrapper.get('form input').setValue('gpt-image')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.find(price).exists()).toBe(false)
  await click('Price')
  expect(wrapper.get<HTMLInputElement>(price).element.value).toBe('0')
})
