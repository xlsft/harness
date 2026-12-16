import { computed, ref, shallowRef, watch } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import type { HostView, MoveCheck, MoveOptions } from '~/lib/hosts/types'
import { useConnectionStore } from '~/stores/connection.store'
import { tt } from '~~/modules/locales/runtime'

function createDraft(): MoveOptions {
  return { message: '', stopTurn: false, openPullRequest: false }
}

/**
 * Bind a move preview and the submitted options to one session and destination.
 * @returns Dialog state, eligible machines and the command guarded by the latest host check.
 */
export function useSessionMove() {
  const sessionId = useMoveSession()
  const connection = useConnectionStore()
  const sessions = useSessionStore()
  const machines = useHostsStore()
  const toast = useToast()
  const hosts = shallowRef<HostView[]>([])
  const host = ref<string>('')
  const check = shallowRef<MoveCheck>()
  const draft = ref<MoveOptions>(createDraft())
  const error = ref<string>()
  const { run, busy } = useConnectionActions(() => sessionId.value, (_, message) => {
    error.value = message
  })

  const open = computed<boolean>({
    get: () => !!sessionId.value,
    set: (value) => {
      if (!value) sessionId.value = ''
    }
  })
  const session = computed(() => sessions.sessions[sessionId.value])
  const checking = computed<boolean>(() => busy('check'))
  // Closing the dialog retires its feedback but cannot cancel an accepted move.
  const { pending: moving, run: submit } = useSubmissionLock()
  const canMove = computed<boolean>(() => !!check.value?.ok && !moving.value && (!check.value.working || draft.value.stopTurn))

  watch(() => connection.version, () => {
    sessionId.value = ''
  }, { flush: 'sync' })

  watch(sessionId, (id) => {
    hosts.value = []
    host.value = ''
    draft.value = createDraft()
    error.value = undefined
    if (!id) return
    void run('directory', async (signal) => {
      const rows = await machines.list()
      if (signal.aborted) return
      hosts.value = rows
      host.value = (rows.find(row => !row.unavailableReason) ?? rows[0])?.id ?? ''
      if (!host.value) error.value = tt('You have no always-on machine. Add one in Settings → Always-on machines.')
    })
  }, { immediate: true, flush: 'sync' })

  watch(host, (destination) => {
    check.value = undefined
    error.value = undefined
    if (!destination) return
    void run('check', async (signal) => {
      const result = await machines.checkMove(sessionId.value, destination)
      if (!signal.aborted && host.value === destination) check.value = result
    })
  }, { flush: 'sync' })

  function move() {
    if (!canMove.value) return
    error.value = undefined
    return submit(() => run('move', async (signal) => {
      const options = { ...draft.value, message: draft.value.message.trim() }
      const moved = await machines.move(sessionId.value, host.value, options)
      if (signal.aborted) return
      toast.add({ title: tt('Moved to {0}', [moved.hostName]), description: tt('It goes on there, on {0}. This copy is read-only.', [moved.branch]) })
      open.value = false
    }))
  }

  return { open, session, hosts, host, check, checking, moving, draft, error, canMove, move }
}
