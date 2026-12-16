import { computed, onMounted, ref, watch } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { POLICY_CLOUD_LIMITS, POLICY_PLUGIN_LISTS, POLICY_RULES } from '~/lib/enterprise/policy'
import { emptyManagedPolicy, lines, type ManagedPolicy, type ManagedPolicyState } from '~/lib/enterprise/types'

const POLICY_LISTS = [
  ...POLICY_RULES.map(rule => rule.key), 'allowedProviders', 'allowedMcpServers',
  'allowedPluginSources', ...POLICY_PLUGIN_LISTS.map(list => list.key),
  'allowedSkills', 'blockedSkills', 'cloudEgressAllow'
] as const

type ListField = typeof POLICY_LISTS[number]
type LimitField = typeof POLICY_CLOUD_LIMITS[number]['key']

/** A detached policy with text inputs for lists, limits and the three tool choices. */
export type PolicyDraft = ReturnType<typeof createDraft>

function createDraft(policy: ManagedPolicy) {
  const lists = Object.fromEntries(POLICY_LISTS.map(key => [key, policy[key].join('\n')])) as Record<ListField, string>
  const limits = Object.fromEntries(POLICY_CLOUD_LIMITS.map(({ key }) => [key, String(policy[key])])) as Record<LimitField, string>
  return {
    ...policy,
    ...limits,
    ...lists,
    deferBuiltinTools: policy.deferBuiltinTools === null ? '' : policy.deferBuiltinTools ? 'on' : 'off'
  }
}

function resolveLimit(value: string) {
  return Math.max(0, Math.round(Number(value) || 0))
}

function createRequest(draft: PolicyDraft): ManagedPolicy {
  const lists = Object.fromEntries(POLICY_LISTS.map(key => [key, lines(draft[key])])) as Pick<ManagedPolicy, ListField>
  const limits = Object.fromEntries(POLICY_CLOUD_LIMITS.map(({ key }) => [key, resolveLimit(draft[key])])) as Pick<ManagedPolicy, LimitField>
  return {
    ...draft,
    ...limits,
    ...lists,
    deferBuiltinTools: draft.deferBuiltinTools === '' ? null : draft.deferBuiltinTools === 'on'
  }
}

/**
 * Edit a detached organization policy or show the policy merged for the current user.
 * @returns Editable fields, available choices, write access and submission state.
 */
export function usePolicyForm() {
  const enterprise = useEnterpriseStore()
  const access = useAccess()
  const policy = ref<PolicyDraft>(createDraft(emptyManagedPolicy()))
  const choices = ref<Pick<ManagedPolicyState, 'providers' | 'mcpServers'>>()
  const saved = ref<boolean>(false)
  const writable = computed<boolean>(() => access.can('policy.write'))

  watch(policy, () => {
    saved.value = false
  }, { deep: true, flush: 'sync' })

  function show({ policy: source, providers, mcpServers }: ManagedPolicyState, submitted?: PolicyDraft) {
    choices.value = { providers, mcpServers }
    // Every draft field is scalar, including multiline lists. Keep only edits made in flight.
    const edits = Object.entries(policy.value).filter(([key, value]) => submitted && value !== submitted[key as keyof PolicyDraft])
    policy.value = { ...createDraft(source), ...Object.fromEntries(edits) }
    saved.value = !!submitted && !edits.length
  }

  const { submit, run, pending, error } = useFormSubmission(async () => {
    if (!choices.value || !writable.value) return
    saved.value = false
    const draft = { ...policy.value }
    show(await enterprise.setManagedPolicy(createRequest(draft)), draft)
  })

  // Settings resolves access before this section can open. Other readers see the effective policy.
  function load() {
    if (choices.value || !access.can('policy.read')) return
    return run(async () => show(await enterprise.getManagedPolicy()))
  }

  onMounted(load)

  return { policy, choices, writable, saved, pending, error, load, submit }
}
