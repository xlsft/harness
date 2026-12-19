<script setup lang="ts">
import Capacity from './Capacity.vue'
import { formatBytes, hostLoadText, isolationText, type HostChanges, type HostView } from '~/lib/hosts/types'

defineProps<{ host: HostView, canAll: boolean, canWrite: boolean, confirming: boolean }>()
const emit = defineEmits<{
  remove: []
  away: [enabled: boolean]
  update: [changes: HostChanges]
  limit: [key: 'maxSessions' | 'maxSessionsPerUser', value: string]
}>()

function lines(value: string) {
  return value.split('\n').map(line => line.trim()).filter(Boolean)
}
</script>

<template>
  <div
    class="flex flex-col"
  >
    <div class="flex items-center gap-3 px-3 py-2.5">
      <UiMonogram
        icon="box"
        :dim="!host.online"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex flex-wrap items-center gap-2 text-[12.5px] text-strong">
          {{ host.name }}
          <span class="border border-default px-1 text-[10px] leading-[14px] text-muted">{{ host.scope === 'team' ? tt('Team: {0}', [host.groupName || tt('no group')]) : tt('Personal') }}</span>
          <span
            class="text-[11px]"
            :class="host.online ? 'text-ok' : 'text-dimmed'"
          >{{ hostLoadText(host) }}</span>
          <span
            v-if="host.draining"
            class="text-[11px] text-warn"
          >{{ tt('draining') }}</span>
        </span>
        <span class="truncate text-[11.5px] text-muted">
          {{ isolationText(host) }} · {{ tt('Sandbox: {0}', [host.sandboxDriver || tt('none on this host')]) }}<template v-if="host.os"> · {{ host.os }}/{{ host.arch }}<template v-if="host.cpuCount">{{ tt(', {0} CPUs, load {1}', [host.cpuCount, host.loadAverage.toFixed(1)]) }}</template></template><template v-if="host.diskFreeBytes"> · {{ tt('{0} free', [formatBytes(host.diskFreeBytes)]) }}</template><template v-if="host.clientVersion"> · {{ host.clientVersion }}</template>
        </span>
      </span>
      <span
        v-if="host.ownerName && canAll"
        class="text-[11px] text-muted max-sm:hidden"
      >{{ host.ownerName }}</span>
      <UiButton
        size="md"
        tone="danger"
        :aria-label="tt('Remove {0}', [host.name])"
        @click="emit('remove')"
      >
        {{ confirming ? tt('Remove: sure?') : tt('Remove') }}
      </UiButton>
    </div>
    <div class="flex flex-col gap-2 pr-3 pb-3 pl-[52px] text-[12px]">
      <p
        v-if="host.unavailableReason"
        class="m-0 text-warn"
      >
        {{ host.unavailableReason }}
      </p>
      <div
        v-if="host.workers.length"
        class="flex flex-wrap gap-x-4 gap-y-1 text-muted"
      >
        <span
          v-for="w in host.workers"
          :key="w.userId"
        >{{ w.userName }}: {{ w.online ? `${w.workingSessions} working` : 'offline' }}</span>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <Capacity
          :label="tt('Sessions at once')"
          :value="host.maxSessions"
          :disabled="host.scope === 'team' && !canWrite"
          @change="emit('limit', 'maxSessions', $event)"
        />
        <Capacity
          v-if="host.scope === 'team'"
          :label="tt('Per user')"
          :value="host.maxSessionsPerUser"
          :disabled="!canWrite"
          per-user
          @change="emit('limit', 'maxSessionsPerUser', $event)"
        />
        <span class="flex items-center gap-1.5 text-muted">
          <UiToggle
            :model-value="host.awayHost"
            :label="tt('Takes my work while my machines are away')"
            @update:model-value="emit('away', $event)"
          />
          {{ tt('Takes my work while my machines are away') }}
        </span>
        <span class="flex items-center gap-1.5 text-muted">
          <UiToggle
            :model-value="host.draining"
            :label="tt('Takes no new work')"
            @update:model-value="emit('update', { draining: $event })"
          />
          {{ tt('Takes no new work') }}
        </span>
      </div>
      <label
        v-if="canWrite"
        class="flex flex-col gap-1 text-muted"
      >
        {{ tt('Repositories it may use the connection\'s own identity on, one per line, like github.com/acme/*. Elsewhere each user needs their own account connected.') }}
        <UiTextarea
          :model-value="host.allowedRepositories.join('\n')"
          rows="2"
          variant="plain"
          class="bg-default!"
          @change="emit('update', { allowedRepositories: lines(($event.target as HTMLTextAreaElement).value) })"
        />
      </label>
    </div>
  </div>
</template>
