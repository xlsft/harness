// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { createHostSettings } from '~~/test/fixtures/settings/cloudHosts'
import SettingsCloudConfirm from '~/components/settings/cloud/Confirm.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import Hosts from '~/components/settings/cloud/Hosts.vue'
import Frame from '~/components/settings/cloud/Frame.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiTabs from '~~/modules/ui/components/navigation/tabs/Tabs.vue'
import { tt } from '~~/modules/locales/runtime'

const store = vi.hoisted(() => vi.fn())
vi.mock('~/stores/cloud.store', () => ({ useCloudStore: store }))

afterEach(() => {
  vi.unstubAllGlobals()
  store.mockReset()
})

it('opens Instances first and keeps host settings behind cloud host management', async () => {
  const allowed = ref(true)
  vi.stubGlobal('tt', tt)
  const stop = vi.fn()
  const retry = vi.fn()
  const connected = ref(false)
  const error = ref<string>()
  store.mockReturnValue({
    start: () => stop,
    retry,
    get error() { return error.value },
    get connected() { return connected.value },
    get canManageHosts() { return allowed.value }
  })
  const page = mount(Frame, {
    global: {
      mocks: { tt },
      components: { UiTabs },
      stubs: { UiButton: { template: '<button><slot /></button>' }, SettingsCloudMachines: true, SettingsCloudHosts: true }
    }
  })
  expect(page.get('[role=status]').text()).toContain('Loading')
  error.value = 'Connection lost'
  await nextTick()
  await page.get('[role=alert] button').trigger('click')
  expect(retry).toHaveBeenCalledOnce()
  error.value = undefined
  connected.value = true
  await nextTick()
  const tabs = page.findAll('[role=tab]')
  expect(tabs.map(tab => tab.text())).toEqual(['Instances', 'Hosts'])
  expect(page.find('settings-cloud-machines-stub').exists()).toBe(true)
  await tabs[1]!.trigger('click')
  expect(page.find('settings-cloud-hosts-stub').exists()).toBe(true)
  expect(page.find('settings-cloud-machines-stub').exists()).toBe(false)
  allowed.value = false
  await nextTick()
  expect(page.find('[role=tab]').exists()).toBe(false)
  expect(page.find('settings-cloud-hosts-stub').exists()).toBe(false)
  expect(page.find('settings-cloud-machines-stub').exists()).toBe(true)
  page.unmount()
  expect(stop).toHaveBeenCalledOnce()
})

function mountHosts(settings: ReturnType<typeof createHostSettings>) {
  vi.stubGlobal('tt', tt)
  store.mockReturnValue(settings)
  return mount(Hosts, {
    global: {
      mocks: { tt },
      components: { SettingsCloudConfirm, UiInput, UiSettingsRow },
      stubs: {
        UiSelect: true,
        UiNotice: { template: '<div role="alert"><slot /></div>' },
        UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' },
        UiButton: { template: '<button><slot /></button>' },
        UiMonogram: true,
        UiIcon: true,
        SettingsAddDialog: { props: ['error'], template: '<div role="dialog">{{ error }}<slot /><slot name="footer" /></div>' },
        UiSettingsToggle: { props: ['modelValue'], template: `<button role="switch" @click="$emit('update:modelValue', !modelValue)" />` },
        SettingsCloudLimits: { template: `<button class="limit" @click="$emit('update:cpu', 8)" />` }
      }
    }
  })
}

it('submits a revision-bound edit and leaves live hosts untouched until the stream confirms it', async () => {
  const settings = createHostSettings()
  const { updateHost } = settings
  const host = settings.hosts[0]!
  const page = mountHosts(settings)
  expect(page.text()).toContain('12/16 vCPU')
  await page.get('[aria-haspopup=dialog]').trigger('click')
  expect(page.get('[role=dialog]').text()).toContain('gVisor')
  await page.get('[role=switch]').trigger('click')
  await page.get('.limit').trigger('click')
  const save = page.findAll('button').find(item => item.text() === 'Save changes')!
  await save.trigger('click')
  await nextTick()
  expect(page.get('[role=dialog]').text()).toContain('Offline')
  await save.trigger('click')
  await nextTick()
  expect(updateHost).toHaveBeenCalledWith(expect.objectContaining({
    requestId: expect.any(String), hostId: host.id, revision: 'rev1', enable: true, limits: expect.objectContaining({ vcpu: 8 })
  }))
  expect(updateHost.mock.calls[0]![0].requestId).toBe(updateHost.mock.calls[1]![0].requestId)
  expect(host.limits!.vcpu).toBe(16)
  expect(host.enabled).toBe(false)
  expect(page.find('[role=dialog]').exists()).toBe(false)
  page.unmount()
})

