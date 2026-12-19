<script setup lang="ts">
import { create } from '@bufbuild/protobuf'
import { SshHostSchema, type SshHost } from '~/gen/harness/agent/v1/ssh_hosts_pb'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'

const ssh = useSshStore()
const draft = ref<SshHost>(create(SshHostSchema))
const port = ref<string>()
const state = ref<{ adding?: boolean, connecting?: SshHost }>({})

const { submit, run, pending, error } = useFormSubmission(async () => {
  if (!draft.value.destination.trim()) return
  draft.value.destination = draft.value.destination.trim()
  draft.value.name = draft.value.name.trim()
  draft.value.identityFile = draft.value.identityFile.trim()
  draft.value.port = Number(port.value) || 0
  await ssh.save(draft.value)
  draft.value = create(SshHostSchema)
  port.value = undefined
  state.value.adding = undefined
})

async function remove(id: string) {
  if (pending.value) return false
  await run(() => ssh.remove(id))
  return !error.value
}

void run(ssh.list)
</script>

<template>
  <UiSettingsSection
    :title="tt('SSH hosts')"
    :description="tt('Work with files, terminals and sessions on another machine using your SSH configuration. Connections stay on this device.')"
  >
    <template #actions>
      <SettingsAddButton
        :label="tt('Add host')"
        @click="state.adding = true"
      />
    </template>
    <UiNotice
      v-if="error && !state.adding"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <div class="mb-8 set-list [&>*]:set-tile [&>*]:overflow-hidden text-[12.5px]">
      <p
        v-if="!ssh.hosts.length"
        class="m-0 p-5 text-center text-muted"
      >
        {{ tt('No SSH hosts added yet.') }}
      </p>
      <div
        v-for="h in ssh.hosts"
        :key="h.id"
        class="flex items-center gap-3 px-4 py-3"
      >
        <UiMonogram
          icon="terminal"
          :dim="ssh.host?.hostId !== h.id"
        />
        <button
          type="button"
          class="flex min-w-0 flex-1 flex-col gap-0.5 text-left enabled:cursor-pointer"
          :disabled="ssh.host?.hostId === h.id"
          :aria-label="tt('Connect to {0}', [h.name || h.destination])"
          @click="state.connecting = h"
        >
          <span class="flex items-center gap-2 text-[12.5px] text-strong">
            {{ h.name || h.destination }}
            <span
              v-if="ssh.host?.hostId === h.id"
              class="text-[11px] text-ok"
            >{{ tt('connected') }}</span>
          </span>
          <span class="truncate text-[11.5px] text-muted">{{ h.destination }}{{ h.port ? `:${h.port}` : '' }}</span>
        </button>
        <UiButton
          size="md"
          :disabled="ssh.host?.hostId === h.id"
          @click="state.connecting = h"
        >
          {{ tt('Connect') }}
        </UiButton>
        <SettingsProviderRemove
          :label="tt('Remove {0}', [h.name || h.destination])"
          :target="h.name || h.destination"
          :disabled="pending"
          :action="tt('Remove')"
          :warning="tt('This removes the saved SSH host and disconnects its tunnel.')"
          :remove="() => remove(h.id)"
        />
      </div>
    </div>
    <SettingsAddDialog
      v-if="state.adding"
      :title="tt('Add host')"
      :error="error"
      @close="state.adding = undefined"
    >
      <p class="set-sub">
        {{ tt('Enter an alias from ~/.ssh/config or a destination like user@host.') }}
      </p>
      <form
        class="grid gap-3 sm:grid-cols-2"
        :aria-label="tt('Add an SSH host')"
        @submit.prevent="submit"
      >
        <label class="flex flex-col gap-1 text-[11.5px] text-muted">
          {{ tt('Machine') }}
          <UiInput
            v-model="draft.destination"
            required
            spellcheck="false"
            autocomplete="off"
            placeholder="alias or user@host"
            size="regular"
            class="w-full bg-default"
          />
        </label>
        <label class="flex flex-col gap-1 text-[11.5px] text-muted">
          {{ tt('Name (optional)') }}
          <UiInput
            v-model="draft.name"
            size="regular"
            class="w-full bg-default"
          />
        </label>
        <label class="flex flex-col gap-1 text-[11.5px] text-muted">
          {{ tt('Port (optional)') }}
          <UiInput
            v-model="port"
            inputmode="numeric"
            size="regular"
            class="w-full bg-default"
          />
        </label>
        <label class="flex flex-col gap-1 text-[11.5px] text-muted">
          {{ tt('Key file path (optional)') }}
          <UiInput
            v-model="draft.identityFile"
            spellcheck="false"
            placeholder="~/.ssh/id_ed25519"
            size="regular"
            class="w-full bg-default"
          />
        </label>
        <div class="flex justify-end gap-2 sm:col-span-2">
          <UiButton
            variant="primary"
            size="md"
            type="submit"
            :disabled="pending || !draft.destination.trim()"
          >
            {{ tt('Save') }}
          </UiButton>
          <UiButton
            size="md"
            @click="state.adding = undefined"
          >
            {{ tt('Cancel') }}
          </UiButton>
        </div>
      </form>
    </SettingsAddDialog>
    <SshConnectModal
      v-if="state.connecting"
      :host="state.connecting"
      @close="state.connecting = undefined"
    />
  </UiSettingsSection>
</template>
