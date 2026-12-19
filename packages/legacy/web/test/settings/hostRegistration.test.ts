// @vitest-environment happy-dom
import SettingsProviderRemove from '~/components/settings/provider/Remove.vue'
import SettingsAddDialog from '~/components/settings/AddDialog.vue'
import SettingsAddButton from '~/components/settings/AddButton.vue'
import { create } from '@bufbuild/protobuf'
import { SshHostSchema } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Ssh from '~/components/settings/hosts/Ssh.vue'
import Machine from '~/components/settings/hosts/Machine.vue'
import { MockHostsApi } from '~~/test/fixtures/settings/hosts'
import Registration from '~/components/settings/hosts/Registration.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps the draft with the creator and respects both name and audience validation', async () => {
  vi.stubGlobal('computed', computed)
  const row = mount(Registration, {
    props: { name: ' ', maxSessions: '4', placeholder: 'build-box', limitLabel: 'Sessions at once' },
    slots: { audience: '<label>Group</label>', config: '<label>Image</label>' },
    global: {
      mocks: { tt }, components: { UiButton, UiInput, SettingsAddDialog },
      stubs: { UiModal: { template: '<div role="dialog"><slot /></div>' }, UiIconButton: true }
    }
  })
  expect(row.get('[role="dialog"] h2').text()).toBe('Add machine')
  const [add, close] = row.findAll('button')
  expect(row.findAll('label').map(item => item.text())).toEqual(['Name', 'Group', 'Sessions at once', 'Image'])
  expect(add!.element.disabled).toBe(true)
  await row.get('input[placeholder="build-box"]').setValue('server')
  expect(row.emitted('update:name')).toEqual([['server']])
  await row.setProps({ name: 'server', disabled: true })
  expect(add!.element.disabled).toBe(true)
  await row.setProps({ disabled: false })
  await row.get('input[type="number"]').setValue('')
  expect(row.emitted('update:maxSessions')).toEqual([['']])
  await add!.trigger('click')
  await close!.trigger('click')
  expect(row.emitted('add')).toEqual([[]])
  expect(row.emitted('close')).toEqual([[]])
  row.unmount()
})

async function mountSsh() {
  const ssh = { hosts: [create(SshHostSchema, { id: 'box', destination: 'user@box' })], list: vi.fn(async () => []), save: vi.fn(), remove: vi.fn() }
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt, useSshStore: () => ssh })) vi.stubGlobal(name, value)
  const wrapper = mount(Ssh, {
    global: {
      mocks: { tt },
      components: { SettingsProviderRemove, SettingsAddButton, SettingsAddDialog, UiButton, UiInput },
      stubs: {
        UiModal: { template: '<div role="dialog"><slot /></div>' },
        UiSettingsSection: { template: '<section><slot name="actions" /><slot /></section>' },
        UiNotice: true, UiIcon: true, UiIconButton: true, UiMonogram: true, SshConnectModal: true
      }
    }
  })
  await flushPromises()
  return { wrapper, ssh }
}

it('opens the connection dialog from the saved host name', async () => {
  const { wrapper } = await mountSsh()
  await wrapper.get('[aria-label="Connect to user@box"]').trigger('click')
  expect(wrapper.find('ssh-connect-modal-stub').exists()).toBe(true)
  wrapper.unmount()
})

it('requires the destination when removing an unnamed SSH host', async () => {
  const { wrapper, ssh } = await mountSsh()
  await wrapper.get('[aria-label="Remove user@box"]').trigger('click')
  expect(ssh.remove).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Confirm name"]').setValue('user@box')
  await wrapper.findAll('button').find(button => button.text() === 'Confirm')!.trigger('click')
  expect(ssh.remove).toHaveBeenCalledExactlyOnceWith('box')
  wrapper.unmount()
})

it('keeps the SSH draft on cancel and closes the editor after saving', async () => {
  const { wrapper, ssh } = await mountSsh()
  await wrapper.get('button').trigger('click')
  await wrapper.get('input').setValue('builder')
  await wrapper.get('form button[type=button]').trigger('click')
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('builder')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(ssh.save).toHaveBeenCalledExactlyOnceWith(create(SshHostSchema, { destination: 'builder' }))
  expect(ssh.list).toHaveBeenCalledOnce()
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('')
  wrapper.unmount()
})

it('keeps team capacity read-only without write access and emits the changed limit', async () => {
  vi.stubGlobal('computed', computed)
  const [machine] = await new MockHostsApi().list()
  const host = { ...machine!, scope: 'team' as const }
  const wrapper = mount(Machine, {
    props: { host, canAll: false, canWrite: false, confirming: false },
    global: {
      mocks: { tt }, components: { UiInput, UiButton },
      stubs: { UiMonogram: true, UiToggle: true, UiTextarea: true }
    }
  })
  const limits = wrapper.findAll('input')
  expect(limits.map(field => field.element.min)).toEqual(['1', '0'])
  expect(limits.every(field => field.element.disabled)).toBe(true)
  await wrapper.setProps({ canWrite: true })
  await limits[1]!.setValue('7')
  expect(wrapper.emitted('limit')).toEqual([['maxSessionsPerUser', '7']])
  expect(host.maxSessionsPerUser).toBe(machine!.maxSessionsPerUser)
  wrapper.unmount()
})
