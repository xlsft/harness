import { describe, expect, it } from 'vitest'
import { EventBuilder } from '~~/test/fixtures/session/events'
import { resolveNotificationBody } from '~/lib/session/notification'
import { createSessionState, reduceAll } from '~/lib/session/reducer'

function preview(events: EventBuilder) {
  return resolveNotificationBody(reduceAll(createSessionState('session'), events.events))
}

describe('system notifications', () => {
  it('shows the latest final answer without reasoning or Markdown destinations', () => {
    const events = new EventBuilder('session', Date.now())
    events.turnStarted('a', 'm')
    events.assistant('a1', 'm', [{ text: 'Checking' }])
    events.assistant('a2', 'm', [{ thinking: 'private' }, { text: '**Готово.**\n[Отчёт](https://example.org) сохранён.' }])
    events.turnFinished('success')
    expect(preview(events)).toBe('Готово. Отчёт сохранён.')
  })

  it('never borrows an answer from the previous turn', () => {
    const events = new EventBuilder('session', Date.now())
    events.assistant('a1', 'm', [{ text: 'Old answer' }])
    events.turnFinished('success')
    events.turnStarted('b', 'm')
    events.assistant('b1', 'm', [{ thinking: 'private' }])
    events.turnFinished('success')
    expect(preview(events)).toBe('Finished')
  })

  it('uses the exact question and clips long Unicode text', () => {
    const events = new EventBuilder('session', Date.now())
    events.question('q', 'tool', [{ header: 'Choice', question: 'Which colour? ' + '🟣'.repeat(200) }])
    const body = preview(events)
    expect(body).toMatch(/^Which colour\? 🟣+…$/u)
    expect(Array.from(body)).toHaveLength(180)
  })

  it('describes a permission request without dumping tool arguments', () => {
    const events = new EventBuilder('session', Date.now())
    events.toolStarted('tool', 'Bash', {}, 'Run tests')
    events.permissionRequest('p', 'tool', 'Bash', { command: 'private' }, [], 'Verify the fix')
    expect(preview(events)).toBe('Allow Run tests? Verify the fix')
  })

  it('includes the proposed plan', () => {
    const events = new EventBuilder('session', Date.now())
    events.planProposed('p', 'tool', '# Update the sidebar', '')
    expect(preview(events)).toBe('Review plan · Update the sidebar')
  })

  it('prefers the failure reason over a progress message', () => {
    const events = new EventBuilder('session', Date.now())
    events.assistant('a1', 'm', [{ text: 'Checking' }])
    events.turnFinished('error', { error: 'Provider unavailable' })
    expect(preview(events)).toBe('Failed · Provider unavailable')
  })
})
