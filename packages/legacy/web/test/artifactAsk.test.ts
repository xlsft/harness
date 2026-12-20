import { expect, it } from 'vitest'
import { readArtifactDraft, resolveArtifactChannel, resolveArtifactLinkId } from '~/lib/library/artifactAsk'

it.each(['/artifact/art_page', '/api/artifacts/art_page/view'])('accepts a reviewed draft only once for its origin, session and artifact at %s', async (path) => {
  const url = new URL(path, 'https://server.test')
  const channel = resolveArtifactChannel(url, 'one')
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(atob(channel), c => c.charCodeAt(0)), 'AES-GCM', false, ['encrypt'])
  const encoder = new TextEncoder()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const text = '> Объём · 20 GB\n\nExplain this change'
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(url.pathname) }, key, encoder.encode(JSON.stringify({ text, sessionId: 'editor', at: Date.now() })))
  url.hash = 'harness-ask=' + btoa(String.fromCharCode(...iv, ...new Uint8Array(data)))
  expect(await readArtifactDraft(url.href, 'https://other.test', 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href, url.origin, 'two')).toBeUndefined()
  expect(await readArtifactDraft(url.href.replace('art_page', 'art_other'), url.origin, 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href + 'a', url.origin, 'one')).toBeUndefined()
  expect(await readArtifactDraft(url.href, url.origin, 'one')).toEqual({ text, editor: 'editor' })
  expect(await readArtifactDraft(url.href, url.origin, 'one')).toBeUndefined()
})

it.each(['https://other.test/artifact/art_page', '/elsewhere/artifact/art_page', '/artifact/art_page/content', '/artifact/art_page?launch=old'])('never authorizes unrelated or ticketed links at %s', (href) => {
  expect(resolveArtifactLinkId(href, 'https://server.test')).toBeUndefined()
})
