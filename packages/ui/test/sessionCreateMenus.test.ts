// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { mount } from '@vue/test-utils'
import { computed, onMounted, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import EnvMenu from '~/components/session/create/EnvMenu.vue'
import FolderMenu from '~/components/session/create/FolderMenu.vue'
import { BranchSchema, RecentFolderSchema } from '~/gen/harness/agent/v1/agent_pb'
import { tt } from '~~/modules/locales/runtime'
import UiMenuItem from '~~/modules/ui/components/overlay/menu-item/MenuItem.vue'

const global = {
  mocks: { tt },
  components: { UiMenuItem },
  stubs: {
    UiIcon: true, UiKeys: true, SshConnectModal: true,
    UPopover: { template: '<div><slot /><slot name="content" /></div>' }
  }
}

beforeEach(() => {
  for (const [key, fn] of Object.entries({ tt, ref, computed, onMounted })) vi.stubGlobal(key, fn)
})
afterEach(() => vi.unstubAllGlobals())

describe('session creation menus', () => {
  it('keeps the local selection separate from starting on another machine', async () => {
    vi.stubGlobal('useSessionStore', () => ({}))
    const wrapper = mount(EnvMenu, { global, props: { remote: true } })
    expect(wrapper.get('button[role="menuitemradio"]').attributes('aria-checked')).toBe('true')
    await wrapper.get('button[data-remote-start]').trigger('click')
    expect(wrapper.emitted('remote')).toHaveLength(1)
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(wrapper.emitted('pick')).toBeUndefined()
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
