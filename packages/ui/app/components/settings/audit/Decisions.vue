<script setup lang="ts">
import { useAuditLog } from '~/composables/settings/useAuditLog'

const enterpriseStore = useEnterpriseStore()
const OUTCOMES = [
  { value: '', label: tt('Every decision') },
  { value: 'deny', label: tt('Refused') },
  { value: 'ask', label: tt('Sent to the user') },
  { value: 'allow', label: tt('Allowed') }
]

const shown = ref<string>('')
const session = ref<string>('')
const open = ref<boolean>(false)
const { rows: decisions, loading, error, refresh } = useAuditLog(async () => {
  const result = await enterpriseStore.listDecisions({ sessionId: session.value.trim() })
  return { rows: result.decisions }
}, () => open.value)
const rows = computed(() => shown.value ? decisions.value.filter(d => d.decision === shown.value) : decisions.value)
</script>

<template>
  <section class="mt-8 flex flex-col">
    <button
      type="button"
      class="flex items-center gap-2 text-left"
      :aria-expanded="open"
      @click="open = !open"
    >
      <UiIcon
        :name="open ? 'down' : 'right'"
        :size="12"
        class="text-muted"
      />
      <span class="set-h !mb-0">{{ tt('Auto mode decisions') }}</span>
    </button>
    <template v-if="open">
      <p class="set-sub mt-2">
        {{ tt('What auto mode let run or stopped, what decided it and why. Shows the latest 100.') }}
      </p>
      <div class="mb-3 flex gap-2 max-md:flex-col">
        <UiSelect
          v-model="shown"
          :aria-label="tt('Decision')"
          :options="OUTCOMES"
        />
        <UiInput
          v-model="session"
          type="search"
          :aria-label="tt('Session id')"
          :placeholder="tt('Session id')"
          size="regular"
          class="w-full bg-default"
          @keydown.enter="refresh()"
        />
        <UiButton
          :disabled="loading"
          @click="refresh()"
        >
          {{ tt('Refresh') }}
        </UiButton>
      </div>
      <p
        v-if="error"
        class="text-[12.5px] text-error"
      >
        {{ error }}
      </p>
      <p
        v-else-if="!rows.length && !loading"
        class="text-[12.5px] text-muted"
      >
        {{ tt('No decisions.') }}
      </p>
      <ul
        v-else
        class="flex flex-col"
      >
        <li
          v-for="d in rows"
          :key="d.id"
          class="border-b border-accented py-2 text-[12.5px]"
        >
          <div class="flex flex-wrap items-baseline gap-x-2 text-strong">
            <span class="font-medium">{{ d.decision }}</span>
            <span>{{ d.toolName }}</span>
            <span class="text-muted">{{ d.provider }}{{ d.cached ? ', cached' : '' }}</span>
            <span class="ml-auto text-[11.5px] text-muted">{{ new Date(d.createdAt).toLocaleString() }}</span>
          </div>
          <p
            v-if="d.reason || d.error"
            class="mt-0.5 text-toned"
          >
            {{ d.reason || d.error }}
          </p>
          <code
            v-if="d.inputPreview"
            class="mt-0.5 block truncate text-[11.5px] text-muted"
          >{{ d.inputPreview }}</code>
        </li>
      </ul>
    </template>
  </section>
</template>
