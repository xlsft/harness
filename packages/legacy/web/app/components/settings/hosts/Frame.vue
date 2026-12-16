<script setup lang="ts">
import { useHostDirectory } from '~/composables/hosts/useHostDirectory'

import Machine from './Machine.vue'
import Work from './Work.vue'

const {
  hosts, runners, work, groups, refresh, error, confirming, token, canAll, canWrite,
  adding, draft, canAdd, addMachine, update, setLimit, remove, setAway, cancel
} = useHostDirectory()
</script>

<template>
  <UiSettingsSection
    :title="tt('Always-on machines')"
  >
    <template #description>
      {{ tt('A server or container of yours that stays online, so work goes on while your laptop sleeps: it takes new sessions, scheduled runs whose computer is away, and auto-fix jobs. To add one, run') }} <code>harness-client daemon</code> {{ tt('on a server or in a container (') }}<code>deploy/compose.host.yml</code>{{ tt('), with the token you get here.') }}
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
      <div class="overflow-hidden border border-default text-[12.5px]">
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

        <SettingsAddRow
          v-model:open="adding"
          :title="tt('Add a machine')"
          :description="tt('A server or container that runs harness-client daemon with the token you get here.')"
          :action="tt('Add')"
          :dim="!hosts.length"
        >
          <SettingsHostsRegistration
            v-model:name="draft.name"
            v-model:max-sessions="draft.maxSessions"
            class="border-t border-default py-3 pr-3 pl-[52px] text-[12px]"
            placeholder="build-box"
            :limit-label="tt('Sessions at once')"
            :disabled="!canAdd"
            @add="addMachine"
            @close="adding = false"
          >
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
                    class="w-16"
                  />
                </label>
              </template>
            </template>
          </SettingsHostsRegistration>
        </SettingsAddRow>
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
