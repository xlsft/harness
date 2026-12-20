<script setup lang="ts">
import { resolveSoftwareName } from '~/lib/cloud/software'
import { ref } from 'vue'
import type { Software } from '~/gen/harness/cloud/v1/cloud_pb'

const props = defineProps<{ installed?: string[], packages: Software[], locked?: boolean }>()
const selected = defineModel<string[]>({ required: true })

const draft = ref<string[]>()

function nameFor(id: string) {
  const item = props.packages.find(entry => entry.id === id)
  return item ? resolveSoftwareName(item) : id
}

const methods = {
  toggle(id: string) {
    if (!draft.value || props.installed?.includes(id)) return
    if (props.locked && !draft.value.includes(id)) return
    draft.value = draft.value.includes(id) ? draft.value.filter(item => item !== id) : [...draft.value, id]
  },
  apply() {
    if (!draft.value) return
    selected.value = [...new Set([...(props.installed ?? []), ...draft.value.filter(id => props.packages.some(item => item.id === id))])]
    draft.value = undefined
  }
}
</script>

<template>
  <button
    type="button"
    aria-haspopup="dialog"
    class="set-tile flex w-full min-w-0 items-center gap-3 p-4 text-left text-xs hover:bg-hover"
    @click="draft = [...selected]"
  >
    <span class="font-medium text-strong">{{ tt('Software') }}</span>
    <span class="ml-auto truncate text-muted">{{ selected.map(nameFor).join(', ') || tt('Base image only') }}</span>
    <UiIcon
      name="right"
      :size="14"
      class="shrink-0 text-muted"
    />
  </button>
  <SettingsAddDialog
    v-if="draft"
    :title="tt('Software')"
    back
    @back="draft = undefined"
    @close="draft = undefined"
  >
    <div class="set-tile p-4 text-xs">
      <p
        v-if="installed?.length"
        class="mb-3 text-muted"
      >
        {{ tt('Installed software cannot be removed.') }}
      </p>
      <p
        v-if="locked"
        class="mb-3 text-muted"
      >
        {{ tt('To install more software, enable internet access and save your changes first.') }}
      </p>
      <div class="grid gap-3 sm:grid-cols-2">
        <SettingsCheckSwitch
          v-for="item in packages"
          :key="item.id"
          :label="resolveSoftwareName(item)"
          :checked="draft.includes(item.id)"
          :disabled="installed?.includes(item.id) || (locked && !draft.includes(item.id))"
          class="min-w-0 text-left disabled:opacity-60"
          @toggle="methods.toggle(item.id)"
        >
          <span class="min-w-0">
            <span class="block text-strong">{{ resolveSoftwareName(item) }}</span>
            <span class="block text-muted wrap-anywhere">{{ item.tools.join(', ') }}</span>
          </span>
        </SettingsCheckSwitch>
      </div>
    </div>
    <template #footer>
      <UiButton
        size="md"
        @click="draft = undefined"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        @click="methods.apply"
      >
        {{ tt('Done') }}
      </UiButton>
    </template>
  </SettingsAddDialog>
</template>
