import { computed, ref, shallowRef, watch } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { ComputerAccessItem, DemoSkillReviewItem } from '~/lib/session/types'
import { tt } from '~~/modules/locales/runtime'
import { isDesktop } from '~~/modules/platform/desktop'

type Request<T = ComputerAccessItem | DemoSkillReviewItem> = { sessionId: string, item: T }

function useDeviceRequest(props: Request, actions: {
  reset: () => void
  canConfirm: () => boolean
  answer: (confirm: boolean) => Promise<void>
}) {
  const sessions = useSessionStore()
  const createSubmission = () => useFormSubmission(() => actions.answer(true))
  const submission = shallowRef(createSubmission())
  const remote = computed<boolean>(() => !!sessions.sessions[props.sessionId]?.meta.remote)
  watch([() => props.sessionId, () => props.item.id], () => {
    // A recycled card must not inherit a lock or error from the previous request.
    submission.value = createSubmission()
    actions.reset()
  })

  function respond(confirm: boolean) {
    if (props.item.state !== 'pending' || remote.value || (confirm && !actions.canConfirm())) return
    return confirm ? submission.value.submit() : submission.value.run(() => actions.answer(false))
  }

  return computed(() => ({
    pending: props.item.state === 'pending',
    sending: submission.value.pending.value,
    error: submission.value.error.value,
    disabled: !actions.canConfirm(),
    remote: remote.value,
    respond
  }))
}

/** The display state and guarded commands shared by device approval cards. */
export type DeviceDecision = ReturnType<typeof useDeviceRequest>['value']

/**
 * @param props The session and application access request displayed in the transcript.
 * @returns The selected application IDs, desktop link availability and decision.
 */
export function useComputerAccess(props: Request<ComputerAccessItem>) {
  const device = useDeviceStore()
  const allApps = () => new Set(props.item.apps.map(app => app.id))
  const chosen = ref<Set<string>>(allApps())
  const decision = useDeviceRequest(props, {
    reset() {
      chosen.value = allApps()
    },
    canConfirm: () => chosen.value.size > 0,
    answer: allow => device.respondToComputerAccess(props.sessionId, props.item.id, allow ? [...chosen.value] : [])
  })

  return { chosen, desktop: isDesktop(), decision }
}

/**
 * @param props The session and recorded skill awaiting review.
 * @returns A detached draft, its available destinations and the save or discard decision.
 */
export function useSkillReview(props: Request<DemoSkillReviewItem>) {
  const device = useDeviceStore()
  const scopes = computed(() => (['project', 'personal'] as const).filter(key => props.item.paths[key]).map(value => ({
    value,
    label: value === 'project' ? tt('This project') : tt('My skills')
  })))

  function createDraft() {
    const { content, scope, paths } = props.item
    return { content, scope: paths[scope] ? scope : scope === 'project' ? 'personal' : 'project', note: '' }
  }

  const form = ref<ReturnType<typeof createDraft>>(createDraft())
  const scope = computed<DemoSkillReviewItem['scope']>(() => form.value.scope === 'personal' ? 'personal' : 'project')
  const decision = useDeviceRequest(props, {
    reset() {
      form.value = createDraft()
    },
    canConfirm: () => !!form.value.content.trim() && scopes.value.length > 0,
    answer: save => device.respondToDemoSkillReview(props.sessionId, props.item.id, { ...form.value, scope: scope.value, save })
  })

  return { form, scope, scopes, decision }
}
