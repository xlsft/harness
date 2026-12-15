// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Mfa from '~/components/settings/account/Mfa.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiSettingsRow from '~~/modules/ui/components/layout/settings-row/SettingsRow.vue'

afterEach(() => vi.unstubAllGlobals())

it('keeps rejected codes for retry and refreshes status once per confirmed operation', async () => {
  const api = {
    mfaStatus: vi.fn().mockResolvedValueOnce({ enabled: false }).mockResolvedValue({ enabled: true, recoveryCodesLeft: 1 }),
    startMfa: vi.fn().mockResolvedValue({ secret: 'example', qrSvg: '<svg/>' }),
    confirmMfa: vi.fn().mockRejectedValueOnce(new Error('Retry')).mockResolvedValue(['first']),
    regenerateRecoveryCodes: vi.fn().mockResolvedValue(['second']),
    disableMfa: vi.fn()
  }
  for (const [name, value] of Object.entries({ computed, onMounted, ref, tt, useEnterpriseStore: () => api, useToast: () => ({}) })) vi.stubGlobal(name, value)
  const wrapper = mount(Mfa, {
    global: { mocks: { tt }, components: { UiButton, UiInput, UiSettingsRow }, stubs: { UiNotice: true, UiIcon: true } }
  })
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
  expect(api.confirmMfa).toHaveBeenCalledOnce()
  expect(wrapper.get('input').element.value).toBe('123456')
  expect(api.mfaStatus).toHaveBeenCalledOnce()
  await submit(' 234567 ')
  expect(api.confirmMfa).toHaveBeenLastCalledWith('234567')
  expect(wrapper.get('[role=status]').text()).toContain('first')
  await click('New recovery codes')
  expect(wrapper.get('input').attributes('inputmode')).toBeUndefined()
  await submit('345678')
  expect(api.regenerateRecoveryCodes).toHaveBeenCalledWith('345678')
  expect(wrapper.get('[role=status]').text()).toContain('second')
  await click('Turn off')
  await submit('recovery-code')
  expect(api.disableMfa).toHaveBeenCalledWith('recovery-code')
  expect(api.mfaStatus).toHaveBeenCalledTimes(4)
  wrapper.unmount()
})
