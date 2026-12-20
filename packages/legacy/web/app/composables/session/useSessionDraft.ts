import { computed, onMounted, watch } from 'vue'
import { useSessionFolder } from './useSessionFolder'
import { useSessionLaunch } from './useSessionLaunch'
import { useSessionOptions } from './useSessionOptions'
import { useSessionPrompt } from './useSessionPrompt'
import { cloudInstanceId } from '~/lib/ssh'
import { errorText } from '~/lib/error'
import type { SessionState } from '~/lib/session/types'
import { useIssuesStore } from '~/stores/issues.store'
import { useSshStore } from '~/stores/ssh.store'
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
  const ssh = useSshStore()
  const issues = useIssuesStore()
  const route = useRoute()
  const toast = useToast()
  const forkOf = computed<SessionState | undefined>(() => typeof route.query.fork === 'string' ? store.sessions[route.query.fork] : undefined)
  const initial = route.query.cwd === undefined && !ssh.host ? ideHost()?.folder ?? '' : newSessionFolder(route.query)
  const folder = useSessionFolder(initial, browse)
  const options = useSessionOptions(() => !!forkOf.value, () => !!cloudInstanceId(ssh.host?.hostId))
  const prompt = useSessionPrompt(() => route.query.draft)
  const launch = useSessionLaunch()
  let issue: PreparedIssue | undefined
  const { cwd, baseRef, fromPr } = folder
  const { worktree } = options
  const { text, files, focusEnd } = prompt
  const canUseWorktree = computed<boolean>(() => !!cwd.value && !options.noWorktree.value)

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

  async function linkIssue(source: PreparedIssue, sessionId: string, inWorktree: boolean) {
    if (source.connection !== issues.connection) return
    try {
      await issues.linkSession(source.id, sessionId, inWorktree ? source.branch : '')
    } catch {
      // The session already exists. A failed backlink must not prevent its first message.
    }
  }

  function start() {
    const original = text.value
    const message = original.trim()
    if (!launch.resume.value && !message && !files.value.length) return
    const inWorktree = canUseWorktree.value && worktree.value
    return launch.submit(() => {
      folder.cancelPicker()
      const submitted = [...files.value]
      function accept() {
        if (text.value === original) text.value = ''
        files.value = files.value.filter(file => !submitted.includes(file))
      }
      const source = issue?.connection === issues.connection ? issue : undefined
      const pullRequest = fromPr.value.trim()
      const branch = pullRequest ? { baseRef: '', fromPr: pullRequest } : { baseRef: baseRef.value, branch: source?.branch }
      const { request, remember } = options.prepareLocal(cwd.value, inWorktree ? branch : undefined)
      return launch.startLocal({ ...request, forkOf: forkOf.value?.meta.id }, message, submitted, (id) => {
        remember()
        folder.remember(request.cwd)
        if (source) void linkIssue(source, id, inWorktree)
        accept()
      })
    })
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
      const prepared = await issues.prepareIssueSession({ cardId: id })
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
    if (!route.query.new) return
    choose(newSessionFolder(route.query))
  })

  onMounted(async () => {
    options.restore()
    await folder.load()
    focusEnd()
    prompt.takeLinkDraft()
  })

  return { folder, options, prompt, launch, forkOf, canUseWorktree, choose, browse, start, startInPlace }
}
