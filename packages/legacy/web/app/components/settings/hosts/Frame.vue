<script setup lang="ts">
import { useHostDirectory } from '~/composables/hosts/useHostDirectory'

import Machine from './Machine.vue'
import Work from './Work.vue'

const {
  hosts, runners, work, groups, refresh, error, confirming, token, canAll, canWrite,
  adding, draft, creating, canAdd, addMachine, update, setLimit, remove, setAway, cancel
} = useHostDirectory()
</script>

<template>
  <UiSettingsSection
    :title="tt('Always-on machines')"
  >
    <template #actions>
      <SettingsAddButton
        :label="tt('Add machine')"
        :disabled="!!token"
        @click="adding = true"
      />
    </template>
    <template #description>
      {{ tt('Keep sessions and scheduled tasks running while your laptop sleeps. Connect a server or container that stays online.') }}
    </template>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <SettingsSecret
      v-if="token"
      class="mb-3"
      :value="token"
      :title="tt('The machine\'s token. It is not shown again: put it in HARNESS_DEVICE_TOKEN, or a secret file for HARNESS_DEVICE_TOKEN_FILE.')"
      stacked
      :copied-label="tt('Copied')"
      @done="token = ''"
    />

    <section
      :aria-label="tt('Machines')"
      class="mb-8 flex flex-col"
    >
      <div class="set-list [&>*]:set-tile [&>*]:overflow-hidden text-[12.5px]">
        <Machine
          v-for="host in hosts"
          :key="host.id"
          :host="host"
          :can-all="canAll"
          :can-write="canWrite"
          :confirming="confirming === host.id"
          @remove="remove(host.id)"
          @away="setAway($event ? host.id : '')"
          @update="update(host.id, $event)"
          @limit="(key, value) => setLimit(host.id, key, value)"
        />

        <p
          v-if="!hosts.length"
          class="m-0 p-5 text-center text-xs text-muted"
        >
          {{ tt('No always-on machines yet.') }}
        </p>
        <SettingsHostsRegistration
          v-if="adding"
          v-model:name="draft.name"
          v-model:max-sessions="draft.maxSessions"
          :title="tt('Add machine')"
          :error="error"
          :busy="creating"
          placeholder="build-box"
          :limit-label="tt('Sessions at once')"
          :disabled="!canAdd"
          @add="addMachine"
          @close="adding = false"
        >
          <template #description>
            {{ tt('Run harness-client daemon on your server with the token you receive here.') }}
          </template>
          <template
            v-if="canWrite"
            #audience
          >
            <span class="flex items-center gap-1.5 text-muted">
              <UiToggle
                v-model="draft.team"
                :label="tt('For a team')"
              />
              {{ tt('For a team') }}
            </span>
            <template v-if="draft.team">
              <p class="m-0 text-warn">
                {{ tt('A machine shared by a team must run as root on Linux with') }} <code>--shared</code>{{ tt(', so each member\'s work runs under a Unix user of its own, or it takes no work. Members still share the kernel, the loopback network and CPU; see docs/design/hosts.md. Give people who must not trust each other a machine each.') }}
              </p>
              <label class="flex flex-col gap-1 text-muted">
                {{ tt('Group') }}
                <UiSelect
                  v-model="draft.groupId"
                  :options="groups"
                />
              </label>
              <label class="flex items-center gap-1.5 text-muted">
                {{ tt('Sessions at once per user (0: no limit)') }}
                <UiInput
                  v-model="draft.maxSessionsPerUser"
                  type="number"
                  min="0"
                  size="regular"
                  class="w-28 shrink-0 tabular-nums"
                />
              </label>
            </template>
          </template>
        </SettingsHostsRegistration>
      </div>
    </section>

    <SettingsHostsRunners
      v-if="runners.length || canWrite"
      :runners="runners"
      :groups="groups"
      @changed="refresh"
    />

    <Work
      :work="work"
      @cancel="cancel"
    />
  </UiSettingsSection>
</template>
