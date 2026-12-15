import { computed, onMounted, watch } from 'vue'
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

type PreparedIssue = { id: string, branch: string, connection: number }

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
  let issue: PreparedIssue | undefined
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

  async function linkIssue(source: PreparedIssue, sessionId: string, inWorktree: boolean) {
    if (source.connection !== issues.connection) return
    try {
      await issues.linkSession(source.id, sessionId, inWorktree ? source.branch : '')
    } catch {
      // The session already exists. A failed backlink must not prevent its first message.
    }
  }

  async function startLocal(message: string, signal: AbortSignal) {
    const source = issue?.connection === issues.connection ? issue : undefined
    // Read files before creating a session so an unreadable file leaves no empty session behind.
    const attachments = await readAttachments(files.value)
    if (signal.aborted) return
    const inWorktree = usingWorktree.value
    const pullRequest = fromPr.value.trim()
    const branch = pullRequest ? { baseRef: '', fromPr: pullRequest } : { baseRef: baseRef.value, branch: source?.branch }
    const id = await store.createSession({
      cwd: cwd.value,
      model: model.value,
      forkOf: forkOf.value?.meta.id,
      ...options.resolveChoice(inWorktree ? branch : undefined)
    })
    options.remember(!!cwd.value)
    folder.remember(cwd.value)
    if (source) void linkIssue(source, id, inWorktree)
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

  watch([() => route.query.issue, () => issues.connection], async ([id, connection], _, cleanup) => {
    if (issue?.id !== id) issue = undefined
    // Reconnecting must not overwrite edits made after the initial issue was prepared.
    if (issue || !connection || typeof id !== 'string') return
    let current = true
    cleanup(() => {
      current = false
    })
    try {
      const prepared = await issues.prepareSession(id)
      if (!current || !prepared) return
      issue = { id, branch: prepared.branch, connection }
      if (prepared.folder) choose(prepared.folder)
      worktree.value = !!prepared.folder
      text.value = prepared.prompt
    } catch (cause) {
      if (current) launch.error.value = errorText(cause)
    }
  }, { immediate: true, flush: 'sync' })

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
