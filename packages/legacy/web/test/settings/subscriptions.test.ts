// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsProviderTile from '~/components/settings/provider/Tile.vue'
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsModelsSubscription from '~/components/settings/models/Subscription.vue'
import SettingsProviderGroup from '~/components/settings/provider/Group.vue'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import SettingsProviderField from '~/components/settings/provider/Field.vue'
import SettingsModelsPlanKey from '~/components/settings/models/PlanKey.vue'
import UiToggle from '~~/modules/ui/components/form/toggle/Toggle.vue'
import { useProvidersStore } from '~/stores/providers.store'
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
  const store = useProvidersStore(pinia)
  vi.stubGlobal('useProvidersStore', () => store)
  const create = vi.spyOn(store, 'create').mockRejectedValue(new Error('offline'))
  const connected = mount(SettingsModelsSubscriptions, {
    props: { variant: 'connected', empty: true },
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsProviderTile, SettingsProviderRemove, SettingsModelsSubscription, UiMonogram, UiButton, UiInput },
      stubs: { UiIconButton: true, UiIcon: true, AppExternalLink: true, SettingsLoader: true, UiModal: { template: '<div role="dialog"><slot /></div>' } }
    }
  })
  const wrapper = mount(SettingsProviderGroup, {
    props: {
      device: true, group: 'llm', providers: [], canManageGlobal: false, customDescription: '', refresh: vi.fn(),
      presets: [{
        id: 'kimi-code-global', group: 'llm', type: 'anthropic', name: 'Kimi Code', description: '', icon: 'kimi',
        local: false, docsUrl: '', keyUrl: '', baseUrl: '', defaultModels: [], billing: 'plan', discoversModels: false, fields: []
      }]
    },
    attachTo: document.body,
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsProviderTile, SettingsProviderRemove, SettingsModelsSubscription, SettingsModelsSubscriptions, SettingsProviderForm, SettingsProviderField, SettingsModelsPlanKey, UiToggle, SettingsProviderEntry, SettingsProviderFilter, SettingsModelsPlan, UiMonogram, UiButton, UiInput },
      stubs: { UiTabs: true, UiModal: { template: '<div role="dialog"><slot /></div>' }, SettingsModelsAcp: true, UiTextarea: true, UiIconButton: true, UiIcon: true, AppExternalLink: true, SettingsLoader: true }
    }
  })
  await wrapper.get('button').trigger('click')
  wrapper.getComponent({ name: 'UiTabs' }).vm.$emit('update:modelValue', 'subscriptions')
  await flushPromises()
  const entry = (name: string) => wrapper.findAllComponents(SettingsProviderEntry).find(item => item.props('name') === name)!
  expect(wrapper.getComponent(SettingsModelsSubscriptions).findAllComponents(UiButton)).toHaveLength(0)
  expect(entry('huggingface').text()).toContain('Usage beyond included credits may cost extra.')
  for (const item of wrapper.findAllComponents(SettingsProviderEntry)) {
    expect(item.getComponent(UiMonogram).find('img, [style*="mask"]').exists()).toBe(true)
  }
  const chat = entry('ChatGPT')
  await chat.trigger('click')
  await flushPromises()
  expect(entry('ChatGPT').text()).not.toContain('Disconnect')
  expect(entry('ChatGPT').text()).toContain('Connected · Only you on this device')
  expect(connected.getComponent(SettingsProviderTile).text()).toContain('ChatGPT')
  await connected.getComponent(SettingsProviderTile).trigger('click')
  expect(connected.get('li').text()).toContain('test')
  expect(connected.get('footer > button:first-child').text()).toBe('Disconnect')
  expect(connected.get('footer > app-external-link-stub:last-child').attributes('href')).toBe('https://chatgpt.com/settings/usage')
  expect(connected.find('li button').exists()).toBe(false)
  await connected.get('ui-icon-button-stub[icon=close]').trigger('click')
  await entry('ChatGPT').trigger('click')
  const confirm = async (name: string) => {
    const remove = wrapper.getComponent(SettingsProviderRemove)
    await remove.get('button').trigger('click')
    expect(remove.get('input').exists()).toBe(true)
    expect(connected.getComponent(SettingsProviderTile).text()).toContain(name)
    await remove.get('input').setValue(name)
    await remove.findAll('button').find(button => button.text() === 'Confirm')!.trigger('click')
    await flushPromises()
    expect(connected.findComponent(SettingsProviderTile).exists()).toBe(false)
  }
  await confirm('ChatGPT')
  expect(entry('ChatGPT').text()).not.toContain('Connected')
  const filter = wrapper.get('input[type=search]')
  await filter.setValue('KIMI')
  expect(entry('ChatGPT').isVisible()).toBe(false)
  const row = entry('kimi-code-global')
  expect(row.isVisible()).toBe(true)
  await row.trigger('click')
  const key = () => wrapper.get<HTMLInputElement>('input[type=password]')
  expect(wrapper.find('[role=switch]').exists()).toBe(false)
  expect(wrapper.find('input[type=search]').exists()).toBe(false)
  await key().setValue('test')
  await wrapper.get('form button[type=button]').trigger('click')
  await flushPromises()
  await entry('kimi-code-global').trigger('click')
  expect(key().element.value).toBe('')
  await key().setValue('personal-test')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(create).not.toHaveBeenCalled()
  expect(wrapper.find('input[type=password]').exists()).toBe(false)
  expect(entry('kimi-code-global').text()).toContain('Connected')
  await entry('kimi-code-global').trigger('click')
  await confirm('kimi-code-global')
  expect(entry('kimi-code-global').text()).not.toContain('Connected')
  await wrapper.setProps({ canManageGlobal: true })
  await entry('kimi-code-global').trigger('click')
  expect(wrapper.get('[role=switch]').attributes('aria-checked')).toBe('false')
  await wrapper.get('[role=switch]').trigger('click')
  await key().setValue('server-test')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(create).toHaveBeenCalledExactlyOnceWith({ scope: 'global', presetId: 'kimi-code-global', apiKey: 'server-test' })
  await wrapper.get('ui-icon-button-stub[icon=arrow-left]').trigger('click')
  await flushPromises()
  await wrapper.get('input[type=search]').setValue('unknown')
  expect(wrapper.text()).toContain('No available providers match.')
  await wrapper.get('input[type=search]').setValue('')
  await entry('GitHub Copilot').trigger('click')
  expect(wrapper.get('settings-models-acp-stub').attributes('agent-id')).toBe('github-copilot-cli')
  connected.unmount()
  wrapper.unmount()
})

