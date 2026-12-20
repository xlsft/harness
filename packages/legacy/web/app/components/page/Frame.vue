<script setup lang="ts">
defineSlots<{ default?: () => unknown, sidebar?: () => unknown, workspace?: () => unknown }>()
const props = defineProps<{ shortcuts?: Parameters<typeof useShortcuts>[0] }>()
useShortcuts(props.shortcuts)
</script>

<template>
  <UDashboardGroup
    unit="px"
    storage="local"
    storage-key="harness-layout-2"
  >
    <slot name="sidebar">
      <AppSidebar />
    </slot>
    <slot name="workspace">
      <div class="relative h-svh min-w-0 flex-1">
        <PageHeader class="absolute inset-x-0 top-0 z-10" />
        <Suspense>
          <slot />
          <template #fallback>
            <UiLoader />
          </template>
        </Suspense>
      </div>
    </slot>
  </UDashboardGroup>
</template>
