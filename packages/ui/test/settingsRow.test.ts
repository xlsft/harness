// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import UiSettingsRow from '../modules/ui/components/layout/SettingsRow.vue'

describe('settings row', () => {
  it('associates field labels with controls by id while leaving events with the consumer', async () => {
    const onInput = vi.fn()
    const row = mount(UiSettingsRow, {
      props: { label: 'Folder', description: 'Choose a directory.', for: 'folder' },
      slots: { default: () => h('input', { id: 'folder', onInput }) }
    })
    expect(row.get('label').attributes('for')).toBe(row.get('input').attributes('id'))
    expect(row.get('.set-desc').text()).toBe('Choose a directory.')
    await row.get('input').setValue('/workspace')
    expect(onInput).toHaveBeenCalledTimes(1)
  })

  it('accepts formatted descriptions without rendering a second copy', () => {
    const row = mount(UiSettingsRow, {
      props: { label: 'Source', description: 'Fallback' },
      slots: { description: () => h('code', 'config.json') }
    })
    expect(row.get('.set-label code').text()).toBe('config.json')
    expect(row.text()).not.toContain('Fallback')
    expect(row.find('label').exists()).toBe(false)
  })

  it('renders only the label for a row without help text', () => {
    const row = mount(UiSettingsRow, { props: { label: 'Name' } })
    expect(row.get('.set-label').text()).toBe('Name')
    expect(row.find('.set-desc').exists()).toBe(false)
  })
})
