// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsModelsSubscriptions from '~/components/settings/models/Subscriptions.vue'
import SettingsModelsPlan from '~/components/settings/models/Plan.vue'
import { useSessionStore } from '~/stores/session.store'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { MockTransport } from '~~/test/fixtures/transport'

afterEach(() => vi.unstubAllGlobals())

it('connects and removes a device key, clears the draft and offers the ACP path', async () => {
  for (const [name, value] of Object.entries({ tt, computed, ref, watch, onScopeDispose })) vi.stubGlobal(name, value)
  const pinia = createPinia()
  useSessionStore(pinia).transport = new MockTransport({ tick: 0 })
  const wrapper = mount(SettingsModelsSubscriptions, {
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsModelsPlan, UiButton, UiInput },
      stubs: { UiIcon: true, UiMonogram: true, AppExternalLink: true, SettingsLoader: true }
    }
  })
  await flushPromises()
  const row = wrapper.findAllComponents(SettingsModelsPlan).find(plan => plan.props('plan').id === 'kimi-code-global')!
  const click = (label: string) => row.findAll('button').find(button => button.text() === label)!.trigger('click')
  await click('Connect')
  await row.get('input[type=password]').setValue('test')
  await click('Cancel')
  await click('Connect')
  expect(row.get<HTMLInputElement>('input').element.value).toBe('')
  await row.get('input').setValue('personal-test')
  await click('Connect')
  await flushPromises()
  expect(row.find('input').exists()).toBe(false)
  expect(row.text()).toContain('Disconnect')
  await click('Disconnect')
  await flushPromises()
  expect(row.text()).toContain('Connect')
  await wrapper.findAll('button').find(b => b.text() === 'Set up in ACP')!.trigger('click')
  expect(wrapper.emitted('copilot')).toHaveLength(1)
  wrapper.unmount()
})
