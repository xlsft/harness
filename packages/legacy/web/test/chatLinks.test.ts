// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { create } from '@bufbuild/protobuf'
import { ArtifactKind, ArtifactSchema } from '~/gen/harness/library/v1/artifacts_pb'
import { PreviewLinkResponseSchema, type PreviewLinkResponse } from '~/gen/harness/agent/v1/agent_pb'
import { resolveLink } from '~/lib/markdown/links'
import ProseChatLink from '~/components/prose/ProseChatLink.vue'

const links = { page: vi.fn(), image: vi.fn(), artifact: vi.fn(), thumbnail: vi.fn() }
vi.mock('~/stores/links.store', () => ({ useLinksStore: () => links }))
vi.mock('~/stores/connection.store', () => ({ useConnectionStore: () => ({ version: 1 }) }))
vi.mock('~/composables/session/useSessionLinks', () => ({ httpLink: (href: string) => /^https?:/.test(href) ? href : '' }))

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ['github.com/org/repo/pull/42/files', 'PR #42'],
  ['github.com/org/repo/issues/3', 'Issue #3'],
  ['github.com/org/repo/actions/runs/12', 'Actions #12'],
  ['gitlab.com/group/sub/repo/-/merge_requests/7', 'MR !7'],
  ['gitlab.example.org/team/repo/-/pipelines/2', 'Pipeline #2'],
  ['gitlab.com/a/b/-/commit/123456789abc', '1234567'],
  ['linear.app/team/issue/WEB-5/title', 'Linear WEB-5'],
  ['company.atlassian.net/browse/PRJ-3', 'Jira PRJ-3'],
  ['company.youtrack.cloud/issue/UI-4', 'YouTrack UI-4'],
  ['github.com.other.org/org/repo/pull/42', undefined]
])('classifies %s', (path, badge) => {
  expect(resolveLink(new URL('https://' + path)).badge).toBe(badge)
})

function mountLink(href: string, incomplete = false) {
  const kind = ref<string>('light')
  const openLink = vi.fn()
  for (const [name, value] of Object.entries({ computed, ref, watch, useAppearance: () => ({ kind }), useSessionLinks: () => openLink })) vi.stubGlobal(name, value)
  const wrapper = mount(ProseChatLink, {
    props: { href, incomplete },
    slots: { default: 'Original' },
    global: {
      stubs: {
        UTooltip: { name: 'UTooltip', props: ['disabled', 'open', 'ui'], template: '<div><slot /><slot v-if="open" name="content" /></div>' },
        UiIcon: { props: ['name'], template: '<i :data-icon="name"/>' },
        ProseA: { template: '<a><slot /></a>' }
      }
    }
  })
  return { wrapper, kind, openLink }
}

it('switches service artwork with the app theme and preserves click handling', async () => {
  const href = 'https://github.com/org/repo/pull/42'
  const { wrapper, kind, openLink } = mountLink(href)
  const light = wrapper.get('img').attributes('src')
  kind.value = 'dark'
  await flushPromises()
  expect(wrapper.get('img').attributes('src')).not.toBe(light)
  expect(wrapper.get('a').text()).toContain('PR #42')
  await wrapper.get('a').trigger('click')
  expect(openLink).toHaveBeenCalledWith(expect.anything(), href)
  wrapper.unmount()
})

it('loads the image only on open and falls back when the favicon fails', async () => {
  links.page.mockResolvedValue(create(PreviewLinkResponseSchema, { title: 'Title', description: 'Summary', iconDataUrl: 'icon', imageUrl: 'https://example.org/card' }))
  links.image.mockResolvedValue(create(PreviewLinkResponseSchema, { imageDataUrl: 'card' }))
  const { wrapper } = mountLink('https://example.org')
  await flushPromises()
  expect(wrapper.get('a').text()).toBe('Title')
  await wrapper.get('img').trigger('error')
  expect(wrapper.get('i').attributes('data-icon')).toBe('link')
  expect(wrapper.find('a > [aria-hidden] > span').exists()).toBe(false)
  expect(links.image).not.toHaveBeenCalled()
  wrapper.getComponent({ name: 'UTooltip' }).vm.$emit('update:open', true)
  await flushPromises()
  expect(wrapper.text()).toContain('Summary')
  expect(wrapper.get('img').attributes('src')).toBe('card')
  wrapper.unmount()
})

it.each([
  [ArtifactKind.MARKDOWN, 'doc'], [ArtifactKind.PAGE, 'page'], [ArtifactKind.PDF, 'slides'],
  [ArtifactKind.FILE, 'file'], [ArtifactKind.IMAGE, 'image'], [ArtifactKind.TEXT, 'file']
] as const)('uses catalog artwork for artifact kind %s', async (kind, icon) => {
  links.artifact.mockResolvedValue(create(ArtifactSchema, { id: 'art_doc', title: 'Preview', kind }))
  const { wrapper } = mountLink('https://server.test/artifact/art_doc')
  await flushPromises()
  expect(links.artifact).toHaveBeenCalledWith('art_doc')
  expect(links.page).not.toHaveBeenCalled()
  expect(wrapper.get('i').attributes('data-icon')).toBe(icon)
  expect(wrapper.get('a').text()).toContain('Preview')
  wrapper.unmount()
})

