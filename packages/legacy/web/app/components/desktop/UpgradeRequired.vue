<script setup lang="ts">
import type { DesktopUpgrade } from '~~/modules/platform/desktop'
import { useDesktopUpgrade } from '~/composables/platform/useDesktopUpgrade'

const props = defineProps<{ upgrade: DesktopUpgrade }>()
const emit = defineEmits<{ disconnected: [] }>()
const { update, submit, disconnect, pending, error } = useDesktopUpgrade(props.upgrade, () => emit('disconnected'))
</script>

<template>
  <main class="flex h-svh items-center justify-center bg-default px-5">
    <div class="flex w-full max-w-[420px] flex-col gap-4">
      <UiWordmark class="h-[22px] w-auto self-start text-strong" />
      <h1 class="text-[17px] font-semibold text-strong">
        {{ tt('Update Harness to connect') }}
      </h1>
      <p class="text-[13px] text-toned">
        {{ tt('Server {0} requires desktop {1} or later. You have {2}.', [upgrade.serverVersion, upgrade.minimum, upgrade.current]) }}
      </p>
      <p
        v-if="error || update.error.value"
        role="alert"
        class="text-xs text-bad"
      >
        {{ error || update.error.value }}
      </p>
      <div class="flex gap-2">
        <UiButton
          variant="primary"
          :disabled="pending"
          @click="submit"
        >
          {{ update.phase.value === 'installed' ? tt('Restart') : tt('Update') }}
        </UiButton>
        <UiButton
          :disabled="pending"
          @click="disconnect"
        >
          {{ tt('Disconnect') }}
        </UiButton>
      </div>
    </div>
  </main>
</template>
