import { computed, ref, watch } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { create } from '@bufbuild/protobuf'
import { ProviderType, PutConnectionRequestSchema, GetGitHubAppManifestRequestSchema, type GetGitHubAppManifestRequest, type PutConnectionRequest } from '~/gen/harness/vcs/v1/vcs_pb'
import type { useCodeHostAuthorization } from './useConnectionAuthorization'
import type { useConnectionDirectory } from './useConnectionDirectory'

function createGitLabDraft(baseUrl: string) {
  return create(PutConnectionRequestSchema, { type: ProviderType.GITLAB, baseUrl })
}

/**
 * @param directory Shared write lock and post-save refresh for global connections.
 * @param authorization Independent GitHub registration workflow.
 * @returns Provider presets and detached drafts for both editors.
 */
export function useCodeHostForms(directory: ReturnType<typeof useConnectionDirectory>, authorization: ReturnType<typeof useCodeHostAuthorization>) {
  const vcs = useVcsStore()
  const open = ref<Partial<Record<'github' | 'gitlab', boolean>>>({})
  const gitlab = ref<PutConnectionRequest>(createGitLabDraft('https://gitlab.com'))
  const github = ref<GetGitHubAppManifestRequest>(create(GetGitHubAppManifestRequestSchema, { baseUrl: 'https://github.com' }))
  watch(() => open.value.gitlab, (active) => {
    if (active) return
    gitlab.value.clientSecret = undefined
    gitlab.value.accessToken = undefined
    gitlab.value.webhookSecret = undefined
  }, { flush: 'sync' })

  function resetForms() {
    open.value = {}
    gitlab.value = createGitLabDraft('https://gitlab.com')
    github.value = create(GetGitHubAppManifestRequestSchema, { baseUrl: 'https://github.com' })
  }

  const methods = {
    async registerGitHubApp() {
      const submitted = { ...github.value }
      if (!await authorization.registerGitHubApp(submitted)) return
      const { appName, organization, baseUrl } = github.value
      if (appName === submitted.appName && organization === submitted.organization && baseUrl === submitted.baseUrl) open.value.github = undefined
    },
    async saveGitLab() {
      await directory.change('global', async (signal) => {
        const optional = (value?: string) => value?.trim() || undefined
        const draft = { ...gitlab.value }
        const { connection } = await vcs.putConnection({
          type: draft.type, displayName: draft.displayName.trim(), baseUrl: draft.baseUrl.trim(), allowPrivateNetwork: draft.allowPrivateNetwork,
          clientId: optional(draft.clientId), clientSecret: optional(draft.clientSecret),
          webhookSecret: optional(draft.webhookSecret), accessToken: optional(draft.accessToken)
        })
        if (!connection) throw new Error('the server returned no connection')
        if (signal.aborted) return
        // Clear submitted credentials without erasing fields typed while the save was in flight.
        const edits = Object.entries(gitlab.value).filter(([key, value]) => value !== draft[key as keyof typeof draft])
        gitlab.value = Object.assign(createGitLabDraft(draft.baseUrl), Object.fromEntries(edits))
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

  return { presets, open, gitlab, github, resetForms }
}
