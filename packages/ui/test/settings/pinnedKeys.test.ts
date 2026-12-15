// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { usePinnedKeys } from '~/composables/settings/usePinnedKeys'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('keeps model favorites and group pins separate and ignores malformed entries', () => {
  localStorage.setItem('harness-favorite-models', 'null')
  localStorage.setItem('harness.pinnedGroups.v1', '["project",1]')
  const models = usePinnedKeys('models')
  expect(models.keys.value).toEqual([])
  models.toggle('model')
  expect(usePinnedKeys('models').keys.value).toEqual(['model'])
  const groups = usePinnedKeys('groups')
  expect(groups.keys.value).toEqual(['project'])
  groups.toggle('project')
  expect(usePinnedKeys('groups').has('project')).toBe(false)
})

it('keeps pins in memory when storage is blocked', () => {
  const blocked = () => {
    throw new Error('Blocked')
  }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
  const groups = usePinnedKeys('groups')
  groups.toggle('project')
  expect(groups.has('project')).toBe(true)
})
