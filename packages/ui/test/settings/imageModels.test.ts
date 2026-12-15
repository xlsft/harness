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

function setup(images: MockImagesApi) {
  for (const [key, value] of Object.entries({
    tt, computed, onMounted, ref,
    useImagesStore: () => images, useProvidersStore: () => ({}), useModelsStore: () => ({}),
    usePreferencesStore: () => ({}), useSessionStore: () => ({})
  })) vi.stubGlobal(key, value)
  return mount(Images, {
    props: { serverOnly: true },
    global: {
      components: { SettingsModelsImageRoles, UiButton, UiField, UiInput },
      mocks: { tt },
      stubs: {
        UiSettingsSection: { template: '<section><slot /></section>' },
        UiSettingsRow: true, UiIcon: true, UiIconButton: true, UiToggle: true, UiNotice: true, UiMonogram: true
      }
    }
  })
}

it('keeps an image price draft when a competing role update holds the form lock', async () => {
  const images = new MockImagesApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.update>>>()
  const update = vi.spyOn(images, 'update').mockReturnValueOnce(pending.promise)
  const wrapper = setup(images)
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
