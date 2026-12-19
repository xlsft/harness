<script setup lang="ts">
import Capacity from './Capacity.vue'
import { useRunnerDirectory } from '~/composables/hosts/useRunnerDirectory'
import type { HostView } from '~/lib/hosts/types'
import type { UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<{ runners: HostView[], groups: UiSelectOption[] }>()
const emit = defineEmits<{ changed: [] }>()
const {
  error, confirming, token, canWrite, adding, draft, creating, canAdd, addMachine, update, setLimit, remove,
  sessions, mine, forms, newConfig, save, saving, conflicts, reload, stop, stopping
} = useRunnerDirectory(() => props.runners, () => emit('changed'))
const audiences = computed<UiSelectOption[]>(() => [{ value: '', label: tt('Everyone') }, ...props.groups])
</script>

<template>
  <div class="flex flex-col gap-3">
    <div>
      <div class="flex items-center justify-between gap-2">
        <h3 class="m-0 text-[13px] font-semibold text-strong">
          {{ tt('Machines for cloud sessions') }}
        </h3>
        <SettingsAddButton
          v-if="canWrite"
          :label="tt('Add machine')"
          :disabled="!!token"
          @click="adding = true"
        />
      </div>
      <p class="m-0 mt-1 text-muted">
        {{ tt('Each session runs in a fresh container. After an idle period the next message starts a new container. To add a machine, run') }} <code>harness-client runner</code> {{ tt('next to Docker or Podman (') }}<code>deploy/compose.runner.yml</code>{{ tt('), with the token you get here.') }}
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
          <Capacity
            :label="tt('Containers at once')"
            :value="r.maxSessions"
            @change="setLimit(r.id, 'maxSessions', $event)"
          />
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
        <p
          v-if="conflicts.has(r.id)"
          class="text-sm text-toned"
        >
          {{ tt('Another administrator changed these settings. Your edits are still here.') }}
        </p>
        <div class="flex gap-2">
          <UiButton
            size="md"
            variant="primary"
            :disabled="saving.has(r.id)"
            @click="save(r.id)"
          >
            {{ conflicts.has(r.id) ? tt('Overwrite server settings') : tt('Save') }}
          </UiButton>
          <UiButton
            v-if="conflicts.has(r.id)"
            :disabled="saving.has(r.id)"
            @click="reload(r.id)"
          >
            {{ tt('Discard edits and reload') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            size="md"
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
      v-if="!runners.length"
      class="set-tile m-0 p-5 text-center text-xs text-muted"
    >
      {{ tt('No machines for cloud sessions yet.') }}
    </p>

    <SettingsHostsRegistration
      v-if="adding && canWrite"
      v-model:name="draft.name"
      v-model:max-sessions="draft.maxSessions"
      :title="tt('Add a machine for cloud sessions')"
      :error="error"
      :busy="creating"
      placeholder="runner-1"
      :disabled="!canAdd"
      :limit-label="tt('Containers at once')"
      @add="addMachine"
      @close="adding = false"
    >
      <template #description>
        {{ tt('Each cloud session gets its own container. Leave resource limits blank to use the server defaults.') }}
      </template>
      <template #audience>
        <label class="flex flex-col gap-1 text-muted">
          {{ tt('Who can use this machine') }}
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
    <div
      v-if="mine.length"
      class="flex flex-col gap-1"
    >
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ tt('Your cloud sessions') }}
      </h3>
      <p class="set-sub">
        {{ tt('Check your running sessions and stop any you no longer need.') }}
      </p>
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
