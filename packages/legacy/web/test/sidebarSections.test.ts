// @vitest-environment happy-dom
import { create } from '@bufbuild/protobuf'
import { ProjectSchema } from '~/gen/harness/library/v1/projects_pb'
import { FolderProjectSchema } from '~/gen/harness/agent/v1/trackers_pb'
import { ref, shallowRef } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSidebarSections } from '~/composables/session/useSidebarSections'
import { createSessionState } from '~/lib/session/reducer'

beforeEach(() => {
  vi.stubGlobal('useState', (_key: string, initial: () => Record<string, boolean>) => ref(initial()))
})

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('keeps pinned sessions out of pinned groups and reflects refreshed membership', () => {
  const first = createSessionState('first', { cwd: '/one', pinned: true })
  const second = createSessionState('second', { cwd: '/two' })
  const chat = createSessionState('chat', { noFolder: true })
  const list = shallowRef([first, second, chat])
  const sidebar = useSidebarSections(() => list.value)
  const ids = () => sidebar.sections.value.map(section => section.rows.map(row => row.session.meta.id))
  expect(ids()).toEqual([['first'], ['chat'], ['second']])
  sidebar.togglePinGroup('/two')
  expect(ids()).toEqual([['first'], ['second'], ['chat']])
  list.value = [second, chat]
  expect(ids()).toEqual([['second'], ['chat']])
  expect(sidebar.sections.value[0]).toMatchObject({ key: '/two', pinned: true })
})

it('uses the first local checkout for project actions and excludes remote-only paths', () => {
  const remote = createSessionState('remote', { cwd: '/other/app', remote: true })
  const worktree = createSessionState('local', {
    cwd: '/tree',
    worktree: { path: '/tree', branch: 'test', baseRef: 'main', repositoryPath: '/local/app' }
  })
  const sidebar = useSidebarSections(() => [remote, worktree])
  expect(sidebar.sections.value.map(section => section.cwd)).toEqual(['', '/tree'])
  sidebar.grouping.value = 'project'
  expect(sidebar.sections.value.map(section => section.cwd)).toEqual(['/local/app'])
})

it('counts roots only and preserves independent disclosure while a group is closed', () => {
  const roots = Array.from({ length: 6 }, (_, i) => createSessionState(String(i), { cwd: '/repo' }))
  const child = createSessionState('child', { cwd: '/repo', parentId: '4' })
  const sidebar = useSidebarSections(() => [...roots, child])
  const section = () => sidebar.sections.value[0]!
  expect(section().rows.at(-1)?.session.meta.id).toBe('child')
  expect(section().more).toBe(true)
  sidebar.showMore('/repo')
  sidebar.toggleFold('4')
  sidebar.toggleGroup('/repo')
  expect(section()).toMatchObject({ closed: true, rows: [], more: false })
  sidebar.toggleGroup('/repo')
  expect(section().rows.map(row => row.session.meta.id)).toEqual(['0', '1', '2', '3', '4', '5'])
  expect(section().more).toBe(false)
})

it('orders groups by their first chat and siblings by creation despite changing activity', () => {
  const oldest = createSessionState('old', { cwd: '/a', createdAt: '2025-01-01' })
  const recent = createSessionState('recent', { cwd: '/a', createdAt: '2025-03-01' })
  const other = createSessionState('other', { cwd: '/z', createdAt: '2025-02-01' })
  const list = shallowRef([oldest, other, recent])
  const sidebar = useSidebarSections(() => list.value)
  const ids = () => sidebar.sections.value.map(group => group.rows.map(row => row.session.meta.id))
  expect(ids()).toEqual([['other'], ['recent', 'old']])
  oldest.meta.updatedAt = '2026-01-01'
  list.value = [recent, oldest, other]
  expect(ids()).toEqual([['other'], ['recent', 'old']])
  sidebar.grouping.value = 'none'
  expect(ids()).toEqual([['recent', 'other', 'old']])
})

