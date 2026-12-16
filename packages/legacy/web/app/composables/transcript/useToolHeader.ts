import { computed } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { errorText } from '~/lib/error'
import type { ToolItem } from '~/lib/session/types'
import { bashLabel, isEditTool, toolMeta } from '~/utils/tools'
import { tt } from '~~/modules/locales/runtime'

/**
 * Share running command actions and labels between grouped and standalone calls.
 * @param props The current tool and the session where it started.
 * @param compact Use the shorter timing and exit labels in a group.
 * @returns Header metadata and actions scoped to the call.
 */
export function useToolHeader(props: { tool: ToolItem, sessionId: string }, compact = false) {
  const sessions = useSessionStore()
  const tasks = useTasksStore()
  const toast = useToast()
  const now = useNow()
  const { pending, run } = useSubmissionLock()
  const agent = computed<boolean>(() => props.tool.name === 'Task' || props.tool.name === 'Agent')
  const edit = computed<boolean>(() => isEditTool(props.tool.name))
  const isBash = computed<boolean>(() => props.tool.name === 'Bash')
  const label = computed(() => bashLabel(props.tool))
  const meta = computed(() => toolMeta(props.tool, now.value, compact))
  const canBackground = computed<boolean>(() => isBash.value && props.tool.status === 'running' && !sessions.sessions[props.sessionId]?.meta.remote)

  function toBackground() {
    if (!canBackground.value) return
    return run(async () => {
      try {
        await tasks.backgroundTool(props.sessionId, props.tool.id)
      } catch (cause) {
        toast.add({ title: tt('Could not move it to the background'), description: errorText(cause), color: 'error' })
      }
    })
  }

  return { agent, edit, isBash, label, meta, canBackground, pending, toBackground, stop: () => sessions.interrupt(props.sessionId) }
}
