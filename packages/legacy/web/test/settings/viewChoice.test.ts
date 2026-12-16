// @vitest-environment happy-dom
import { nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useViewChoice } from '~/composables/settings/useViewChoice'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('restores supported options and preserves the raw string format', async () => {
  localStorage.setItem('harness-diff-view', 'split')
  localStorage.setItem('harness.historyGrouping.v1', 'split')
  const history = useViewChoice('history')
  expect(history.value).toBe('directory')
  expect(useViewChoice('diff').value).toBe('split')
  history.value = 'project'
  await nextTick()
  expect(localStorage.getItem('harness.historyGrouping.v1')).toBe('project')
})

it('allows grouping changes with blocked storage', async () => {
  vi.stubGlobal('localStorage', undefined)
  const history = useViewChoice('history')
  history.value = 'none'
  await nextTick()
  expect(history.value).toBe('none')
})