it('requires explicit key confirmation before accepting SSH credentials and submits only the prepared registration', async () => {
  const settings = createHostSettings()
  const page = mountHosts(settings)
  async function click(label: string) {
    await page.findAll('button').findLast(button => button.text() === label)!.trigger('click')
    await nextTick()
  }
  await click('Add host')
  const dialog = page.get('[role=dialog]')
  const rows = dialog.findAll('.set-row')
  expect(rows.map(row => row.get('.set-label > span').text())).toEqual(['Host name', 'Engine', 'Host address', 'SSH port'])
  for (const row of rows) {
    expect(row.get('.set-desc').text()).toBeTruthy()
    expect(row.findAll('input, ui-select-stub')).toHaveLength(1)
  }
  const fields = page.findAll('input')
  expect(fields[1]!.attributes('placeholder')).toBe('host.example.com')
  expect(fields[2]!.attributes('placeholder')).toBe('22')
  await fields[0]!.setValue('Edge')
  await fields[1]!.setValue('edge.example')
  await fields[2]!.setValue('2222')
  expect(page.find('input[type=password]').exists()).toBe(false)
  await click('Check host')
  expect(settings.inspectHostKey).toHaveBeenCalledWith({ address: 'edge.example', port: 2222 })
  expect(page.get('code').text()).toBe('SHA256:sample')
  expect(page.find('input[type=password]').exists()).toBe(false)
  expect(settings.prepareHost).not.toHaveBeenCalled()
  await click('I verified the fingerprint')
  expect((page.get('input[type=text]').element as HTMLInputElement).value).toBe('root')
  await page.get('input[type=password]').setValue('fixture-password')
  await click('Prepare host')
  expect(settings.prepareHost).toHaveBeenCalledWith(expect.objectContaining({
    username: 'root', password: '', inspectionId: 'inspection',
    confirmedFingerprintSha256: 'SHA256:sample', engineId: 'gvisor'
  }), 'Edge')
  expect(page.find('input[type=password]').exists()).toBe(false)
  expect(settings.addHost).not.toHaveBeenCalled()
  expect(page.find('[role=dialog]').exists()).toBe(false)
  await click('Review limits')
  await page.get('.limit').trigger('click')
  await click('Add host')
  expect(settings.addHost).toHaveBeenCalledWith(expect.objectContaining({
    registrationId: 'registration', name: 'Edge',
    limits: expect.objectContaining({ vcpu: 8, ramGib: 28, diskGib: 255 })
  }))
  expect(JSON.stringify(settings.addHost.mock.calls)).not.toContain('fixture-password')
  expect(page.find('[role=dialog]').exists()).toBe(false)
  page.unmount()
})

it('keeps an unplaced instance on its host and confirms only a reviewed plan', async () => {
  const settings = createHostSettings()
  settings.hosts[0]!.enabled = true
  const page = mountHosts(settings)
  await page.get('[aria-haspopup=dialog]').trigger('click')
  await page.get('[role=switch]').trigger('click')
  const save = page.findAll('button').find(item => item.text() === 'Save changes')!
  await save.trigger('click')
  await nextTick()
  expect(settings.planDisableHost).toHaveBeenCalledWith(expect.objectContaining({ hostId: 'local', revision: 'rev1' }))
  const blocked = page.findAll('[role=dialog]').at(-1)!
  expect(blocked.text()).toContain('No available host')
  expect(blocked.text()).toContain('API')
  expect(blocked.findAll('button').at(-1)!.attributes('disabled')).toBeDefined()
  await blocked.get('button').trigger('click')
  await save.trigger('click')
  await nextTick()
  expect(settings.confirmPlan).not.toHaveBeenCalled()
  expect(page.findAll('[role=dialog]').at(-1)!.text()).toContain('Edge')
  await page.findAll('button').find(item => item.text() === 'Move and disable')!.trigger('click')
  await nextTick()
  expect(settings.confirmPlan).toHaveBeenCalledWith({
    requestId: expect.any(String), confirmation: { case: 'moveAndDisablePlanId', value: 'reviewed' }
  })
  expect(settings.updateHost).not.toHaveBeenCalled()
  expect(page.find('[role=dialog]').exists()).toBe(false)
  page.unmount()
})

