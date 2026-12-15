// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProviderConnect from '~/components/settings/provider/Connect.vue'
import ModelsCustom from '~/components/settings/models/Custom.vue'
import SettingsProviderField from '~/components/settings/provider/Field.vue'
import SettingsProviderForm from '~/components/settings/provider/Form.vue'
import type { PresetView } from '~/lib/providers/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '../modules/ui/components/element/button/Button.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiToggle from '../modules/ui/components/form/toggle/Toggle.vue'

const global = {
  mocks: { tt },
  components: { SettingsProviderField, SettingsProviderForm, UiButton, UiInput, UiToggle },
  stubs: { UiSelect: true, SettingsLink: true, UiIcon: true }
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

  it('guards invalid and pending submissions and keeps local presets global', async () => {
    const wrapper = mount(ProviderConnect, { global, props: { preset: { ...preset, local: true }, canManageGlobal: true, busy: false } })
    expect(wrapper.find('[role=switch]').exists()).toBe(false)
    expect(wrapper.get('settings-link-stub').attributes('href')).toBe(preset.keyUrl)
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
  })
})
