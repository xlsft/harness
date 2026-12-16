<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { UserPreferences } from '~~/modules/rpc/runtime/types'

const preferences = usePreferencesStore()
const limits = [
  {
    key: 'subagentMaxDepth', id: 'subagent-max-depth', min: 1, max: 5, step: 1,
    label: tt('Nesting depth'),
    description: tt('How many levels of agents a session may start, from 1 to 5. At 2, its agents may start agents of their own, and those may not.')
  },
  {
    key: 'subagentMaxRunning', id: 'subagent-max-running', min: 1, max: 32, step: 1,
    label: tt('Agents running at once'),
    description: tt('How many agents of a session work at the same time, from 1 to 32. The others wait for a free slot.')
  },
  {
    key: 'workflowMaxAgents', id: 'workflow-max-agents', min: 1, max: 200, step: 1,
    label: tt('Agents per workflow'),
    description: tt('The most agents one run of a workflow may call, from 1 to 200. Past it, the script gets an error.')
  },
  {
    key: 'bestOfNParallel', id: 'best-of-n-parallel', min: 1, max: 5, step: 1,
    label: tt('Attempts working at once'),
    description: tt('Best of N: how many attempts of a group work at the same time, from 1 to 5. The others wait.')
  },
  {
    key: 'bestOfNBudgetUsd', id: 'best-of-n-budget', min: 0, max: 1000, step: 0.5,
    label: tt('Budget per attempt'),
    description: tt('Best of N: what one attempt may spend, in USD; 0 for no limit of your own. An attempt that reaches it stops.')
  }
] as const

type Limits = Pick<UserPreferences, typeof limits[number]['key']>
const saved = ref<Limits>()
const FALLBACK_PARALLEL = 5

function resolveLimits(values: Limits): Limits {
  const next = { ...draft.value }
  for (const { key } of limits) next[key] = values[key]
  next.bestOfNParallel ||= FALLBACK_PARALLEL
  return next
}

// The server accepts the five limits as one patch. Keep the last accepted batch for rollback.
const draft = ref<Limits>({ subagentMaxDepth: 2, subagentMaxRunning: 8, workflowMaxAgents: 30, bestOfNParallel: FALLBACK_PARALLEL, bestOfNBudgetUsd: 0 })
const { submit, run, pending, error } = useFormSubmission(async () => {
  if (!preferences.connected || !saved.value) return
  try {
    saved.value = resolveLimits(await preferences.update({ ...draft.value }))
  } finally {
    draft.value = { ...saved.value }
  }
})

function change(key: keyof Limits, event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  if (pending.value || !saved.value || value === saved.value[key]) return
  draft.value[key] = value
  return submit()
}

onMounted(() => run(async () => {
  if (!preferences.connected) return
  saved.value = resolveLimits(await preferences.read())
  draft.value = { ...saved.value }
}))
</script>

<template>
  <UiSettingsSection
    class="mt-6"
    :title="tt('Agents')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <UiSettingsRow
      v-for="limit in limits"
      :key="limit.key"
      :for="limit.id"
      :label="limit.label"
      :description="limit.description"
    >
      <UiInput
        :id="limit.id"
        :model-value="String(draft[limit.key])"
        type="number"
        :min="limit.min"
        :max="limit.max"
        :step="limit.step"
        class="w-20"
        :disabled="!saved || pending"
        @change="change(limit.key, $event)"
      />
    </UiSettingsRow>
  </UiSettingsSection>
</template>
