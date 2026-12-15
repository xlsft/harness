// @vitest-environment happy-dom
import { createPinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import Viewer from '~/components/artifacts/Viewer.vue'
import { ArtifactKind, ArtifactVisibility } from '~/lib/library/types'
import { tt } from '~~/modules/locales/runtime'
import UiPanel from '~~/modules/ui/components/layout/panel/Panel.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiButton from '~~/modules/ui/components/element/button/Button.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

const artifact = { id: 'a', title: 'Report', mine: true, kind: ArtifactKind.PAGE, visibility: ArtifactVisibility.PRIVATE }
const api = {
  getArtifact: async () => ({ artifact, versions: [], text: '' }),
  artifactUrl: async () => 'about:blank',
  renameArtifact: vi.fn()
}
vi.mock('~/stores/session.store', () => ({ useSessionStore: () => ({ transport: { library: () => api } }) }))

afterEach(() => vi.unstubAllGlobals())

it('keeps the page mounted through a failed rename, retry and return to the list', async () => {
  for (const [name, value] of Object.entries({ computed, onBeforeUnmount, ref, watch, tt, useToast: () => ({}) })) vi.stubGlobal(name, value)
  const wrapper = mount(Viewer, {
    props: { id: 'a' },
    global: {
      plugins: [createPinia()],
      mocks: { tt },
      components: { UiPanel, UiInput, UiButton, UiNotice },
      stubs: {
        UiIconButton: { props: ['label'], template: '<button>{{ label }}</button>' },
        UiIcon: true, UiSelect: true, UiToggle: true, TranscriptMarkdownBlock: true
      }
    }
  })
  await flushPromises()
  const frame = wrapper.get('iframe').element
  const click = (label: string) => wrapper.findAll('header button').find(item => item.text() === label)!.trigger('click')
  expect(wrapper.getComponent(UiPanel).props('wrapActions')).toBe(true)
  await click('Rename')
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
  await click('Back')
  expect(wrapper.emitted('close')).toEqual([[]])
  wrapper.unmount()
})
