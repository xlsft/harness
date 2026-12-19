// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsProviderFilter from '~/components/settings/provider/Filter.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Local from '~/components/settings/models/Local.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { tt } from '~~/modules/locales/runtime'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const endpoint = { id: 'host', name: 'Home', kind: 'custom', enabled: true, reachable: true, models: [] }
const initial = { providers: [endpoint], disabledByPolicy: false }

function setup(list = vi.fn().mockResolvedValue(initial)) {
  const models = { connected: true, list, remove: vi.fn(), pullOllamaModel: vi.fn() }
  const refreshModels = vi.fn()
  for (const [name, value] of Object.entries({
    tt, ref, computed, watch, onBeforeUnmount, onMounted,
    useDeviceStore: () => ({ refreshModels }), useModelsStore: () => models
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Local, {
    global: {
      mocks: { tt },
      components: { SettingsProviderRemove, SettingsProviderEntry, SettingsProviderFilter, UiButton, UiInput },
      stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' },
        UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' }, UiIcon: true, UiMonogram: true, UiToggle: true, UiNotice: { template: '<div role="alert"><slot /></div>' },
        SettingsProviderForm: true, UiField: true
      }
    }
  })
  const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  return { wrapper, models, refreshModels, click }
}

it('keeps the forced probe result when startup finishes last', async () => {
  const startup = Promise.withResolvers<typeof initial>()
  const { wrapper, click, refreshModels } = setup(vi.fn().mockReturnValueOnce(startup.promise).mockResolvedValue(initial))
  await click('Refresh')
  await flushPromises()
  startup.resolve({ providers: [], disabledByPolicy: true })
  await flushPromises()
  expect(wrapper.text()).toContain('Home')
  expect(refreshModels).toHaveBeenCalledOnce()
})

it('locks a provider through its mutation and the following probe', async () => {
  const probe = Promise.withResolvers<typeof initial>()
  const { wrapper, models, click } = setup(vi.fn().mockResolvedValueOnce(initial).mockReturnValueOnce(probe.promise))
  await flushPromises()
  await click('Home')
  await click('Remove')
  expect(models.remove).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('Home')
  await Promise.all([click('Confirm'), click('Confirm')])
  await flushPromises()
  await click('Remove')
  expect(models.remove).toHaveBeenCalledExactlyOnceWith('host')
  probe.resolve({ providers: [], disabledByPolicy: false })
  await flushPromises()
  expect(models.list).toHaveBeenCalledTimes(2)
})

it('cancels a pull on disposal without launching another probe on late completion', async () => {
  const pending = Promise.withResolvers<undefined>()
  const { wrapper, models, refreshModels } = setup(vi.fn().mockResolvedValue({ providers: [{ ...endpoint, kind: 'ollama' }], disabledByPolicy: false }))
  const cancel = vi.fn()
  models.pullOllamaModel.mockReturnValue({ done: pending.promise, cancel })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Home')!.trigger('click')
  await wrapper.get('input').setValue('example:latest')
  await wrapper.get('form').trigger('submit')
  wrapper.unmount()
  expect(cancel).toHaveBeenCalledOnce()
  pending.resolve(undefined)
  await flushPromises()
  expect(models.list).toHaveBeenCalledOnce()
  expect(refreshModels).not.toHaveBeenCalled()
})

it('unlocks a pull after a synchronous startup failure and refreshes once on retry', async () => {
  const { wrapper, models, refreshModels } = setup(vi.fn().mockResolvedValue({ providers: [{ ...endpoint, kind: 'ollama' }], disabledByPolicy: false }))
  models.pullOllamaModel.mockImplementationOnce(() => {
    throw new Error('[unavailable] Offline')
  }).mockReturnValueOnce({ done: Promise.resolve(), cancel: vi.fn() })
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'Home')!.trigger('click')
  await wrapper.get('input').setValue('example:latest')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Offline')
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('example:latest')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(models.pullOllamaModel).toHaveBeenCalledTimes(2)
  expect(refreshModels).toHaveBeenCalledOnce()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})
