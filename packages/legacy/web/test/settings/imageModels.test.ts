// @vitest-environment happy-dom
import SettingsScope from '~/components/settings/Scope.vue'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Images from '~/components/settings/models/Images.vue'
import SettingsModelsResults from '~/components/settings/models/Results.vue'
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
  const discover = vi.fn(async () => [
    { upstream: 'art/new', name: 'Studio Image', contextWindow: 0, modelIds: [] },
    { upstream: 'gpt-image-1', name: 'GPT Image', contextWindow: 0, modelIds: [] }
  ])
  const readCatalog = vi.fn(async () => [{ providers: [] }, { presets: [] }])
  const list = vi.fn(async () => ({ providers: [{ id: 'host', enabled: true, kind: 'openai' }], disabledByPolicy: false }))
  const update = vi.fn(async (value: { imageModel: string }) => value)
  const read = vi.fn(async () => ({ imageModel: '' }))
  for (const [key, value] of Object.entries({
    tt, computed, onMounted, ref,
    useImagesStore: () => Object.assign(images, { connected: true }), useProvidersStore: () => ({ readCatalog, discover }), useModelsStore: () => ({ list }),
    usePreferencesStore: () => ({ read, update }), useSessionStore: () => ({ deviceSettings: device, refreshDeviceSettings, updateDeviceSettings })
  })) vi.stubGlobal(key, value)
  const wrapper = mount(Images, {
    props: { serverOnly: !device },
    global: {
      components: { SettingsScope, SettingsProviderRemove, SettingsModelsResults, SettingsAddButton, SettingsModelsImageAdd, SettingsModelsImageRow, SettingsModelsImageRoles, UiButton, UiField, UiInput },
      mocks: { tt },
      stubs: {
        SettingsImagesProviders: { name: 'SettingsImagesProviders', props: ['groups'], template: '<div><div v-for="group in groups" :key="group.key"><slot :group="group" /></div></div>' },
        UiModal: { template: '<div role="dialog"><slot /></div>' },
        UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' },
        UiSettingsRow: { template: '<div><slot /></div>' }, UiTabs: true, UiIcon: true, UiSelect: true,
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiMenu: { template: '<div><slot name="trigger"/><slot/></div>' },
        UiMenuItem: { template: '<button><slot/></button>' },
        UiToggle: true, UiNotice: true, UiMonogram: true
      }
    }
  })
  return { wrapper, discover, refreshDeviceSettings, updateDeviceSettings, readCatalog, list, read, update }
}

it('keeps an image price draft when a competing role update holds the form lock', async () => {
  const images = new MockImagesApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.update>>>()
  const update = vi.spyOn(images, 'update').mockReturnValueOnce(pending.promise)
  const { wrapper } = setup(images)
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Edit pricing')
  const price = 'input[inputmode=decimal]'
  await wrapper.get(price).setValue('-2')
  await click('Save price')
  await flushPromises()
  expect(update).not.toHaveBeenCalled()
  await wrapper.get(price).setValue('0,12')
  await Promise.all([wrapper.get('[aria-label="Who may use it"] button').trigger('click'), click('Save price')])
  expect(update).toHaveBeenCalledExactlyOnceWith('gpt-image', { roles: ['user'] })
  pending.resolve({ ...(await images.settings()).models[0]!, roles: ['user'] })
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(price).element.value).toBe('0,12')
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
  expect(updateDeviceSettings).toHaveBeenCalledExactlyOnceWith({ imageModel: 'local:host/team/changed' })
  await wrapper.get('[aria-label="Remove GPT Image"]').trigger('click')
  await wrapper.get('[aria-label="Confirm name"]').setValue('GPT Image')
  await wrapper.findAll('button').find(item => item.text() === 'Confirm')!.trigger('click')
  await flushPromises()
  expect(wrapper.get<HTMLInputElement>(selector).element.value).toBe(' team/changed ')
  expect(settings).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenCalledTimes(2)
  expect(readCatalog).not.toHaveBeenCalled()
  expect(refreshDeviceSettings).toHaveBeenCalledOnce()
  expect(list).toHaveBeenCalledOnce()
  expect(wrapper.findAll('button').some(button => button.text() === 'Save')).toBe(false)
  expect(updateDeviceSettings).toHaveBeenCalledExactlyOnceWith({ imageModel: 'local:host/team/changed' })
})

