<script setup lang="ts">
import { useAuditLog } from '~/composables/settings/useAuditLog'
import { AUDIT_ACTIONS } from '~/lib/mcp/types'

const enterpriseStore = useEnterpriseStore()
const action = ref<string>('all')
const open = ref<boolean>(false)
const { rows: entries, next: cursor, error, loading, refresh, more } = useAuditLog(async (cursor) => {
  const page = await enterpriseStore.listMcpAudit({ action: action.value === 'all' ? '' : action.value, cursor, limit: 50 })
  return { rows: page.entries, next: page.nextCursor }
}, () => open.value)
watch(action, () => refresh(), { flush: 'sync' })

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
        {{ tt('Audit log') }}
      </h3>
      <UiButton
        size="sm"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ open ? tt('Hide') : tt('Show') }}
      </UiButton>
    </div>
    <p class="m-0 mb-2 text-[12px] text-muted">
      {{ tt('Calls through the server, local server starts and sign-ins, for everyone. No secrets, no tool arguments. Servers added on a device are not in it: they never reach the server.') }}
    </p>
    <template v-if="open">
      <div class="mb-2 flex items-center gap-2">
        <UiSelect
          v-model="action"
          :options="actions"
          :aria-label="tt('Filter by action')"
          class="w-[220px]"
        />
      </div>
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
        class="m-0 border border-default px-3 py-2.5 text-[12px] text-muted"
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
        size="sm"
        class="mt-2 self-start"
        :disabled="loading"
        @click="more"
      >
        {{ tt('More') }}
      </UiButton>
    </template>
  </section>
</template>
