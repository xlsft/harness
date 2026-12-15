// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Images from '~/components/settings/models/Images.vue'
import Local from '~/components/settings/models/Local.vue'
import Kind from '~/components/settings/speech/Kind.vue'
import { MockImagesApi } from '~/lib/images/mock'
import { MockSpeechApi } from '~/lib/speech/mock'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

const global = {
  components: { UiButton, UiInput },
  mocks: { tt },
  stubs: {
    UiSettingsSection: { template: '<section><slot /></section>' },
    UiSettingsRow: true, UiIcon: true, UiIconButton: true, UiToggle: true, UiSelect: true, UiNotice: true,
    SettingsLink: true, SettingsMonogram: true
  }
}
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  for (const [key, value] of Object.entries({
    tt, computed, onBeforeUnmount, onMounted, reactive, ref, watch,
    useDeviceStore: () => ({}), useProvidersStore: () => ({}), useModelsStore: () => ({}),
    usePreferencesStore: () => ({}), useSessionStore: () => ({}), useAutoReadAloud: () => ref(false)
  })) vi.stubGlobal(key, value)
})

async function open(wrapper: VueWrapper, label: string) {
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
  return wrapper.get('form')
}

it('shares a single submission for an image model and keeps its draft on failure', async () => {
  const images = new MockImagesApi()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof images.add>>>()
  const add = vi.spyOn(images, 'add').mockReturnValueOnce(pending.promise)
  vi.stubGlobal('useImagesStore', () => images)
  const wrapper = mount(Images, { props: { serverOnly: true }, global })
  const form = await open(wrapper, 'Add model')
  await form.get('input').setValue('custom-image')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(add).toHaveBeenCalledOnce()
  pending.reject(new Error('unavailable'))
  await flushPromises()
  expect(form.get('input').element.value).toBe('custom-image')
  await form.trigger('submit')
  await flushPromises()
  expect(add).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form').exists()).toBe(false)
})

it('refreshes local providers once after a custom endpoint is added', async () => {
  const pending = Promise.withResolvers<undefined>()
  const add = vi.fn(() => pending.promise)
  const list = vi.fn(async () => ({ providers: [], disabledByPolicy: false }))
  vi.stubGlobal('useModelsStore', () => ({ list, add }))
  const form = await open(mount(Local, { global }), 'Add')
  await form.get('input[aria-label="Base URL"]').setValue('http://localhost:8000')
  await form.trigger('submit')
  await form.trigger('submit')
  pending.resolve(undefined)
  await flushPromises()
  expect(add).toHaveBeenCalledOnce()
  expect(list.mock.calls).toEqual([[{ refresh: false }], [{ refresh: true }]])
})

it('submits a speech provider key once and reloads after success', async () => {
  const speech = new MockSpeechApi()
  const pending = Promise.withResolvers<undefined>()
  const setProviderKey = vi.fn(() => pending.promise)
  vi.stubGlobal('useSpeechStore', () => ({ setProviderKey }))
  const { providers } = await speech.listProviders('stt')
  const wrapper = mount(Kind, {
    props: { providers, kind: 'stt', settings: await speech.getSettings(), models: [], canManageGlobal: true },
    global
  })
  const form = await open(wrapper, 'Set key')
  await form.get('input').setValue('token')
  await form.trigger('submit')
  await form.trigger('submit')
  expect(setProviderKey).toHaveBeenCalledOnce()
  expect(wrapper.emitted('reload')).toBeUndefined()
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('reload')).toEqual([[]])
})
