import { expect, it } from 'vitest'
import { readArtifactDraft, resolveArtifactChannel } from '~/lib/library/artifactAsk'

it('accepts a reviewed draft only once for its origin, session and artifact', async () => {
  const url = new URL('https://server.test/api/artifacts/art_page/view')
  const channel = resolveArtifactChannel(url, 'one')
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(channel), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt'])
  const encoder = new TextEncoder()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const text = '> Объём · 20 GB\n\nExplain this change'
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(url.pathname) }, key, encoder.encode(JSON.stringify({ text, at: Date.now() })))
  url.hash = 'harness-ask=' + btoa(String.fromCharCode(...iv, ...new Uint8Array(data)))
  expect(await readArtifactDraft(url.href, 'https://other.test', 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href, url.origin, 'two')).toBeUndefined()
  expect(await readArtifactDraft(url.href.replace('art_page', 'art_other'), url.origin, 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href + 'a', url.origin, 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href, url.origin, 'one')).toBe(text)
  expect(await readArtifactDraft(url.href, url.origin, 'one')).toBeUndefined()
})
