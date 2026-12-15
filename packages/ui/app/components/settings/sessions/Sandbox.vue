<script setup lang="ts">
import { watch } from 'vue'
import { usePreferenceFields } from '~/composables/settings/usePreferenceFields'
import { useConnectionStore } from '~/stores/connection.store'
import { errorText } from '~/lib/error'

// Settings > Sandbox: the OS sandbox of the commands the model runs. The choice is the user's and synced (UserPreferences);
// what this machine can do comes from the client (SandboxStatus). Saves at once; a failed save puts the values back.
import type { SandboxPreferences, SandboxStatus } from '~~/modules/rpc/runtime/types'

const deviceStore = useDeviceStore()
const connection = useConnectionStore()
const { form, loaded, pending, save, error } = usePreferenceFields({
  sandbox: { enabled: true, allowedWritePaths: [], allowedHosts: [], allowLocalhost: true, autoAllowBash: false, outsideWithoutPrompt: false }
})
const status = ref<SandboxStatus>()
const statusError = ref<string>('')

watch(() => connection.version, async (version, _, cleanup) => {
  status.value = undefined
  statusError.value = ''
  if (!version) return
  let active = true
  cleanup(() => {
    active = false
  })
  try {
    const current = await deviceStore.getSandboxStatus()
    if (active) status.value = current
  } catch (cause) {
    if (active) statusError.value = errorText(cause)
  }
}, { immediate: true })

function update(patch: Partial<SandboxPreferences>) {
  return save('sandbox', { ...form.sandbox, ...patch })
}

function lines(event: Event) {
  return (event.target as HTMLTextAreaElement).value.split('\n').map(line => line.trim()).filter(Boolean)
}

const unavailable = computed(() => status.value && !status.value.supported)
const locked = computed(() => !loaded.value || !status.value?.supported || pending.has('sandbox'))
const required = computed(() => status.value?.requiredByPolicy ?? false)
</script>

<template>
  <UiSettingsSection
    :title="tt('Sandbox')"
  >
    <template #description>
      {{ tt('The agent\'s commands run restricted by the operating system: they write only in the working directories, temp folders and toolchain caches, cannot read credential stores, and reach the network only through allowed hosts. Bypass mode skips permission prompts and leaves the sandbox as set here. Saved to your account, so it applies on every machine;') }} <code>sandbox.enabled</code> {{ tt('in a folder\'s') }} <code>.harness/settings.local.json</code> {{ tt('overrides it there.') }}
    </template>
    <UiNotice
      v-if="statusError || error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ statusError || error }}
    </UiNotice>
    <p
      v-if="unavailable"
      role="status"
      class="m-0 mb-3 border border-warn px-3 py-2 text-[12px] text-warn"
    >
      {{ tt('Not available on this machine: {0}. Commands run with your full rights.', [status?.reason]) }}
      <template v-if="required">
        {{ tt('Your administrator requires the sandbox, so commands are refused here.') }}
      </template>
    </p>
    <p
      v-else-if="status?.reason"
      role="status"
      class="m-0 mb-3 border border-default px-3 py-2 text-[12px] text-muted"
    >
      {{ status.reason }}
    </p>
    <UiSettingsToggle
      :model-value="required || form.sandbox.enabled"
      :label="tt('Run commands in the sandbox')"
      :description="required
        ? tt('Required by your administrator.')
        : tt('Applies from the next command. Commands the model asks to run outside it go to you, every time.')"
      :disabled="locked || required"
      @update:model-value="update({ enabled: $event })"
    />
    <UiSettingsRow
      for="sandbox-write-paths"
      :label="tt('More write paths')"
      :description="tt('One per line, absolute or starting with ~/. Protected paths (.git/hooks, shell startup files, ~/.ssh, harness settings) stay closed whatever this says.')"
    >
      <textarea
        id="sandbox-write-paths"
        :value="form.sandbox.allowedWritePaths.join('\n')"
        rows="3"
        spellcheck="false"
        class="w-64 border border-default bg-transparent px-2 py-1 text-[12.5px] text-strong"
        :disabled="locked"
        @change="update({ allowedWritePaths: lines($event) })"
      />
    </UiSettingsRow>
    <UiSettingsRow
      for="sandbox-hosts"
      :label="tt('More allowed hosts')"
      :description="tt('One per line: example.com, *.example.com, either with :port. Always allowed: {0}.', [status?.builtinHosts.join(', ')])"
    >
      <textarea
        id="sandbox-hosts"
        :value="form.sandbox.allowedHosts.join('\n')"
        rows="3"
        spellcheck="false"
        class="w-64 border border-default bg-transparent px-2 py-1 text-[12.5px] text-strong"
        :disabled="locked"
        @change="update({ allowedHosts: lines($event) })"
      />
    </UiSettingsRow>
    <UiSettingsToggle
      :model-value="form.sandbox.allowLocalhost"
      :label="tt('Allow localhost')"
      :description="tt('Commands may listen on local ports and reach what listens on this machine, which tests with a local server need. It also reaches every other local service. Preview servers always can.')"
      :disabled="locked"
      @update:model-value="update({ allowLocalhost: $event })"
    />
    <UiSettingsToggle
      :model-value="form.sandbox.autoAllowBash"
      :label="tt('Skip prompts for sandboxed commands')"
      :description="tt('A command that would ask for permission runs in the sandbox without asking. Deny and ask rules still apply.')"
      :disabled="locked"
      @update:model-value="update({ autoAllowBash: $event })"
    />
    <UiSettingsToggle
      :model-value="form.sandbox.outsideWithoutPrompt"
      :label="tt('Run outside the sandbox without a special prompt')"
      :description="status?.outsideRefusedByPolicy
        ? tt('Your administrator does not allow running outside the sandbox.')
        : tt('A command the model asks to run outside it gets the normal permission check, which bypass mode passes, instead of always asking you.')"
      :disabled="locked || status?.outsideRefusedByPolicy"
      @update:model-value="update({ outsideWithoutPrompt: $event })"
    />
  </UiSettingsSection>
</template>
