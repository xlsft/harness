// @vitest-environment happy-dom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import * as downloads from '~/lib/download'
import Pane from '~/components/artifacts/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import Viewer from '~/components/artifacts/Viewer.vue'
import { ArtifactKind, ArtifactVisibility } from '~/lib/library/types'
import { tt } from '~~/modules/locales/runtime'
import UiPanel from '~~/modules/ui/components/layout/panel/Panel.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

const notify = vi.fn()
const artifact = { id: 'a', title: 'Report', mine: true, kind: ArtifactKind.PAGE, visibility: ArtifactVisibility.PRIVATE }
const api = {
  listArtifacts: async () => [artifact],
  getArtifact: async ({ id }: { id: string }) => ({ artifact: { ...artifact, id, title: id === 'a' ? 'Report' : 'Other' }, versions: [] as { number: number, createdAt: string }[], text: '' }),
  artifactUrl: async () => 'about:blank',
  renameArtifact: vi.fn(),
  setArtifactAccess: vi.fn(),
  deleteArtifact: vi.fn()
}
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => ({ connectionVersion: 1, transport: { library: () => api, rpc: () => api } }) }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function click(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('header button').find(item => item.text() === label)
  if (!button) throw new Error(`Missing header action: ${label}`)
  return button.trigger('click')
}

function setup() {
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, ref, watch, tt, useToast: () => ({ add: notify }) })) vi.stubGlobal(name, value)
  return {
    plugins: [createPinia()],
    mocks: { tt },
    components: { ArtifactsViewer: Viewer, UiPanel, UiInput, UiButton, UiNotice },
    stubs: {
      UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' },
      UiIcon: true, UiSelect: true, UiToggle: true, MarkdownBlock: true
    }
  }
}

it('keeps the page mounted through a failed rename, retry and return to the list', async () => {
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  expect(wrapper.getComponent(UiPanel).props('controls')).toBeUndefined()
  await flushPromises()
  const frame = wrapper.get('iframe').element
  expect(wrapper.getComponent(UiPanel).props('wrapActions')).toBe(true)
  await click(wrapper, 'Rename')
  await wrapper.get('input[aria-label="Title"]').setValue('Updated')
  api.renameArtifact.mockRejectedValueOnce(new Error('[denied] Try again'))
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toBe('Try again')
  expect(wrapper.get('input').element.value).toBe('Updated')
  api.renameArtifact.mockResolvedValueOnce({ ...artifact, title: 'Updated' })
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(api.renameArtifact).toHaveBeenLastCalledWith('a', 'Updated')
  expect(wrapper.get('header').text()).toContain('Updated')
  expect(wrapper.get('iframe').element).toBe(frame)
  expect(wrapper.emitted('changed')).toEqual([[]])
  await click(wrapper, 'Back')
  expect(wrapper.emitted('close')).toEqual([[]])
  wrapper.unmount()
})

it('keeps pane controls on the session list and launches its lone artifact on click', async () => {
  const controls = { expand: vi.fn(), close: vi.fn() }
  const openArtifact = vi.fn()
  vi.stubGlobal('useArtifactOpen', () => ({ openArtifact }))
  const wrapper = mount(Pane, { props: { session: createSessionState('s1'), controls }, global: setup() })
  await flushPromises()
  expect(wrapper.findComponent(Viewer).exists()).toBe(false)
  expect(wrapper.find('iframe').exists()).toBe(false)
  expect(openArtifact).not.toHaveBeenCalled()
  await click(wrapper, 'Open full screen')
  expect(controls.expand).toHaveBeenCalledOnce()
  await wrapper.setProps({ controls: { close: controls.close } })
  expect(wrapper.get('header').text()).not.toContain('Open full screen')
  await wrapper.findAll('button').find(button => button.text().includes('Report'))!.trigger('click')
  expect(openArtifact).toHaveBeenCalledExactlyOnceWith('a')
  expect(wrapper.get('header').text()).toContain('Artifacts of this session')
  expect(controls.close).not.toHaveBeenCalled()
  await click(wrapper, 'Close')
  expect(controls.close).toHaveBeenCalledOnce()
  wrapper.unmount()
})

it('keeps a new draft when an earlier rename finishes after leaving and returning', async () => {
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  const rename = Promise.withResolvers<typeof artifact>()
  api.renameArtifact.mockReturnValueOnce(rename.promise)
  await click(wrapper, 'Rename')
  await wrapper.get('form').trigger('submit')
  await wrapper.setProps({ id: 'b' })
  await flushPromises()
  await wrapper.setProps({ id: 'a' })
  await flushPromises()
  await click(wrapper, 'Rename')
  await wrapper.get('input').setValue('Fresh draft')
  rename.resolve({ ...artifact, title: 'Old rename' })
  await flushPromises()
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Report', color: 'success' }))
  expect(wrapper.get('input').element.value).toBe('Fresh draft')
  expect(wrapper.emitted('changed')).toBeUndefined()
  wrapper.unmount()
})

