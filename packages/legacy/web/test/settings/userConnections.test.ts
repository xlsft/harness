// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import Connections from '~/components/settings/users/Connections.vue'
import { tt, useTestPack } from '~~/modules/locales/runtime'
import ru from '~/i18n/locales/ru.json'
import zhHans from '~/i18n/locales/zh-Hans.json'

const session = vi.hoisted(() => ({ transport: { rpc: vi.fn() } }))
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))

function setup(writable = true) {
  setActivePinia(createPinia())
  const revoke = Promise.withResolvers<undefined>()
  const users = {
    listUserSessions: vi.fn(async ({ userId: id }: { userId: string }) => ({ devices: [{ id, name: 'Device ' + id }], webSessions: 0 })),
    listUserProviders: vi.fn(async ({ userId: id }: { userId: string }) => ({ providers: [{ id, displayName: 'Provider ' + id, modelCount: 1 }] })),
    revokeUserSessions: vi.fn(() => revoke.promise),
    deleteUserProvider: vi.fn()
  }
  session.transport.rpc.mockReturnValue(users)
  const wrapper = mount(Connections, {
    props: { userId: 'first', disabled: false, writable, confirming: '' },
    global: {
      mocks: { tt },
      stubs: {
        SettingsLoader: true,
        UiButton: { template: '<button><slot /></button>' },
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiNotice: { template: '<div role="alert"><slot /></div>' }
      }
    }
  })
  return { wrapper, users, revoke }
}

afterEach(() => {
  useTestPack(null)
  vi.resetAllMocks()
})

it.each([
  [ru, 'Веб-сессий: 0.', '1 модель'],
  [zhHans, '网页会话数：0。', '1 个模型']
] as const)('localizes web sessions and provider counts together', async (pack, sessions, models) => {
  useTestPack(pack)
  const { wrapper } = setup()
  await flushPromises()
  expect(wrapper.text()).toContain(sessions)
  expect(wrapper.text()).toContain(models)
  wrapper.unmount()
})

it('never refreshes or shows the previous account after a delayed revocation', async () => {
  const { wrapper, users, revoke } = setup()
  await flushPromises()
  await wrapper.get('[aria-label="Revoke Device first"]').trigger('click')
  expect(users.revokeUserSessions).toHaveBeenCalledWith({ userId: 'first', deviceId: 'first' })
  await wrapper.setProps({ userId: 'second' })
  await flushPromises()
  revoke.resolve(undefined)
  await flushPromises()
  expect(users.listUserSessions.mock.calls).toEqual([[{ userId: 'first' }], [{ userId: 'second' }]])
  expect(wrapper.text()).toContain('Device second')
  expect(wrapper.text()).not.toContain('first')
  wrapper.unmount()
})

it('keeps read-only access and reloads devices after the account is disabled', async () => {
  const { wrapper, users } = setup(false)
  await flushPromises()
  expect(wrapper.text()).toContain('Provider first')
  expect(wrapper.find('button').exists()).toBe(false)
  await wrapper.setProps({ disabled: true })
  await flushPromises()
  expect(users.listUserSessions).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})

it('does not expose stale failures on a newly opened account', async () => {
  const { wrapper, revoke } = setup()
  await flushPromises()
  await wrapper.get('[aria-label="Revoke Device first"]').trigger('click')
  await wrapper.setProps({ userId: 'second' })
  await flushPromises()
  revoke.reject(new Error('Old failure'))
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  wrapper.unmount()
})

it('reads both lists from one client and refreshes only providers after confirmed removal', async () => {
  const { wrapper, users } = setup()
  await flushPromises()
  expect(session.transport.rpc).toHaveBeenCalledOnce()
  const remove = wrapper.findAll('button').find(button => button.text() === tt('Remove'))!
  await remove.trigger('click')
  expect(users.deleteUserProvider).not.toHaveBeenCalled()
  await wrapper.setProps({ confirming: 'provider:first' })
  users.listUserProviders.mockResolvedValueOnce({ providers: [] })
  await remove.trigger('click')
  await flushPromises()
  expect(users.deleteUserProvider).toHaveBeenCalledExactlyOnceWith({ userId: 'first', providerId: 'first' })
  expect(users.listUserSessions).toHaveBeenCalledOnce()
  expect(users.listUserProviders).toHaveBeenCalledTimes(2)
  expect(wrapper.text()).not.toContain('Provider first')
  expect(wrapper.text()).toContain('Device first')
  wrapper.unmount()
})

it('does not start another read after the account details have closed', async () => {
  const { wrapper, revoke, users } = setup()
  await flushPromises()
  await wrapper.get('[aria-label="Revoke Device first"]').trigger('click')
  wrapper.unmount()
  revoke.resolve(undefined)
  await flushPromises()
  expect(users.listUserSessions).toHaveBeenCalledOnce()
})
