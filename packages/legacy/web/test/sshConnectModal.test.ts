// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { createPinia, setActivePinia } from 'pinia'
import { useSshStore } from '~/stores/ssh.store'
import { MockTransport } from '~~/test/fixtures/transport'
import { CheckSshHostKeyResponseSchema, ConnectSshHostResponseSchema, SshHostService, SshHostKeyStatus, SshHostSchema, type CheckSshHostKeyResponse } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import ConnectModal from '~/components/ssh/ConnectModal.vue'
import { tt } from '~~/modules/locales/runtime'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const verified = create(CheckSshHostKeyResponseSchema, { status: SshHostKeyStatus.VERIFIED })

function setup(host: InstanceType<typeof ConnectModal>['$props']['host'] = create(SshHostSchema, { id: 'one', name: 'One', destination: 'example.test' })) {
  setActivePinia(createPinia())
  const service = new MockTransport().rpc(SshHostService)
  const store = useSshStore()
  store.attach(service)
  const key = Promise.withResolvers<CheckSshHostKeyResponse>()
  const checkKey = vi.spyOn(service, 'checkSshHostKey').mockReturnValue(key.promise)
  const trustKey = vi.spyOn(service, 'trustSshHostKey')
  const forgetKey = vi.spyOn(service, 'forgetSshHostKey')
  const ready = Promise.withResolvers<string>()
  const connect = vi.spyOn(service, 'connectSshHost').mockImplementation(async function* () {
    yield create(ConnectSshHostResponseSchema, { connection: { hostId: await ready.promise } })
  })
  const enterSshHost = vi.spyOn(store, 'enter').mockImplementation(() => undefined)
  for (const [name, value] of Object.entries({ useSshStore, computed, onBeforeUnmount, onMounted, ref, tt })) vi.stubGlobal(name, value)
  const wrapper = mount(ConnectModal, {
    props: { host },
    global: {
      mocks: { tt },
      stubs: {
        UiLoader: true, UiIconButton: true,
        UiModal: { template: '<div><slot /></div>' },
        UiButton: { template: '<button><slot /></button>' },
        AppExternalLink: true
      }
    }
  })
  return { wrapper, key, ready, connect, enterSshHost, checkKey, trustKey, forgetKey }
}

it('ignores verification that finishes during the close animation', async () => {
  const { wrapper, key, connect } = setup()
  await wrapper.get('button').trigger('click')
  key.resolve(verified)
  await flushPromises()
  expect(connect).not.toHaveBeenCalled()
})

it('ignores a ready response that arrives after unmount', async () => {
  const { wrapper, key, ready, connect, enterSshHost } = setup()
  key.resolve(verified)
  await flushPromises()
  expect(connect).toHaveBeenCalledOnce()
  wrapper.unmount()
  ready.resolve('one')
  await flushPromises()
  expect(enterSshHost).not.toHaveBeenCalled()
})

it('switches to the verified host while the dialog is active', async () => {
  const { key, ready, enterSshHost } = setup()
  key.resolve(verified)
  ready.resolve('one')
  await flushPromises()
  expect(enterSshHost).toHaveBeenCalledExactlyOnceWith({ hostId: 'one', name: 'One' })
})

it('serializes trust and rechecks the key on failure before attempting a connection', async () => {
  const { wrapper, key, checkKey, trustKey, connect } = setup()
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof trustKey>>>()
  trustKey.mockReturnValue(pending.promise)
  key.resolve({ ...verified, status: SshHostKeyStatus.UNKNOWN, fingerprint: 'new', fingerprints: ['new'] })
  await flushPromises()
  checkKey.mockResolvedValueOnce({ ...verified, status: SshHostKeyStatus.CHANGED })
  const trust = wrapper.get('[role="group"] button')
  const first = trust.trigger('click')
  await trust.trigger('click')
  await first
  expect(trustKey).toHaveBeenCalledExactlyOnceWith({ id: 'one', fingerprint: 'new' }, { signal: expect.any(AbortSignal) })
  pending.reject(new Error('Key changed'))
  await flushPromises()
  expect(checkKey).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[role="alert"]').text()).toContain('has changed')
  expect(connect).not.toHaveBeenCalled()
})

it('requires confirmation again after a failed forget and rechecks after success', async () => {
  const { wrapper, key, checkKey, forgetKey, connect } = setup()
  key.resolve({ ...verified, status: SshHostKeyStatus.CHANGED })
  await flushPromises()
  forgetKey.mockRejectedValueOnce(new Error('[unavailable] Try again'))
  checkKey.mockResolvedValueOnce(verified)
  await wrapper.get('[role="alert"] button').trigger('click')
  expect(forgetKey).not.toHaveBeenCalled()
  await wrapper.get('[role="alert"] button').trigger('click')
  await flushPromises()
  expect(wrapper.get('p[role="alert"]').text()).toBe('Try again')
  expect(checkKey).toHaveBeenCalledOnce()
  await wrapper.get('[role="alert"] button').trigger('click')
  expect(forgetKey).toHaveBeenCalledOnce()
  await wrapper.get('[role="alert"] button').trigger('click')
  await flushPromises()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect(checkKey).toHaveBeenCalledTimes(2)
  expect(connect).toHaveBeenCalledOnce()
})

it('keeps a tunnel failure visible after trust and verifies again on manual retry', async () => {
  const { wrapper, key, checkKey, connect, ready, enterSshHost } = setup()
  key.resolve({ ...verified, status: SshHostKeyStatus.UNKNOWN, fingerprint: 'new', fingerprints: ['new'] })
  await flushPromises()
  checkKey.mockResolvedValue(verified)
  connect.mockImplementationOnce(async function* () {
    yield create(ConnectSshHostResponseSchema, { stage: 'sign_in', userCode: 'expired' })
    throw new Error('Tunnel failed')
  })
  await wrapper.get('[role="group"] button').trigger('click')
  await flushPromises()
  expect(connect).toHaveBeenCalledOnce()
  expect(wrapper.get('[role="alert"]').text()).toContain('Tunnel failed')
  expect(wrapper.text()).not.toContain('expired')
  ready.resolve('one')
  await wrapper.get('.dialog-actions button:last-child').trigger('click')
  await flushPromises()
  expect(checkKey).toHaveBeenCalledTimes(3)
  expect(connect).toHaveBeenCalledTimes(2)
  expect(enterSshHost).toHaveBeenCalledOnce()
})

it('shows device approval when reconnecting from the saved SSH selection', async () => {
  const { wrapper, key, checkKey, connect, ready, enterSshHost } = setup({ hostId: 'saved', name: 'Saved' })
  connect.mockImplementationOnce(async function* () {
    yield create(ConnectSshHostResponseSchema, { stage: 'sign_in', userCode: 'SSH-CODE' })
    yield create(ConnectSshHostResponseSchema, { connection: { hostId: await ready.promise } })
  })
  key.resolve(verified)
  await flushPromises()
  expect(checkKey).toHaveBeenCalledWith({ id: 'saved' }, expect.anything())
  expect(wrapper.get('[role="status"]').text()).toContain('SSH-CODE')
  ready.resolve('saved')
  await flushPromises()
  expect(enterSshHost).toHaveBeenCalledExactlyOnceWith({ hostId: 'saved', name: 'Saved' })
})
