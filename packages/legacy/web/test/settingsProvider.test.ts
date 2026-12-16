// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, h, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProviderConnect from '~/components/settings/provider/Connect.vue'
import ModelsCustom from '~/components/settings/models/Custom.vue'
import SettingsProviderField from '~/components/settings/provider/Field.vue'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import Group from '~/components/settings/provider/Group.vue'
import SettingsProviderPreset from '~/components/settings/provider/Preset.vue'
import type { PresetView, ProviderView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import SettingsAddRow from '~/components/settings/AddRow.vue'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiField from '../modules/ui/components/form/field/Field.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiToggle from '../modules/ui/components/form/toggle/Toggle.vue'

const global = {
  mocks: { tt },
  components: { SettingsAddRow, SettingsProviderField, SettingsProviderForm, UiButton, UiField, UiInput, UiToggle },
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
        ...global, components: { ...global.components, SettingsProviderConnect: ProviderConnect, SettingsProviderPreset },
        stubs: { ...global.stubs, UiMonogram: true }
      },
      slots: { card: ({ provider, preset, fresh }) => h('output', [provider.id, preset?.id, String(fresh)].join('/')) }
    })
    const row = wrapper.getComponent(SettingsProviderPreset)
    await row.get('button').trigger('click')
    await wrapper.get('input[type=password]').setValue('secret')
    await wrapper.findAll('button').find(button => button.text() === 'Add custom')!.trigger('click')
    expect(wrapper.findAll('form')).toHaveLength(2)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('error')).toHaveLength(1)
    expect(wrapper.get<HTMLInputElement>('input[type=password]').element.value).toBe('secret')
    expect(refresh).not.toHaveBeenCalled()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(refresh).toHaveBeenCalledOnce()
    expect(wrapper.find('form').exists()).toBe(false)
    await wrapper.setProps({ providers: [{ ...connection, id: 'custom', presetId: 'removed' }, connection] })
    expect(wrapper.findAll('output').map(card => card.text())).toEqual(['one/example/true', 'custom//false'])
    expect(row.find('button').exists()).toBe(false)
    await wrapper.setProps({ canManageGlobal: true })
    expect(row.find('button').exists()).toBe(true)
    await wrapper.setProps({ group: 'llm', presets: [{ ...preset, local: true }] })
    expect(row.find('button').exists()).toBe(false)
    await wrapper.setProps({ group: 'classifier', canManageGlobal: false })
    expect(wrapper.text()).not.toContain('Add custom')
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
