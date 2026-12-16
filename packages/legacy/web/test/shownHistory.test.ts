// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { shownHistory } from '~/lib/session/shown'
import { NOTIFICATION_FRESH_MS, takeUserNotification } from '~/lib/session/userTools'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('reads only string IDs in original order and writes each history under its existing key', () => {
  localStorage.setItem('harness-shown', '["a",1,"b",null,"a"]')
  localStorage.setItem('harness-notified', 'invalid')
  expect(shownHistory.read('show')).toEqual(['a', 'b', 'a'])
  expect(shownHistory.read('notification')).toEqual([])
  shownHistory.save('notification', ['a', 'c'])
  shownHistory.save('show', ['b'])
  expect(localStorage.getItem('harness-notified')).toBe('["a","c"]')
  expect(localStorage.getItem('harness-shown')).toBe('["b"]')
})

it('drops the oldest notification only after accepting a fresh unseen ID', () => {
  const shown = Array.from({ length: 200 }, (_, i) => String(i))
  const message = { id: 'next', title: 'Done', body: 'Result', at: 0 }
  expect(takeUserNotification(message, shown, NOTIFICATION_FRESH_MS + 1)).toBeNull()
  expect(takeUserNotification({ ...message, id: '0' }, shown, 1)).toBeNull()
  expect(takeUserNotification(message, shown, NOTIFICATION_FRESH_MS)).toEqual([...shown.slice(1), 'next'])
  expect(shown[0]).toBe('0')
})

it('keeps suppressing repeats in memory after blocked reads and writes', () => {
  const blocked = () => {
    throw new Error('Blocked')
  }
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
  const shown = shownHistory.append(shownHistory.read('show'), 'a')!
  shownHistory.save('show', shown)
  expect(shownHistory.append(shown, 'a')).toBeNull()
})
