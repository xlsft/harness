// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsCheckSwitch from '~/components/settings/CheckSwitch.vue'
import UiSelect from '~~/modules/ui/components/form/select/Select.vue'
import UiSlider from '~~/modules/ui/components/form/slider/Slider.vue'
import Machines from '~/components/settings/cloud/Machines.vue'
import SettingsCommonAccess from '~/components/settings/common/Access.vue'
import SettingsCommonAccessPicker from '~/components/settings/common/AccessPicker.vue'
import SettingsCloudLimits from '~/components/settings/cloud/Limits.vue'
import SettingsCloudUsage from '~/components/settings/cloud/Usage.vue'
import SettingsCloudSoftware from '~/components/settings/cloud/Software.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import SettingsCloudConfirm from '~/components/settings/cloud/Confirm.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import { tt } from '~~/modules/locales/runtime'
import { createDirectory, createInstanceStore } from '../fixtures/settings/cloudInstances'

let cloud: ReturnType<typeof createInstanceStore>
vi.mock('~/stores/cloud.store', () => ({ useCloudStore: () => cloud }))

afterEach(() => vi.unstubAllGlobals())

it('closes creation, opens both graphs from the row and returns to the dashboard after editing', async () => {
  cloud = createInstanceStore()
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('tt', tt)
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('watch', watch)
  const page = mount(Machines, {
    global: {
      mocks: { tt },
      components: { UiNotice, SettingsCloudConfirm, UiSlider, UiSettingsToggle, UiSettingsSection, UiButton, UiInput, UiSelect, SettingsCheckSwitch, SettingsCommonAccess, SettingsCommonAccessPicker, SettingsCloudLimits, SettingsCloudUsage, SettingsCloudSoftware, SettingsAddDialog },
      stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' }, UiIconButton: true, UiIcon: true, UPopover: { template: '<div><slot /><slot name="content" /></div>' }, UiMonogram: true }
    }
  })
  async function click(label: string) {
    await page.findAll('button').find(button => button.text().includes(label))!.trigger('click')
    await flushPromises()
  }
  await click('Add instance')
  expect(page.get('[role=dialog] h2').text()).toBe('Add instance')
  expect(page.find('[aria-label="Host"]').exists()).toBe(false)
  expect(page.findAll('input[type=range]').map(input => input.attributes('max'))).toEqual(['12', '24', '386'])
  const internet = page.get('[role=switch][aria-label="Allow internet access"]')
  expect(internet.attributes('aria-checked')).toBe('true')
  await internet.trigger('click')
  expect(page.text()).toContain('only during initial software installation')
  expect(page.get('input[type=text]').attributes('placeholder')).toBe('runner')
  await page.get('input[type=text]').setValue('new-web')
  await click('Software')
  expect(page.findAll('[role=dialog]')).toHaveLength(2)
  for (const value of ['Docker', 'Python']) {
    await page.get(`[role="switch"][aria-label="${value}"]`).trigger('click')
  }
  await click('Done')
  expect(page.findAll('[role=dialog]')).toHaveLength(1)
  for (const value of ['alex', 'Backend']) {
    await page.get(`[role="switch"][aria-label="${value}"]`).trigger('click')
  }
  await click('Create instance')
  expect(page.find('[role=dialog]').exists()).toBe(false)
  expect(cloud.create.mock.calls[0]![0]).toMatchObject({
    name: 'new-web', allowInternet: false, imageId: 'debian-12', softwareIds: ['docker', 'python'],
    access: { userIds: ['u-1'], groupIds: ['g-1'] }
  })
  await click('demo-web')
  expect(page.get('[role=dialog]').text()).toContain('Atlas')
  expect(page.findAll('figure svg')).toHaveLength(2)
  expect(page.get('[role=dialog]').text()).toContain('Debian 12')
  const software = page.get('section[aria-label="Software"]')
  const access = page.get('section[aria-label="Access"]')
  expect(software.findAll('li').map(row => row.text())).toEqual(['Docker', 'Python'])
  const logos = software.findAll('li span[aria-hidden="true"]').map(icon => icon.attributes('style'))
  expect(logos).toEqual([expect.stringContaining('mask-image: url('), expect.stringContaining('mask-image: url(')])
  expect(logos[0]).not.toBe(logos[1])
  expect(access.text()).toContain('alex')
  expect(access.text()).toContain('Backend')
  const panel = page.get('[aria-label="Resource usage"]')
  expect(panel.findAll('figure')).toHaveLength(2)
  const charts = panel.findAll('polyline')
  expect(panel.findAll('figure').map(figure => figure.findAll('polyline').length)).toEqual([2, 2])
  for (const chart of charts) {
    const points = chart.attributes('points')!.trim().split(/[ ,]+/).map(Number)
    expect(points.length).toBeGreaterThanOrEqual(4)
    expect(points.every(Number.isFinite)).toBe(true)
  }
  expect(charts[1]!.attributes('points')).toMatch(/300,70$/)
  expect(charts[3]!.attributes('points')).toMatch(/300,60$/)
  expect(panel.get('[role=meter]').attributes('aria-valuemax')).toBe('32')
  expect(panel.get('[role=meter]').attributes('aria-valuenow')).toBe('8')
  await click('Settings')
  expect(page.find('button[aria-label="Engine"]').exists()).toBe(false)
  expect(page.get('[aria-label="Disk limit"]').attributes('min')).toBe('32')
  const toggle = page.get('[role=switch][aria-label="Allow internet access"]')
  await toggle.trigger('click')
  await click('Software')
  expect(page.get('[aria-label="Rust"]').attributes('disabled')).toBeDefined()
  await click('Cancel')
  await toggle.trigger('click')
  await click('Software')
  expect(page.get('[aria-label="Docker"]').attributes('disabled')).toBeDefined()
  await page.get('[aria-label="Rust"]').trigger('click')
  await click('Cancel')
  expect(page.findAll('[role=dialog]')).toHaveLength(1)
  expect((page.get('input[type=text]').element as HTMLInputElement).value).toBe('demo-web')
  await click('Software')
  expect(page.get('[aria-label="Rust"]').attributes('aria-checked')).toBe('false')
  await page.get('[aria-label="Rust"]').trigger('click')
  await click('Done')
  await page.get('input[type=text]').setValue('demo-app')
  await click('Save changes')
  expect(cloud.update.mock.calls[0]![0]).toMatchObject({
    instanceId: 'instance-1', revision: 'rev-1', changes: { name: 'demo-app', addSoftwareIds: ['rust'] }
  })
  expect(page.findAll('figure svg')).toHaveLength(2)
  expect(page.get('[role=dialog]').text()).toContain('gVisor')
  expect(page.find('button[aria-label="Engine"]').exists()).toBe(false)
  await click('Settings')
  await click('Debian 13')
  expect(page.get('[role=alert]').text()).toContain('deletes all files')
  await click('Review reinstall')
  expect(page.get('[role=dialog]').text()).toContain('Debian 12 → Debian 13')
  expect(page.get('[role=dialog]').text()).toContain('Docker, Python')
  expect(page.get('[role=alert]').text()).toContain('permanently deleted')
  await click('Cancel')
  expect(page.get('button[aria-label="Base image"]').text()).toContain('Debian 13')
  expect(cloud.confirmPlan).not.toHaveBeenCalled()
  await click('Review reinstall')
  await page.get('input[type=text]').setValue('demo-web')
  await click('Erase and reinstall')
  expect(cloud.confirmPlan).toHaveBeenCalledOnce()
  expect(page.findAll('figure svg')).toHaveLength(2)
  cloud.samples = []
  await flushPromises()
  expect(page.findAll('figure')).toHaveLength(0)
  expect(page.find('[role=meter]').exists()).toBe(false)
  expect(page.get('[aria-label="Resource usage"] [role=status]').text()).toContain('No metrics yet.')
  await click('Delete')
  expect(page.findAll('[role=dialog]')).toHaveLength(1)
  expect(page.get('[role=dialog] h2').text()).toContain('Delete demo-web')
  await page.get('input[aria-label="Confirm name"]').setValue('demo-web')
  await click('Cancel')
  expect(cloud.remove).not.toHaveBeenCalled()
  await click('Delete')
  expect((page.get('input[aria-label="Confirm name"]').element as HTMLInputElement).value).toBe('')
  await click('Confirm deletion')
  expect(cloud.remove).not.toHaveBeenCalled()
  await page.get('input[aria-label="Confirm name"]').setValue('demo-web')
  await click('Confirm deletion')
  expect(cloud.remove).toHaveBeenCalledOnce()
  page.unmount()
  expect(cloud.stop).toHaveBeenCalledOnce()
})

it('filters a large directory and keeps selections across searches', async () => {
  const page = mount(SettingsCommonAccessPicker, {
    props: {
      'label': 'Users',
      'members': createDirectory(),
      'modelValue': ['user-1'],
      'onUpdate:modelValue': (value: string[]) => page.setProps({ modelValue: value })
    },
    global: {
      mocks: { tt },
      components: { UiInput, SettingsCheckSwitch },
      stubs: { UiIcon: true, UPopover: { template: '<div><slot /><slot name="content" /></div>' } }
    }
  })
  await page.get('input').setValue('user 99')
  expect(page.findAll('[role=switch]')).toHaveLength(1)
  await page.get('[role=switch]').trigger('click')
  expect(page.get('button[aria-label=Users]').text()).toContain('+1')
  await page.get('input').setValue('unknown')
  expect(page.findAll('[role=switch]')).toHaveLength(0)
  await page.get('input').setValue('')
  expect(page.findAll('[aria-checked=true]')).toHaveLength(2)
  await page.get('[aria-label="User 1"]').trigger('click')
  expect(page.props('modelValue')).toEqual(['user-99'])
  page.unmount()
})
