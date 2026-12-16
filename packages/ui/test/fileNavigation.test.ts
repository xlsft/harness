import { computed, effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFileNavigation } from '~/composables/files/useFileNavigation'
import type { FileRoot } from '~/lib/files/types'
import type { ShowTarget } from '~/lib/session/types'

const filesOpen = ref('')
const target = ref<ShowTarget | null>(null)
let active: ReturnType<typeof effectScope>

beforeEach(() => {
  active = effectScope()
  vi.stubGlobal('useToast', () => ({ add: vi.fn() }))
  vi.stubGlobal('useState', () => filesOpen)
})

afterEach(() => {
  active.stop()
  vi.unstubAllGlobals()
  filesOpen.value = ''
  target.value = null
})

function navigation(remote = false) {
  const sid = ref('a')
  const roots = ref<FileRoot[]>([])
  const view = { cwd: '/project', selected: '', tabs: [], source: {}, expanded: [] }
  const vs = computed(() => view)
  const tree = ref({ reveal: vi.fn() })
  const workspace = {
    sid: computed(() => sid.value),
    remote: computed(() => remote),
    roots,
    vs,
    query: ref(''),
    expand: vi.fn(),
    reveal: vi.fn<(path: string) => Promise<boolean>>().mockResolvedValue(true),
    openFile: vi.fn((path: string) => {
      view.selected = path
    })
  }
  const commands = active.run(() => useFileNavigation(workspace, () => '/project', target, tree))!
  return { ...commands, sid, tree, workspace }
}

it('pins file links and highlights requested lines even before roots arrive', async () => {
  target.value = { kind: 'file', path: 'src/a.ts', lineStart: 9, lineEnd: 0 }
  const { workspace, highlight, tree } = navigation()
  expect(target.value).toBeNull()
  expect(workspace.openFile).toHaveBeenCalledWith('/project/src/a.ts', true)
  expect(highlight.value.lines).toEqual({ start: 9, end: 9 })
  workspace.roots.value = [{ path: '/project', name: 'project', gitRoot: '/project' }]
  await nextTick()
  await nextTick()
  expect(tree.value.reveal).toHaveBeenCalledWith('/project/src/a.ts')
  target.value = { kind: 'file', path: 'src/a.ts', lineStart: 0, lineEnd: 0 }
  await nextTick()
  expect(highlight.value.lines).toBeNull()
  expect(highlight.value.scroll).toBe(2)
})

it('does not apply a previous session folder reveal or line range after switching back', async () => {
  target.value = { kind: 'file', path: 'a.ts', lineStart: 4, lineEnd: 5 }
  const { workspace, highlight, tree, sid, openHit } = navigation()
  await nextTick()
  const pending = Promise.withResolvers<boolean>()
  workspace.reveal.mockReturnValueOnce(pending.promise)
  const hit = openHit({ path: '/project/old', dir: true })
  workspace.query.value = 'previous search'
  tree.value.reveal.mockClear()
  sid.value = 'b'
  sid.value = 'a'
  pending.resolve(true)
  await hit
  expect(workspace.query.value).toBe('')
  expect(highlight.value.lines).toBeNull()
  expect(tree.value.reveal).not.toHaveBeenCalled()
  expect(workspace.expand).not.toHaveBeenCalled()
})

it('keeps focus on a newer file link when a directory reveal finishes late', async () => {
  const { workspace, openHit, tree } = navigation()
  const pending = Promise.withResolvers<boolean>()
  workspace.reveal.mockReturnValueOnce(pending.promise)
  const hit = openHit({ path: '/project/old', dir: true })
  filesOpen.value = 'current.ts'
  await nextTick()
  pending.resolve(true)
  await hit
  expect(filesOpen.value).toBe('')
  expect(workspace.openFile).toHaveBeenCalledWith('/project/current.ts', true)
  expect(tree.value.reveal).toHaveBeenCalledExactlyOnceWith('/project/current.ts')
  expect(workspace.expand).not.toHaveBeenCalled()
})

it('consumes inaccessible file links without stealing other pane requests', async () => {
  target.value = { kind: 'diff', path: 'file' }
  filesOpen.value = '/project/old'
  const { workspace } = navigation(true)
  expect(target.value?.kind).toBe('diff')
  expect(filesOpen.value).toBe('')
  target.value = { kind: 'file', path: 'file', lineStart: 1, lineEnd: 2 }
  await nextTick()
  expect(target.value).toBeNull()
  expect(workspace.openFile).not.toHaveBeenCalled()
})
