// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ConnectModal from '~/components/ssh/ConnectModal.vue'
import { tt } from '~~/modules/locales/runtime'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

function setup() {
  const key = Promise.withResolvers<{ status: string }>()
  const ready = Promise.withResolvers<{ hostId: string }>()
  const connect = vi.fn(() => ready.promise)
  const enterSshHost = vi.fn()
  const sshApi = { checkKey: () => key.promise, connect }
  const useSessionStore = () => ({ sshApi, enterSshHost })
  for (const [name, value] of Object.entries({ useSessionStore, computed, onBeforeUnmount, onMounted, ref, tt })) vi.stubGlobal(name, value)
  const wrapper = mount(ConnectModal, {
    props: { host: { id: 'one', name: 'One', destination: 'example.test', port: 0, identityFile: '' } },
    global: {
      mocks: { tt },
      stubs: {
        UiModal: { template: '<div><slot /></div>' },
        UiButton: { template: '<button><slot /></button>' },
        SettingsLink: true
      }
    }
  })
  return { wrapper, key, ready, connect, enterSshHost }
}

it('ignores verification that finishes during the close animation', async () => {
  const { wrapper, key, connect } = setup()
  await wrapper.get('button').trigger('click')
  key.resolve({ status: 'verified' })
  await flushPromises()
  expect(connect).not.toHaveBeenCalled()
})

it('ignores a ready response that arrives after unmount', async () => {
  const { wrapper, key, ready, connect, enterSshHost } = setup()
  key.resolve({ status: 'verified' })
  await flushPromises()
  expect(connect).toHaveBeenCalledOnce()
  wrapper.unmount()
  ready.resolve({ hostId: 'one' })
  await flushPromises()
  expect(enterSshHost).not.toHaveBeenCalled()
})

it('switches to the verified host while the dialog is active', async () => {
  const { key, ready, enterSshHost } = setup()
  key.resolve({ status: 'verified' })
  ready.resolve({ hostId: 'one' })
  await flushPromises()
  expect(enterSshHost).toHaveBeenCalledExactlyOnceWith({ hostId: 'one', name: 'One' })
})
