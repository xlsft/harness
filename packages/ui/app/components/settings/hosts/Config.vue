<script setup lang="ts">
// A runner's image, runtime, limits and timeouts (docs/design/cloud-sessions.md). Empty fields keep the server's defaults,
// shown as placeholders; the server checks every value.
import type { RunnerConfigForm } from '~/lib/hosts/types'

const form = defineModel<RunnerConfigForm>({ required: true })
const limits = computed(() => [
  { key: 'cpus', label: tt('CPUs'), min: 0.1, step: 0.5, placeholder: '2' },
  { key: 'memoryGiB', label: tt('Memory, GiB'), min: 0.125, placeholder: '4' },
  { key: 'diskGiB', label: tt('Disk, GiB'), min: 1, placeholder: '20' },
  { key: 'pids', label: tt('Processes'), min: 64, placeholder: '1024' },
  { key: 'idleMinutes', label: tt('Removed when idle for, minutes'), min: 1, placeholder: '60' },
  { key: 'lifetimeHours', label: tt('Longest life of a container, hours'), min: 0.2, placeholder: '24' },
  { key: 'cacheGiB', label: tt('Caches, GiB each'), min: 0.125, placeholder: '10' }
] as const)
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
      <label class="col-span-full flex flex-col gap-1 text-muted">
        {{ tt('Image') }}
        <UiInput
          v-model="form.image"
          size="regular"
          placeholder="harness-agent"
        />
      </label>
      <label class="flex flex-col gap-1 text-muted">
        {{ tt('Runtime') }}
        <UiSelect
          v-model="form.runtime"
          :options="[
            { value: '', label: tt('The engine\'s default (runc)') },
            { value: 'runsc', label: tt('gVisor (runsc), recommended') }
          ]"
        />
      </label>
      <label
        v-for="field in limits"
        :key="field.key"
        class="flex min-w-0 flex-col gap-1 text-muted"
      >
        {{ field.label }}
        <UiInput
          v-model="form[field.key]"
          type="number"
          size="regular"
          :min="field.min"
          :step="'step' in field ? field.step : undefined"
          :placeholder="field.placeholder"
        />
      </label>
      <label class="flex flex-col gap-1 text-muted">
        {{ tt('Caches shared') }}
        <UiSelect
          v-model="form.cacheScope"
          :options="[
            { value: 'user', label: tt('By one user\'s sessions') },
            { value: 'runner', label: tt('By everyone on this machine') }
          ]"
        />
      </label>
    </div>
    <label class="flex flex-col gap-1 text-muted">
      {{ tt('Other images a session may ask for, one per line') }}
      <UiTextarea
        v-model="form.allowedImages"
        rows="2"
        variant="plain"
      />
    </label>
    <span class="flex items-center gap-1.5 text-muted">
      <UiToggle
        v-model="form.storageOptSize"
        :label="tt('The engine enforces the disk size (overlay2 on xfs with pquota, btrfs, zfs)')"
      />
      {{ tt('The engine enforces the disk size (overlay2 on xfs with pquota, btrfs, zfs)') }}
    </span>
    <p
      v-if="form.cacheScope === 'runner'"
      class="m-0 text-warn"
    >
      {{ tt('Shared caches let one user\'s agent put code in another\'s: share them only between people who trust each other.') }}
    </p>
  </div>
</template>
