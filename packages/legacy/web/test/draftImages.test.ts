import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useDraftImagesStore } from '~/stores/draftImages.store'

it('does not attach delayed image reads to another draft or a remounted editor', () => {
  const drafts = useDraftImagesStore(createPinia())
  const first = vi.fn()
  const next = vi.fn()
  const dispose = drafts.bind('session', first)
  const pending = drafts.resolve('session')!
  expect(drafts.resolve('other')).toBeUndefined()
  drafts.bind('session', next)
  dispose()
  const file = new File(['data'], 'chart.png')
  expect(pending(file)).toBe(false)
  expect(first).not.toHaveBeenCalled()
  expect(drafts.resolve('session')!(file)).toBe(true)
  expect(next).toHaveBeenCalledExactlyOnceWith(file)
})
