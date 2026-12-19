// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, reactive, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Mfa from '~/components/settings/account/Mfa.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'

const connection = reactive({ version: 1 })
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
afterEach(() => vi.unstubAllGlobals())

function mountMfa(api: object) {
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt, useEnterpriseStore: () => api, useToast: () => ({}) })) vi.stubGlobal(name, value)
  return mount(Mfa, {
    global: { mocks: { tt }, components: { UiButton, UiInput, UiNotice, UiSettingsRow }, stubs: { UiIcon: true } }
  })
}

it('keeps rejected codes for retry and refreshes status once per confirmed operation', async () => {
  const api = {
    getMfaStatus: vi.fn().mockResolvedValueOnce({ enabled: false }).mockResolvedValue({ enabled: true, recoveryCodesLeft: 1 }),
    startMfaEnrollment: vi.fn().mockResolvedValue({ secret: 'example', qrSvg: '<svg/>' }),
    confirmMfaEnrollment: vi.fn().mockRejectedValueOnce(new Error('Retry')).mockResolvedValue({ recoveryCodes: ['first'] }),
    regenerateRecoveryCodes: vi.fn().mockResolvedValue({ recoveryCodes: ['second'] }),
    disableMfa: vi.fn()
  }
  const wrapper = mountMfa(api)
  async function click(label: string) {
    await wrapper.findAll('button').find(button => button.text() === label)!.trigger('click')
    await flushPromises()
  }
  async function submit(code: string) {
    await wrapper.get('input').setValue(code)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }
  await flushPromises()
  await click('Turn on')
  expect(wrapper.get('input').attributes('inputmode')).toBe('numeric')
  await wrapper.get('input').setValue('123456')
  await Promise.all([wrapper.get('form').trigger('submit'), wrapper.get('form').trigger('submit')])
  await flushPromises()
  expect(api.confirmMfaEnrollment).toHaveBeenCalledOnce()
  expect(wrapper.get('input').element.value).toBe('123456')
  expect(api.getMfaStatus).toHaveBeenCalledOnce()
  await submit(' 234567 ')
  expect(api.confirmMfaEnrollment).toHaveBeenLastCalledWith({ code: '234567' })
  expect(wrapper.get('[role=status]').text()).toContain('first')
  await click('New recovery codes')
  expect(wrapper.get('input').attributes('inputmode')).toBeUndefined()
  await submit('345678')
  expect(api.regenerateRecoveryCodes).toHaveBeenCalledWith({ code: '345678' })
  expect(wrapper.get('[role=status]').text()).toContain('second')
  await click('Turn off')
  expect(wrapper.find('[role=status]').exists()).toBe(false)
  await wrapper.get('input').setValue('old')
  await click('New recovery codes')
  expect(wrapper.get('input').element.value).toBe('')
  await click('Turn off')
  await submit('recovery-code')
  expect(api.disableMfa).toHaveBeenCalledWith({ code: 'recovery-code' })
  expect(api.getMfaStatus).toHaveBeenCalledTimes(4)
  wrapper.unmount()
})

it('keeps new recovery codes visible if the status refresh fails and locks actions until it settles', async () => {
  const refresh = Promise.withResolvers<never>()
  const api = {
    getMfaStatus: vi.fn().mockResolvedValueOnce({ enabled: true }).mockReturnValueOnce(refresh.promise),
    regenerateRecoveryCodes: vi.fn().mockResolvedValue({ recoveryCodes: ['replacement'] })
  }
  const wrapper = mountMfa(api)
  await flushPromises()
  const replace = wrapper.findAll('button').find(button => button.text() === 'New recovery codes')!
  await replace.trigger('click')
  await wrapper.get('input').setValue('123456')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(api.regenerateRecoveryCodes).toHaveBeenCalledOnce()
  expect(api.getMfaStatus).toHaveBeenCalledTimes(2)
  expect(replace.attributes('disabled')).toBeDefined()
  expect(wrapper.find('form').exists()).toBe(false)
  refresh.reject(new Error('[failed] Status unavailable'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Status unavailable')
  expect(wrapper.get('[role=status]').text()).toContain('replacement')
  expect(replace.attributes('disabled')).toBeUndefined()
  wrapper.unmount()
})

it('retires outstanding enrollment on reconnect without blocking the next account', async () => {
  const response = Promise.withResolvers<{ secret: string, qrSvg: string }>()
  const api = {
    getMfaStatus: vi.fn().mockResolvedValueOnce({ enabled: false }).mockResolvedValue({ enabled: true, required: true }),
    startMfaEnrollment: vi.fn().mockReturnValueOnce(response.promise)
  }
  const wrapper = mountMfa(api)
  await flushPromises()
  const enroll = wrapper.get('button')
  await Promise.all([enroll.trigger('click'), enroll.trigger('click')])
  expect(api.startMfaEnrollment).toHaveBeenCalledOnce()
  connection.version++
  await flushPromises()
  expect(wrapper.text()).toContain('New recovery codes')
  expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
  response.resolve({ secret: 'old enrollment', qrSvg: '<svg />' })
  await flushPromises()
  expect(wrapper.find('code').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Turn off')
  wrapper.unmount()
})

it('does not show old recovery codes or refresh the next account when a write finishes late', async () => {
  const response = Promise.withResolvers<{ recoveryCodes: string[] }>()
  const api = {
    getMfaStatus: vi.fn().mockResolvedValue({ enabled: true }),
    regenerateRecoveryCodes: vi.fn().mockReturnValueOnce(response.promise)
  }
  const wrapper = mountMfa(api)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === 'New recovery codes')!.trigger('click')
  await wrapper.get('input').setValue('123456')
  await wrapper.get('form').trigger('submit')
  connection.version++
  await flushPromises()
  expect(api.getMfaStatus).toHaveBeenCalledTimes(2)
  response.resolve({ recoveryCodes: ['old code'] })
  await flushPromises()
  expect(wrapper.find('[role=status]').exists()).toBe(false)
  expect(wrapper.find('input').exists()).toBe(false)
  expect(api.getMfaStatus).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})
