import assert from 'node:assert/strict'
import { it } from 'node:test'
import { isPageMessage, type FromPage } from '../../src/panel/messages.ts'

it('accepts typed webview and bootstrap events', () => {
  const messages: FromPage[] = [
    { type: 'ready', error: '', connected: false },
    { type: 'open-file', path: '/file', line: 0, endLine: 0 },
    { type: 'session', id: '', cwd: '' },
    { type: 'open-diff', sessionId: 'session', path: '/file' },
    { type: 'connection-lost' },
    { type: 'context-added', mention: 'file' },
    { type: 'probe-result', text: 'page', elements: 4 },
    { type: 'blocked', directive: 'style-src', uri: 'inline' }
  ]
  for (const message of messages) assert.ok(isPageMessage(message))
})

it('ignores unknown events and invalid editor command arguments', () => {
  for (const value of [
    null, [], '', {}, { type: 'unknown' }, { type: 'ready', connected: 'false', error: '' },
    { type: 'open-file', path: {}, line: 0, endLine: 0 },
    { type: 'open-file', path: '/file', line: NaN, endLine: 0 },
    { type: 'open-diff', path: '/file' }
  ]) assert.equal(isPageMessage(value), false)
})
