// @vitest-environment happy-dom
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { useComposerDraft } from '~/composables/composer/useComposerDraft'
import type { ComposerMode } from '~/utils/composer'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup(initial = '', preset = false) {
  const scope = effectScope()
  const id = ref('first')
  const text = ref(initial)
  const mode = ref<ComposerMode>('normal')
  scope.run(() => useComposerDraft(id, { text, mode }, () => preset))
  return { id, text, mode, scope }
}

it('restores the text and mode for each session even when an edit and switch share a tick', async () => {
  localStorage.setItem('harness-draft:first', JSON.stringify({ text: 'instructions', mode: 'memory' }))
  localStorage.setItem('harness-draft:second', JSON.stringify({ text: 'pwd', mode: 'shell' }))
  const { id, text, mode, scope } = setup()
  try {
    expect(text.value).toBe('instructions')
    expect(mode.value).toBe('memory')
    text.value = 'updated'
    id.value = 'second'
    await nextTick()
    expect(text.value).toBe('pwd')
    expect(mode.value).toBe('shell')
    id.value = 'third'
    await nextTick()
    expect(text.value).toBe('')
    expect(mode.value).toBe('normal')
    expect(localStorage.getItem('harness-draft:third')).toBeNull()
    id.value = 'first'
    await nextTick()
    expect(text.value).toBe('updated')
    expect(mode.value).toBe('memory')
  } finally {
    scope.stop()
  }
})

it('keeps an empty shell draft but clears storage after returning to an empty message', async () => {
  const { text, mode, scope } = setup('editor output')
  try {
    expect(text.value).toBe('editor output')
    text.value = ''
    mode.value = 'shell'
    await nextTick()
    expect(JSON.parse(localStorage.getItem('harness-draft:first')!)).toEqual({ text: '', mode: 'shell' })
    mode.value = 'normal'
    await nextTick()
    expect(localStorage.getItem('harness-draft:first')).toBeNull()
  } finally {
    scope.stop()
  }
})

it('leaves stored drafts untouched while previewing a preset', async () => {
  const saved = JSON.stringify({ text: 'real draft', mode: 'memory' })
  localStorage.setItem('harness-draft:first', saved)
  const { id, text, mode, scope } = setup('preview', true)
  try {
    expect(text.value).toBe('preview')
    expect(mode.value).toBe('normal')
    text.value = 'edited preview'
    id.value = 'second'
    await nextTick()
    expect(localStorage.getItem('harness-draft:first')).toBe(saved)
    expect(localStorage.getItem('harness-draft:second')).toBeNull()
  } finally {
    scope.stop()
  }
})

it('recovers from malformed records and blocked storage without reusing another session’s text', async () => {
  localStorage.setItem('harness-draft:first', '{')
  const { text, id, scope } = setup()
  try {
    expect(text.value).toBe('')
    vi.stubGlobal('localStorage', {
      getItem() { throw new Error('Storage unavailable') },
      setItem() { throw new Error('Storage full') },
      removeItem() { throw new Error('Storage unavailable') }
    })
    text.value = 'in memory'
    await nextTick()
    expect(text.value).toBe('in memory')
    id.value = 'second'
    await nextTick()
    expect(text.value).toBe('')
  } finally {
    scope.stop()
  }
})

it('keeps editor inserts after stored text without running them as a shell command', () => {
  localStorage.setItem('harness-draft:first', JSON.stringify({ text: 'pwd', mode: 'shell' }))
  const { scope, text, mode } = setup('review this file')
  expect(text.value).toBe('pwd\n\nreview this file')
  expect(mode.value).toBe('normal')
  scope.stop()
})