it.each(['success', 'failure'])('ignores an old sharing %s after navigation', async (outcome) => {
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  const access = Promise.withResolvers<typeof artifact>()
  api.setArtifactAccess.mockReturnValueOnce(access.promise)
  wrapper.getComponent({ name: 'UiSelect' }).vm.$emit('update:modelValue', String(ArtifactVisibility.SHARED))
  expect(api.setArtifactAccess).toHaveBeenLastCalledWith('a', ArtifactVisibility.SHARED, false)
  await wrapper.setProps({ id: 'b' })
  await flushPromises()
  if (outcome === 'success') access.resolve(artifact)
  else access.reject(new Error('Old sharing failure'))
  await flushPromises()
  expect(wrapper.get('header').text()).toContain('Other')
  expect(wrapper.find('[role=alert]').exists()).toBe(false)
  expect(wrapper.emitted('changed')).toBeUndefined()
  wrapper.unmount()
})

it('does not dismiss the next artifact when deletion completes', async () => {
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  const deletion = Promise.withResolvers<undefined>()
  api.deleteArtifact.mockReturnValueOnce(deletion.promise)
  await click(wrapper, 'Delete')
  await click(wrapper, 'Delete for good')
  expect(api.deleteArtifact).toHaveBeenCalledWith({ id: 'a' })
  await wrapper.setProps({ id: 'b' })
  deletion.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('deleted')).toBeUndefined()
  wrapper.unmount()
})

it('submits a rename once and preserves later typing while the save is pending', async () => {
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  await click(wrapper, 'Rename')
  const rename = Promise.withResolvers<typeof artifact>()
  api.renameArtifact.mockClear().mockReturnValue(rename.promise)
  await wrapper.get('input').setValue('Submitted')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('input').setValue('Later')
  rename.resolve({ ...artifact, title: 'Submitted' })
  await flushPromises()
  expect(api.renameArtifact).toHaveBeenCalledExactlyOnceWith('a', 'Submitted')
  expect(wrapper.get('input').element.value).toBe('Later')
  expect(wrapper.emitted('changed')).toEqual([[]])
  wrapper.unmount()
})

it('removes the old text before switching versions and keeps a rename accepted during the read', async () => {
  const initial = { ...artifact, kind: ArtifactKind.TEXT, current: { number: 2 } }
  const versions = [{ number: 2, createdAt: '' }, { number: 1, createdAt: '' }]
  const latest = { artifact: initial, versions, text: 'Current text' }
  const prior = Promise.withResolvers<typeof latest>()
  vi.spyOn(api, 'getArtifact').mockResolvedValueOnce(latest).mockReturnValueOnce(prior.promise)
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  expect(wrapper.get('pre').text()).toBe('Current text')
  wrapper.getComponent({ name: 'UiSelect' }).vm.$emit('update:modelValue', '1')
  await flushPromises()
  expect(wrapper.find('pre').exists()).toBe(false)
  await click(wrapper, 'Rename')
  await wrapper.get('input').setValue('Changed')
  api.renameArtifact.mockResolvedValueOnce({ ...initial, title: 'Changed' })
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  prior.resolve({ ...latest, text: 'Earlier text' })
  await flushPromises()
  expect(wrapper.get('pre').text()).toBe('Earlier text')
  expect(wrapper.get('header').text()).toContain('Changed')
  wrapper.unmount()
})

it('revokes the PDF URL when navigating and skips allocation for retired reads', async () => {
  const pdf = { artifact: { ...artifact, kind: ArtifactKind.PDF }, versions: [], text: '' }
  vi.spyOn(api, 'getArtifact').mockResolvedValueOnce(pdf).mockResolvedValueOnce(pdf)
  const bytes = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('first')).mockReturnValueOnce(bytes.promise))
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  expect(wrapper.get('iframe').attributes('src')).toBe('blob:report')
  await wrapper.setProps({ id: 'b' })
  await flushPromises()
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:report')
  wrapper.unmount()
  bytes.resolve(new Response('second'))
  await flushPromises()
  expect(create).toHaveBeenCalledOnce()
})

it('saves the requested artifact even when the native dialog outlives the selection', async () => {
  const save = vi.spyOn(downloads, 'saveFile').mockResolvedValue(true)
  const url = vi.spyOn(api, 'artifactUrl')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('report')))
  const wrapper = mount(Viewer, { props: { id: 'a' }, global: setup() })
  await flushPromises()
  await click(wrapper, 'Download')
  await wrapper.setProps({ id: 'b' })
  await flushPromises()
  await save.mock.calls[0]![1]()
  expect(url).toHaveBeenLastCalledWith('a', { version: 0 })
  wrapper.unmount()
})
