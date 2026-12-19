import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useBrowserNavigation } from '~/composables/browser/useBrowserNavigation'
import { MockBrowserApi } from '~~/test/fixtures/workspace/browser'

it.each([
  ['localhost:3000/page', 'http://localhost:3000/page'],
  ['app.localhost:3000', 'http://app.localhost:3000'],
  ['[::1]:8080', 'http://[::1]:8080'],
  ['192.168.1.1:80', 'http://192.168.1.1:80'],
  ['example.org:8443', 'https://example.org:8443'],
  ['localhost.example.org', 'https://localhost.example.org'],
  ['https://localhost:3000', 'https://localhost:3000'],
  ['about:blank', 'about:blank'],
  ['search terms', 'https://duckduckgo.com/?q=search%20terms']
])('resolves the address %s before sending it', (address, expected) => {
  const connection = new MockBrowserApi().open('one')
  const navigate = vi.spyOn(connection, 'navigate').mockImplementation(() => {})
  const { controls } = useBrowserNavigation(() => connection, ref(null))
  controls.address.value = address
  controls.go()
  expect(navigate).toHaveBeenCalledExactlyOnceWith(expected)
  connection.close()
})
