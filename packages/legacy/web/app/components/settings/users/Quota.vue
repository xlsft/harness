<script setup lang="ts">
// Two amounts and a Save: the daily and monthly spend limit of a user, a group or a role. Empty means no limit at this level.
import { limitText, parseLimit, type QuotaLimits } from '~/lib/enterprise/types'

const props = defineProps<{ limits: QuotaLimits, name: string, readonly?: boolean, hint?: string }>()
const emit = defineEmits<{ save: [QuotaLimits] }>()

const draft = ref<Record<keyof QuotaLimits, string>>({ dailyUsd: '', monthlyUsd: '' })
const error = ref<string>('')
const fields = computed(() => [
  { key: 'dailyUsd', label: tt('Daily limit (USD)'), description: tt('Daily limit of {0} in USD', [props.name]) },
  { key: 'monthlyUsd', label: tt('Monthly limit (USD)'), description: tt('Monthly limit of {0} in USD', [props.name]) }
] as const)
watch(() => props.limits, (limits, previous) => {
  for (const { key } of fields.value) {
    if (!previous || draft.value[key] === limitText(previous[key])) draft.value[key] = limitText(limits[key])
  }
}, { immediate: true })

const dirty = computed<boolean>(() => fields.value.some(({ key }) => draft.value[key] !== limitText(props.limits[key])))

function save() {
  try {
    const next: QuotaLimits = {}
    for (const { key } of fields.value) {
      const amount = parseLimit(draft.value[key])
      if (amount !== undefined) next[key] = amount
    }
    error.value = ''
    emit('save', next)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}
</script>

<template>
  <form
    class="grid w-full grid-cols-2 items-end gap-3 text-xs max-sm:grid-cols-1 text-muted"
    :aria-label="tt('Spend limits of {0}', [name])"
    @submit.prevent="save"
  >
    <label
      v-for="field in fields"
      :key="field.key"
      class="flex min-w-0 flex-col gap-1.5"
    >
      {{ field.label }}
      <UiInput
        v-model="draft[field.key]"
        size="regular"
        inputmode="decimal"
        :placeholder="tt('Unlimited')"
        :disabled="readonly"
        :aria-label="field.description"
        class="w-full bg-default tabular-nums"
      />
    </label>
    <UiButton
      v-if="!readonly && dirty"
      size="md"
      type="submit"
      class="col-span-full justify-self-end"
      variant="primary"
    >
      {{ tt('Save limits') }}
    </UiButton>
    <span
      v-if="hint"
      class="col-span-full text-muted"
    >{{ hint }}</span>
    <span
      v-if="error"
      role="alert"
      class="col-span-full text-bad"
    >{{ error }}</span>
  </form>
</template>
