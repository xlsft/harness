// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ScheduledModal from '~/components/scheduled/Modal.vue'
import { emptyScheduleDraft } from '~/lib/schedule/types'
import { tt } from '~~/modules/locales/runtime'
import UiSettingsRow from '../modules/ui/components/layout/settings-row/SettingsRow.vue'
import UiModal from '../modules/ui/components/overlay/modal/Modal.vue'
import UiInput from '../modules/ui/components/form/input/Input.vue'
import UiNotice from '../modules/ui/components/feedback/notice/Notice.vue'

const save = vi.fn()
vi.mock('~/stores/schedule.store', () => ({ useScheduleStore: () => ({ save }) }))

afterEach(() => vi.unstubAllGlobals())

it('keeps the edited draft on failure and retries with the selected time', async () => {
  for (const [name, value] of Object.entries({ computed, ref, watch, tt })) vi.stubGlobal(name, value)
  const draft = emptyScheduleDraft()
  const wrapper = mount(ScheduledModal, {
    props: { draft, folders: [], hosts: [], modes: [] },
    global: {
      mocks: { tt },
      components: { UiSettingsRow, UiModal, UiInput, UiNotice },
      stubs: { teleport: true, UiButton: true, UiIconButton: true, UiSelect: true, UiToggle: true, UiIcon: true }
    }
  })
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