it('installs Hypervisor on the built-in server without registering a second host', async () => {
  const settings = createHostSettings()
  const host = settings.hosts[0]!
  host.online = false
  host.canInstall = true
  const page = mountHosts(settings)
  async function click(label: string) {
    await page.findAll('button').findLast(button => button.text() === label)!.trigger('click')
    await nextTick()
  }
  await page.get('[aria-haspopup=dialog]').trigger('click')
  const row = page.get('[role=dialog] .set-row')
  expect(row.get('.set-label > span').text()).toBe('Hypervisor')
  expect(row.get('.set-desc').text()).toContain('root SSH')
  await click('Install')
  expect(page.findAll('.set-row').map(field => field.get('.set-label > span').text())).toEqual(['Host address', 'SSH port'])
  await page.get('input').setValue('server.example')
  await click('Check host')
  expect(page.find('input[type=password]').exists()).toBe(false)
  await click('I verified the fingerprint')
  await page.get('input[type=password]').setValue('fixture-password')
  await click('Install')
  expect(settings.prepareHost).toHaveBeenCalledWith(expect.objectContaining({
    localRevision: 'rev1', engineId: 'gvisor', password: '', confirmedFingerprintSha256: 'SHA256:sample'
  }), 'Atlas')
  expect(page.text()).toContain('Installing Hypervisor…')
  expect(settings.addHost).not.toHaveBeenCalled()
  expect(page.find('[role=dialog]').exists()).toBe(false)
  page.unmount()
})

it('keeps installation unavailable when a configured host goes offline', async () => {
  const settings = createHostSettings()
  settings.hosts[0]!.online = false
  const page = mountHosts(settings)
  await page.get('[aria-haspopup=dialog]').trigger('click')
  expect(page.get('[role=dialog]').text()).toContain('Offline')
  expect(page.get('[role=dialog]').text()).not.toContain('Install')
  page.unmount()
})

it.each([true, false])('requires a fresh SSH check and the exact host name before uninstalling (local %s)', async (local) => {
  const settings = createHostSettings()
  const host = settings.hosts[0]!
  host.thisServer = local
  host.id = local ? 'local' : 'edge'
  host.address = local ? '' : 'edge.example'
  host.canRemove = true
  const page = mountHosts(settings)
  async function click(label: string) {
    await page.findAll('button').findLast(button => button.text() === label)!.trigger('click')
    await nextTick()
  }
  await page.get('[aria-haspopup=dialog]').trigger('click')
  await click('Uninstall')
  if (local) await page.get('input').setValue('server.example')
  else expect(page.get('input').attributes('disabled')).toBeDefined()
  await click('Check host')
  await click('I verified the fingerprint')
  await page.get('input[type=password]').setValue('fixture-password')
  expect(page.find('[aria-label="Confirm name"]').exists()).toBe(false)
  await click('Next')
  expect(settings.removeHost).not.toHaveBeenCalled()
  expect(page.findAll('[role=dialog]')).toHaveLength(1)
  expect(page.find('input[type=password]').exists()).toBe(false)
  expect(page.get('[role=alert]').text()).toContain(local ? 'Harness will keep running' : 'this host from Harness')
  await page.get('input').setValue('other')
  await click('Uninstall')
  expect(settings.removeHost).not.toHaveBeenCalled()
  await page.get('input').setValue(host.name)
  await click('Uninstall')
  expect(settings.removeHost).toHaveBeenCalledWith(expect.objectContaining({
    hostId: host.id, revision: host.revision, confirmedName: host.name, username: 'root',
    inspectionId: 'inspection', confirmedFingerprintSha256: 'SHA256:sample', password: ''
  }))
  expect(settings.prepareHost).not.toHaveBeenCalled()
  expect(page.find('[role=dialog]').exists()).toBe(false)
  page.unmount()
})

it.each([true, false])('renames a host without changing offline resources (local %s)', async (local) => {
  const settings = createHostSettings()
  const host = settings.hosts[0]!
  host.thisServer = local
  host.id = local ? 'local' : 'edge'
  host.online = false
  const page = mountHosts(settings)
  await page.get('[aria-haspopup=dialog]').trigger('click')
  await page.get('input').setValue('  Runner  ')
  await page.findAll('button').find(item => item.text() === 'Save changes')!.trigger('click')
  expect(settings.updateHost).toHaveBeenCalledWith(expect.objectContaining({
    hostId: host.id, revision: host.revision, name: 'Runner', enable: false
  }))
  expect(settings.updateHost.mock.calls[0]![0].limits).toBeUndefined()
  expect(host.name).toBe('Atlas')
  page.unmount()
})
