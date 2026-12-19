<script setup lang="ts">
import { useScheduleForm } from '~/composables/schedule/useScheduleForm'
import { FREQUENCY_OPTIONS, TRIGGER_OPTIONS, WEEKDAY_OPTIONS, type ScheduleDraft } from '~/lib/schedule/types'

const props = defineProps<{ draft: ScheduleDraft }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const { draft: form, shown, timing, modes, hosts, folders, valid, submit, pending, error } = useScheduleForm(props.draft, () => emit('saved'))
const advanced = ref<boolean>(false)
const title = computed<string>(() => form.value.id ? tt('Edit scheduled task') : tt('New scheduled task'))

function dismiss() {
  if (!pending.value) shown.value = false
}
</script>

<template>
  <UiModal
    data-settings-controls
    :open="shown"
    :label="title"
    as="form"
    class="max-h-full w-[min(560px,100%)] overflow-hidden bg-default text-[12.5px]"
    appear
    @after-leave="emit('close')"
    @dismiss="dismiss"
    @submit.prevent="submit"
  >
    <div class="dialog-head">
      <h2 class="dialog-title">
        {{ title }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        :disabled="pending"
        @click="dismiss"
      />
    </div>

    <div
      :inert="pending"
      class="flex min-h-0 flex-1 flex-col gap-4 dialog-body"
    >
      <UiField
        v-model="form.name"
        :label="tt('Name')"
        size="md"
        :placeholder="tt('Optional')"
      />
      <UiField
        v-model="form.prompt"
        :label="tt('Instructions')"
        multiline
        variant="plain"
        size="regular"
        spellcheck="true"
        rows="5"
        :placeholder="tt('What to do on each run. A slash command works too.')"
      />

      <div class="flex flex-col gap-1.5">
        <span class="text-strong">{{ tt('Trigger') }}</span>
        <div class="flex items-center gap-2 max-sm:grid max-sm:grid-cols-1">
          <div class="min-w-0 flex-1">
            <UiSelect
              v-model="form.trigger"
              :options="TRIGGER_OPTIONS"
              :aria-label="tt('Trigger')"
            />
          </div>
          <template v-if="form.trigger === 'cron'">
            <div class="min-w-0 flex-1">
              <UiSelect
                v-model="timing.frequency"
                :options="FREQUENCY_OPTIONS"
                :aria-label="tt('How often')"
              />
            </div>
            <div
              v-if="timing.frequency === 'weekly'"
              class="min-w-0 flex-1"
            >
              <UiSelect
                v-model="timing.weekday"
                :options="WEEKDAY_OPTIONS"
                :aria-label="tt('Day')"
              />
            </div>
            <label
              v-if="timing.frequency === 'hourly'"
              class="flex shrink-0 items-center gap-1.5 text-muted"
            >
              {{ tt('at minute') }}
              <UiInput
                v-model="timing.minute"
                inputmode="numeric"
                maxlength="2"
                size="md"
                class="w-16"
                :aria-label="tt('Minute')"
              />
            </label>
            <UiInput
              v-else-if="timing.frequency !== 'custom'"
              v-model="timing.time"
              type="time"
              size="md"
              class="w-30 shrink-0 max-sm:w-full"
              :aria-label="tt('Time')"
            />
            <UiInput
              v-else
              v-model="form.cron"
              size="md"
              class="min-w-0 flex-1 font-mono"
              :aria-label="tt('Minute, hour, day, month, weekday')"
              placeholder="0 9 * * 1-5"
            />
          </template>
          <UiInput
            v-else-if="form.trigger === 'once'"
            v-model="form.at"
            type="datetime-local"
            size="md"
            :aria-label="tt('At')"
          />
          <label
            v-else-if="form.trigger === 'interval'"
            class="flex items-center gap-1.5 text-muted"
          >
            <UiInput
              v-model="form.everyMinutes"
              inputmode="decimal"
              size="md"
              class="w-20"
              :aria-label="tt('Minutes between runs')"
            />
            {{ tt('minutes') }}
          </label>
        </div>
        <UiTextarea
          v-if="form.trigger === 'file'"
          v-model="form.paths"
          rows="2"
          variant="code"
          :aria-label="tt('Files to watch in the folder, one pattern per line')"
          placeholder="src/**/*.go"
        />
        <p
          v-if="form.trigger === 'file'"
          class="m-0 text-[11.5px] text-muted"
        >
          {{ tt('Files to watch in the folder, one pattern per line.') }}
        </p>
        <p
          v-if="form.trigger === 'webhook'"
          class="m-0 text-[11.5px] text-muted"
        >
          {{ tt('The address to post to appears in the list once the task has reached the server. What is posted reaches the run as data, never as instructions.') }}
        </p>
      </div>

      <UiSettingsSelect
        v-model="form.cwd"
        :label="tt('Folder')"
        :description="tt('Where each run works. Without one it only talks.')"
        :options="folders"
        wide
      />

      <UiDisclosureRow
        :expanded="advanced"
        @toggle="advanced = !advanced"
      >
        <template #summary>
          <span class="flex-1 text-strong">{{ tt('Advanced settings') }}</span>
        </template>
        <UiSettingsSelect
          v-model="form.permissionMode"
          :label="tt('Permissions')"
          :options="modes"
          wide
        />
        <UiSettingsToggle
          v-model="form.catchUp"
          :label="tt('Run once when back if a time was missed')"
        />
        <UiSettingsToggle
          v-model="form.worktree"
          :label="tt('Each run on its own copy of the repository')"
        />
        <template v-if="hosts.length > 1">
          <UiSettingsSelect
            v-model="form.awayHostId"
            :label="tt('While its machine is away')"
            :options="hosts"
            wide
          />
          <UiInput
            v-if="form.awayHostId"
            v-model="form.repositoryKey"
            size="md"
            :aria-label="tt('Repository')"
            :placeholder="tt('host/owner/repository (default: the folder\'s remote)')"
          />
        </template>
      </UiDisclosureRow>
    </div>

    <UiNotice
      v-if="error"
      variant="error"
      appearance="plain"
      class="shrink-0 px-5 pb-3"
    >
      {{ error }}
    </UiNotice>
    <div class="dialog-actions">
      <UiButton
        size="md"
        :disabled="pending"
        @click="dismiss"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        variant="primary"
        size="md"
        type="submit"
        :disabled="!valid || pending"
      >
        {{ form.id ? tt('Save') : tt('Create') }}
      </UiButton>
    </div>
  </UiModal>
</template>
