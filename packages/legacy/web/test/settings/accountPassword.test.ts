// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, getCurrentScope } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Password from '~/components/settings/account/Password.vue'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiSettingsSection from '~~/modules/ui/components/layout/settings-section/SettingsSection.vue'

afterEach(() => vi.unstubAllGlobals())

async function setup() {
  const changePassword = vi.fn()
  const add = vi.fn()
  const account = { connected: true, changePassword }
  for (const [name, value] of Object.entries({ computed, ref, getCurrentScope, tt, useAccountStore: () => account, useToast: () => ({ add }) })) vi.stubGlobal(name, value)
  const wrapper = mount(Password, {
    global: { mocks: { tt }, components: { UiButton, UiInput, UiNotice, UiSettingsSection }, stubs: { UiIcon: true, UiIconButton: true } }
  })
  const fields = wrapper.findAll('input[type=password]')
  for (const [index, value] of ['current', 'replacement', 'replacement'].entries()) await fields[index]!.setValue(value)
  return { wrapper, fields, add, changePassword, submit: () => wrapper.get('form').trigger('submit') }
}

it('validates matching fields, locks repeated submits and resets only after a successful retry', async () => {
  const { wrapper, fields, add, changePassword, submit } = await setup()
  const checkbox = wrapper.get<HTMLInputElement>('input[type=checkbox]')
  await checkbox.setValue(true)
  await fields[2]!.setValue('different')
  await submit()
  expect(changePassword).not.toHaveBeenCalled()
  expect(wrapper.get('[role=alert]').text()).toBe('The passwords differ.')
  await fields[2]!.setValue('replacement')
  const request = Promise.withResolvers<undefined>()
  changePassword.mockReturnValueOnce(request.promise)
  await submit()
  await submit()
  expect(changePassword).toHaveBeenCalledTimes(1)
  expect(changePassword).toHaveBeenCalledWith('current', 'replacement', true)
  request.reject(new Error('[denied] Try again'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Try again')
  expect(wrapper.emitted('changed')).toBeUndefined()
  await submit()
  await flushPromises()
  expect(changePassword).toHaveBeenLastCalledWith('current', 'replacement', true)
  expect(wrapper.emitted('changed')).toEqual([[]])
  expect(add).toHaveBeenCalledOnce()
  expect(wrapper.findAll<HTMLInputElement>('input[type=password]').map(input => input.element.value)).toEqual(['', '', ''])
  expect(checkbox.element.checked).toBe(false)
  wrapper.unmount()
})

it('does not refresh a replacement profile after leaving the form', async () => {
  const { wrapper, add, changePassword, submit } = await setup()
  const request = Promise.withResolvers<undefined>()
  changePassword.mockReturnValueOnce(request.promise)
  await submit()
  wrapper.unmount()
  request.resolve(undefined)
  await flushPromises()
  expect(add).not.toHaveBeenCalled()
  expect(wrapper.emitted('changed')).toBeUndefined()
})
