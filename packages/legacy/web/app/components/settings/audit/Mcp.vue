<script setup lang="ts">
import { useMcpAudit } from '~/composables/settings/useAuditLog'
import { AUDIT_ACTIONS } from '~/lib/mcp/types'

const { rows: entries, next: cursor, error, loading, more, action, open } = useMcpAudit()
const actions = computed(() => [{ value: 'all', label: tt('Everything') }, ...Object.entries(AUDIT_ACTIONS).map(([value, label]) => ({ value, label }))])

const when = (at: string) => new Date(at).toLocaleString()
</script>

<template>
  <section
    :aria-label="tt('MCP audit log')"
    class="flex flex-col"
  >
    <div class="mb-1 flex items-center gap-2">
      <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
        {{ tt('MCP activity') }}
      </h3>
      <UiButton
        size="md"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ open ? tt('Hide') : tt('Show') }}
      </UiButton>
    </div>
    <p class="m-0 mb-2 text-[12px] text-muted">
      {{ tt('Review server calls, starts and sign-ins across the team. Device-only servers, secrets and tool arguments are excluded.') }}
    </p>
    <template v-if="open">
      <div class="set-tile mb-2 flex items-center gap-2 p-4">
        <UiSelect
          v-model="action"
          :options="actions"
          :aria-label="tt('Filter by action')"
          class="w-[220px]"
        />
      </div>
      <SettingsLoader
        v-if="loading && !entries.length"
        inline
      />
      <UiNotice
        v-if="error"
        variant="error"
        appearance="outline"
        class="mb-2"
      >
        {{ error }}
      </UiNotice>
      <p
        v-if="!entries.length && !loading && !error"
        class="set-tile m-0 p-5 text-center text-xs text-muted"
      >
        {{ tt('Nothing yet.') }}
      </p>
      <table
        v-if="entries.length"
        class="w-full border border-default text-left text-[12px]"
      >
        <thead class="text-muted">
          <tr>
            <th class="px-2 py-1 font-normal">
              {{ tt('When') }}
            </th>
            <th class="px-2 py-1 font-normal">
              {{ tt('Who') }}
            </th>
            <th class="px-2 py-1 font-normal">
              {{ tt('Server') }}
            </th>
            <th class="px-2 py-1 font-normal">
              {{ tt('What') }}
            </th>
            <th class="px-2 py-1 font-normal">
              {{ tt('Result') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="e in entries"
            :key="e.id"
            class="border-t border-default text-strong"
          >
            <td class="px-2 py-1 whitespace-nowrap">
              {{ when(e.createdAt) }}
            </td>
            <td class="px-2 py-1">
              {{ e.userName || e.userId }}
            </td>
            <td class="px-2 py-1">
              {{ e.serverName || e.serverId }}
            </td>
            <td class="px-2 py-1">
              {{ AUDIT_ACTIONS[e.action] ?? e.action }}<template v-if="e.tool">
                · {{ e.tool }}
              </template>
            </td>
            <td
              class="px-2 py-1"
              :class="e.isError ? 'text-bad' : 'text-muted'"
            >
              <template v-if="e.isError">
                {{ e.errorMessage || tt('Failed') }}
              </template>
              <template v-else-if="e.durationMs">
                {{ tt('{0} ms', [e.durationMs]) }}
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <UiButton
        v-if="cursor"
        size="md"
        class="mt-2 self-start"
        :disabled="loading"
        @click="more"
      >
        {{ tt('More') }}
      </UiButton>
    </template>
  </section>
</template>
