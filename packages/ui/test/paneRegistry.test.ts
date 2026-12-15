import { expect, it } from 'vitest'
import { isPane, paneActions, PANE_REGISTRY } from '~/lib/panes/registry'

it('rejects inherited names in stored layouts and links', () => {
  expect(isPane('toString')).toBe(false)
  expect(isPane('__proto__')).toBe(false)
  for (const [name, entry] of Object.entries(PANE_REGISTRY)) {
    expect(isPane(name)).toBe(true)
    expect(entry.title()).toBeTruthy()
    expect(entry.width).toBeGreaterThanOrEqual(entry.minWidth ?? 320)
  }
})

it('filters device and engine tools without hiding the main header', () => {
  expect(paneActions('tool', true).map(action => action.pane)).toContain('simulator')
  expect(paneActions('tool', false, ['background_tasks', 'side_chat', 'sub_sessions']).map(action => action.pane))
    .toEqual(['terminal', 'browser', 'files', 'diff'])
  expect(paneActions('header').map(action => action.pane)).toContain('details')
})
