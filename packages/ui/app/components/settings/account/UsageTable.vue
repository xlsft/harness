<script setup lang="ts">
import type { UsageModel, UsageUser } from '~/lib/usage/types'
import { tokens, cost } from '~/lib/usage/format'

const props = defineProps<{
  rows: UsageModel[] | UsageUser[]
  colour?: (key: string) => string | undefined
}>()
const emit = defineEmits<{ select: [userId: string] }>()
const byUser = computed<boolean>(() => !!props.rows[0] && 'userId' in props.rows[0])

const columns = computed<string[]>(() => [
  byUser.value ? tt('User') : tt('Model'), tt('Requests'), tt('Tokens'), tt('Cost'),
  ...(byUser.value ? [tt('Last active')] : [])
])

function resolvePriceHint(row: UsageModel | UsageUser) {
  if (!('priced' in row)) return
  if (!row.priced) return tt('No price, or a subscription: tokens only')
  return row.totals.unpricedTokens ? tt('Part of these tokens has no price') : ''
}

function ago(iso: string) {
  if (!iso) return '—'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}
</script>

<template>
  <h3 class="set-h mt-6 !text-[13px]">
    {{ byUser ? tt('By user') : tt('By model') }}
  </h3>
  <table class="mt-2 w-full border-collapse text-[12px]">
    <thead>
      <tr class="text-left text-[11.5px] text-muted">
        <th
          v-for="(label, index) in columns"
          :key="label"
          class="py-1.5 font-normal"
          :class="{ 'text-right': index > 0 }"
        >
          {{ label }}
        </th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="row in rows"
        :key="'userId' in row ? row.userId : row.key"
        class="border-t border-line"
        :class="{ 'cursor-pointer hover:bg-hover': byUser }"
        @click="'userId' in row && emit('select', row.userId)"
      >
        <td class="py-2">
          <template v-if="'userId' in row">
            <span class="text-strong">{{ row.name || row.username || row.email }}</span>
            <span
              v-if="row.username"
              class="ml-2 text-dimmed"
            >@{{ row.username }}</span>
          </template>
          <span
            v-else
            class="flex items-center gap-2"
          >
            <span
              class="size-2 shrink-0"
              :style="{ background: colour?.(row.key) }"
            />
            <span class="truncate text-strong">{{ row.displayName }}</span>
            <span class="truncate text-dimmed">{{ row.providerName }}</span>
          </span>
        </td>
        <td class="py-2 text-right">
          {{ row.totals.requests.toLocaleString() }}
        </td>
        <td class="py-2 text-right text-strong">
          {{ tokens(row.totals.totalTokens) }}
        </td>
        <td
          class="py-2 text-right"
          :title="resolvePriceHint(row)"
        >
          {{ 'priced' in row && !row.priced ? 'tokens only' : cost(row.totals) }}
        </td>
        <td
          v-if="'userId' in row"
          class="py-2 text-right text-muted"
        >
          {{ ago(row.lastActiveAt) }}
        </td>
      </tr>
    </tbody>
  </table>
</template>
