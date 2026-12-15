<script setup lang="ts">
// Two amounts and a Save: the daily and monthly spend limit of a user, a group or a role. Empty means no limit at this level.
import { limitText, parseLimit, type QuotaLimits } from '~/lib/enterprise/types'

const props = defineProps<{ limits: QuotaLimits, name: string, readonly?: boolean, hint?: string }>()
const emit = defineEmits<{ save: [QuotaLimits] }>()

const draft = ref<Record<keyof QuotaLimits, string>>({ dailyUsd: '', monthlyUsd: '' })
const error = ref<string>('')
const fields = computed(() => [
  { key: 'dailyUsd', label: tt('Per day $'), description: tt('Daily limit of {0} in USD', [props.name]) },
  { key: 'monthlyUsd', label: tt('Per month $'), description: tt('Monthly limit of {0} in USD', [props.name]) }
] as const)
watch(() => props.limits, (limits) => {
  for (const { key } of fields.value) draft.value[key] = limitText(limits[key])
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
    class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-muted"
    :aria-label="tt('Spend limits of {0}', [name])"
    @submit.prevent="save"
  >
    <label
      v-for="field in fields"
      :key="field.key"
      class="flex items-center gap-1.5"
    >
      {{ field.label }}
      <UiInput
        v-model="draft[field.key]"
        inputmode="decimal"
        placeholder="no limit"
        :disabled="readonly"
        :aria-label="field.description"
        class="w-[92px] bg-default"
      />
    </label>
    <UiButton
      v-if="!readonly"
      size="sm"
      type="submit"
      :disabled="!dirty"
    >
      {{ tt('Save') }}
    </UiButton>
    <span
      v-if="hint"
      class="text-dimmed"
    >{{ hint }}</span>
    <span
      v-if="error"
      role="alert"
      class="text-bad"
    >{{ error }}</span>
  </form>
</template>
