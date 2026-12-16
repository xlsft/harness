<script setup lang="ts">
import { useRunnerDirectory } from '~/composables/hosts/useRunnerDirectory'
import type { HostView } from '~/lib/hosts/types'
import type { UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<{ runners: HostView[], groups: UiSelectOption[] }>()
const emit = defineEmits<{ changed: [] }>()
const {
  error, confirming, token, canWrite, adding, draft, canAdd, addMachine, update, setLimit, remove,
  sessions, mine, forms, newConfig, save, stop, stopping
} = useRunnerDirectory(() => props.runners, () => emit('changed'))
const audiences = computed<UiSelectOption[]>(() => [{ value: '', label: tt('Everyone') }, ...props.groups])
</script>

<template>
  <div class="flex flex-col gap-3">
    <div>
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ tt('Machines for cloud sessions') }}
      </h3>
      <p class="m-0 mt-1 text-muted">
        {{ tt('Servers that run your organization\'s cloud sessions. Each cloud session gets a fresh container on one of them, removed once the session sits idle; the next message starts a new one. To add one, run') }} <code>harness-client runner</code> {{ tt('next to Docker or Podman (') }}<code>deploy/compose.runner.yml</code>{{ tt('), with the token you get here.') }}
      </p>
    </div>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
    >
      {{ error }}
    </UiNotice>

    <SettingsSecret
      v-if="token"
      :value="token"
      :title="tt('The machine\'s token. It is not shown again: put it in a secret file for HARNESS_DEVICE_TOKEN_FILE.')"
      stacked
      :copied-label="tt('Copied')"
      @done="token = ''"
    />

    <div
      v-for="r in runners"
      :key="r.id"
      class="flex flex-col gap-2 border border-line p-3"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-semibold text-strong">{{ r.name }}</span>
        <span class="border border-default px-1 text-[10px] leading-[14px] text-muted">{{ r.groupName ? tt('For {0}', [r.groupName]) : tt('For everyone') }}</span>
        <span :class="r.online ? 'text-toned' : 'text-muted'">{{ r.online ? tt('online') : tt('offline') }}</span>
        <span
          v-if="r.draining"
          class="text-warn"
        >{{ tt('draining') }}</span>
        <span class="flex-1" />
        <span
          v-if="r.cloudStats"
          class="text-muted"
        >{{ tt('{0} starting, {1} running, {2} idle of {3}; {4} removed and {5} failed today', [r.cloudStats.starting, r.cloudStats.running, r.cloudStats.idle, r.maxSessions, r.cloudStats.removed, r.cloudStats.failed]) }}</span>
      </div>
      <p
        v-if="r.unavailableReason"
        class="m-0 text-warn"
      >
        {{ r.unavailableReason }}
      </p>
      <div
        v-if="r.clientVersion"
        class="flex flex-wrap gap-x-4 gap-y-1 text-muted"
      >
        <span>{{ r.os }}/{{ r.arch }}<template v-if="r.cpuCount">{{ tt(', {0} CPUs', [r.cpuCount]) }}</template></span>
        <span>{{ r.clientVersion }}</span>
      </div>
      <template v-if="canWrite && forms[r.id]">
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-1.5 text-muted">
            {{ tt('Containers at once') }}
            <UiInput
              :model-value="String(r.maxSessions)"
              type="number"
              min="1"
              size="regular"
              class="w-16"
              @change="setLimit(r.id, 'maxSessions', ($event.target as HTMLInputElement).value)"
            />
          </label>
          <label class="flex items-center gap-1.5 text-muted">
            {{ tt('For') }}
            <UiSelect
              :model-value="r.groupId"
              :options="audiences"
              @update:model-value="update(r.id, { groupId: $event })"
            />
          </label>
          <span class="flex items-center gap-1.5 text-muted">
            <UiToggle
              :model-value="r.draining"
              :label="tt('Takes no new sessions')"
              @update:model-value="update(r.id, { draining: $event })"
            />
            {{ tt('Takes no new sessions') }}
          </span>
        </div>
        <SettingsHostsConfig v-model="forms[r.id]!" />
        <div class="flex gap-2">
          <UiButton
            size="sm"
            variant="primary"
            @click="save(r.id)"
          >
            {{ tt('Save') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            size="sm"
            @click="remove(r.id)"
          >
            {{ confirming === r.id ? tt('Remove: sure?') : tt('Remove') }}
          </UiButton>
        </div>
      </template>
      <SettingsHostsSessions
        v-if="sessions[r.id]?.length"
        :sessions="sessions[r.id]!"
        :can-remove="canWrite"
        :stopping="stopping"
        @stop="stop"
      />
    </div>

    <p
      v-if="!runners.length && !adding"
      class="m-0 text-muted"
    >
      {{ tt('No machines for cloud sessions yet.') }}
    </p>

    <SettingsHostsRegistration
      v-if="adding"
      v-model:name="draft.name"
      v-model:max-sessions="draft.maxSessions"
      class="border border-line p-3"
      placeholder="runner-1"
      :disabled="!canAdd"
      :limit-label="tt('Containers at once')"
      @add="addMachine"
      @close="adding = false"
    >
      <template #audience>
        <label class="flex flex-col gap-1 text-muted">
          {{ tt('For') }}
          <UiSelect
            v-model="draft.groupId"
            :options="audiences"
          />
        </label>
      </template>
      <template #config>
        <SettingsHostsConfig v-model="newConfig" />
      </template>
    </SettingsHostsRegistration>
    <div v-else-if="canWrite">
      <UiButton
        size="sm"
        @click="adding = true"
      >
        {{ tt('Add a machine for cloud sessions') }}
      </UiButton>
    </div>

    <div
      v-if="mine.length"
      class="flex flex-col gap-1"
    >
      <h3 class="m-0 text-[12.5px] font-semibold text-strong">
        {{ tt('Your cloud sessions') }}
      </h3>
      <SettingsHostsSessions
        :sessions="mine.slice(0, 20)"
        :stopping="stopping"
        personal
        can-remove
        @stop="stop"
      />
    </div>
  </div>
</template>