it('retains the first listing on agents without creation timestamps', () => {
  const list = shallowRef(['b', 'a'].map(id => createSessionState(id, { noFolder: true })))
  const sidebar = useSidebarSections(() => list.value)
  const ids = () => sidebar.sections.value[0]!.rows.map(row => row.session.meta.id)
  expect(ids()).toEqual(['b', 'a'])
  list.value = [...list.value].reverse()
  expect(ids()).toEqual(['b', 'a'])
})

it('offers more after fifty roots in flat history only', () => {
  const list = shallowRef(Array.from({ length: 50 }, (_, i) => createSessionState(String(i), { cwd: '/one' })))
  const sidebar = useSidebarSections(() => list.value)
  sidebar.grouping.value = 'none'
  const flat = () => sidebar.sections.value[0]!
  expect(flat().rows).toHaveLength(50)
  expect(flat().more).toBe(false)
  list.value = [...list.value, createSessionState('new')]
  expect(flat().more).toBe(true)
  sidebar.showMore('flat')
  expect(flat().rows).toHaveLength(51)
  sidebar.grouping.value = 'project'
  expect(flat().rows).toHaveLength(5)
})

it('persists sibling drops across polls and remounts without moving chats between groups or accounts', () => {
  const list = shallowRef(['a', 'b', 'child', 'c', 'other'].map(id => createSessionState(id, {
    cwd: id === 'other' ? '/other' : '/app', parentId: id === 'child' ? 'b' : '', createdAt: '2025-01-01'
  })))
  const history = (user: string) => useSidebarSections(() => list.value, () => user)
  const sidebar = history('alice')
  const ids = (view = sidebar) => view.sections.value.find(s => s.key === '/app')!.rows.map(row => row.session.meta.id)
  const move = (from: string, to: string, after = false) => {
    const list = document.createElement('div')
    list.dataset.history = ''
    const row = document.createElement('a')
    const target = document.createElement('a')
    target.dataset.chat = to
    list.append(row, target)
    row.setPointerCapture = vi.fn()
    const hit = vi.spyOn(document, 'elementFromPoint').mockReturnValue(target)
    const pointer = (y: number) => {
      const event = new PointerEvent('pointermove', { clientY: y, pointerId: 1, button: 0 })
      Object.defineProperty(event, 'currentTarget', { value: row })
      return event
    }
    sidebar.drag.start(pointer(-30), from)
    sidebar.drag.move(pointer(-28))
    expect(sidebar.drag.moving.value).toBeUndefined()
    const event = pointer(after ? 10 : -10)
    sidebar.drag.move(event)
    const accepted = !!sidebar.drag.marker.value
    sidebar.drag.drop(event)
    const click = new MouseEvent('click', { detail: 1, cancelable: true })
    sidebar.drag.click(click)
    expect(click.defaultPrevented).toBe(true)
    expect(sidebar.drag.moving.value).toBeUndefined()
    hit.mockRestore()
    return accepted
  }
  expect(move('a', 'other')).toBe(false)
  expect(move('child', 'a')).toBe(false)
  expect(move('b', 'a')).toBe(true)
  list.value = [...list.value].reverse()
  expect(ids()).toEqual(['b', 'child', 'a', 'c'])
  expect(ids(history('alice'))).toEqual(ids())
  expect(ids(history('bob'))).toEqual(['a', 'b', 'child', 'c'])
  expect(move('b', 'c', true)).toBe(true)
  expect(ids()).toEqual(['a', 'c', 'b', 'child'])
})

it('restores folder actions for sessions of another profile on this computer', () => {
  const other = createSessionState('other', { cwd: '/elsewhere/app', remote: true, deviceName: 'remote' })
  const here = createSessionState('here', { cwd: '/local/app', remote: true, deviceName: 'this computer' })
  const sidebar = useSidebarSections(() => [other, here])
  expect(sidebar.sections.value.find(group => group.key === '/local/app')?.cwd).toBe('/local/app')
  expect(sidebar.sections.value.find(group => group.key === '/elsewhere/app')?.cwd).toBe('')
  sidebar.grouping.value = 'project'
  expect(sidebar.sections.value[0]?.cwd).toBe('/local/app')
})

