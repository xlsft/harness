<script setup lang="ts">
import { useRemoteFolders } from '~/composables/hosts/useRemoteFolders'
import type { HostView } from '~/lib/hosts/types'
import { REMOTE_MODES, type MachineView } from '~/lib/remote/types'
import type { ChatDefaults } from '~~/modules/rpc/runtime/types'

const props = defineProps<{ machines: MachineView[], agentHosts: HostView[], saved: boolean, saving: boolean }>()
const emit = defineEmits<{ submit: [] }>()
const defaults = defineModel<Required<ChatDefaults>>({ required: true })

const machine = computed(() => props.machines.find(m => m.deviceId === defaults.value.deviceId))
const listing = useRemoteFolders(() => machine.value?.online && machine.value.remoteStarts ? machine.value.hostId : undefined)
const machineOptions = computed(() => [{ value: '', label: tt('The most recently seen machine that takes remote starts') }, ...props.machines.filter(m => m.remoteStarts || m.daemon).map(m => ({ value: m.deviceId, label: m.name || tt('Unnamed machine'), hint: m.online ? '' : tt('offline') }))])
const hostOptions = computed(() => [{ value: '', label: tt('None: one of my machines') }, ...props.agentHosts.map(h => ({ value: h.id, label: h.name, hint: h.unavailableReason || (h.online ? '' : tt('offline')) }))])
const folderOptions = computed(() => {
  const { folders } = listing.value
  const opts = [{ value: '', label: tt('Its most recent folder') }, ...folders.map(f => ({ value: f.path, label: f.name || f.path, hint: f.path }))]
  if (defaults.value.folder && !folders.some(f => f.path === defaults.value.folder)) opts.push({ value: defaults.value.folder, label: defaults.value.folder, hint: '' })
  return opts
})
const modeOptions = [{ value: '', label: tt('Default') }, ...REMOTE_MODES.filter(m => m !== 'default').map(m => ({ value: m, label: m }))]
</script>

<template>
  <h3 class="mt-5 mb-1 text-[13px] text-strong">
    {{ tt('Where chat sessions run') }}
  </h3>
  <p class="set-sub">
    {{ tt('Choose the machine that handles new requests from your chat apps.') }}
  </p>
  <form
    class="flex flex-col gap-2"
    @submit.prevent="emit('submit')"
  >
    <UiSettingsSelect
      v-if="agentHosts.length"
      v-model="defaults.agentHostId"
      :label="tt('Always-on machine')"
      :options="hostOptions"
      wide
    />
    <UiField
      v-if="defaults.agentHostId"
      v-model="defaults.repositoryKey"
      autocomplete="off"
      :label="tt('Repository')"
      :placeholder="tt('host/owner/name, e.g. github.com/acme/widgets')"
    />
    <template v-else>
      <UiSettingsSelect
        v-model="defaults.deviceId"
        :label="tt('Machine')"
        :options="machineOptions"
        wide
      />
      <UiSettingsSelect
        v-model="defaults.folder"
        :label="tt('Folder')"
        :options="folderOptions"
        :disabled="!defaults.deviceId"
        wide
      />
    </template>
    <UiSettingsSelect
      v-model="defaults.mode"
      :label="tt('Mode')"
      :options="modeOptions"
      wide
    />
    <div class="flex items-center justify-end gap-3">
      <span
        v-if="saved"
        role="status"
        class="text-[12px] text-ok"
      >{{ tt('Saved') }}</span>
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="saving"
      >
        {{ tt('Save') }}
      </UiButton>
    </div>
  </form>
</template>
