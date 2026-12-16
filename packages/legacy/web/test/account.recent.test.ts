// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { AUTO_SIGN_IN, LAST_SERVER, signInServer, takeAutoSignIn } from '~/lib/account/recent'

afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('remembers a manual login without starting another after reload', () => {
  expect(signInServer.read()).toBe('http://localhost:3737')
  signInServer.remember('http://localhost:8080')
  expect(signInServer.read()).toBe('http://localhost:8080')
  expect(takeAutoSignIn()).toBe(false)
})

it.each([
  ['work.example.org', 'https://work.example.org'],
  ['http://localhost:3737', 'http://localhost:3737'],
  ['https://work.example.org', 'https://work.example.org']
])('switches to %s and consumes the login request only once', (server, target) => {
  signInServer.remember(server, { autoSignIn: true })
  expect(localStorage.getItem(LAST_SERVER)).toBe(target)
  expect(localStorage.getItem(AUTO_SIGN_IN)).toBe('1')
  expect(takeAutoSignIn()).toBe(true)
  expect(takeAutoSignIn()).toBe(false)
})

it('keeps manual sign-in available without storage', () => {
  vi.stubGlobal('localStorage', undefined)
  expect(signInServer.read()).toBe('http://localhost:3737')
  signInServer.remember('http://localhost:8080')
  signInServer.remember('work.example.org', { autoSignIn: true })
  expect(takeAutoSignIn()).toBe(false)
})

it('does not request automatic sign-in if saving the new destination fails', () => {
  const storage = localStorage
  vi.stubGlobal('localStorage', {
    setItem(key: string, value: string) {
      if (key === LAST_SERVER) throw new Error('Storage full')
      storage.setItem(key, value)
    }
  })
  signInServer.remember('work.example.org', { autoSignIn: true })
  expect(storage.getItem(AUTO_SIGN_IN)).toBeNull()
})
