<script setup lang="ts">
import { useMemorySettings } from '~/composables/settings/useMemorySettings'

defineProps<{ serverOnly?: boolean }>()
const { preference, failure, key, project, options, editor, select, edit, empty } = useMemorySettings()
</script>

<template>
  <UiSettingsSection
    :title="tt('Memory')"
    :description="serverOnly ? tt('Manage private notes for web chats. Enabled notes are sent to the selected model with every message.') : tt('Let the agent remember project decisions between sessions. Notes are private to you and sync through your account.')"
  >
    <UiNotice
      v-if="preference.error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ preference.error }}
    </UiNotice>
    <UiSettingsToggle
      class="mb-4"
      :model-value="preference.form.autoMemoryEnabled"
      :label="tt('Auto memory')"
      :description="tt('Off, the agent neither writes notes nor sees them. What is stored stays here until you delete it.')"
      :disabled="!preference.loaded || preference.pending.has('autoMemoryEnabled')"
      @update:model-value="preference.save('autoMemoryEnabled', $event)"
    />
    <UiNotice
      v-if="failure"
      variant="error"
      appearance="outline"
    >
      {{ failure }}
    </UiNotice>
    <p
      v-if="empty"
      class="m-0 text-[12.5px] text-muted"
    >
      {{ tt('No notes yet.') }}
    </p>
    <template v-if="options.length">
      <div class="mb-3 flex items-center gap-3 text-[12.5px] text-muted">
        <span
          v-if="serverOnly"
          class="flex-1"
        >{{ tt('Web chats') }}</span>
        <span v-else>{{ tt('Project') }}</span>
        <UiSelect
          v-if="!serverOnly"
          :model-value="key"
          class="min-w-[260px] flex-1"
          :options="options"
          :aria-label="tt('Project')"
          @update:model-value="select"
        />
        <UiButton
          size="md"
          :disabled="!project"
          @click="edit()"
        >
          {{ tt('New note') }}
        </UiButton>
      </div>

      <p
        v-if="project && !project.files.length"
        class="m-0 text-[12.5px] text-muted"
      >
        {{ serverOnly ? tt('No notes yet.') : tt('No notes for this project yet.') }}
      </p>
      <div class="set-list">
        <button
          v-for="f in project?.files ?? []"
          :key="f.name"
          type="button"
          class="set-tile flex flex-col gap-1 px-4 py-3 text-left hover:bg-hover"
          @click="edit(f)"
        >
          <span class="shrink-0 font-mono text-[12px] text-strong">{{ f.name }}</span>
          <span class="min-w-0 flex-1 truncate text-[12px] text-muted">{{ f.description }}</span>
        </button>
      </div>

      <form
        v-if="editor"
        class="set-tile mt-3 flex flex-col gap-3 p-4"
        @submit.prevent="editor.submit('save')"
      >
        <UiNotice
          v-if="editor.error"
          variant="error"
          appearance="outline"
        >
          {{ editor.error }}
        </UiNotice>
        <UiInput
          v-if="editor.isNew"
          v-model="editor.draft.name"
          size="regular"
          placeholder="name (letters, digits, _ and -)"
          :aria-label="tt('Note name')"
          class="font-mono"
        />
        <span
          v-else
          class="font-mono text-[12px] text-strong"
        >{{ editor.draft.name }}</span>
        <UiTextarea
          v-model="editor.draft.content"
          :aria-label="tt('Note')"
          rows="12"
        />
        <div class="flex items-center gap-2">
          <UiButton
            size="md"
            variant="primary"
            type="submit"
            :disabled="editor.pending"
          >
            {{ tt('Save') }}
          </UiButton>
          <UiButton
            size="md"
            variant="ghost"
            @click="editor = undefined"
          >
            {{ tt('Cancel') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            v-if="!editor.isNew"
            size="md"
            tone="danger"
            :disabled="editor.pending"
            @click="editor.submit('delete')"
          >
            {{ editor.confirming ? tt('Delete for good') : tt('Delete') }}
          </UiButton>
        </div>
      </form>

      <details
        v-if="project?.index"
        class="mt-4 text-[12px] text-muted"
      >
        <summary class="cursor-pointer">
          {{ tt('The index a new session loads') }}
        </summary>
        <pre class="m-0 mt-2 overflow-auto border border-line p-2 font-mono text-[12px] text-toned">{{ project.index }}</pre>
      </details>
    </template>
  </UiSettingsSection>
</template>
