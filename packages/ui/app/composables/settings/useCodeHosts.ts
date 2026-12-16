import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import type { CliView, ConnectionView, GitLabConnectionInput, UserConnectionView, VcsApi } from '~/lib/vcs/types'
import { tt } from '~~/modules/locales/runtime'
import { useConnectionStore } from '~/stores/connection.store'
import { useCodeHostAuthorization } from './useConnectionAuthorization'

const GITLAB_EMPTY_DRAFT = { name: '', clientId: '', clientSecret: '', webhookSecret: '', accessToken: '', allowPrivateNetwork: false }

type Group = 'clis' | 'accounts'

/** @returns Independent CLI and account reads, browser authorization and shared connection editors. */
export function useCodeHosts() {
  const vcs = useVcsStore()
  const users = useUsersStore()
  const connection = useConnectionStore()
  const clis = shallowRef<CliView[]>([])
  const accounts = shallowRef<UserConnectionView[]>([])
  const connections = shallowRef<ConnectionView[]>([])
  const isAdmin = ref<boolean>(false)
  const error = ref<string>('')
  const loaded = ref<Partial<Record<Group, boolean>>>({})
  const open = ref<Partial<Record<'github' | 'gitlab', boolean>>>({})
  const gitlab = ref<Required<GitLabConnectionInput>>({ baseUrl: 'https://gitlab.com', ...GITLAB_EMPTY_DRAFT })
  const github = ref<Parameters<VcsApi['gitHubManifest']>[0]>({ baseUrl: 'https://github.com', organization: '', appName: '' })
  const authorization = useCodeHostAuthorization(refresh, error)
  const { run, busy } = useConnectionActions(() => connection.version, (id, message) => {
    if (id === 'change' || !error.value) error.value = message
  })
  const pending = computed<boolean>(() => busy('change'))

  function load(group: Group, read: (signal: AbortSignal) => Promise<void>) {
    return run(group, async (signal) => {
      try {
        await read(signal)
      } finally {
        if (!signal.aborted) loaded.value[group] = true
      }
    })
  }

  async function refresh() {
    if (!vcs.connected) return
    error.value = ''
    await Promise.all([
      load('clis', async (signal) => {
        const tools = await vcs.clis()
        if (!signal.aborted) clis.value = tools
      }),
      load('accounts', async (signal) => {
        // A failed role lookup still allows the personal directory to render.
        const [rows, admin] = await Promise.all([vcs.userConnections(), users.isAdmin().catch(() => false)])
        if (signal.aborted) return
        accounts.value = rows
        isAdmin.value = admin
        const global = admin ? await vcs.connections() : []
        if (!signal.aborted) connections.value = global
      })
    ])
  }

  async function change(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.value) return
    await run('change', async (signal) => {
      error.value = ''
      await action(signal)
      if (!signal.aborted) await refresh()
    })
  }

  const methods = {
    async registerGitHubApp() {
      const submitted = { ...github.value }
      if (!await authorization.registerGitHubApp(submitted)) return
      const { appName, organization, baseUrl } = github.value
      if (appName === submitted.appName && organization === submitted.organization && baseUrl === submitted.baseUrl) open.value.github = undefined
    },
    saveGitLab() {
      return change(async (signal) => {
        const optional = (value: string) => value.trim() || undefined
        const draft = { ...gitlab.value }
        await vcs.putGitLab({
          name: draft.name.trim(), baseUrl: draft.baseUrl.trim(), allowPrivateNetwork: draft.allowPrivateNetwork,
          clientId: optional(draft.clientId), clientSecret: optional(draft.clientSecret),
          webhookSecret: optional(draft.webhookSecret), accessToken: optional(draft.accessToken)
        })
        if (signal.aborted) return
        // Clear submitted credentials without erasing fields typed while the save was in flight.
        const edits = Object.entries(gitlab.value).filter(([key, value]) => value !== draft[key as keyof typeof draft])
        gitlab.value = { baseUrl: draft.baseUrl, ...GITLAB_EMPTY_DRAFT, ...Object.fromEntries(edits) }
        if (!edits.length) open.value.gitlab = undefined
      })
    },
    removeConnection(id: string) {
      return change(() => vcs.deleteConnection(id))
    }
  }

  const presets = computed<{
    id: keyof typeof open.value
    name: string
    description: string
    docsUrl: string
    label: string
    submit: () => Promise<void>
    action: string
    busy: boolean
    ready: boolean
  }[]>(() => [
    {
      id: 'github',
      name: tt('GitHub App'),
      description: tt('GitHub or GitHub Enterprise, through an app registered for your account or organization.'),
      docsUrl: 'https://docs.github.com/en/apps/creating-github-apps',
      label: tt('Register a GitHub App'),
      submit: methods.registerGitHubApp,
      action: tt('Register on GitHub'),
      busy: authorization.busy('github', 'manifest'),
      ready: true
    },
    {
      id: 'gitlab',
      name: tt('GitLab'),
      description: tt('GitLab.com or your own instance, with an OAuth application and an optional access token.'),
      docsUrl: 'https://docs.gitlab.com/integration/oauth_provider/',
      label: tt('Connect GitLab'),
      submit: methods.saveGitLab,
      action: tt('Connect'),
      busy: pending.value,
      ready: !!gitlab.value.baseUrl.trim()
    }
  ])

  onMounted(refresh)
  watch(() => connection.version, () => {
    clis.value = []
    accounts.value = []
    connections.value = []
    isAdmin.value = false
    error.value = ''
    loaded.value = {}
    void refresh()
  }, { flush: 'sync' })

  return { clis, presets, accounts, connections, isAdmin, error, loaded, open, gitlab, github, authorization, pending, methods, refresh }
}
