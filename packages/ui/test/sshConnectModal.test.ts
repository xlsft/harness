// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import type { SshKeyCheck } from '~/lib/ssh'
import ConnectModal from '~/components/ssh/ConnectModal.vue'
import { tt } from '~~/modules/locales/runtime'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const verified: SshKeyCheck = { status: 'verified', fingerprints: [], fingerprint: '', error: '' }

function setup() {
  const key = Promise.withResolvers<SshKeyCheck>()
  const checkKey = vi.fn(() => key.promise)
  const trustKey = vi.fn()
  const forgetKey = vi.fn()
  const ready = Promise.withResolvers<string>()
  const connect = vi.fn(() => ready.promise)
  const enterSshHost = vi.fn()
  const useSshStore = () => ({ checkKey, trustKey, forgetKey, connect, enter: enterSshHost })
  for (const [name, value] of Object.entries({ useSshStore, computed, onBeforeUnmount, onMounted, ref, tt })) vi.stubGlobal(name, value)
  const wrapper = mount(ConnectModal, {
    props: { host: { id: 'one', name: 'One', destination: 'example.test', port: 0, identityFile: '' } },
    global: {
      mocks: { tt },
      stubs: {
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
  const pending = Promise.withResolvers<undefined>()
  trustKey.mockReturnValue(pending.promise)
  key.resolve({ ...verified, status: 'unknown', fingerprint: 'new', fingerprints: ['new'] })
  await flushPromises()
  checkKey.mockResolvedValueOnce({ ...verified, status: 'changed' })
  const trust = wrapper.get('[role="group"] button')
  const first = trust.trigger('click')
  await trust.trigger('click')
  await first
  expect(trustKey).toHaveBeenCalledExactlyOnceWith('one', 'new')
  pending.reject(new Error('Key changed'))
  await flushPromises()
  expect(checkKey).toHaveBeenCalledTimes(2)
  expect(wrapper.get('[role="alert"]').text()).toContain('has changed')
  expect(connect).not.toHaveBeenCalled()
})

it('requires confirmation again after a failed forget and rechecks after success', async () => {
  const { wrapper, key, checkKey, forgetKey, connect } = setup()
  key.resolve({ ...verified, status: 'changed' })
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
