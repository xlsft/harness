// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { composeAnnotations, resolveAnnotations } from '~/lib/session/annotations'
import { createPassageRange, passages, resolvePassage } from '~/lib/session/passages'

it('round-trips multiple full passages, optional comments, blank lines and existing context', () => {
  const notes = [
    { quote: 'long '.repeat(90) + '\n\n> source', comment: 'first\n\nsecond' },
    { quote: 'selected', comment: '' }
  ]
  const body = '> Artifact art_x · v1 · file\n\n> plain quote\n\nquestion'
  expect(resolveAnnotations(composeAnnotations(notes, body))).toEqual({ notes, body })
  expect(resolveAnnotations(composeAnnotations(notes, '').trim())).toEqual({ notes, body: '' })
  expect(resolveAnnotations(body)).toEqual({ notes: [], body })
})

it('anchors the selected occurrence across inline elements and rejects changed content', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p data-passage="assistant:1">one two <b>one</b> two</p>'
  const block = root.firstElementChild!
  const range = document.createRange()
  range.setStart(block.querySelector('b')!.firstChild!, 0)
  range.setEnd(block.lastChild!, 4)
  const passage = resolvePassage(range)!
  expect(passage).toEqual({ key: 'assistant:1', start: 8, text: 'one two' })
  block.textContent = 'one two one two'
  const restored = createPassageRange(root, passage)!
  expect(restored.startOffset).toBe(8)
  expect(restored.toString()).toBe('one two')
  block.textContent = 'one two changed'
  expect(createPassageRange(root, passage)).toBeUndefined()
})

it('restores only serializable anchors for the current draft and clears them after send', () => {
  const location = { passage: { key: 'assistant:2', start: 7, text: 'same' }, quote: 'same' }
  passages.persist('one', [{ quote: 'old', range: document.createRange() }, location])
  expect(passages.restore('two')).toHaveLength(0)
  expect(passages.restore('one')[1]).toEqual(location)
  expect(passages.restore('one')[0]).toBeUndefined()
  passages.persist('one', [])
  expect(passages.restore('one')).toHaveLength(0)
})
