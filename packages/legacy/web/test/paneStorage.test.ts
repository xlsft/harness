// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { loadPaneLayouts, loadPaneSelections, savePaneLayout, savePaneSelection } from '~/lib/panes/storage'

const files = { kind: 'pane', pane: 'files' } as const
const browser = { kind: 'pane', pane: 'browser' } as const

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it.each(['{', 'null', '[]', '"text"', '42'])('recovers after malformed storage %s', (raw) => {
  localStorage.setItem('harness-panes', raw)
  localStorage.setItem('harness-pane-layouts', raw)
  expect(loadPaneSelections()).toEqual({})
  expect(loadPaneLayouts()).toEqual({})
  savePaneSelection('first', ['files'])
  savePaneLayout('first', files)
  expect(loadPaneSelections()).toEqual({ first: ['files'] })
  expect(loadPaneLayouts()).toEqual({ first: files })
})

it('isolates invalid sessions and distinguishes an explicit empty selection from a missing one', () => {
  localStorage.setItem('harness-panes', JSON.stringify({
    first: ['files', 'unknown', 'files', 'details', 'browser', 'details', null, ['diff'], 'constructor'],
    broken: 42,
    empty: [],
    second: ['terminal']
  }))
  expect(loadPaneSelections()).toEqual({
    first: ['details', 'files', 'browser'],
    empty: [],
    second: ['terminal']
  })
})

it('recovers valid branches in order without reusing a pane twice in the same tree', () => {
  localStorage.setItem('harness-pane-layouts', JSON.stringify({
    first: {
      kind: 'split', dir: 'col',
      children: [
        null, files, { kind: 'split', dir: 'sideways', children: [browser] },
        { kind: 'split', dir: 'row', children: [files, { kind: 'pane', pane: 'old' }, browser] }
      ]
    },
    second: files,
    empty: { kind: 'split', dir: 'row', children: [] },
    malformed: { kind: 'split', dir: 'row', children: {} },
    unknown: { kind: 'pane', pane: '__proto__' }
  }))
  expect(loadPaneLayouts()).toEqual({ first: { kind: 'split', dir: 'col', children: [files, browser] }, second: files })
})

it('bounds recursive validation without losing other sessions', () => {
  const nested = '{"kind":"split","dir":"col","children":['.repeat(10000) + JSON.stringify(browser) + ']}'.repeat(10000)
  localStorage.setItem('harness-pane-layouts', `{"broken":${nested},"second":${JSON.stringify(files)}}`)
  expect(loadPaneLayouts()).toEqual({ second: files })
})

it('preserves another tab’s updates when saving or clearing the current session', () => {
  savePaneSelection('first', ['terminal'])
  savePaneLayout('first', browser)
  savePaneSelection('second', ['browser'])
  savePaneLayout('second', files)
  const selection = savePaneSelection('first', ['files', 'files', 'details', 'missing'])
  expect(selection).toEqual(['details', 'files'])
  expect(JSON.parse(localStorage.getItem('harness-panes')!)).toEqual({ first: selection, second: ['browser'] })
  savePaneLayout('first', { kind: 'split', dir: 'row', children: [files, browser, files] })
  expect(JSON.parse(localStorage.getItem('harness-pane-layouts')!)).toEqual({
    first: { kind: 'split', dir: 'row', children: [files, browser] },
    second: files
  })
  savePaneLayout('first', null)
  expect(loadPaneLayouts()).toEqual({ second: files })
})

it('never overwrites unreadable storage and keeps the live selection usable', () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', {
    getItem: () => { throw new Error('blocked') },
    setItem
  })
  expect(loadPaneLayouts()).toEqual({})
  expect(loadPaneSelections()).toEqual({})
  expect(savePaneSelection('first', ['files', 'details'])).toEqual(['details', 'files'])
  savePaneLayout('first', files)
  expect(setItem).not.toHaveBeenCalled()
})

it('keeps changes in memory if the browser runs out of space', () => {
  const setItem = vi.fn(() => {
    throw new Error('quota')
  })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem })
  expect(savePaneSelection('first', ['browser'])).toEqual(['browser'])
  savePaneLayout('first', browser)
  expect(setItem).toHaveBeenCalledTimes(2)
})
