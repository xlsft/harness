// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsCheckSwitch from '~/components/settings/CheckSwitch.vue'
import Claude from '~/components/settings/import/Claude.vue'
import SettingsImportActions from '~/components/settings/import/Actions.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsImportRun from '~/components/settings/import/Run.vue'
import SettingsImportSelection from '~/components/settings/import/Selection.vue'
import UiIconButton from '~~/modules/ui/components/element/icon-button/IconButton.vue'
import Source from '~/components/settings/import/Source.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'

vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

it.each(['Claude', 'Source'])('submits %s choices and warns only when including secrets', async (screen) => {
  const source = { id: 'tool', name: 'Tool', description: '', logo: '', detected: true, userLevel: true, folderLevel: false, screen: '' }
  const scan = vi.fn(async () => ({
    found: true, connected: true, serverChecked: true, projects: [], claudeDir: '/example',
    items: [{ id: 'config', section: 'settings', name: 'Config', source: 'old', target: 'new', status: 'new', hasSecrets: true }]
  }))
  const pending = Promise.withResolvers<undefined>()
  const run = vi.fn(() => ({ cancel: vi.fn(), done: pending.promise }))
  const useImportsStore = () => ({ connected: true, scan, scanClaude: scan, run, runClaude: run })
  for (const [name, value] of Object.entries({ ref, computed, watch, onMounted, tt, useImportsStore, useSessionStore: () => ({ quietly: vi.fn(), refreshList: vi.fn() }) })) vi.stubGlobal(name, value)
  const global = {
    components: { SettingsCheckSwitch, SettingsImportActions, SettingsAddDialog, SettingsImportRun, SettingsImportSelection, UiIconButton, UiButton, UiSettingsToggle },
    mocks: { tt },
    stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' }, UiIcon: true, UTooltip: { template: '<slot />' }, UiTabs: true, SettingsImportFolder: true }
  }
  const wrapper = screen === 'Claude' ? mount(Claude, { global }) : mount(Source, { global, props: { source } })
  await flushPromises()
  const back = wrapper.get<HTMLButtonElement>('[aria-label="Back to import sources"]')
  expect(back.element.disabled).toBe(false)
  const bulk = wrapper.findAll('button').find(button => ['Clear', 'Select all'].includes(button.text()))!
  const start = wrapper.findAll('button').find(button => button.text() === 'Import')!
  const secrets = wrapper.get<HTMLButtonElement>('[aria-label="Include secrets"]')
  expect(secrets.attributes('aria-checked')).toBe('false')
  expect(wrapper.find('.set-desc .text-error').exists()).toBe(false)
  if (screen === 'Claude') {
    expect(bulk.element.disabled).toBe(true)
    expect(secrets.element.disabled).toBe(true)
    await wrapper.get('[aria-label="Settings"]').trigger('click')
  } else {
    const config = wrapper.get('[aria-label="Config"]')
    expect(config.text()).toContain('old → new')
    await config.trigger('click')
    expect(start.element.disabled).toBe(true)
    await config.trigger('click')
    expect(bulk.text()).toBe('Clear')
    await bulk.trigger('click')
    expect(start.element.disabled).toBe(true)
    expect(secrets.element.disabled).toBe(true)
    expect(bulk.text()).toBe('Select all')
    await bulk.trigger('click')
  }
  expect(secrets.element.disabled).toBe(false)
  await secrets.trigger('click')
  expect(wrapper.get('.set-desc .text-error').text()).toContain('API keys')
  const section = wrapper.get(screen === 'Claude' ? '[aria-label="Settings"]' : '[aria-label="Config"]')
  await section.trigger('click')
  await section.trigger('click')
  expect(secrets.attributes('aria-checked')).toBe('false')
  await secrets.trigger('click')
  await wrapper.get('[aria-label="Overwrite existing"]').trigger('click')
  await start.trigger('click')
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ includeSecrets: true, force: true }), expect.anything())
  expect(back.element.disabled).toBe(true)
  pending.resolve(undefined)
  await flushPromises()
  expect(back.element.disabled).toBe(false)
  await wrapper.findAll('button').find(button => button.text() === 'Back to the list')!.trigger('click')
  await flushPromises()
  expect(scan).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[aria-label="Overwrite existing"]').attributes('aria-checked')).toBe('false')
  expect(wrapper.get('[aria-label="Include secrets"]').attributes('aria-checked')).toBe('false')
  const retry = wrapper.findAll('button').find(button => button.text() === 'Import')!
  expect(retry.element.disabled).toBe(screen === 'Claude')
  expect(wrapper.get(screen === 'Claude' ? '[aria-label="Settings"]' : '[aria-label="Config"]').attributes('aria-checked')).toBe(screen === 'Claude' ? 'false' : 'true')
  expect(run).toHaveBeenCalledOnce()
  await back.trigger('click')
  expect(wrapper.emitted('back')).toEqual([[]])
})

it.each([true, false])('keeps the checkbox square beside a long project path (checked = %s)', (checked) => {
  const label = '/projects/claude/' + 'workspace/'.repeat(12)
  const wrapper = mount(SettingsCheckSwitch, {
    props: { checked, label, description: '8 sessions · 20.1 MB' },
    global: { stubs: { UiIcon: true } }
  })
  expect(wrapper.get('button > span:first-child').classes()).toContain('shrink-0')
  expect(wrapper.get('.truncate').text()).toBe(label)
  expect(wrapper.attributes('aria-label')).toBe(label)
})
