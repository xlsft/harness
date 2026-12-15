import { computed, onMounted, ref } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { emptyManagedPolicy, lines, type ManagedPolicy, type ManagedPolicyState } from '~/lib/enterprise/types'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

const POLICY_LISTS = [
  'allowRules', 'askRules', 'denyRules', 'allowedProviders', 'allowedMcpServers',
  'allowedPluginSources', 'blockedPluginSources', 'distributedMarketplaces', 'distributedPlugins',
  'blockedPlugins', 'allowedSkills', 'blockedSkills', 'cloudEgressAllow'
] as const

type ListField = typeof POLICY_LISTS[number]

function createDraft(policy: ManagedPolicy) {
  const lists = Object.fromEntries(POLICY_LISTS.map(key => [key, policy[key].join('\n')])) as Record<ListField, string>
  return {
    ...policy,
    ...lists,
    cloudMaxSessionsPerUser: String(policy.cloudMaxSessionsPerUser),
    cloudMaxSessionsPerGroup: String(policy.cloudMaxSessionsPerGroup)
  }
}

function resolveLimit(value: string) {
  return Math.max(0, Math.round(Number(value) || 0))
}

/**
 * Edit a detached organization policy or show the policy merged for the current user.
 * @returns Editable fields, available choices, write access and submission state.
 */
export function usePolicyForm() {
  const enterprise = useEnterpriseStore()
  const preferences = usePreferencesStore()
  const access = useAccess()
  const policy = ref<ReturnType<typeof createDraft>>(createDraft(emptyManagedPolicy()))
  const choices = ref<Pick<ManagedPolicyState, 'providers' | 'mcpServers'>>()
  const view = ref<ManagedPolicyView>()
  const saved = ref<boolean>(false)
  const writable = computed<boolean>(() => access.can('policy.write'))

  function show({ policy: source, providers, mcpServers }: ManagedPolicyState) {
    choices.value = { providers, mcpServers }
    policy.value = createDraft(source)
  }

  const { submit, run, pending, error } = useFormSubmission(async () => {
    if (!choices.value || !writable.value) return
    saved.value = false
    const draft = policy.value
    const lists = Object.fromEntries(POLICY_LISTS.map(key => [key, lines(draft[key])])) as Pick<ManagedPolicy, ListField>
    show(await enterprise.setManagedPolicy({
      ...draft,
      ...lists,
      cloudMaxSessionsPerUser: resolveLimit(draft.cloudMaxSessionsPerUser),
      cloudMaxSessionsPerGroup: resolveLimit(draft.cloudMaxSessionsPerGroup)
    }))
    saved.value = true
  })

  onMounted(() => run(async () => {
    await access.load()
    if (access.can('policy.read')) show(await enterprise.getManagedPolicy())
    else view.value = (await preferences.read()).managedPolicy ?? undefined
  }))

  return { policy, choices, view, writable, saved, pending, error, submit }
}
