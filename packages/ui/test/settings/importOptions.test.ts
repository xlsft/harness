// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsCheckSwitch from '~/components/settings/CheckSwitch.vue'
import Claude from '~/components/settings/import/Claude.vue'
import SettingsImportSecrets from '~/components/settings/import/Secrets.vue'
import Source from '~/components/settings/import/Source.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

it.each(['Claude', 'Source'])('submits %s choices and warns only when including secrets', async (screen) => {
  const source = { id: 'tool', name: 'Tool', description: '', logo: '', detected: true, userLevel: true, folderLevel: false, screen: '' }
  const scan = async () => ({
    found: true, connected: true, serverChecked: true, projects: [], claudeDir: '/example',
    items: [{ id: 'config', section: 'settings', name: 'Config', status: 'new', hasSecrets: true }]
  })
  const run = vi.fn(() => ({ cancel: vi.fn(), done: Promise.resolve(undefined) }))
  const useImportsStore = () => ({ connected: true, scan, scanClaude: scan, run, runClaude: run })
  for (const [name, value] of Object.entries({ ref, computed, watch, onMounted, tt, useImportsStore, useSessionStore: () => ({ quietly: vi.fn(), refreshList: vi.fn() }) })) vi.stubGlobal(name, value)
  const global = {
    components: { SettingsCheckSwitch, SettingsImportSecrets, UiButton, UiSettingsToggle },
    mocks: { tt },
    stubs: { UiIcon: true, UiIconButton: true, UiTabs: true, SettingsImportFolder: true, SettingsImportRun: true }
  }
  const wrapper = screen === 'Claude' ? mount(Claude, { global }) : mount(Source, { global, props: { source } })
  await flushPromises()
  const secrets = wrapper.get<HTMLButtonElement>('[aria-label="Include secrets"]')
  expect(secrets.attributes('aria-checked')).toBe('false')
  expect(wrapper.find('.set-desc .text-error').exists()).toBe(false)
  if (screen === 'Claude') {
    expect(secrets.element.disabled).toBe(true)
    await wrapper.get('[aria-label="Settings"]').trigger('click')
  }
  expect(secrets.element.disabled).toBe(false)
  await secrets.trigger('click')
  expect(wrapper.get('.set-desc .text-error').text()).toContain('API keys')
  await wrapper.get('[aria-label="Overwrite existing"]').trigger('click')
  await wrapper.findAll('button').find(button => button.text() === 'Import')!.trigger('click')
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ includeSecrets: true, force: true }), expect.anything())
})
