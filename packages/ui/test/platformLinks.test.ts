// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { openExternal } from '~~/modules/platform/desktop'

afterEach(() => vi.restoreAllMocks())

it('opens external issue links in isolated browser tabs without a desktop bridge', async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await openExternal('https://example.org/DEMO-7')
  expect(click).toHaveBeenCalledOnce()
  expect(click.mock.contexts[0]).toMatchObject({
    href: 'https://example.org/DEMO-7',
    target: '_blank',
    rel: 'noopener noreferrer'
  })
})

it('ignores malformed links and non-web schemes in a browser', async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  for (const url of ['invalid', 'javascript:void(0)', 'file:///tmp/test']) await openExternal(url)
  expect(click).not.toHaveBeenCalled()
})
