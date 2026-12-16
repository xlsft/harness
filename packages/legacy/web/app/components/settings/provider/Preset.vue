<script setup lang="ts">
defineProps<{
  monogram: string
  name: string
  description: string
  docsUrl?: string
  connected: boolean
  canConnect: boolean
  adminOnly?: boolean
}>()
const emit = defineEmits<{ connect: [] }>()
</script>

<template>
  <div class="flex items-center gap-3 px-4 py-3">
    <UiMonogram
      icon="box"
      :text="monogram"
      :dim="!connected"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="flex items-center gap-2 text-[12.5px] text-strong">
        {{ name }}
        <span
          v-if="connected"
          class="text-[11px] text-ok"
        >{{ tt('connected') }}</span>
      </span>
      <span class="set-desc break-words">{{ description }}</span>
    </span>
    <AppExternalLink
      v-if="docsUrl"
      :href="docsUrl"
      class="max-sm:hidden"
    >
      {{ tt('Docs') }}
    </AppExternalLink>
    <slot name="actions">
      <span
        v-if="adminOnly"
        class="text-[11px] text-dimmed"
      >{{ tt('admins connect it') }}</span>
      <UiButton
        v-else-if="canConnect"
        size="md"
        @click="emit('connect')"
      >
        {{ tt('Connect') }}
      </UiButton>
    </slot>
  </div>
</template>
