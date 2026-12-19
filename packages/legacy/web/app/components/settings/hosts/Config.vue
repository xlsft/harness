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
  { key: 'idleMinutes', label: tt('Idle timeout (minutes)'), min: 1, placeholder: '60' },
  { key: 'lifetimeHours', label: tt('Container lifetime (hours)'), min: 0.2, placeholder: '24' },
  { key: 'cacheGiB', label: tt('Size per cache (GiB)'), min: 0.125, placeholder: '10' }
] as const)
</script>

<template>
  <div class="mt-3 flex flex-col gap-3 text-xs text-strong">
    <div class="set-tile grid gap-3 p-4 sm:grid-cols-2">
      <h3 class="col-span-full text-sm font-semibold">
        {{ tt('Container') }}
      </h3>
      <label class="min-w-0 flex flex-col gap-1">
        {{ tt('Container image') }}
        <UiInput
          v-model="form.image"
          size="regular"
          placeholder="harness-agent"
        />
      </label>
      <label class="flex flex-col gap-1">
        {{ tt('Runtime') }}
        <UiSelect
          v-model="form.runtime"
          :options="[
            { value: '', label: tt('The engine\'s default (runc)') },
            { value: 'runsc', label: tt('gVisor (runsc), recommended') }
          ]"
        />
      </label>
      <label class="col-span-full flex flex-col gap-1">
        {{ tt('Other images a session may ask for, one per line') }}
        <UiTextarea
          v-model="form.allowedImages"
          rows="2"
          variant="plain"
          class="bg-default"
        />
      </label>
    </div>
    <div
      v-for="group in [{ key: 'resources', title: tt('Resources per session'), fields: limits.slice(0, 4) }, { key: 'lifetime', title: tt('Lifetime and cache'), fields: limits.slice(4) }]"
      :key="group.key"
      class="set-tile grid gap-3 p-4 sm:grid-cols-2"
    >
      <h3 class="col-span-full text-sm font-semibold">
        {{ group.title }}
      </h3>
      <label
        v-for="field in group.fields"
        :key="field.key"
        class="flex min-w-0 flex-col gap-1"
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
      <span
        v-if="group.key === 'resources'"
        class="col-span-full flex items-center gap-3 text-muted"
      >
        <UiToggle
          v-model="form.storageOptSize"
          :label="tt('The engine enforces the disk size (overlay2 on xfs with pquota, btrfs, zfs)')"
        />
        {{ tt('The engine enforces the disk size (overlay2 on xfs with pquota, btrfs, zfs)') }}
      </span>
      <template v-else>
        <label class="flex flex-col gap-1">
          {{ tt('Share caches') }}
          <UiSelect
            v-model="form.cacheScope"
            :options="[
              { value: 'user', label: tt('By one user\'s sessions') },
              { value: 'runner', label: tt('By everyone on this machine') }
            ]"
          />
        </label>
        <p
          v-if="form.cacheScope === 'runner'"
          class="col-span-full m-0 text-warn"
        >
          {{ tt('Shared caches let one user\'s agent put code in another\'s: share them only between people who trust each other.') }}
        </p>
      </template>
    </div>
  </div>
</template>