it('uses the desktop picker and stores a web plan key in the personal server scope without an agent', async () => {
  for (const [name, value] of Object.entries({ tt, computed, ref, watch, onScopeDispose })) vi.stubGlobal(name, value)
  const pinia = createPinia()
  const store = useProvidersStore(pinia)
  vi.stubGlobal('useProvidersStore', () => store)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ huggingface: true })))
  const save = vi.spyOn(store, 'create').mockRejectedValue(new Error('offline'))
  const wrapper = mount(SettingsProviderGroup, {
    props: { group: 'llm', providers: [], presets: [], canManageGlobal: false, customDescription: '', refresh: vi.fn() },
    global: {
      plugins: [pinia],
      mocks: { tt },
      components: { SettingsModelsSubscriptions, SettingsProviderForm, SettingsProviderField, SettingsModelsPlanKey, UiToggle, SettingsProviderEntry, SettingsProviderFilter, SettingsModelsPlan, UiMonogram, UiButton, UiInput },
      stubs: { UiTabs: true, UiModal: { template: '<div role="dialog"><slot /></div>' }, UiTextarea: true, UiIconButton: true, UiIcon: true, AppExternalLink: true, SettingsLoader: true }
    }
  })
  await wrapper.get('button').trigger('click')
  wrapper.getComponent({ name: 'UiTabs' }).vm.$emit('update:modelValue', 'subscriptions')
  await flushPromises()
  expect(wrapper.text()).not.toContain('ChatGPT')
  expect(wrapper.text()).toContain('Hugging Face')
  expect(wrapper.text()).not.toContain('GitHub Copilot')
  await wrapper.findAllComponents(SettingsProviderEntry).find(item => item.props('name') === 'Use a token instead')!.trigger('click')
  await wrapper.get('input').setValue('test-key')
  await wrapper.get('form').trigger('submit')
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ scope: 'personal', apiKey: 'test-key', baseUrl: 'https://router.huggingface.co/v1' }))
  wrapper.unmount()
})