it('loads personal image preferences without querying device settings or local providers on the web', async () => {
  const { wrapper, refreshDeviceSettings, list, read } = setup(new MockImagesApi())
  await flushPromises()
  expect(wrapper.text()).toContain('GPT Image')
  expect(read).toHaveBeenCalledOnce()
  expect(wrapper.find('[aria-label="Local provider"]').exists()).toBe(false)
  expect(refreshDeviceSettings).not.toHaveBeenCalled()
  expect(list).not.toHaveBeenCalled()
})

it('keeps edits typed while the device override is being cleared', async () => {
  const { wrapper, updateDeviceSettings } = setup(new MockImagesApi(), { imageModel: 'local:host/team/original' })
  await flushPromises()
  const pending = Promise.withResolvers<undefined>()
  updateDeviceSettings.mockReturnValueOnce(pending.promise)
  wrapper.getComponent('[aria-label="Local provider"]').vm.$emit('update:modelValue', '')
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
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Add by model ID')!.trigger('click')
  await wrapper.get('form input').setValue('shared')
  await wrapper.get('form [aria-pressed]').trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Back to models')!.trigger('click')
  await flushPromises()
  await wrapper.findAllComponents(SettingsAddButton)[1]!.trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Add by model ID')!.trigger('click')
  const form = wrapper.get('form')
  expect(form.find('[aria-pressed]').exists()).toBe(false)
  expect(form.get<HTMLInputElement>('input').element.value).toBe('')
  await form.get('input').setValue(' mine ')
  await form.get('input[inputmode=decimal]').setValue('invalid')
  await form.trigger('submit')
  expect(add).not.toHaveBeenCalled()
  await form.get('input[inputmode=decimal]').setValue('0')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledExactlyOnceWith({
    providerId: 'gemini', upstreamModel: 'mine', name: undefined, roles: undefined, pricing: { perImage: 0, input: 0, output: 0 }
  })
})

it('keeps separate names and groups for two removed providers', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  for (const name of ['North', 'South']) {
    catalog.models.push({ ...catalog.models[0]!, id: name, providerId: name, providerName: name })
  }
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const { wrapper } = setup(images)
  await flushPromises()
  expect(wrapper.getComponent({ name: 'SettingsImagesProviders' }).props('groups')).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'North', name: 'North', models: [expect.objectContaining({ id: 'North' })] }),
    expect.objectContaining({ key: 'South', name: 'South', models: [expect.objectContaining({ id: 'South' })] })
  ]))
})

it('keeps a single price editor across providers including rows whose provider was removed', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  catalog.models.push({ ...catalog.models[0]!, id: 'old', name: 'Legacy', providerId: 'removed', pricing: null, personal: true })
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const { wrapper } = setup(images)
  await flushPromises()
  expect(wrapper.text()).toContain('Legacy')
  expect(wrapper.findAll('[aria-label="Who may use it"]')).toHaveLength(0)
  await wrapper.get('[aria-label="Configure GPT Image"]').trigger('click')
  expect(wrapper.findAll('[aria-label="Who may use it"]')).toHaveLength(1)
  const edit = () => wrapper.findAll('button').find(button => button.text() === 'Edit pricing')!.trigger('click')
  await edit()
  await wrapper.get('input[inputmode=decimal]').setValue('3')
  await wrapper.get('[aria-label="Configure Legacy"]').trigger('click')
  expect(wrapper.find('[aria-label="Who may use it"]').exists()).toBe(false)
  await wrapper.findAll('button').filter(button => button.text() === 'Edit pricing').at(-1)!.trigger('click')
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
  await click('Edit pricing')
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
  await wrapper.get('[aria-label="Configure GPT Image"]').trigger('click')
  const role = '[aria-label="Who may use it"] button'
  await wrapper.get(role).trigger('click')
  await flushPromises()
  expect(wrapper.get(role).attributes('aria-pressed')).toBe('true')
  expect(catalog.models[0]!.roles).toEqual([])
  expect(wrapper.find('[aria-label="Your image model"]').exists()).toBe(true)
  wrapper.getComponent(SettingsScope).getComponent('ui-tabs-stub').vm.$emit('update:modelValue', 'server')
  await flushPromises()
  wrapper.getComponent('[aria-label="Server default image model"]').vm.$emit('update:modelValue', '')
  await flushPromises()
  expect(catalog.defaultModel).toBe('gpt-image')
})

