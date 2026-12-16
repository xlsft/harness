import { effectScope, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useComposerInput } from '~/composables/composer/useComposerInput'
import { useSessionPrompt } from '~/composables/session/useSessionPrompt'
import type { LinkDraft } from '~/lib/deeplink'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const scope = effectScope()
  const paths = ref<string[]>([])
  const output = ref('')
  const reply = ref('')
  const link = ref<LinkDraft | null>(null)
  const draft = ref<unknown>()
  vi.stubGlobal('useState', (key: string) => {
    if (key === 'composer-attach') return paths
    if (key === 'composer-append') return output
    throw new Error(`Unexpected state ${key}`)
  })
  vi.stubGlobal('useQuoteRequests', () => ({ reply }))
  vi.stubGlobal('useLinkDraft', () => link)
  return { scope, paths, reply, output, draft, link }
}

it('takes queued mentions before the artifact preset and waits for loading before consuming the pending link', async () => {
  const { scope, paths, output, draft, link } = setup()
  paths.value = ['index.ts', 'docs/']
  output.value = 'session output'
  draft.value = 'Explain'
  link.value = { prompt: 'Show examples', folder: '', folderDropped: true }
  const input = scope.run(() => useSessionPrompt(() => draft.value))!
  const focusEnd = vi.fn()
  input.box.value = { focusEnd }
  await nextTick()
  expect(paths.value).toEqual([])
  expect(input.text.value).toBe('@index.ts @docs/ \n\nExplain')
  expect(input.fromLink.value).toBeNull()
  expect(focusEnd).toHaveBeenCalled()
  input.takeLinkDraft()
  await nextTick()
  expect(input.text.value).toBe('@index.ts @docs/ \n\nExplain\n\nShow examples')
  expect(input.fromLink.value).toEqual({ folderDropped: true })
  expect(link.value).toBeNull()
  expect(output.value).toBe('session output')
  scope.stop()
})

it('preserves typed text across repeated, malformed and empty prompts and stops watching on disposal', async () => {
  const { scope, draft, link, paths } = setup()
  const input = scope.run(() => useSessionPrompt(() => draft.value))!
  input.text.value = 'Typed'
  draft.value = 'Typed'
  await nextTick()
  draft.value = ['invalid']
  link.value = { prompt: '', folder: '/repo', folderDropped: false }
  await nextTick()
  expect(input.text.value).toBe('Typed')
  expect(input.fromLink.value).toEqual({ folderDropped: false })
  link.value = { prompt: 'More', folder: '', folderDropped: false }
  await nextTick()
  expect(input.text.value).toBe('Typed\n\nMore')
  scope.stop()
  paths.value.push('later')
  draft.value = 'stale'
  await nextTick()
  expect(paths.value).toEqual(['later'])
  expect(input.text.value).toBe('Typed\n\nMore')
})

it('appends live mentions, quoted selections and terminal output once in an open session', async () => {
  const { scope, paths, output, reply } = setup()
  paths.value = ['before']
  output.value = 'pwd'
  const input = scope.run(() => useComposerInput('session', { text: 'Ask ', files: [{ name: 'file', size: 5 }] }))!
  expect(input.text.value).toBe('Ask\n\npwd')
  expect(input.files.value).toEqual([{ name: 'file', size: 5 }])
  expect(output.value).toBe('')
  paths.value.push('after')
  await nextTick()
  expect(input.text.value).toBe('Ask\n\npwd @before @after ')
  expect(paths.value).toEqual([])
  reply.value = 'first\nsecond'
  await nextTick()
  expect(input.text.value).toBe('Ask\n\npwd @before @after\n\n> first second\n\n')
  expect(reply.value).toBe('')
  scope.stop()
})
