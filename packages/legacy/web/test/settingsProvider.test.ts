// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SettingsModelsSubscriptions from '~/components/settings/models/Subscriptions.vue'
import { computed, h, onScopeDispose, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SettingsProviderTile from '~/components/settings/provider/Tile.vue'
import SettingsProviderEntry from '~/components/settings/provider/Entry.vue'
import SettingsProviderFilter from '~/components/settings/provider/Filter.vue'
import ProviderConnect from '~/components/settings/provider/Connect.vue'
import ModelsCustom from '~/components/settings/models/Custom.vue'
import SettingsProviderField from '~/components/settings/provider/Field.vue'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import Group from '~/components/settings/provider/Group.vue'
import type { PresetView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiField from '../modules/ui/components/form/field/Field.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiToggle from '../modules/ui/components/form/toggle/Toggle.vue'

const global = {
  mocks: { tt },
  components: { SettingsProviderTile, SettingsProviderEntry, SettingsProviderFilter, SettingsProviderField, SettingsProviderForm, UiButton, UiField, UiInput, UiTextarea, UiToggle },
  stubs: { UiSelect: true, AppExternalLink: true, UiIcon: true }
}
const preset: PresetView = {
  id: 'example', group: 'llm', type: 'model', name: 'Example', description: '', icon: '',
  local: false, docsUrl: '', keyUrl: 'https://example.org/key', baseUrl: '', defaultModels: [],
  discoversModels: false, fields: [{ name: 'api_key', required: true, label: 'Key', placeholder: '' }]
}

describe('provider settings forms', () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries({ tt, computed, ref, watch })) vi.stubGlobal(name, value)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('offers plans through subscriptions on the server without exposing device tabs', async () => {
    setActivePinia(createPinia())
    vi.stubGlobal('onScopeDispose', onScopeDispose)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
    vi.stubGlobal('useProvidersStore', () => ({}))
    const wrapper = mount(Group, {
      props: {
        group: 'llm', device: true, providers: [], canManageGlobal: true,
        presets: [preset, { ...preset, id: 'kimi-code', name: 'Kimi Code', billing: 'plan' }],
        refresh: vi.fn(), customDescription: 'Add an endpoint'
      },
      global: {
        ...global,
        components: { ...global.components, SettingsModelsSubscriptions },
        stubs: { ...global.stubs, SettingsModelsPlan: { props: ['plan'], template: '<div>{{ plan.name }}</div>' }, UiTabs: { props: ['tabs'], template: '<button v-for="tab in tabs" @click="$emit(\'update:modelValue\', tab.value)">{{ tab.label }}</button>' }, UiMonogram: true, UiModal: { template: '<div><slot /></div>' }, UiIconButton: true }
      }
    })
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).toContain('Example')
    expect(wrapper.text()).not.toContain('Kimi Code')
    await wrapper.setProps({ device: false })
    expect(wrapper.text()).not.toContain('Local providers')
    expect(wrapper.text()).not.toContain('Kimi Code')
    await wrapper.findAll('button').find(button => button.text() === 'Subscriptions')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Kimi Code')
    wrapper.unmount()
  })

  it('keeps existing server plans accessible from their original provider cards', async () => {
    vi.stubGlobal('useProvidersStore', () => ({}))
    const wrapper = mount(Group, {
      props: {
        group: 'llm', device: true, canManageGlobal: true, refresh: vi.fn(), customDescription: '',
        presets: [{ ...preset, id: 'kimi-code', name: 'Kimi Code', billing: 'plan' }],
        providers: [{
          id: 'original', name: 'My Kimi', group: 'llm', presetId: 'kimi-code', type: 'anthropic',
          scope: 'personal', baseUrl: '', keySet: true, keyHint: '', headerNames: [],
          enabled: true, allowPrivateNetwork: false, editable: true, models: []
        }]
      },
      global: {
        ...global,
        stubs: { ...global.stubs, UiMonogram: true, UiModal: { template: '<div><slot /></div>' } }
      },
      slots: { card: ({ provider, preset }) => h('output', [provider.id, preset?.id, provider.scope].join('/')) }
    })
    await wrapper.getComponent(SettingsProviderTile).trigger('click')
    expect(wrapper.get('output').text()).toBe('original/kimi-code/personal')
    wrapper.unmount()
  })

  it('keeps drafts separate and opens the newly connected card after refreshing the list', async () => {
    const connection: ProviderView = {
      id: 'one', name: 'One', group: 'search', presetId: preset.id, type: 'demo', scope: 'personal',
      baseUrl: '', keySet: true, keyHint: '', headerNames: [], enabled: true, allowPrivateNetwork: false, editable: true, models: []
    }
    const create = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(connection)
    const refresh = vi.fn()
    vi.stubGlobal('useProvidersStore', () => ({ create }))
    const wrapper = mount(Group, {
      props: {
        group: 'search', presets: [{ ...preset, group: 'search', local: true }], providers: [],
        refresh, canManageGlobal: false, customDescription: 'Add a search endpoint'
      },
      global: {
        ...global, components: { ...global.components, SettingsProviderConnect: ProviderConnect },
        stubs: { ...global.stubs, UiTabs: true, UiMonogram: true, UiModal: { template: '<div role="dialog"><slot /></div>' }, UiIconButton: true }
      },
      slots: { card: ({ provider, preset, fresh }) => h('output', [provider.id, preset?.id, String(fresh)].join('/')) }
    })
    const click = (label: string) => wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
    expect(wrapper.text()).not.toContain('Example')
    await click('Add provider')
    await wrapper.get('input[type=search]').setValue('absent')
    expect(wrapper.text()).not.toContain('Example')
    await wrapper.get('input[type=search]').setValue('example')
    await click('Example')
    await wrapper.get('input[type=password]').setValue('secret')
    expect(wrapper.findAll('form')).toHaveLength(1)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role=dialog] [role=alert]').text()).toContain('offline')
    expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe('secret')
    expect(refresh).not.toHaveBeenCalled()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(refresh).toHaveBeenCalledOnce()
    expect(wrapper.find('form').exists()).toBe(false)
    await wrapper.setProps({ providers: [{ ...connection, id: 'custom', presetId: 'removed' }, connection] })
    expect(wrapper.get('[role=dialog] output').text()).toBe('one/example/true')
    const entry = wrapper.findAll('button[aria-haspopup=dialog]')[1]!
    await entry.trigger('click')
    expect(wrapper.get('[role=dialog] output').text()).toBe('custom//false')
    await wrapper.setProps({ providers: [connection] })
    await click('Add provider')
    expect(wrapper.findAll('button').some(button => button.text() === 'Example')).toBe(false)
    await wrapper.setProps({ canManageGlobal: true })
    await click('Example')
    await wrapper.get('input[type=password]').setValue('new-key')
    await wrapper.get('form').trigger('submit')
    expect(create).toHaveBeenCalledTimes(2)
    await wrapper.get('[role=switch]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'global', apiKey: 'new-key' }))
    await click('Add provider')
    await click('Custom provider')
    expect(wrapper.find('input[type=password]').exists()).toBe(false)
    await click('Cancel')
    await wrapper.setProps({ group: 'llm', presets: [{ ...preset, local: true }], providers: [{ ...connection, scope: 'global' }] })
    await click('Add provider')
    expect(wrapper.findAll('button').some(button => button.text() === 'Example')).toBe(false)
    await wrapper.setProps({ group: 'classifier', canManageGlobal: false })
    expect(wrapper.text()).not.toContain('Add provider')
    expect(wrapper.text()).not.toContain('Custom provider')
  })

  it('guards invalid and pending submissions and keeps local presets global', async () => {
    const wrapper = mount(ProviderConnect, { global, props: { preset: { ...preset, local: true }, canManageGlobal: true, busy: false } })
    expect(wrapper.find('[role=switch]').exists()).toBe(false)
    expect(wrapper.get('app-external-link-stub').attributes('href')).toBe(preset.keyUrl)
    const key = wrapper.get('input[type=password]')
    await key.setValue('  ')
    await wrapper.get('form').trigger('submit')
    await key.setValue('  test  ')
    await wrapper.setProps({ busy: true })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toBeUndefined()
    await wrapper.setProps({ busy: false })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toEqual([[{ presetId: 'example', scope: 'global', apiKey: 'test' }]])
  })

  it('keeps search preset URLs empty and local search connections personal by default', async () => {
    const local: PresetView = {
      ...preset, group: 'search', local: true, baseUrl: 'https://default.example.org',
      fields: [{ name: 'base_url', required: true, label: 'Instance', placeholder: '' }]
    }
    const wrapper = mount(ProviderConnect, { global, props: { preset: local, canManageGlobal: true, busy: false } })
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toBeUndefined()
    await wrapper.get('input[type=url]').setValue('https://example.org')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toEqual([[{ presetId: local.id, scope: 'personal', baseUrl: 'https://example.org', allowPrivateNetwork: false }]])
  })

  it('drops server-only cloud identity when switching to a personal scope', async () => {
    const cloud: PresetView = {
      ...preset, cloud: 'aws', fields: [{ ...preset.fields[0]!, modes: ['key'] }],
      options: [{
        name: 'credential_mode', label: 'Credentials', kind: 'select', defaultValue: 'key', min: 0, max: 0, placeholder: '',
        choices: [{ value: 'key', label: 'API key' }, { value: 'identity', label: 'Server', globalOnly: true }]
      }]
    }
    const wrapper = mount(ProviderConnect, { global, props: { preset: cloud, canManageGlobal: true, busy: false } })
    const share = wrapper.get('[role=switch]')
    await share.trigger('click')
    wrapper.getComponent({ name: 'UiSelect' }).vm.$emit('update:modelValue', 'identity')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('input[type=password]').exists()).toBe(false)
    await share.trigger('click')
    await wrapper.get('input[type=password]').setValue('secret')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('submit')).toEqual([[{ presetId: cloud.id, scope: 'personal', apiKey: 'secret', options: { credential_mode: 'key' } }]])
  })

  it('only enables private addresses while a custom search provider is shared', async () => {
    const wrapper = mount(ProviderConnect, { global, props: { canManageGlobal: true, busy: false } })
    await wrapper.get('input[type=text]').setValue('Team')
    await wrapper.get('input[type=url]').setValue('https://example.org')
    const share = wrapper.get('[role=switch]')
    await share.trigger('click')
    await wrapper.get('[aria-label="Allow private network addresses"]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await share.trigger('click')
    await wrapper.get('form').trigger('submit')
    const provider = { group: 'search', type: 'searxng', name: 'Team', baseUrl: 'https://example.org' }
    expect(wrapper.emitted('submit')).toEqual([
      [{ ...provider, scope: 'global', allowPrivateNetwork: true }],
      [{ ...provider, scope: 'personal', allowPrivateNetwork: false }]
    ])
  })

  it('preserves custom protocol values and lets the creator cancel without submission', async () => {
    const wrapper = mount(ModelsCustom, { global, props: {
      group: 'llm', canManageGlobal: false, busy: false,
      protocols: [{ id: 'demo', label: 'Demo', group: 'llm', baseUrlHint: '' }]
    } })
    expect(wrapper.find('[role=switch]').exists()).toBe(false)
    await wrapper.get('button[type=button]').trigger('click')
    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('create')).toBeUndefined()
    await wrapper.get('input[type=text]').setValue('Test')
    await wrapper.get('input[type=url]').setValue('https://example.org')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('create')?.[0]?.[0]).toMatchObject({ scope: 'personal', type: 'demo', name: 'Test', baseUrl: 'https://example.org' })
    const headers = wrapper.get('textarea[aria-label="Extra headers"]')
    await headers.setValue('invalid')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('create')).toHaveLength(1)
    expect(wrapper.get('[role=alert]').text()).toContain('invalid')
    await headers.setValue('X-Team: core')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('create')?.[1]?.[0]).toMatchObject({ headers: { 'X-Team': 'core' } })
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
})
