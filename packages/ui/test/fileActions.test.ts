// @vitest-environment happy-dom
import { computed, effectScope, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFileActions } from '~/composables/files/useFileActions'
import type { GitStatus } from '~/lib/files/types'

const openTerminal = vi.fn()
const copyText = vi.fn()
const show = vi.fn()
const attach = ref<string[]>([])
vi.mock('~/composables/terminal/useTerminalRequests', () => ({ useTerminalRequests: () => ({ openTerminal }) }))
vi.mock('~/composables/platform/useCopyText', () => ({ useCopyText: () => copyText }))
vi.mock('~~/modules/platform/desktop', () => ({ isDesktop: () => false, revealInFolder: vi.fn(), openWithDefaultApp: vi.fn() }))

function createActions() {
  const id = ref('a')
  const workspace = {
    sid: computed(() => id.value),
    remote: computed(() => false),
    roots: ref([{ path: '/repo', name: 'repo', gitRoot: '/repo' }]),
    status: ref<Record<string, GitStatus>>({ '/repo/src': 'U' }),
    openFile: vi.fn()
  }
  const scope = effectScope()
  const actions = scope.run(() => useFileActions(workspace, () => '/repo', show))!
  const item = (label: string) => actions.actions.value.find(a => a.label === label)!
  return { id, scope, item, ...actions }
}

beforeEach(() => {
  vi.stubGlobal('tt', (label: string) => label)
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useState', () => attach)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  attach.value = []
})

it('uses the tab path for diff and offers both absolute and relative clipboard commands', async () => {
  const { openTab, item, run, open, scope } = createActions()
  const path = '/repo/src/page.vue'
  openTab(path, new MouseEvent('contextmenu'))
  await run(item('Open in diff'))
  expect(show).toHaveBeenCalledWith({ kind: 'diff', path })
  expect(open.value).toBe(false)
  openTab(path, new MouseEvent('contextmenu'))
  await run(item('Copy relative path'))
  expect(copyText).toHaveBeenCalledWith('src/page.vue', expect.any(String))
  openTab(path, new MouseEvent('contextmenu'))
  await run(item('Copy path'))
  expect(copyText).toHaveBeenCalledWith(path, expect.any(String))
  scope.stop()
})

it('attaches project folders by relative path and opens a terminal in the selected directory', async () => {
  const { openRow, item, run, scope } = createActions()
  const folder = { kind: 'dir', name: 'src', path: '/repo/src', git: 'M' } as const
  const point = { x: 10, y: 20 }
  openRow(folder, point)
  expect(item('Open in diff')).toBeUndefined()
  await run(item('Attach as context'))
  expect(attach.value).toEqual(['src'])
  openRow(folder, point)
  await run(item('Open in terminal'))
  expect(openTerminal).toHaveBeenCalledWith('/repo/src')
  scope.stop()
})

it('discards an open menu and any previous commands on session change', async () => {
  const { id, openTab, item, run, open, scope } = createActions()
  openTab('/repo/src/page.vue', new MouseEvent('contextmenu'))
  const command = item('Attach as context')
  id.value = 'b'
  expect(open.value).toBe(false)
  await run(command)
  expect(attach.value).toEqual([])
  scope.stop()
})

it('closes the current menu before invoking a failed command and reports one cleaned error', async () => {
  const add = vi.fn()
  vi.stubGlobal('useToast', () => ({ add }))
  const { openTab, item, run, open, scope } = createActions()
  openTab('/repo/src/page.vue', new MouseEvent('contextmenu'))
  show.mockImplementationOnce(async () => {
    expect(open.value).toBe(false)
    throw new Error('[denied] unavailable')
  })
  const action = item('Open in diff')
  await run(action)
  await run(action)
  expect(show).toHaveBeenCalledOnce()
  expect(add).toHaveBeenCalledOnce()
  expect(add).toHaveBeenCalledWith({ title: 'Could not open in diff', description: 'unavailable', color: 'error' })
  scope.stop()
})
