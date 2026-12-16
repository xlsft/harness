<script setup lang="ts">
import { computed } from 'vue'
import { resolvePolicyRows } from '~/lib/enterprise/policy'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

const props = defineProps<{ policy: ManagedPolicyView }>()
const rows = computed(() => resolvePolicyRows(props.policy))
</script>

<template>
  <dl
    v-if="policy.active"
    :aria-label="tt('Set by your administrator')"
    class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border border-default px-3 py-3 text-[12px]"
  >
    <template
      v-for="row in rows"
      :key="row.label"
    >
      <dt class="text-muted">
        {{ row.label }}
      </dt>
      <dd
        class="m-0 text-toned"
        :class="{ 'font-mono': row.format === 'code', 'tabular-nums': row.format === 'version' }"
      >
        {{ row.value }}
      </dd>
    </template>
  </dl>
  <p
    v-else
    class="m-0 text-[12px] text-muted"
  >
    {{ tt('Your administrator has set nothing here.') }}
  </p>
</template>
