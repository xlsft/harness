import { computed, reactive, ref, watch, type Ref } from 'vue'
import { useFolderPicker } from '~/composables/platform/useFolderPicker'
import { parseEnv } from '~/lib/environment/dotenv'
import { EnvironmentParseError, type EnvLineError, type EnvironmentDraft, type EnvironmentFolder, type EnvironmentView } from '~/lib/environment/types'
import { errorText } from '~/lib/error'
import type { SessionMeta } from '~/lib/session/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useEnvironmentStore } from '~/stores/environment.store'
import { basename } from '~/utils/format'
import type { UiSelectOption } from '~~/modules/ui/types'

type Folder = Omit<EnvironmentFolder, 'gitBranch'> & { branches?: UiSelectOption[] }

type Draft = Pick<EnvironmentView, 'folder' | 'readOnly' | 'name' | 'env'> & { folders: Folder[] }

/**
 * Edit one session's folder environment. Each opening owns its draft and branch choices.
 * @param open Modal visibility.
 * @param meta Current session and primary folder.
 * @param saved Notify the caller how many sessions received the submitted environment.
 * @returns The editor state, validation results, folder actions and save command.
 */
export function useEnvironmentForm(open: Ref<boolean>, meta: () => Pick<SessionMeta, 'id' | 'cwd' | 'remote'>, saved: (count: number) => void) {
  const environment = useEnvironmentStore()
  const connection = useConnectionStore()
  const draft = ref<Draft>()
  const state = ref<{ loading?: boolean, saving?: boolean, error?: string, serverErrors?: EnvLineError[] }>({})
  const screen = ref<'main' | 'env'>('main')
  const { browsing, pick } = useFolderPicker(() => draft.value?.folder, addFolder)

  async function loadBranches(row: Folder) {
    try {
      const { current, branches } = await environment.listBranches(row.path)
      // An explicit pin stays distinct from following HEAD, even when both resolve to the same branch.
      const pins = new Set(branches.map(branch => branch.name))
      pins.delete(current)
      if (row.baseRef) pins.add(row.baseRef)
      // A removed row cannot publish choices to a replacement at the same path.
      row.branches = [
        { value: '', label: current || 'current', hint: 'default' },
        ...Array.from(pins, name => ({ value: name, label: name }))
      ]
    } catch {
      // Folders outside repositories remain editable without a branch selector.
      row.branches = []
    }
  }

  function createFolder(path: string, worktree = false, baseRef = '', exists = true) {
    const row = reactive<Folder>({ path, worktree, baseRef, exists })
    void loadBranches(row)
    return row
  }

  function addFolder(path: string) {
    const form = draft.value
    if (!form || form.readOnly || !path || form.folders.some(row => row.path === path)) return
    form.folders.push(createFolder(path))
  }

  function removeFolder(path: string) {
    const form = draft.value
    if (form && path !== form.folder) form.folders = form.folders.filter(row => row.path !== path)
  }

  async function browse() {
    const current = state.value
    try {
      await pick()
    } catch (cause) {
      current.error = errorText(cause)
    }
  }

  const parsed = computed(() => parseEnv(draft.value?.env ?? ''))
  const envErrors = computed(() => state.value.serverErrors ?? parsed.value.errors)
  const varCount = computed<number>(() => parsed.value.vars.length)
  watch(() => draft.value?.env, () => {
    state.value.serverErrors = undefined
  }, { flush: 'sync' })

  // Only editable fields invalidate the snapshot. Branch suggestions may arrive during a save.
  const request = computed<EnvironmentDraft | undefined>(() => {
    const form = draft.value
    if (!form || form.readOnly) return
    const [primary, ...additional] = form.folders
    if (!primary) return
    return {
      folder: form.folder,
      name: form.name.trim(),
      worktree: primary.worktree,
      baseRef: primary.baseRef,
      additionalFolders: additional.map(({ path, worktree, baseRef }) => ({ path, worktree, baseRef })),
      env: form.env
    }
  })

  async function save() {
    const current = state.value
    const submitted = request.value
    if (!submitted || current.saving) return
    if (envErrors.value.length) {
      screen.value = 'env'
      return
    }
    current.saving = true
    current.error = undefined
    try {
      const result = await environment.update(submitted, { sessionId: meta().id })
      if (state.value !== current || request.value !== submitted) return
      saved(result.appliedSessionIds.length)
      open.value = false
    } catch (cause) {
      if (state.value !== current) return
      if (cause instanceof EnvironmentParseError) {
        if (draft.value?.env !== submitted.env) return
        current.serverErrors = cause.errors
        screen.value = 'env'
      } else current.error = errorText(cause)
    } finally {
      current.saving = false
    }
  }

  watch([open, () => connection.version, () => meta().id, () => meta().cwd, () => meta().remote], async ([visible, version, id], _, cleanup) => {
    if (!visible) return
    screen.value = 'main'
    state.value = { loading: true }
    const current = state.value
    cleanup(() => {
      draft.value = undefined
      state.value = {}
    })
    if (!version) return
    try {
      const view = await environment.load(id)
      if (state.value !== current) return
      draft.value = {
        folder: view.folder,
        readOnly: view.readOnly,
        name: view.name || basename(view.folder),
        env: view.env,
        folders: view.readOnly
          ? []
          : [
              createFolder(view.folder, view.worktree, view.baseRef),
              ...view.additionalFolders.map(folder => createFolder(folder.path, folder.worktree, folder.baseRef, folder.exists))
            ]
      }
    } catch (cause) {
      current.error = errorText(cause)
    } finally {
      current.loading = false
    }
  }, { immediate: true, flush: 'sync' })

  return { draft, state, screen, browsing, browse, addFolder, removeFolder, envErrors, varCount, save }
}
