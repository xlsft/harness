// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InstanceSchema, InstanceState } from '~/gen/harness/cloud/v1/cloud_pb'
import { SshHostSchema } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import EnvMenu from '~/components/session/create/EnvMenu.vue'
import FolderMenu from '~/components/environment/FolderMenu.vue'
import { BranchSchema, RecentFolderSchema } from '~/gen/harness/agent/v1/agent_pb'
import { tt } from '~~/modules/locales/runtime'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiMenu from '~~/modules/ui/components/overlay/menu/Menu.vue'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

const inventory = vi.hoisted(() => vi.fn())
vi.mock('~/stores/cloud.store', () => ({ useCloudStore: inventory }))

const global = {
  mocks: { tt },
  components: { UiInput, UiMenu, UiMenuItem },
  stubs: {
    UiIcon: true, UiKeys: true, UiIconButton: true, SshConnectModal: true,
    UPopover: { template: '<div><slot /><slot name="content" /></div>' }
  }
}

beforeEach(() => {
  inventory.mockReturnValue({ connected: true, instances: [], start: () => vi.fn() })
  for (const [key, fn] of Object.entries({ tt, ref, computed, onMounted })) vi.stubGlobal(key, fn)
})
afterEach(() => vi.unstubAllGlobals())

describe('session creation menus', () => {
  it('hands the selected SSH host to the page so the dialog survives menu dismissal', async () => {
    const host = create(SshHostSchema, { id: 'one', name: 'Builder' })
    vi.stubGlobal('useSshStore', () => ({ hosts: [host], refreshEnvironments: async () => [] }))
    const wrapper = mount(EnvMenu, { global })
    await wrapper.findAll('button').find(button => button.text() === 'Builder')!.trigger('click')
    expect(wrapper.emitted('ssh')).toEqual([[host]])
    expect(wrapper.emitted('pick')).toBeUndefined()
    wrapper.unmount()
  })

  it('keeps the local environment selected without a remote start action', async () => {
    vi.stubGlobal('useSshStore', () => ({ hosts: [], refreshEnvironments: async () => [] }))
    const wrapper = mount({
      components: { UiMenu, EnvMenu },
      template: `
        <UiMenu label="Environment">
          <template #trigger><button type="button">Environment</button></template>
          <EnvMenu />
        </UiMenu>
      `
    }, { global, attachTo: document.body })
    expect(wrapper.findAll('[role=menu]')).toHaveLength(1)
    expect(wrapper.get('[role=menuitemradio]').attributes('aria-checked')).toBe('true')
    expect(wrapper.text()).not.toContain('Another machine…')
    expect(wrapper.find('[data-remote-start]').exists()).toBe(false)
    await wrapper.get('[role=menuitemradio]').trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(wrapper.get('[role=menuitem]').element)
    wrapper.unmount()
  })

  it('resets folder search on reopen and supports sessions without worktree choices', async () => {
    const wrapper = mount(FolderMenu, {
      global,
      props: { open: true, folders: [create(RecentFolderSchema, { name: 'repo', path: '/repo', exists: true })] },
      slots: { default: '<button type="button">Choose…</button>' }
    })
    expect(wrapper.get('input').attributes('aria-label')).toBe('Search folders')
    await wrapper.get('input').setValue('missing')
    expect(wrapper.find('button[title="/repo"]').exists()).toBe(false)
    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.get('input').element.value).toBe('')
    expect(wrapper.find('button[title="/repo"]').exists()).toBe(true)
    expect(wrapper.get('button[title*="Turn on Worktree"]').attributes('disabled')).toBeDefined()
    await wrapper.get('button[title="/repo"]').trigger('click')
    expect(wrapper.emitted('select')).toEqual([['/repo']])
    wrapper.unmount()
  })

  it('keeps missing folders disabled and distinguishes branch clicks from folder selection', async () => {
    const wrapper = mount(FolderMenu, {
      global,
      props: {
        cwd: '/repo', current: 'main', baseRef: '', worktree: true,
        folders: [
          create(RecentFolderSchema, { name: 'missing', path: '/missing', exists: false }),
          create(RecentFolderSchema, { name: 'repo', path: '/repo', exists: true })
        ],
        branches: [create(BranchSchema, { name: 'main' })]
      }
    })
    const missing = wrapper.get('button[title="/missing"]')
    expect(missing.attributes('disabled')).toBeDefined()
    await missing.trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()
    await wrapper.get('button[title="/repo"]').trigger('click')
    const branch = wrapper.findAll('[role="menuitemradio"]').find(b => b.text().includes('main'))!
    await branch.trigger('click')
    expect(wrapper.emitted('select')).toEqual([['/repo']])
    expect(wrapper.emitted('branch')).toEqual([['main']])
    wrapper.unmount()
  })
})

it('filters assigned cloud instances and selects a running agent browser environment', async () => {
  vi.stubGlobal('useSshStore', () => ({ hosts: [], refreshEnvironments: async () => [] }))
  const stop = vi.fn()
  const dev = create(InstanceSchema, { id: 'dev', name: 'Dev-API', canUse: true, state: InstanceState.RUNNING })
  const offline = create(InstanceSchema, { id: 'bugs', name: 'offline', canUse: true, state: InstanceState.FAILED })
  const privateInstance = create(InstanceSchema, { id: 'other', name: 'private', canUse: false, state: InstanceState.RUNNING })
  inventory.mockReturnValue({ connected: true, instances: [dev, offline, privateInstance], start: () => stop })
  const wrapper = mount(EnvMenu, { global })
  expect(wrapper.text()).toContain('Cloud machines')
  expect(wrapper.text()).not.toContain('private')
  expect(wrapper.findAll('button').find(b => b.text().includes('offline'))!.attributes('disabled')).toBeDefined()
  await wrapper.get('input').setValue('api.harness')
  expect(wrapper.text()).not.toContain('offline')
  await wrapper.findAll('button').find(b => b.text().includes('dev-api.harness.host:port'))!.trigger('click')
  expect(wrapper.emitted('cloud')).toEqual([[dev]])
  expect(wrapper.emitted('close')).toHaveLength(1)
  wrapper.unmount()
  expect(stop).toHaveBeenCalledOnce()
})

it('keeps cached choices visible during the opening refresh', () => {
  const refreshEnvironments = vi.fn()
  vi.stubGlobal('useSshStore', () => ({ hosts: [create(SshHostSchema, { name: 'Builder' })], refreshEnvironments }))
  const dev = create(InstanceSchema, { id: 'dev', name: 'Runner', canUse: true, state: InstanceState.RUNNING })
  inventory.mockReturnValue({ connected: false, instances: [], environments: [dev], start: () => vi.fn() })
  const wrapper = mount(EnvMenu, { global })
  expect(refreshEnvironments).toHaveBeenCalledOnce()
  expect(wrapper.text()).toContain('Builder')
  expect(wrapper.text()).toContain('Runner')
  expect(wrapper.text()).not.toContain('Loading…')
  wrapper.unmount()
})
