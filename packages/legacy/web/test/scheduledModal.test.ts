// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ScheduledModal from '~/components/scheduled/Modal.vue'
import { emptyScheduleDraft, type ScheduleDraft } from '~/lib/schedule/types'
import { tt } from '~~/modules/locales/runtime'
import UiField from '~~/modules/ui/components/form/field/Field.vue'
import UiTextarea from '~~/modules/ui/components/form/textarea/Textarea.vue'
import UiDisclosureRow from '~~/modules/ui/components/layout/disclosure-row/DisclosureRow.vue'
import UiSettingsToggle from '~~/modules/ui/components/layout/settings-toggle/SettingsToggle.vue'
import UiModal from '~~/modules/ui/components/overlay/modal/Modal.vue'
import UiInput from '~~/modules/ui/components/form/input/Input.vue'
import UiNotice from '~~/modules/ui/components/feedback/notice/Notice.vue'

const save = vi.fn<(draft: ScheduleDraft) => Promise<void>>().mockResolvedValue(undefined)
const schedules = { save, connection: 1, folders: [{ path: '/repo' }], hosts: [{ id: 'h', name: 'Home' }] }
vi.mock('~/stores/schedule.store', () => ({ useScheduleStore: () => schedules }))

afterEach(() => vi.unstubAllGlobals())

function setup(cwd = '') {
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const draft = emptyScheduleDraft(cwd)
  const wrapper = mount(ScheduledModal, {
    props: { draft },
    global: {
      mocks: { tt },
      components: { UiField, UiTextarea, UiDisclosureRow, UiSettingsToggle, UiModal, UiInput, UiNotice },
      stubs: { UiSettingsSelect: true, teleport: true, UiButton: true, UiIconButton: true, UiSelect: true, UiIcon: true }
    }
  })
  return { wrapper, draft }
}

it('keeps the edited draft on failure and retries with the selected time', async () => {
  const { wrapper, draft } = setup()
  await wrapper.get('input[type=text]').setValue('Morning')
  await wrapper.get('input[type=time]').setValue('07:15')
  await wrapper.get('textarea').setValue('Prepare the report')
  save.mockRejectedValueOnce(new Error('Offline'))
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(wrapper.get('[role=alert]').text()).toContain('Offline')
  expect(wrapper.get('input[type=text]').element).toMatchObject({ value: 'Morning' })
  expect(draft.name).toBe('')
  expect(wrapper.emitted('saved')).toBeUndefined()
  await wrapper.get('form').trigger('submit')
  await flushPromises()
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Morning', cron: '15 7 * * 1-5', prompt: 'Prepare the report' }))
  expect(wrapper.emitted('saved')).toHaveLength(1)
  wrapper.unmount()
})

it('keeps the save bound to its original connection during a server switch', async () => {
  const { wrapper } = setup()
  const pending = Promise.withResolvers<undefined>()
  save.mockClear().mockReturnValueOnce(pending.promise)
  await wrapper.get('textarea').setValue('Prepare the report')
  await wrapper.get('form').trigger('submit')
  await wrapper.get('form').trigger('submit')
  expect(save).toHaveBeenCalledOnce()
  expect(wrapper.get('.dialog-body').attributes('inert')).toBeDefined()
  wrapper.getComponent(UiModal).vm.$emit('dismiss', 'escape')
  wrapper.getComponent(UiModal).vm.$emit('dismiss', 'backdrop')
  await flushPromises()
  expect(wrapper.getComponent(UiModal).props('open')).toBe(true)
  schedules.connection++
  pending.resolve(undefined)
  await flushPromises()
  expect(wrapper.emitted('saved')).toBeUndefined()
  wrapper.unmount()
})

it('submits a time edit from the same event turn', async () => {
  const { wrapper } = setup()
  await wrapper.get('textarea').setValue('Prepare the report')
  let submitted = ''
  save.mockImplementationOnce(async (draft) => {
    submitted = draft.cron
  })
  await Promise.all([wrapper.get('input[type=time]').setValue('17:22'), wrapper.get('form').trigger('submit')])
  await flushPromises()
  expect(submitted).toBe('22 17 * * 1-5')
  wrapper.unmount()
})

it('retains the original folder and advanced settings across disclosure changes', async () => {
  const { wrapper, draft } = setup('/archived')
  const disclosure = wrapper.get('button[aria-expanded]')
  await disclosure.trigger('click')
  const rows = wrapper.findAllComponents({ name: 'UiSettingsSelect' })
  expect(rows.map(row => row.attributes('label'))).toEqual(['Folder', 'Permissions', 'While its machine is away'])
  const worktree = '[role="switch"][aria-label="Each run on its own copy of the repository"]'
  await wrapper.get(worktree).trigger('click')
  await disclosure.trigger('click')
  await disclosure.trigger('click')
  expect(wrapper.get(worktree).attributes('aria-checked')).toBe('true')
  expect(draft.worktree).toBe(false)
  await wrapper.get('textarea').setValue('Prepare the report')
  await wrapper.get('form').trigger('submit')
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ cwd: '/archived', worktree: true }))
  wrapper.unmount()
})
