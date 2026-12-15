// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import SettingsAddRow from '~/components/settings/AddRow.vue'
import Ssh from '~/components/settings/hosts/Ssh.vue'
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
    global: { mocks: { tt }, components: { UiButton, UiInput } }
  })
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

it('keeps the SSH draft on cancel and closes the editor after saving', async () => {
  const ssh = { list: vi.fn(async () => []), save: vi.fn() }
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt, useSshStore: () => ssh })) vi.stubGlobal(name, value)
  const wrapper = mount(Ssh, {
    global: {
      mocks: { tt },
      components: { SettingsAddRow, UiButton, UiInput },
      stubs: {
        UiSettingsSection: { template: '<section><slot /></section>' },
        UiNotice: true, UiIcon: true, SettingsMonogram: true, SshConnectModal: true
      }
    }
  })
  await wrapper.get('button').trigger('click')
  await wrapper.get('input').setValue('builder')
  await wrapper.get('form button[type=button]').trigger('click')
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('builder')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(ssh.save).toHaveBeenCalledExactlyOnceWith({ destination: 'builder', name: '', port: 0, identityFile: '' })
  expect(ssh.list).toHaveBeenCalledTimes(2)
  expect(wrapper.find('form').exists()).toBe(false)
  await wrapper.get('button').trigger('click')
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('')
  wrapper.unmount()
})
