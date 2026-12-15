// @vitest-environment happy-dom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Pane from '~/components/artifacts/Pane.vue'
import { createSessionState } from '~/lib/session/reducer'
import Viewer from '~/components/artifacts/Viewer.vue'
import { ArtifactKind, ArtifactVisibility } from '~/lib/library/types'
import { tt } from '~~/modules/locales/runtime'
import UiPanel from '~~/modules/ui/components/layout/panel/Panel.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

const artifact = { id: 'a', title: 'Report', mine: true, kind: ArtifactKind.PAGE, visibility: ArtifactVisibility.PRIVATE }
const api = {
  listArtifacts: async () => [artifact],
  getArtifact: async () => ({ artifact, versions: [], text: '' }),
  artifactUrl: async () => 'about:blank',
  renameArtifact: vi.fn()
}
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => ({ transport: { library: () => api } }) }))

afterEach(() => vi.unstubAllGlobals())

function click(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('header button').find(item => item.text() === label)
  if (!button) throw new Error(`Missing header action: ${label}`)
  return button.trigger('click')
}

function setup() {
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, ref, watch, tt, useToast: () => ({}) })) vi.stubGlobal(name, value)
  return {
    plugins: [createPinia()],
    mocks: { tt },
    components: { ArtifactsViewer: Viewer, UiPanel, UiInput, UiButton, UiNotice },
    stubs: {
      UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' },
      UiIcon: true, UiSelect: true, UiToggle: true, TranscriptMarkdownBlock: true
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

it('routes host actions to the pane while Back returns to the session list', async () => {
  const controls = { expand: vi.fn(), close: vi.fn() }
  const wrapper = mount(Pane, { props: { session: createSessionState('s1'), controls }, global: setup() })
  await flushPromises()
  const frame = wrapper.get('iframe').element
  await click(wrapper, 'Open full screen')
  expect(controls.expand).toHaveBeenCalledOnce()
  await wrapper.setProps({ controls: { close: controls.close } })
  expect(wrapper.get('header').text()).not.toContain('Open full screen')
  expect(wrapper.get('iframe').element).toBe(frame)
  await click(wrapper, 'Close')
  expect(controls.close).toHaveBeenCalledOnce()
  expect(wrapper.findComponent(Viewer).exists()).toBe(true)
  await click(wrapper, 'Back')
  expect(wrapper.findComponent(Viewer).exists()).toBe(false)
  expect(wrapper.get('header').text()).toContain('Artifacts of this session')
  expect(controls.close).toHaveBeenCalledOnce()
  wrapper.unmount()
})
