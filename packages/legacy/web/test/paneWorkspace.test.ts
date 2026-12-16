// @vitest-environment happy-dom
import { computed, effectScope, nextTick, reactive, ref, watch } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { panesOf } from '~/lib/panes/layout'
import { usePaneLayout, usePaneWorkspace } from '~/composables/panes/usePaneLayout'
import { usePaneFullscreen } from '~/composables/panes/usePaneFullscreen'
import { usePanes } from '~/composables/panes/usePanes'

function setup(query: Record<string, string>, ready = true) {
  const state = new Map<string, unknown>()
  const store = reactive({
    ready, currentId: 'first', defaultSessionId: 'first', sessions: { first: {}, second: {} },
    open(id: string) { this.currentId = id }
  })
  const route = reactive({ path: '/', query })
  const replace = vi.fn(({ query }: { query: Record<string, string> }) => {
    route.query = query
  })
  const push = vi.fn(({ query }: { query: Record<string, string> }) => {
    route.query = query
  })
  vi.stubGlobal('useState', (key: string, init: () => unknown) => {
    if (!state.has(key)) state.set(key, ref(init()))
    return state.get(key)
  })
  vi.stubGlobal('useRoute', () => route)
  vi.stubGlobal('useRouter', () => ({ replace, push }))
  vi.stubGlobal('useSessionStore', () => store)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('watch', watch)
  const scope = effectScope()
  const mount = () => scope.run(usePaneWorkspace)!
  return { store, route, replace, push, mount, scope }
}

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('session pane workspace', () => {
  it('only the page consumes links and places panes, even with many active hosts', async () => {
    const { route, replace, mount, scope } = setup({ session: 'second', panes: 'terminal,details,terminal,unknown', menu: 'files' })
    const hosts = scope.run(() => Array.from({ length: 5 }, () => usePaneLayout()))!
    const actions = scope.run(usePanes)!
    await nextTick()
    expect(replace).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)

    const page = mount()
    await nextTick()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(route.query).toEqual({ session: 'second', menu: 'files' })
    expect(actions.panes.value).toEqual(['details', 'terminal'])
    for (const host of hosts) expect(host.tree.value).toEqual(page.tree.value)
    expect(panesOf(page.tree.value)).toEqual(['details', 'terminal'])
    expect(localStorage.getItem('harness-pane-layouts')).toContain('second')
    actions.openPane('browser')
    await nextTick()
    expect(actions.menu.value).toBe('')
    expect(panesOf(page.tree.value)).toEqual(['details', 'terminal', 'browser'])
    scope.stop()
    route.query = { pane: 'none' }
    await nextTick()
    expect(replace).toHaveBeenCalledTimes(2)
  })

  it('waits for the session and keeps selections independent across navigation', async () => {
    const { store, route, replace, mount, scope } = setup({ session: 'second', pane: 'terminal' }, false)
    const page = mount()
    expect(replace).not.toHaveBeenCalled()
    store.ready = true
    await nextTick()
    expect(page.panes.value).toEqual(['terminal'])
    expect(replace).toHaveBeenCalledTimes(1)

    store.currentId = 'first'
    await nextTick()
    expect(route.query).toEqual({ session: 'first' })
    expect(page.panes.value).toEqual(['details'])
    route.query = { session: 'second', panes: 'none' }
    await nextTick()
    expect(store.currentId).toBe('second')
    expect(page.panes.value).toEqual([])
    expect(page.tree.value).toBeNull()
    expect(replace).toHaveBeenCalledTimes(2)
    scope.stop()
  })

  it('records chat selections and does not push again when going back', async () => {
    const { store, route, replace, push, mount, scope } = setup({})
    mount()
    await nextTick()
    expect(replace).toHaveBeenCalledExactlyOnceWith({ query: { session: 'first' } })
    store.currentId = 'second'
    await nextTick()
    expect(push).toHaveBeenCalledExactlyOnceWith({ query: { session: 'second' } })
    route.query = { session: 'first' }
    await nextTick()
    expect(store.currentId).toBe('first')
    expect(push).toHaveBeenCalledOnce()
    scope.stop()
  })

  it('does not reapply a pending one-shot link to the next session', async () => {
    const { store, replace, mount, scope } = setup({ session: 'first', pane: 'files' })
    replace.mockImplementation(() => {})
    const page = mount()
    expect(page.panes.value).toEqual(['files'])
    store.currentId = 'second'
    await nextTick()
    expect(page.panes.value).toEqual(['details'])
    expect(replace).toHaveBeenLastCalledWith({ query: { session: 'second' } })
    scope.stop()
  })
})

describe('full screen pane lifecycle', () => {
  it('exits full screen on close even if the pane reopens in the same tick', () => {
    const { mount, scope } = setup({ session: 'first', panes: 'terminal,files' })
    mount()
    const actions = scope.run(usePanes)!
    const full = scope.run(usePaneFullscreen)!
    full.enter('first', 'terminal')
    actions.closePane('files')
    expect(full.isFull('first', 'terminal')).toBe(true)
    actions.togglePane('terminal')
    actions.openPane('terminal')
    expect(full.isFull('first', 'terminal')).toBe(false)
    scope.stop()
  })

  it('clears only the affected session when a link closes its pane', async () => {
    const { mount, route, scope } = setup({ session: 'first', pane: 'terminal' })
    mount()
    const full = scope.run(usePaneFullscreen)!
    full.enter('first', 'terminal')
    route.query = { session: 'second', pane: 'terminal' }
    await nextTick()
    full.enter('second', 'terminal')
    route.query = { session: 'second', panes: 'none' }
    await nextTick()
    expect(full.isFull('first', 'terminal')).toBe(true)
    expect(full.isFull('second', 'terminal')).toBe(false)
    scope.stop()
  })
})
