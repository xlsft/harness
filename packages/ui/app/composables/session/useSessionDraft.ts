import { computed, onMounted, ref, watch } from 'vue'
import { useSessionFolder } from './useSessionFolder'
import { useSessionHost } from './useSessionHost'
import { useSessionLaunch } from './useSessionLaunch'
import { useSessionOptions } from './useSessionOptions'
import { useSessionPrompt } from './useSessionPrompt'
import { errorText } from '~/lib/error'
import { readAttachments } from '~/lib/session/attachments'
import type { SessionState } from '~/lib/session/types'
import { useIssuesStore } from '~/stores/issues.store'
import { useSessionStore } from '~/stores/session.store'
import { newSessionFolder } from '~/utils/composer'
import { tt } from '~~/modules/locales/runtime'
import { ideHost } from '~~/modules/platform/ide'

/**
 * Compose the editable choices for a session until a destination accepts the first prompt.
 * @param closeMenu Dismiss the active menu when a folder is chosen or the picker opens.
 * @returns The draft sections and actions shared by the creation card and footer.
 */
export function useSessionDraft(closeMenu: () => void) {
  const store = useSessionStore()
  const issues = useIssuesStore()
  const route = useRoute()
  const toast = useToast()
  const forkOf = computed<SessionState | undefined>(() => typeof route.query.fork === 'string' ? store.sessions[route.query.fork] : undefined)
  const folder = useSessionFolder(newSessionFolder(route.query) || (ideHost()?.folder ?? ''), browse)
  const options = useSessionOptions(() => !!forkOf.value)
  const prompt = useSessionPrompt(() => route.query.draft)
  const launch = useSessionLaunch(prompt.text)
  const destination = useSessionHost()
  const issue = ref<{ id: string, branch: string }>()
  const { cwd, baseRef, fromPr } = folder
  const { model, mode, serverEffort, worktree } = options
  const { text, files, focusEnd } = prompt
  const usingWorktree = computed<boolean>(() => !!cwd.value && worktree.value)

  function choose(path: string) {
    folder.select(path)
    closeMenu()
    focusEnd()
  }

  async function browse() {
    closeMenu()
    try {
      if (await folder.pick()) focusEnd()
    } catch {
      toast.add({ title: tt('Could not open this folder'), color: 'error' })
    }
  }

  function pickHost(id: string) {
    folder.cancelPicker()
    destination.host.value = id
    launch.error.value = ''
  }

  async function prepareIssue(id: string, connection: number) {
    try {
      const prepared = await issues.prepareSession(id)
      if (!prepared || route.query.issue !== id || connection !== issues.connection) return
      issue.value = { id, branch: prepared.branch }
      if (prepared.folder) choose(prepared.folder)
      worktree.value = !!prepared.folder
      text.value = prepared.prompt
    } catch (cause) {
      launch.error.value = errorText(cause)
    }
  }

  async function linkIssue(sessionId: string) {
    if (!issue.value || !issues.connection) return
    try {
      await issues.linkSession(issue.value.id, sessionId, usingWorktree.value ? issue.value.branch : '')
    } catch {
      // The session already exists. A failed backlink must not prevent its first message.
    }
  }

  async function startLocal(message: string, signal: AbortSignal) {
    // Read files before creating a session so an unreadable file leaves no empty session behind.
    const attachments = await readAttachments(files.value)
    if (signal.aborted) return
    const pullRequest = fromPr.value.trim()
    const branch = pullRequest ? { baseRef: '', fromPr: pullRequest } : { baseRef: baseRef.value, branch: issue.value?.branch }
    const id = await store.createSession({
      cwd: cwd.value,
      model: model.value,
      forkOf: forkOf.value?.meta.id,
      ...options.resolveChoice(usingWorktree.value ? branch : undefined)
    })
    options.remember(!!cwd.value)
    folder.remember(cwd.value)
    void linkIssue(id)
    text.value = ''
    files.value = []
    await launch.sendFirst(id, message, attachments)
  }

  function start() {
    const message = text.value.trim()
    if (!message && !files.value.length) return
    return launch.submit((signal) => {
      folder.cancelPicker()
      if (!destination.host.value) return startLocal(message, signal)
      return launch.startHosted({
        ...destination.draft.value,
        prompt: message,
        model: model.value,
        effort: serverEffort.value,
        permissionMode: mode.value
      })
    }, () => usingWorktree.value && !destination.host.value)
  }

  function startInPlace() {
    worktree.value = false
    return start()
  }

  watch([() => route.query.issue, () => issues.connection], ([id, connection]) => {
    if (connection && typeof id === 'string' && issue.value?.id !== id) void prepareIssue(id, connection)
  }, { immediate: true })

  watch(() => route.query.cwd, () => {
    if (route.query.new) choose(newSessionFolder(route.query))
  })

  onMounted(async () => {
    options.restore()
    await Promise.all([folder.load(), destination.load()])
    focusEnd()
    prompt.takeLinkDraft()
  })

  return { folder, options, prompt, launch, destination, forkOf, choose, browse, pickHost, start, startInPlace }
}
