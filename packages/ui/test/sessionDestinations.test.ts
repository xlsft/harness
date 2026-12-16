import { flushPromises } from '@vue/test-utils'
import { effectScope, reactive } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useSessionDestinations } from '~/composables/session/useSessionDestinations'

const connection = reactive({ version: 1 })
const environment = { folderInfo: vi.fn(), listRecentFolders: vi.fn(), webUrl: vi.fn() }
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => connection }))
vi.mock('~/stores/environment.store', () => ({ useEnvironmentStore: () => environment }))

afterEach(() => {
  vi.resetAllMocks()
})

it('does not expose previous client links or recent folders after reconnecting', async () => {
  const scope = effectScope()
  const meta = reactive({ id: 'a', cwd: '/first', gitBranch: 'main', remote: false })
  const old = Promise.withResolvers<string>()
  const folders = Promise.withResolvers<string[]>()
  const git = Promise.withResolvers<{ webUrl: string }>()
  environment.webUrl.mockReturnValueOnce(old.promise).mockResolvedValue('https://current.test')
  environment.folderInfo.mockReturnValueOnce(git.promise).mockResolvedValue({ webUrl: 'https://github.com/team/project' })
  environment.listRecentFolders.mockReturnValueOnce(folders.promise).mockResolvedValue([])
  const links = scope.run(() => useSessionDestinations(() => meta))!
  links.assigning.value = true
  connection.version++
  expect(links.assigning.value).toBe(false)
  links.assigning.value = true
  await flushPromises()
  old.resolve('https://previous.test')
  git.resolve({ webUrl: 'https://previous.test/team/project' })
  folders.resolve(['/first'])
  await flushPromises()
  expect(links.sessionLink.value).toBe('https://current.test/?session=a')
  expect(links.repoHost.value).toBe('GitHub')
  expect(links.recent.value).toEqual([])
  meta.remote = true
  expect(links.folder.value).toBeUndefined()
  expect(links.assigning.value).toBe(false)
  scope.stop()
})
