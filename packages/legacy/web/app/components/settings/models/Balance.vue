<script setup lang="ts">
import type { ProviderLimitsView } from '~/lib/limits/types'
import type { ProviderView } from '~/lib/providers/types'
import { errorText } from '~/lib/error'

const props = defineProps<{ provider: ProviderView, hidden: boolean }>()
const emit = defineEmits<{ error: [message: string] }>()

const store = useLimitsStore()
const limits = ref<ProviderLimitsView>()
const draft = ref<{ amount: string, date: string, pending?: boolean }>()

const amount = computed(() => {
  const input = draft.value?.amount.trim()
  if (!input) return undefined
  if (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(input)) return null
  const value = Number(input.replace(',', '.'))
  return Number.isFinite(value) ? value : null
})

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const methods = {
  async load() {
    try {
      limits.value = await store.readProvider(props.provider.id)
    } catch {
      // Only the server can authorize entering an estimate.
      limits.value = undefined
    }
  },

  toggle() {
    if (!limits.value?.balanceEntry || draft.value?.pending) return
    draft.value = draft.value
      ? undefined
      : {
          amount: estimate.value === undefined ? '' : String(Math.max(0, estimate.value)),
          date: ''
        }
  },

  async save(action: 'save' | 'clear' = 'save') {
    const form = draft.value
    if (!form || form.pending || !limits.value?.balanceEntry) return
    const value = action === 'save' ? amount.value : undefined
    if (value === null || (value === undefined && estimate.value === undefined)) return
    form.pending = true
    try {
      // An omitted date means now. An explicit date starts at local midnight.
      const asOf = value !== undefined && form.date ? new Date(`${form.date}T00:00:00`).toISOString() : undefined
      limits.value = await store.setBalanceEstimate(props.provider.id, value, asOf)
      draft.value = undefined
    } catch (cause) {
      form.pending = false
      emit('error', errorText(cause))
    }
  }
}

const estimate = computed<number | undefined>(() => limits.value?.balance?.estimated ? limits.value.balance.balance : undefined)

onMounted(methods.load)
defineExpose({
  remaining: computed(() => {
    const amount = limits.value?.balance
    if (!amount || amount.error || amount.balance === undefined) return
    const value = new Intl.NumberFormat(undefined, { style: 'currency', currency: /^[a-z]{3}$/i.test(amount.currency) ? amount.currency : 'USD' }).format(Math.max(0, amount.balance))
    return amount.estimated ? tt('About {0} left', [value]) : tt('{0} left', [value])
  }),
  available: computed<boolean>(() => !!limits.value?.balanceEntry),
  label: computed<string>(() => estimate.value === undefined ? tt('Balance') : tt('Balance ~${0}', [Math.max(0, estimate.value).toFixed(2)])),
  editing: computed<boolean>(() => !!draft.value),
  pending: computed<boolean>(() => !!draft.value?.pending),
  toggle: methods.toggle
})
</script>

<template>
  <form
    v-if="draft && !hidden"
    class="flex flex-wrap items-center gap-2 px-5 pb-4 text-[11.5px] text-muted max-sm:pl-3"
    @submit.prevent="methods.save()"
  >
    <UiInput
      v-model="draft.amount"
      size="regular"
      :disabled="draft.pending"
      inputmode="decimal"
      :aria-label="tt('Balance of {0} in USD', [provider.name])"
      :placeholder="tt('Balance, USD')"
      class="w-full bg-default max-w-[120px]"
    />
    <p
      v-if="amount === null"
      role="alert"
      class="text-bad"
    >
      {{ tt('Enter zero or a positive amount using a decimal point or comma.') }}
    </p>
    <UiInput
      v-model="draft.date"
      size="regular"
      :disabled="draft.pending"
      type="date"
      :max="today()"
      :aria-label="tt('Date of that balance; empty means now')"
      :title="tt('The balance at the start of this day; empty means right now')"
      class="w-full bg-default max-w-[140px]"
    />
    <UiButton
      size="md"
      type="submit"
      variant="primary"
      :disabled="amount === null || (amount === undefined && estimate === undefined) || draft.pending"
    >
      {{ tt('Save') }}
    </UiButton>
    <UiButton
      v-if="estimate !== undefined"
      size="md"
      :disabled="draft.pending"
      @click="methods.save('clear')"
    >
      {{ tt('Clear') }}
    </UiButton>
    <span class="min-w-[200px] flex-1">{{ tt('This estimate subtracts spending through all keys on this provider. Update it after a top-up or spending outside Harness.') }}</span>
  </form>
</template>
