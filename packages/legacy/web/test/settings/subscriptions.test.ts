// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsModelsSubscriptions from '~/components/settings/models/Subscriptions.vue'
import SettingsModelsPlan from '~/components/settings/models/Plan.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import SettingsProviderFilter from '~/components/settings/provider/Filter.vue'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import UiMonogram from '~~/modules/ui/components/brand/monogram/Monogram.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { MockTransport } from '~~/test/fixtures/transport'

afterEach(() => vi.unstubAllGlobals())

it('connects and removes a device key, clears the draft and offers the ACP path', async () => {
  for (const [name, value] of Object.entries({ tt, computed, ref, watch, onScopeDispose })) vi.stubGlobal(name, value)
  const pinia = createPinia()
  useSessionStore(pinia).transport = new MockTransport({ tick: 0 })
  const wrapper = mount(SettingsModelsSubscriptions, {
    attachTo: document.body,
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsProviderEntry, SettingsProviderFilter, SettingsModelsPlan, UiMonogram, UiButton, UiInput },
      stubs: { UiIconButton: true, UiIcon: true, AppExternalLink: true, SettingsLoader: true }
    }
  })
  await flushPromises()
  const entry = (name: string) => wrapper.findAllComponents(SettingsProviderEntry).find(item => item.props('name') === name)!
  expect(wrapper.findAllComponents(UiButton)).toHaveLength(0)
  expect(entry('huggingface').text()).toContain('Usage beyond included credits may cost extra.')
  for (const item of wrapper.findAllComponents(SettingsProviderEntry)) {
    expect(item.getComponent(UiMonogram).find('img, [style*="mask"]').exists()).toBe(true)
  }
  const chat = entry('ChatGPT')
  await chat.trigger('click')
  await flushPromises()
  expect(chat.text()).toContain('Disconnect')
  expect(chat.text()).toContain('Connected · Only you on this device')
  await chat.trigger('click')
  await flushPromises()
  expect(chat.text()).not.toContain('Disconnect')
  const filter = wrapper.get('input[type=search]')
  await filter.setValue('KIMI')
  expect(chat.isVisible()).toBe(false)
  const row = entry('kimi-code-global')
  expect(row.isVisible()).toBe(true)
  await row.trigger('click')
  const key = () => wrapper.get<HTMLInputElement>('input[type=password]')
  await key().setValue('test')
  await row.trigger('click')
  await row.trigger('click')
  expect(key().element.value).toBe('')
  await key().setValue('personal-test')
  await wrapper.getComponent(UiButton).trigger('click')
  await flushPromises()
  expect(wrapper.find('input[type=password]').exists()).toBe(false)
  expect(row.text()).toContain('Disconnect')
  await row.trigger('click')
  await flushPromises()
  expect(row.text()).not.toContain('Disconnect')
  await filter.setValue('unknown')
  expect(wrapper.text()).toContain('No available providers match.')
  await filter.setValue('')
  await entry('GitHub Copilot').trigger('click')
  expect(wrapper.emitted('copilot')).toHaveLength(1)
  wrapper.unmount()
})
