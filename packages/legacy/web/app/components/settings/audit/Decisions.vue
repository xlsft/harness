<script setup lang="ts">
import { useAuditDecisions } from '~/composables/settings/useAuditLog'

const OUTCOMES = [
  { value: '', label: tt('Every decision') },
  { value: 'deny', label: tt('Refused') },
  { value: 'ask', label: tt('Sent to the user') },
  { value: 'allow', label: tt('Allowed') }
]

const { rows, loading, error, refresh, shown, session, open } = useAuditDecisions()
</script>

<template>
  <section class="mt-8 flex flex-col">
    <div class="mb-1 flex items-center gap-2">
      <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
        {{ tt('Auto mode decisions') }}
      </h3>
      <UiButton
        size="md"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ open ? tt('Hide') : tt('Show') }}
      </UiButton>
    </div>
    <p class="set-sub">
      {{ tt('See why auto mode allowed, blocked or asked about each of the last 100 actions.') }}
    </p>
    <template v-if="open">
      <div class="set-tile mb-3 grid grid-cols-[1fr_1fr_auto] items-center gap-3 p-4 max-sm:grid-cols-1">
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
          size="md"
          :disabled="loading"
          @click="refresh()"
        >
          {{ tt('Refresh') }}
        </UiButton>
      </div>
      <SettingsLoader
        v-if="loading && !rows.length"
        inline
      />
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
          class="set-tile mb-2 px-4 py-3 text-[12.5px]"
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