it('discards late metadata after a change of destination', async () => {
  const pending = Promise.withResolvers<unknown>()
  links.page.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('offline'))
  const { wrapper } = mountLink('https://first.test')
  await wrapper.setProps({ href: 'https://second.test' })
  pending.resolve(create(PreviewLinkResponseSchema, { title: 'Old' }))
  await flushPromises()
  expect(wrapper.get('a').text()).toBe('Original')
  await wrapper.setProps({ href: '#local' })
  expect(wrapper.find('i').exists()).toBe(false)
  expect(links.page).toHaveBeenCalledTimes(2)
  wrapper.unmount()
})

it('renders a chip without fetching intermediate URL fragments', async () => {
  const { wrapper } = mountLink('https://example.org/pa', true)
  expect(wrapper.find('[data-chat-link]').exists()).toBe(true)
  await wrapper.setProps({ href: 'https://example.org/page' })
  expect(links.page).not.toHaveBeenCalled()
  await wrapper.setProps({ incomplete: false })
  expect(links.page).toHaveBeenCalledExactlyOnceWith(new URL('https://example.org/page'), false)
  wrapper.unmount()
})

it('reserves the favicon slot through metadata and image loading', async () => {
  const page = Promise.withResolvers<PreviewLinkResponse>()
  links.page.mockReturnValueOnce(page.promise)
  const { wrapper } = mountLink('https://example.org')
  const slot = wrapper.get('a > [aria-hidden]')
  expect(slot.classes()).toEqual(expect.arrayContaining(['size-3.5', 'shrink-0']))
  expect(slot.find('span').exists()).toBe(true)
  page.resolve(create(PreviewLinkResponseSchema, { iconDataUrl: 'icon' }))
  await flushPromises()
  expect(slot.find('span').exists()).toBe(true)
  const image = slot.get('img')
  expect(image.classes()).toContain('opacity-0')
  await image.trigger('load')
  expect(slot.find('span').exists()).toBe(false)
  expect(image.classes()).not.toContain('opacity-0')
  expect(wrapper.get('a > [aria-hidden]').element).toBe(slot.element)
  wrapper.unmount()
})

it('truncates long inline titles but keeps the complete title in the tooltip', async () => {
  const title = 'Long page title '.repeat(12).trim()
  links.page.mockResolvedValue(create(PreviewLinkResponseSchema, { title }))
  const { wrapper } = mountLink('https://example.org')
  await flushPromises()
  const label = wrapper.get('a > span:last-child')
  expect(label.classes()).toEqual(expect.arrayContaining(['max-w-56', 'truncate']))
  wrapper.getComponent({ name: 'UTooltip' }).vm.$emit('update:open', true)
  await flushPromises()
  expect(wrapper.get('span.wrap-anywhere.font-medium').text()).toBe(title)
  wrapper.unmount()
})

it('keeps address-only links clickable without opening a preview', async () => {
  links.page.mockResolvedValue(create(PreviewLinkResponseSchema, { title: ' ', description: ' ', iconDataUrl: 'icon' }))
  const href = 'https://unsplash.com'
  const { wrapper, openLink } = mountLink(href)
  const tooltip = wrapper.getComponent({ name: 'UTooltip' })
  expect(tooltip.props('disabled')).toBe(true)
  await flushPromises()
  expect(tooltip.props('disabled')).toBe(true)
  await wrapper.get('a').trigger('click')
  expect(openLink).toHaveBeenCalledWith(expect.anything(), href)
  wrapper.unmount()
})

it('waits for image-only previews and hides them if the image fails', async () => {
  links.page.mockResolvedValue(create(PreviewLinkResponseSchema, { imageUrl: 'https://example.org/card' }))
  const image = Promise.withResolvers<PreviewLinkResponse>()
  links.image.mockReturnValue(image.promise)
  const { wrapper } = mountLink('https://example.org/ru')
  await flushPromises()
  const tooltip = wrapper.getComponent({ name: 'UTooltip' })
  expect(tooltip.props('disabled')).toBe(false)
  tooltip.vm.$emit('update:open', true)
  await flushPromises()
  expect(tooltip.props('open')).toBe(false)
  image.resolve(create(PreviewLinkResponseSchema, { imageDataUrl: 'card' }))
  await flushPromises()
  expect(tooltip.props('open')).toBe(true)
  expect(tooltip.props('ui').content).toContain('rounded-box!')
  expect(wrapper.text()).not.toContain('/')
  await wrapper.get('img').trigger('error')
  expect(tooltip.props('open')).toBe(false)
  wrapper.unmount()
})

it('shows a description without a title or URL path', async () => {
  links.page.mockResolvedValue(create(PreviewLinkResponseSchema, { description: 'Page summary' }))
  const { wrapper } = mountLink('https://example.org/docs/article')
  await flushPromises()
  const tooltip = wrapper.getComponent({ name: 'UTooltip' })
  tooltip.vm.$emit('update:open', true)
  await flushPromises()
  expect(wrapper.text()).toContain('Page summary')
  expect(wrapper.text()).not.toContain('/docs/article')
  wrapper.unmount()
})
