<script setup lang="ts">
import { useImportFolder } from '~/composables/forms/useImportFolder'

const props = defineProps<{ busy?: boolean, showRecent?: boolean }>()
const emit = defineEmits<{ look: [path: string] }>()
const path = defineModel<string>({ default: '' })

const { folders, error, look, browse, canBrowse } = useImportFolder(path, folder => emit('look', folder))
</script>

<template>
  <form
    class="mb-2 flex gap-2"
    @submit.prevent="look()"
  >
    <UiInput
      v-model="path"
      size="regular"
      :placeholder="tt('Folder path')"
      :aria-label="tt('Folder path')"
      class="min-w-0 flex-1"
    />
    <UiButton
      v-if="canBrowse"
      size="md"
      @click="browse"
    >
      {{ tt('Choose…') }}
    </UiButton>
    <UiButton
      size="md"
      type="submit"
      :disabled="props.busy || !path.trim()"
    >
      {{ tt('Look') }}
    </UiButton>
  </form>
  <p
    v-if="error"
    role="alert"
    class="set-sub text-error"
  >
    {{ error }}
  </p>
  <div
    v-if="props.showRecent && folders.length"
    class="mb-3 flex flex-wrap gap-1.5"
  >
    <UiButton
      v-for="f in folders.slice(0, 6)"
      :key="f.path"
      size="md"
      :title="f.path"
      @click="look(f.path)"
    >
      {{ f.name }}
    </UiButton>
  </div>
</template>
