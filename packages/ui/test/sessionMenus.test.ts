import { flushPromises } from '@vue/test-utils'
import { effectScope, reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSessionMenus } from '~/composables/session/useSessionMenus'
import { sessionMeta } from '~/lib/session/reducer'
import { sessionInfo } from '~~/test/fixtures/session/events'

const openTerminal = vi.fn()
const environment = {
  folderInfo: async () => ({ repositoryPath: '/repo', webUrl: 'https://github.com/org/repo' }),
  webUrl: async () => 'https://app.test'
}
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))
vi.mock('~/composables/terminal/useTerminalRequests', () => ({ useTerminalRequests: () => ({ openTerminal }) }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => true }))

afterEach(() => vi.unstubAllGlobals())

it('shares terminal access across folder and branch menus and removes local actions on remote sessions', async () => {
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  const scope = effectScope()
  const meta = reactive(sessionMeta(sessionInfo({ id: 'one', cwd: '/repo' })))
  const { folderMenu, branchMenu, relayMenu } = scope.run(() => useSessionMenus(() => meta))!
  await flushPromises()
  expect(folderMenu.value.map(item => item?.label)).toEqual([
    'Show in Finder', 'Open repository on GitHub', undefined, 'Copy path', 'Change folder…', 'Add folder…', undefined, 'Open in terminal'
  ])
  folderMenu.value.at(-1)!.run()
  expect(openTerminal).toHaveBeenCalledWith('/repo')
  meta.cwd = '/next'
  branchMenu.value.at(-1)!.run()
  expect(openTerminal).toHaveBeenLastCalledWith('/next')
  meta.status = 'working'
  expect(folderMenu.value.find(item => item?.label === 'Change folder…')?.disabled).toBe(true)
  meta.unsupported = ['move_folder']
  expect(folderMenu.value.map(item => item?.label)).not.toContain('Add folder…')
  meta.remote = true
  expect(folderMenu.value.map(item => item?.label)).toEqual(['Copy path'])
  expect(branchMenu.value.map(item => item?.label)).toEqual(['Copy branch name'])
  meta.noFolder = true
  expect(branchMenu.value).toEqual([])
  meta.relayEnabled = true
  expect(relayMenu.value.map(item => item.label)).toEqual(['Open on the web', 'Copy link'])
  meta.relayEnabled = false
  expect(relayMenu.value).toEqual([])
  scope.stop()
})
