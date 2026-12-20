<script setup lang="ts">
defineProps<{ host?: boolean, minimumDisk?: number, available: { cpu: number, ram: number, disk: number } }>()
const cpu = defineModel<number>('cpu', { required: true })
const disk = defineModel<number>('disk', { required: true })
const ram = defineModel<number>('ram', { required: true })
</script>

<template>
  <section class="set-tile min-w-0 p-4 text-xs">
    <h3 class="mb-3 font-medium text-strong">
      {{ tt('Resource limits') }}
    </h3>
    <div class="grid grid-cols-2 gap-4 tabular-nums">
      <div class="flex min-w-0 flex-col gap-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-1">
          <span>{{ tt('CPU') }}</span>
          <span class="text-right text-strong">{{ cpu }} <span class="text-muted">/ {{ tt('{0} vCPU', [available.cpu]) }}</span></span>
        </div>
        <UiSlider
          v-model="cpu"
          :ticks="16"
          :min="1"
          :max="available.cpu"
          :label="tt('CPU')"
          :value-text="tt('{0} vCPU', [cpu])"
        />
      </div>
      <div class="flex min-w-0 flex-col gap-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-1">
          <span>{{ tt('RAM') }}</span>
          <span class="text-right text-strong">{{ ram }} <span class="text-muted">/ {{ tt('{0} GiB', [available.ram]) }}</span></span>
        </div>
        <UiSlider
          v-model="ram"
          :ticks="16"
          :min="1"
          :max="available.ram"
          :label="tt('RAM')"
          :value-text="tt('{0} GiB', [ram])"
        />
      </div>
      <div class="col-span-2 flex min-w-0 flex-col gap-2">
        <div class="flex flex-wrap items-baseline justify-between gap-x-1">
          <span>{{ tt('Disk') }}</span>
          <span class="text-right text-strong">{{ disk }} <span class="text-muted">/ {{ tt('{0} GiB', [available.disk]) }}</span></span>
        </div>
        <UiSlider
          v-model="disk"
          :ticks="32"
          :min="minimumDisk ?? 1"
          :max="available.disk"
          :label="tt('Disk limit')"
          :value-text="tt('{0} GiB', [disk])"
        />
      </div>
    </div>
    <p
      v-if="host || minimumDisk"
      class="mt-3 text-muted"
    >
      {{ host ? tt('{0} GiB left for the host.', [available.disk - disk]) : tt('You can only increase the disk limit.') }}
    </p>
  </section>
</template>
