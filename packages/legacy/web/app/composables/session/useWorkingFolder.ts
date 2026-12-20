import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { isBusyStatus } from '~/lib/session/turnState'
import { errorText } from '~/lib/error'
import type { SessionMeta } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnvironmentStore } from '~/stores/environment.store'
import { basename } from '~/utils/format'
import { isDesktop, pickFolder } from '~~/modules/platform/desktop'

type Action = 'change' | 'add'

/**
 * Binds a native or in-app folder choice to the session that requested it.
 * @param meta Current session identity and working directory.
 * @returns Folder commands, pending state and visibility of the in-app browser.
 */
export function useWorkingFolder(meta: () => Pick<SessionMeta, 'id' | 'cwd' | 'remote' | 'status'>) {
  const environment = useEnvironmentStore()
  const connection = useConnectionStore()
  const toast = useToast()
  const request = shallowRef<{ id: string, action: Action, phase: 'native' | 'browse' | 'saving' }>()

  const busy = computed(() => isBusyStatus(meta().status))
  const methods = {
    cancel() {
      request.value = undefined
    },
    async pick(action: Action, path?: string) {
      if (request.value || !connection.version || meta().remote || (action === 'change' && busy.value)) return
      const intent = { id: meta().id, action }
      if (path) return methods.save(intent, path)
      if (!isDesktop()) {
        request.value = { ...intent, phase: 'browse' }
        return
      }
      const picker = { ...intent, phase: 'native' } as const
      request.value = picker
      try {
        const selected = await pickFolder(meta().cwd)
        if (request.value !== picker) return
        if (selected) return methods.save(intent, selected)
        methods.cancel()
      } catch (error) {
        if (request.value !== picker) return
        methods.cancel()
        methods.report(action, error)
      }
    },
    choose(path: string) {
      const current = request.value
      if (current?.phase !== 'browse') return
      if (!path) return methods.cancel()
      return methods.save(current, path)
    },
    async save({ id, action }: { id: string, action: Action }, path: string) {
      const saving = { id, action, phase: 'saving' } as const
      request.value = saving
      try {
        if (action === 'change') {
          await environment.changeFolder(id, path)
        } else {
          await environment.addDirectory(id, path)
          if (request.value === saving) {
            toast.add({ title: tt('Folder added'), description: `${basename(path)} is a working directory of this session now.`, color: 'neutral' })
          }
        }
      } catch (error) {
        if (request.value === saving) methods.report(action, error)
      } finally {
        if (request.value === saving) methods.cancel()
      }
    },
    report(action: Action, error: unknown) {
      toast.add({
        title: action === 'change' ? tt('Could not change the folder') : tt('Could not add the folder'),
        description: errorText(error),
        color: 'error'
      })
    }
  }

  const browsing = computed<boolean>({
    get: () => request.value?.phase === 'browse',
    set: (open) => {
      if (!open && request.value?.phase === 'browse') methods.cancel()
    }
  })
  const pending = computed<boolean>(() => !!request.value)

  watch([() => meta().id, () => meta().remote, () => connection.version], methods.cancel, { flush: 'sync' })
  watch(() => meta().cwd, () => {
    // A successful move reopens the same session with the new working directory.
    if (request.value?.phase !== 'saving') methods.cancel()
  }, { flush: 'sync' })
  onScopeDispose(methods.cancel)

  watch(busy, (working) => {
    if (working && request.value?.action === 'change' && request.value.phase !== 'saving') methods.cancel()
  }, { flush: 'sync' })
  const changeDisabled = computed(() => pending.value || busy.value)
  return { browsing, pending, changeDisabled, pick: methods.pick, choose: methods.choose }
}
