// @vitest-environment happy-dom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { computed, provide, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import TranscriptFrame from '~/components/transcript/Frame.vue'
import Transcript from '~/components/settings/appearance/Transcript.vue'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { useSessionStore } from '~/stores/session.store'
import { useStylesStore } from '~/stores/styles.store'
import { tt } from '~~/modules/locales/runtime'
import { MockTransport } from '~~/test/fixtures/transport'

enableAutoUnmount(afterEach)
afterEach(() => vi.unstubAllGlobals())

it('previews each transcript mode and restores the inherited view', async () => {
  setActivePinia(createPinia())
  useSessionStore().transport = new MockTransport()
  const styles = useStylesStore()
  const personal = ref<string>()
  vi.spyOn(styles, 'read').mockResolvedValue(undefined)
  vi.spyOn(styles, 'preference').mockImplementation(scope => scope === Scope.ORG ? 'focus' : personal.value)
  vi.spyOn(styles, 'saveDefault').mockImplementation(async (_, __, value) => {
    personal.value = value
  })
  const add = vi.fn()
  for (const [name, value] of Object.entries({
    tt, computed, ref, watch, provide, useSessionStore, useStylesStore, useToast: () => ({ add }),
    useState: () => ref({}), useNow: () => ref(0), useSlashMenu: () => ref([]),
    usePickerRequest: () => ref(''), usePanes: () => ({ openPane: vi.fn() })
  })) vi.stubGlobal(name, value)
  const wrapper = mount(Transcript, {
    global: {
      mocks: { tt },
      components: { TranscriptFrame },
      stubs: {
        UiSettingsSelect: { name: 'UiSettingsSelect', template: '<div />' },
        UiButton: true, UiNotice: true, SettingsLoader: true, UiMark: true, UiIcon: true,
        TranscriptMessageUser: true, TranscriptMessageActions: true, TranscriptMessageThinking: true,
        TranscriptToolCall: { props: ['verbose'], template: '<div data-command :data-verbose="verbose" />' },
        TranscriptToolCluster: { template: '<div data-cluster />' },
        MarkdownBlock: { props: ['text'], template: '<div>{{ text }}</div>' },
        AppContext: true, TranscriptMessageSelection: true, ImageViewer: true, TranscriptToolGroup: true,
        TranscriptOutputVisual: true, TranscriptOutputFiles: true, TranscriptOutputFindings: true,
        TranscriptSessionCard: true, TranscriptRequestPermission: true, TranscriptRequestQuestion: true,
        TranscriptRequestSite: true, TranscriptRequestComputer: true, TranscriptRequestSkill: true,
        TranscriptRequestPlan: true, TranscriptToolTodo: true, TranscriptToolTask: true,
        TranscriptToolShell: true, TranscriptSessionEvent: true, TranscriptToolWorktree: true,
        TranscriptSessionNext: true, TranscriptSessionChapters: true
      }
    }
  })
  await flushPromises()
  const select = wrapper.getComponent({ name: 'UiSettingsSelect' })
  expect(wrapper.getComponent(TranscriptFrame).props('view')).toBe('focus')
  for (const value of ['normal', 'thinking', 'verbose', '']) {
    select.vm.$emit('update:modelValue', value)
    await flushPromises()
    const frame = wrapper.getComponent(TranscriptFrame)
    expect(frame.props('view')).toBe(value || 'focus')
    expect(frame.find('[data-cluster]').exists()).toBe(value === 'normal')
    expect(frame.findAll('[data-command]')).toHaveLength(['thinking', 'verbose'].includes(value) ? 2 : 0)
    expect(frame.findAll('[data-verbose="true"]')).toHaveLength(value === 'verbose' ? 2 : 0)
    expect(frame.find('transcript-message-actions-stub').exists()).toBe(false)
    expect(frame.text()).toContain('README.md has uncommitted changes.')
  }
  expect(add).not.toHaveBeenCalled()
  personal.value = 'verbose'
  await wrapper.setProps({ server: true })
  expect(wrapper.getComponent(TranscriptFrame).props('view')).toBe('focus')
})
