import { computed, ref } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import type { GitLabConnectionInput, VcsApi } from '~/lib/vcs/types'
import type { useCodeHostAuthorization } from './useConnectionAuthorization'
import type { useConnectionDirectory } from './useConnectionDirectory'

const GITHUB_DEFAULTS = { baseUrl: 'https://github.com', organization: '', appName: '' }
const GITLAB_DEFAULTS = { baseUrl: 'https://gitlab.com', name: '', clientId: '', clientSecret: '', webhookSecret: '', accessToken: '', allowPrivateNetwork: false }

/**
 * @param directory Shared write lock and post-save refresh for global connections.
 * @param authorization Independent GitHub registration workflow.
 * @returns Provider presets and detached drafts for both editors.
 */
export function useCodeHostForms(directory: ReturnType<typeof useConnectionDirectory>, authorization: ReturnType<typeof useCodeHostAuthorization>) {
  const vcs = useVcsStore()
  const open = ref<Partial<Record<'github' | 'gitlab', boolean>>>({})
  const gitlab = ref<Required<GitLabConnectionInput>>({ ...GITLAB_DEFAULTS })
  const github = ref<Parameters<VcsApi['gitHubManifest']>[0]>({ ...GITHUB_DEFAULTS })

  function reset() {
    open.value = {}
    gitlab.value = { ...GITLAB_DEFAULTS }
    github.value = { ...GITHUB_DEFAULTS }
  }

  const methods = {
    async registerGitHubApp() {
      const submitted = { ...github.value }
      if (!await authorization.registerGitHubApp(submitted)) return
      const { appName, organization, baseUrl } = github.value
      if (appName === submitted.appName && organization === submitted.organization && baseUrl === submitted.baseUrl) open.value.github = undefined
    },
    saveGitLab() {
      return directory.change('global', async (signal) => {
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
        gitlab.value = { ...GITLAB_DEFAULTS, baseUrl: draft.baseUrl, ...Object.fromEntries(edits) }
        if (!edits.length) open.value.gitlab = undefined
      })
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
      busy: directory.pending('global'),
      ready: !!gitlab.value.baseUrl.trim()
    }
  ])

  return { reset, presets, open, gitlab, github }
}
