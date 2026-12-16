import { computed, ref, watch } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { cronOfSimple, simpleOfCron, type ScheduleDraft } from '~/lib/schedule/types'
import { useScheduleStore } from '~/stores/schedule.store'
import { tt } from '~~/modules/locales/runtime'
import type { UiSelectOption } from '~~/modules/ui/types'

/**
 * @param initial Detached starting values for a new, template or existing task.
 * @param saved Refresh the owning list after a successful save on the original connection.
 * @returns The local draft, trigger controls, editor choices and submission state.
 */
export function useScheduleForm(initial: ScheduleDraft, saved: () => void) {
  const schedules = useScheduleStore()
  const connection = schedules.connection
  const draft = ref<ScheduleDraft>({ ...initial })
  const shown = ref<boolean>(true)
  const simple = simpleOfCron(initial.cron)
  const timing = ref({
    frequency: simple.frequency,
    time: simple.time,
    minute: simple.time.slice(3),
    weekday: String(simple.weekday)
  })

  const modes = [
    { value: '', label: tt('As in settings') },
    { value: 'default', label: tt('Ask for everything') },
    { value: 'acceptEdits', label: tt('Accept edits') },
    { value: 'auto', label: tt('Auto') },
    { value: 'plan', label: tt('Plan only') },
    { value: 'dontAsk', label: tt('Refuse what would ask') },
    { value: 'bypassPermissions', label: tt('Skip permission checks') }
  ]

  const hosts = computed<UiSelectOption[]>(() => [
    { value: '', label: tt('Wait for it') },
    ...schedules.hosts.map(h => ({ value: h.id, label: tt('Run on {0}', [h.name]) }))
  ])
  const folders = computed<UiSelectOption[]>(() => {
    const paths = new Set(schedules.folders.map(f => f.path))
    if (initial.cwd) paths.add(initial.cwd)
    return [{ value: '', label: tt('No folder') }, ...[...paths].map(path => ({ value: path, label: path }))]
  })

  // A submit can occur in the same turn as the last trigger input.
  watch(timing, ({ frequency, time, minute, weekday }) => {
    if (frequency === 'custom') return
    const clock = frequency === 'hourly' ? `00:${minute.padStart(2, '0')}` : time
    draft.value.cron = cronOfSimple({ frequency, time: clock, weekday: Number(weekday) })
  }, { deep: true, flush: 'sync' })

  const valid = computed<boolean>(() => shown.value && connection === schedules.connection && !!draft.value.prompt.trim())
  const { submit, pending, error } = useFormSubmission(async () => {
    if (!valid.value) return
    await schedules.save({ ...draft.value })
    if (connection !== schedules.connection) return
    shown.value = false
    saved()
  })

  return { draft, shown, timing, modes, hosts, folders, valid, submit, pending, error }
}
