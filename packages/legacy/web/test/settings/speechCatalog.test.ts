// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Frame from '~/components/settings/speech/Frame.vue'
import { MockSpeechApi } from '~~/test/fixtures/settings/speech'
import { tt } from '~~/modules/locales/runtime'

const SettingsSpeechKind = defineComponent({
  props: ['settings', 'providers'],
  emits: ['reload', 'update'],
  template: '<div />'
})

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

async function setup() {
  const speech = new MockSpeechApi()
  const providers = vi.spyOn(speech, 'listProviders').mockResolvedValue(await speech.listProviders())
  for (const [name, value] of Object.entries({ tt, ref, onMounted, useSpeechStore: () => speech })) vi.stubGlobal(name, value)
  const wrapper = mount(Frame, { props: { kind: 'stt' }, global: { components: { SettingsSpeechKind }, mocks: { tt }, stubs: { UiNotice: true } } })
  await flushPromises()
  const section = wrapper.getComponent(SettingsSpeechKind)
  const prior = Promise.withResolvers<Awaited<ReturnType<typeof speech.listProviders>>>()
  providers.mockReturnValueOnce(prior.promise)
  section.vm.$emit('reload')
  return { speech, section, prior }
}

it('keeps the latest provider directory when two model changes refresh the catalog', async () => {
  const { speech, section, prior } = await setup()
  section.vm.$emit('reload')
  await flushPromises()
  prior.resolve({ ...await speech.listProviders(), providers: [] })
  await flushPromises()
  expect(section.props('providers').length).toBeGreaterThan(0)
})

it('retains an acknowledged language edit while still accepting the refreshed providers', async () => {
  const { speech, section, prior } = await setup()
  const settings = await speech.getSettings()
  section.vm.$emit('update', { syncedStt: { ...settings.synced.stt, language: 'fr' } })
  await flushPromises()
  prior.resolve({ ...await speech.listProviders(), providers: [] })
  await flushPromises()
  expect(section.props('providers')).toEqual([])
  expect(section.props('settings').synced.stt.language).toBe('fr')
})
