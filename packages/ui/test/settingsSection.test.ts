// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it } from 'vitest'
import UiSettingsSection from '../modules/ui/components/layout/SettingsSection.vue'
import UiSettingsRow from '../modules/ui/components/layout/SettingsRow.vue'

describe('settings section', () => {
  it('names the region and keeps its first row adjacent to the heading without help text', async () => {
    const section = mount(UiSettingsSection, {
      props: { title: 'Appearance' },
      slots: { default: () => h(UiSettingsRow, { label: 'Mode' }) }
    })
    expect(section.attributes('aria-label')).toBe(section.get('h2').text())
    expect(section.get('.set-h + .set-row').text()).toBe('Mode')
    await section.setProps({ title: 'Theme', description: 'Change the colors.' })
    expect(section.attributes('aria-label')).toBe('Theme')
    expect(section.get('.set-sub').text()).toBe('Change the colors.')
  })

  it('accepts inline formatting in the description', () => {
    const section = mount(UiSettingsSection, {
      props: { title: 'Source' },
      slots: { description: () => h('code', 'config.json') }
    })
    expect(section.get('.set-sub code').text()).toBe('config.json')
  })
})