it('retires an image price draft when a removed model id is reused', async () => {
  const { wrapper } = setup(new MockImagesApi())
  await flushPromises()
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Edit pricing')
  const price = 'input[inputmode=decimal]'
  await wrapper.get(price).setValue('7')
  await wrapper.get('[aria-label="Remove GPT Image"]').trigger('click')
  await wrapper.get('[aria-label="Confirm name"]').setValue('GPT Image')
  await wrapper.findAll('button').find(item => item.text() === 'Confirm')!.trigger('click')
  await flushPromises()
  await click('Add model')
  await click('Add by model ID')
  await wrapper.get('form input').setValue('gpt-image')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.find(price).exists()).toBe(false)
  await click('Edit pricing')
  expect(wrapper.get<HTMLInputElement>(price).element.value).toBe('0')
})

it('filters by image model name and ID and toggles without creating duplicates', async () => {
  const images = new MockImagesApi()
  const add = vi.spyOn(images, 'add')
  const update = vi.spyOn(images, 'update')
  const { wrapper, discover } = setup(images)
  await flushPromises()
  await wrapper.getComponent(SettingsAddButton).trigger('click')
  await flushPromises()
  expect(discover).toHaveBeenCalledWith('openai')
  const results = wrapper.getComponent(SettingsModelsResults)
  const search = results.get('input')
  await search.setValue('STUDIO')
  expect(results.props('shown').map(row => row.upstream)).toEqual(['art/new'])
  await search.setValue('art/new')
  const model = results.props('shown')[0]!
  results.vm.$emit('toggle', model, true)
  await flushPromises()
  expect(add).toHaveBeenCalledWith({ providerId: 'openai', upstreamModel: 'art/new', name: 'Studio Image' })
  results.vm.$emit('toggle', model, false)
  await flushPromises()
  expect(update).toHaveBeenCalledWith('art/new', { enabled: false })
  expect(add).toHaveBeenCalledOnce()
})

it('shows the image rate on the tile and separates text and resolution prices in details', async () => {
  const images = new MockImagesApi()
  const catalog = await images.settings()
  const model = catalog.models[0]!
  model.pricing = null
  model.rateCard = { rates: [
    { billable: 'output_image', unit: 'token', costUsd: 0.000015, variant: '', provider: '' },
    { billable: 'input_text', unit: 'token', costUsd: 0.000000125, variant: '', provider: '' },
    { billable: 'output_text', unit: 'token', costUsd: 0.00000075, variant: '', provider: '' }
  ] }
  catalog.models.push({ ...model, id: 'tiers', name: 'Tiers', rateCard: { rates: [
    { billable: 'output_image', unit: 'image', costUsd: 0.035, variant: 'high_resolution', provider: '' },
    { billable: 'output_image', unit: 'image', costUsd: 0.02, variant: '', provider: '' }
  ] } })
  vi.spyOn(images, 'settings').mockResolvedValue(catalog)
  const { wrapper } = setup(images)
  await flushPromises()
  const tile = wrapper.get('[aria-label="Configure GPT Image"]')
  expect(tile.text()).toContain('$0.125 / $15 / 1M tokens')
  expect(wrapper.text()).toContain('From $0.02 per image')
  await tile.trigger('click')
  expect(wrapper.text()).toContain('$0.75 / 1M tokens')
  expect(wrapper.find('[aria-label="Configure Tiers"]').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('$0.125 / $15 / 1M tokens')
  await wrapper.get('[aria-label="Back to models"]').trigger('click')
  expect(wrapper.find('[aria-label="Configure GPT Image"]').exists()).toBe(true)
  await wrapper.get('[aria-label="Configure Tiers"]').trigger('click')
  expect(wrapper.text()).toContain('high resolution')
  expect(wrapper.text()).toContain('$0.035 per image')
})

it('changes the personal image default only on explicit selection', async () => {
  const { wrapper, update } = setup(new MockImagesApi(), { imageModel: '' })
  await flushPromises()
  await wrapper.get('[aria-label="Configure GPT Image"]').trigger('click')
  expect(update).not.toHaveBeenCalled()
  await wrapper.findAll('button').find(button => button.text() === 'Set as my default')!.trigger('click')
  await flushPromises()
  expect(update).toHaveBeenCalledExactlyOnceWith({ imageModel: 'gpt-image' })
  expect(wrapper.text()).toContain('Use server default')
})
