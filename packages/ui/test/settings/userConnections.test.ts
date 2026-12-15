// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import Connections from '~/components/settings/users/Connections.vue'
import { tt } from '~~/modules/locales/runtime'

const session = vi.hoisted(() => ({ transport: { users: vi.fn() } }))
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => session }))

function setup(writable = true) {
  setActivePinia(createPinia())
  const revoke = Promise.withResolvers<undefined>()
  const users = {
    sessions: vi.fn(async (id: string) => ({ devices: [{ id, name: 'Device ' + id }], webSessions: 0 })),
    providers: vi.fn(async (id: string) => [{ id, name: 'Provider ' + id, modelCount: 1 }]),
    revokeSessions: vi.fn(() => revoke.promise),
    removeProvider: vi.fn()
  }
  session.transport.users.mockReturnValue(users)
  const wrapper = mount(Connections, {
    props: { userId: 'first', disabled: false, writable, confirming: '' },
    global: {
      mocks: { tt },
      stubs: {
        UiButton: { template: '<button><slot /></button>' },
        UiIconButton: { props: ['label'], template: '<button :aria-label="label" />' },
        UiNotice: { template: '<div role="alert"><slot /></div>' }
      }
    }
  })
  return { wrapper, users, revoke }
}

afterEach(() => {
  vi.resetAllMocks()
})

it('never refreshes or shows the previous account after a delayed revocation', async () => {
  const { wrapper, users, revoke } = setup()
  await flushPromises()
  await wrapper.get('[aria-label="Revoke Device first"]').trigger('click')
  expect(users.revokeSessions).toHaveBeenCalledWith('first', 'first')
  await wrapper.setProps({ userId: 'second' })
  await flushPromises()
  revoke.resolve(undefined)
  await flushPromises()
  expect(users.sessions.mock.calls).toEqual([['first'], ['second']])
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
  expect(users.sessions).toHaveBeenCalledTimes(2)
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
  expect(session.transport.users).toHaveBeenCalledOnce()
  const remove = wrapper.findAll('button').find(button => button.text() === tt('Remove'))!
  await remove.trigger('click')
  expect(users.removeProvider).not.toHaveBeenCalled()
  await wrapper.setProps({ confirming: 'provider:first' })
  users.providers.mockResolvedValueOnce([])
  await remove.trigger('click')
  await flushPromises()
  expect(users.removeProvider).toHaveBeenCalledExactlyOnceWith('first', 'first')
  expect(users.sessions).toHaveBeenCalledOnce()
  expect(users.providers).toHaveBeenCalledTimes(2)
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
  expect(users.sessions).toHaveBeenCalledOnce()
})