it('groups linked folders and their descendants only in project mode, including empty projects', () => {
  const projects = ['Team', 'Empty'].map(id => create(ProjectSchema, { id, metadata: { name: id } }))
  const links = ['/web', '/api', '/empty'].map(folder => create(FolderProjectSchema, { folder, projectId: folder === '/empty' ? 'Empty' : 'Team' }))
  const list = ['/web/app', '/api'].map(cwd => createSessionState(cwd, { cwd }))
  const sidebar = useSidebarSections(() => list, undefined, () => ({ projects, links }))
  sidebar.grouping.value = 'project'
  expect(sidebar.sections.value).toMatchObject([{ name: 'Team', folders: ['/web', '/api'], rows: [{}, {}] }, { name: 'Empty', rows: [] }])
  sidebar.grouping.value = 'directory'
  expect(sidebar.sections.value.map(group => group.cwd)).toEqual(['/api', '/web/app'])
})

it('moves whole groups by their headers, keeping pins, accounts and grouping modes separate', () => {
  const projects = ['Team', 'Empty'].map(id => create(ProjectSchema, { id, metadata: { name: id } }))
  const links = ['/web', '/empty'].map(folder => create(FolderProjectSchema, { folder, projectId: folder === '/empty' ? 'Empty' : 'Team' }))
  const list = shallowRef(['/web', '/web/app'].map(cwd => createSessionState(cwd, { cwd })))
  const history = (user: string) => useSidebarSections(() => list.value, () => user, () => ({ projects, links }))
  const sidebar = history('alice')
  const keys = (view = sidebar) => view.sections.value.map(group => group.key)
  const drag = sidebar.groupDrag
  function move(from: string, to: string) {
    const container = document.createElement('div')
    container.dataset.history = ''
    const header = document.createElement('button')
    header.setPointerCapture = vi.fn()
    const target = document.createElement('section')
    target.dataset.historyGroup = to
    const chat = target.appendChild(document.createElement('a'))
    container.append(header, target)
    const hit = vi.spyOn(document, 'elementFromPoint').mockReturnValue(chat)
    const pointer = (y: number) => {
      const event = new PointerEvent('pointermove', { pointerId: 2, clientY: y })
      Object.defineProperties(event, { currentTarget: { value: header }, target: { value: header } })
      return event
    }
    drag.start(pointer(20), from)
    drag.move(pointer(-10))
    const accepted = drag.marker.value?.id === to
    drag.drop(pointer(-10))
    const click = new MouseEvent('click', { detail: 1, cancelable: true })
    drag.click(click)
    expect(click.defaultPrevented).toBe(true)
    hit.mockRestore()
    return accepted
  }
  sidebar.grouping.value = 'directory'
  const original = keys()
  expect(move(original[1]!, original[0]!)).toBe(true)
  list.value = [...list.value]
  expect(keys(history('alice'))).toEqual([...original].reverse())
  expect(keys(history('bob'))).toEqual(original)
  sidebar.grouping.value = 'project'
  const team = '\0project:Team'
  const empty = '\0project:Empty'
  sidebar.toggleGroup(empty)
  expect(move(empty, team)).toBe(true)
  expect(keys()).toEqual([empty, team])
  expect(sidebar.sections.value[0]?.closed).toBe(true)
  expect(sidebar.sections.value[1]?.rows).toHaveLength(2)
  sidebar.togglePinGroup(empty)
  expect(move(team, empty)).toBe(false)
  expect(keys()).toEqual([empty, team])
  sidebar.grouping.value = 'directory'
  expect(keys()).toEqual([...original].reverse())
})
