import { ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useFolderMention } from '~/composables/composer/useFolderMention'

const platform = vi.hoisted(() => ({ isDesktop: vi.fn(), pickFolder: vi.fn() }))
vi.mock('~~/modules/platform/desktop', () => platform)

afterEach(() => vi.resetAllMocks())

it('adds a relative mention at the end of a draft and restores focus', async () => {
  platform.isDesktop.mockReturnValue(true)
  platform.pickFolder.mockResolvedValue('/work/src')
  const text = ref('Read')
  const focus = vi.fn()
  const picker = useFolderMention(() => '/work', text, focus)
  await picker.chooseFolder()
  expect(platform.pickFolder).toHaveBeenCalledWith('/work')
  expect(text.value).toBe('Read @src/ ')
  expect(focus).toHaveBeenCalledOnce()
  expect(picker.browsingFolder.value).toBe(false)
})

it('leaves the draft and focus alone when the native picker closes without a path', async () => {
  platform.isDesktop.mockReturnValue(true)
  platform.pickFolder.mockResolvedValue(null)
  const text = ref('Read')
  const focus = vi.fn()
  const picker = useFolderMention(() => '/work', text, focus)
  await picker.chooseFolder()
  expect(text.value).toBe('Read')
  expect(focus).not.toHaveBeenCalled()
  expect(picker.browsingFolder.value).toBe(false)
})

it('opens the in-app picker and preserves existing whitespace', async () => {
  platform.isDesktop.mockReturnValue(false)
  const text = ref('Read\n')
  const picker = useFolderMention(() => '', text, vi.fn())
  await picker.chooseFolder()
  expect(platform.pickFolder).not.toHaveBeenCalled()
  expect(picker.browsingFolder.value).toBe(true)
  picker.mentionFolder('/work')
  expect(text.value).toBe('Read\n@/work/ ')
})

it('ignores a native choice after the draft leaves and returns to the same folder', async () => {
  const cwd = ref('/first')
  const delayed = Promise.withResolvers<string>()
  platform.isDesktop.mockReturnValue(true)
  platform.pickFolder.mockReturnValueOnce(delayed.promise)
  const text = ref('Keep')
  const focus = vi.fn()
  const picker = useFolderMention(() => cwd.value, text, focus)
  const pending = picker.chooseFolder()
  cwd.value = '/second'
  cwd.value = '/first'
  delayed.resolve('/first/src')
  await pending
  expect(text.value).toBe('Keep')
  expect(focus).not.toHaveBeenCalled()
})
