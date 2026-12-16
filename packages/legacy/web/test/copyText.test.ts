import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useCopyText } from '../app/composables/platform/useCopyText'

const add = vi.fn()
const writeText = vi.fn()

beforeEach(() => {
  vi.stubGlobal('useToast', () => ({ add }))
  vi.stubGlobal('tt', (text: string) => text)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('only announces completion when requested', async () => {
  const copy = useCopyText()
  expect(await copy('one')).toBe(true)
  expect(add).not.toHaveBeenCalled()
  expect(await copy('two', 'Done')).toBe(true)
  expect(writeText).toHaveBeenLastCalledWith('two')
  expect(add).toHaveBeenCalledWith({ title: 'Done' })
})

it('keeps rejected content out of notifications', async () => {
  writeText.mockRejectedValueOnce(new Error('secret'))
  expect(await useCopyText()('secret', 'Done')).toBe(false)
  expect(add).toHaveBeenCalledTimes(1)
  expect(add).toHaveBeenCalledWith({
    title: 'Could not copy', description: 'The clipboard is not available here.', color: 'error'
  })
})

it('handles contexts without clipboard access', async () => {
  vi.stubGlobal('navigator', {})
  expect(await useCopyText()('secret')).toBe(false)
  expect(add).toHaveBeenCalledOnce()
})

it('applies the requested color only to successful notifications', async () => {
  const copy = useCopyText({ color: 'neutral' })
  await copy('message', 'Copied')
  expect(add).toHaveBeenCalledWith({ color: 'neutral', title: 'Copied' })
  writeText.mockRejectedValueOnce(new Error('denied'))
  expect(await copy('message', 'Copied')).toBe(false)
  expect(add).toHaveBeenCalledTimes(2)
  expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ color: 'error' }))
})
