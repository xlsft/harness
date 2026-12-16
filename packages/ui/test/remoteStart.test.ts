// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, onMounted, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import RemoteStart from '~/components/session/create/RemoteStart.vue'
import type { FolderView, MachineView, RemoteApi } from '~/lib/remote/types'
import { tt } from '~~/modules/locales/runtime'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiSelect from '~~/modules/ui/components/form/select/Select.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

const machines: MachineView[] = ['laptop', 'desktop'].map(name => ({
  name, hostId: name, deviceId: name, online: true, remoteStarts: true, daemon: false, lastSeenAt: ''
}))

async function mountStart() {
  const laptop = Promise.withResolvers<FolderView[]>()
  const desktop = Promise.withResolvers<FolderView[]>()
  const folders = vi.fn<RemoteApi['folders']>().mockReturnValueOnce(laptop.promise).mockReturnValueOnce(desktop.promise)
  const start = vi.fn<RemoteApi['start']>().mockResolvedValue('new')
  for (const [key, value] of Object.entries({ computed, onMounted, ref, watch, tt })) vi.stubGlobal(key, value)
  vi.stubGlobal('useRemoteStore', () => ({ machines: async () => machines, folders, start }))
  vi.stubGlobal('usePreferencesStore', () => ({ read: async () => ({}) }))
  vi.stubGlobal('useSessionStore', () => ({ disabledModes: [] }))
  const wrapper = mount(RemoteStart, {
    global: {
      mocks: { tt },
      components: { UiButton, UiSelect, UiTextarea },
      stubs: {
        UiIcon: true, UiIconButton: true,
        UPopover: { template: '<div><slot /><slot name="content" /></div>' }
      }
    }
  })
  await flushPromises()
  const hosts = wrapper.findAll('[aria-label="Machine"] [role=option]')
  await hosts[1]!.trigger('click')
  expect(folders.mock.calls).toEqual([['laptop'], ['desktop']])
  return { wrapper, laptop, desktop, hosts, folders, start }
}

it('submits the chosen folder on the active machine after an old listing arrives', async () => {
  const { wrapper, laptop, desktop, start } = await mountStart()
  desktop.resolve([
    { path: '/repo', name: 'Repo', branch: '' },
    { path: '/docs', name: 'Docs', branch: '' }
  ])
  await flushPromises()
  await wrapper.findAll('[aria-label="Folder"] [role=option]')[1]!.trigger('click')
  laptop.resolve([{ path: '/old', name: 'Old', branch: '' }])
  await flushPromises()
  await wrapper.get('textarea').setValue('Check docs')
  await wrapper.get('form').trigger('submit')
  expect(start).toHaveBeenCalledExactlyOnceWith({ hostId: 'desktop', folder: '/docs', mode: 'default', message: 'Check docs' })
})

it('keeps the active request pending and reports only its error', async () => {
  const { wrapper, laptop, desktop } = await mountStart()
  laptop.reject(new Error('Old failure'))
  await flushPromises()
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.get('button[aria-label="Folder"]').text()).toBe('Asking the machine…')
  desktop.reject(new Error('Desktop unavailable'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Desktop unavailable')
  expect(wrapper.get('button[aria-label="Folder"]').text()).toBe('No recent folders')
})

it('invalidates previous listings even when the user returns to the first machine', async () => {
  const { wrapper, hosts, folders, laptop, desktop } = await mountStart()
  folders.mockResolvedValueOnce([{ path: '/new', name: 'New', branch: '' }])
  await hosts[0]!.trigger('click')
  await flushPromises()
  laptop.resolve([{ path: '/old', name: 'Old', branch: '' }])
  desktop.resolve([])
  await flushPromises()
  expect(wrapper.get('button[aria-label="Folder"]').text()).toContain('New')
})

it('submits one snapshot and lets a refused start retry with the edited message', async () => {
  const { wrapper, desktop, start } = await mountStart()
  desktop.resolve([{ path: '/repo', name: 'Repo', branch: '' }])
  await flushPromises()
  const pending = Promise.withResolvers<string>()
  start.mockReturnValueOnce(pending.promise)
  await wrapper.get('textarea').setValue('First')
  const form = wrapper.get('form')
  await form.trigger('submit')
  await wrapper.get('textarea').setValue('Second')
  await form.trigger('submit')
  expect(start).toHaveBeenCalledExactlyOnceWith({ hostId: 'desktop', folder: '/repo', mode: 'default', message: 'First' })
  pending.reject(new Error('[unavailable] Try again'))
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Try again')
  await form.trigger('submit')
  await flushPromises()
  expect(start).toHaveBeenLastCalledWith({ hostId: 'desktop', folder: '/repo', mode: 'default', message: 'Second' })
  expect(wrapper.emitted('started')).toEqual([['new']])
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
})
