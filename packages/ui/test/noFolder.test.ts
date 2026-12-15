import { describe, expect, it } from 'vitest'
import { createSessionState, sessionMeta } from '~/lib/session/reducer'
import { CHATS_GROUP, groupSessions } from '~/lib/session/tree'
import { MockTransport } from '~~/modules/rpc/runtime/mock'
import { newSessionFolder } from '~/utils/composer'

const s = (id: string, meta: Parameters<typeof createSessionState>[1] = {}) => createSessionState(id, { title: id, ...meta })
const names = (list: ReturnType<typeof groupSessions>) => list.map(g => `${g.name}: ${g.sessions.map(x => x.meta.id).join(' ')}`)

describe('sessions without a folder', () => {
  it('start the new-session screen without a folder unless ?cwd= asks for one', () => {
    expect(newSessionFolder({ new: '1' })).toBe('')
    expect(newSessionFolder({})).toBe('')
    expect(newSessionFolder({ new: '1', cwd: '/w/app' })).toBe('/w/app')
    expect(newSessionFolder({ cwd: ['/a', '/b'] })).toBe('')
  })

  it('are grouped under Chats, first, apart from a folder that happens to be named Chats', () => {
    const list = [
      s('a', { cwd: '/w/app', repo: 'github.com/x/app' }),
      s('c1', { cwd: '/h/.harness/chats/c1', noFolder: true }),
      s('b', { cwd: '/w/Chats' }),
      s('a2', { cwd: '/w/app/.harness/worktrees/x', worktree: { path: '/w/app/.harness/worktrees/x', branch: 'harness/x', baseRef: 'main', repositoryPath: '/w/app' } }),
      s('c2', { cwd: '/h/.harness/chats/c2', noFolder: true, parentId: 'c1' })
    ]
    const groups = groupSessions(list, 'project')
    expect(names(groups)).toEqual([`${CHATS_GROUP}: c1 c2`, 'app: a a2', 'Chats: b'])
    expect(groups[0]!.chats).toBe(true)
    expect(new Set(groups.map(g => g.key)).size).toBe(groups.length)
    expect(groupSessions(list.filter(x => !x.meta.noFolder)).some(g => g.chats)).toBe(false)
  })

  it('keeps directory headers stable when activity changes the input order', () => {
    const list = [
      s('z1', { cwd: '/w/zeta', repo: 'github.com/x/zeta' }),
      s('a1', { cwd: '/w/app', repo: 'github.com/x/app' }),
      s('m1', { cwd: '/w/middle', repo: 'github.com/x/middle' }),
      s('a2', { cwd: '/w/app', repo: 'github.com/x/app' })
    ]
    const before = groupSessions(list)
    const after = groupSessions([...list].reverse())
    expect(before.map(g => g.name)).toEqual(['app', 'middle', 'zeta'])
    expect(after.map(g => g.key)).toEqual(before.map(g => g.key))
    expect(after[0]!.sessions.map(x => x.meta.id)).toEqual(['a2', 'a1'])
    expect(after[2]!.sessions.map(x => x.meta.id)).toEqual(['z1'])
  })

  it('separates worktrees in Directory, joins them in Project, and keeps None flat', () => {
    const main = s('main', { cwd: '/w/app', repo: 'github.com/x/app' })
    const nested = s('nested', { cwd: '/w/app/.harness/worktrees/x', worktree: { path: '/w/app/.harness/worktrees/x', branch: 'harness/x', baseRef: 'main', repositoryPath: '/w/app' }, parentId: 'main' })
    const chat = s('chat', { noFolder: true })
    const list = [main, nested, chat]

    const directory = groupSessions(list, 'directory')
    expect(directory.find(g => g.key === '/w/app')!.sessions.map(x => x.meta.id)).toEqual(['main'])
    expect(directory.find(g => g.key === '/w/app/.harness/worktrees/x')!.sessions.map(x => x.meta.id)).toEqual(['nested'])
    expect(directory.find(g => g.chats)!.sessions.map(x => x.meta.id)).toEqual(['chat'])

    const project = groupSessions(list, 'project')
    expect(project).toHaveLength(2)
    expect(project.find(g => g.name === 'app')!.sessions.map(x => x.meta.id)).toEqual(['main', 'nested'])

    const flat = groupSessions(list, 'none')
    expect(flat).toHaveLength(1)
    expect(flat[0]!.name).toBe('')
    expect(flat[0]!.sessions.map(x => x.meta.id)).toEqual(['main', 'nested', 'chat'])
  })

  it('are created by the mock transport in a private directory, and forks get their own', async () => {
    const t = new MockTransport({ tick: 0 })
    const info = await t.createSession({ cwd: '' })
    expect(info.noFolder).toBe(true)
    expect(info.cwd).toMatch(new RegExp(`/\\.harness/chats/${info.id}$`))
    expect(info.gitBranch).toBe('')
    expect(sessionMeta(info).noFolder).toBe(true)
    await expect(t.createSession({ cwd: '', worktree: {} })).rejects.toThrow(/folder/)

    const fork = await t.createSession({ cwd: '', resumeSessionId: info.id, fork: true })
    expect(fork.noFolder).toBe(true)
    expect(fork.cwd).not.toBe(info.cwd)
    expect(fork.parentSessionId).toBe(info.id)

    const inFolder = await t.createSession({ cwd: '/Users/xlsft/Projects/xlsft/harness' })
    expect(inFolder.noFolder).toBe(false)
    expect((await t.listSessions()).filter(i => i.noFolder).map(i => i.id)).toEqual([info.id, fork.id])
  })
})
