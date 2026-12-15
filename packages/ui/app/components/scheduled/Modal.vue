<script setup lang="ts">
import { useScheduleStore } from '~/stores/schedule.store'
import { errorText } from '~/lib/library/types'
import {
  cronOfSimple,
  FREQUENCY_OPTIONS,
  simpleOfCron,
  TRIGGER_OPTIONS,
  WEEKDAY_OPTIONS,
  type Frequency,
  type ScheduleDraft
} from '~/lib/schedule/types'

interface Option { value: string, label: string }

const props = defineProps<{
  draft: ScheduleDraft
  folders: Option[]
  modes: Option[]
  hosts: Option[]
}>()
const emit = defineEmits<{ close: [], saved: [] }>()
const schedules = useScheduleStore()
const d = ref<ScheduleDraft>({ ...props.draft })
const simple = simpleOfCron(d.value.cron)
const state = ref<{
  shown: boolean
  saving?: boolean
  advanced?: boolean
  error?: string
  frequency: Frequency
  time: string
  minute: string
  weekday: string
}>({
  shown: true,
  frequency: simple.frequency,
  time: simple.time,
  minute: simple.time.slice(3),
  weekday: String(simple.weekday)
})

const title = computed<string>(() => d.value.id ? tt('Edit scheduled task') : tt('New scheduled task'))
const canSave = computed<boolean>(() => d.value.prompt.trim().length > 0 && !state.value.saving)

async function submit() {
  if (!canSave.value) return
  state.value.saving = true
  try {
    await schedules.save(d.value)
    state.value.shown = false
    emit('saved')
  } catch (error) {
    state.value.error = errorText(error)
  } finally {
    state.value.saving = undefined
  }
}

watch(() => [state.value.frequency, state.value.time, state.value.minute, state.value.weekday], () => {
  if (state.value.frequency === 'custom') return
  const time = state.value.frequency === 'hourly' ? `00:${state.value.minute.padStart(2, '0')}` : state.value.time
  d.value.cron = cronOfSimple({ frequency: state.value.frequency, time, weekday: Number(state.value.weekday) }, d.value.cron)
})

const area = 'w-full resize-y border border-accented bg-default px-3 py-2.5 text-[13px] leading-[1.6] text-strong outline-none placeholder:text-dimmed focus:border-accent'
</script>

<template>
  <Teleport to="body">
    <Transition
      name="h-modal"
      appear
      @after-leave="emit('close')"
    >
      <div
        v-if="state.shown"
        class="fixed inset-0 z-40 flex items-center justify-center bg-ground/60 p-6"
        @pointerdown.self="state.shown = false"
        @keydown.esc="state.shown = false"
      >
        <form
          role="dialog"
          aria-modal="true"
          :aria-label="title"
          class="flex max-h-full w-[min(560px,100%)] flex-col overflow-hidden rounded-panel border border-line-strong bg-default text-[12.5px]"
          @submit.prevent="submit"
        >
          <div class="flex h-12 shrink-0 items-center gap-2 pr-2 pl-5">
            <h2 class="m-0 flex-1 text-[14px] font-semibold text-strong">
              {{ title }}
            </h2>
            <UiIconButton
              icon="close"
              :label="tt('Close')"
              @click="state.shown = false"
            />
          </div>

          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-4">
            <label class="flex flex-col gap-1.5 text-strong">
              {{ tt('Name') }}
              <UiInput
                v-model="d.name"
                size="md"
                :placeholder="tt('Optional')"
              />
            </label>

            <label class="flex flex-col gap-1.5 text-strong">
              {{ tt('Instructions') }}
              <textarea
                v-model="d.prompt"
                rows="7"
                :class="area"
                :placeholder="tt('What to do on each run. A slash command works too.')"
              />
            </label>

            <div class="flex flex-col gap-1.5">
              <span class="text-strong">{{ tt('Trigger') }}</span>
              <div class="flex items-center gap-2">
                <div class="min-w-0 flex-1">
                  <UiSelect
                    v-model="d.trigger"
                    :options="TRIGGER_OPTIONS"
                    :aria-label="tt('Trigger')"
                  />
                </div>
                <template v-if="d.trigger === 'cron'">
                  <div class="min-w-0 flex-1">
                    <UiSelect
                      v-model="state.frequency"
                      :options="FREQUENCY_OPTIONS"
                      :aria-label="tt('How often')"
                    />
                  </div>
                  <div
                    v-if="state.frequency === 'weekly'"
                    class="min-w-0 flex-1"
                  >
                    <UiSelect
                      v-model="state.weekday"
                      :options="WEEKDAY_OPTIONS"
                      :aria-label="tt('Day')"
                    />
                  </div>
                  <label
                    v-if="state.frequency === 'hourly'"
                    class="flex shrink-0 items-center gap-1.5 text-muted"
                  >
                    {{ tt('at minute') }}
                    <UiInput
                      v-model="state.minute"
                      inputmode="numeric"
                      maxlength="2"
                      size="md"
                      class="w-16"
                      :aria-label="tt('Minute')"
                    />
                  </label>
                  <UiInput
                    v-else-if="state.frequency !== 'custom'"
                    v-model="state.time"
                    type="time"
                    size="md"
                    class="w-30 shrink-0"
                    :aria-label="tt('Time')"
                  />
                  <UiInput
                    v-else
                    v-model="d.cron"
                    size="md"
                    class="min-w-0 flex-1 font-mono"
                    :aria-label="tt('Minute, hour, day, month, weekday')"
                    placeholder="0 9 * * 1-5"
                  />
                </template>
                <UiInput
                  v-else-if="d.trigger === 'once'"
                  v-model="d.at"
                  type="datetime-local"
                  size="md"
                  :aria-label="tt('At')"
                />
                <label
                  v-else-if="d.trigger === 'interval'"
                  class="flex items-center gap-1.5 text-muted"
                >
                  <UiInput
                    v-model="d.everyMinutes"
                    inputmode="decimal"
                    size="md"
                    class="w-20"
                    :aria-label="tt('Minutes between runs')"
                  />
                  {{ tt('minutes') }}
                </label>
              </div>
              <textarea
                v-if="d.trigger === 'file'"
                v-model="d.paths"
                rows="2"
                :class="[area, 'font-mono']"
                :aria-label="tt('Files to watch in the folder, one pattern per line')"
                placeholder="src/**/*.go"
              />
              <p
                v-if="d.trigger === 'file'"
                class="m-0 text-[11.5px] text-muted"
              >
                {{ tt('Files to watch in the folder, one pattern per line.') }}
              </p>
              <p
                v-if="d.trigger === 'webhook'"
                class="m-0 text-[11.5px] text-muted"
              >
                {{ tt('The address to post to appears in the list once the task has reached the server. What is posted reaches the run as data, never as instructions.') }}
              </p>
            </div>

            <div class="flex items-center justify-between gap-3 border-t border-line pt-4">
              <span class="flex flex-col gap-0.5">
                <span class="text-strong">{{ tt('Folder') }}</span>
                <span class="text-[11.5px] text-muted">{{ tt('Where each run works. Without one it only talks.') }}</span>
              </span>
              <div class="w-[240px] shrink-0">
                <UiSelect
                  v-model="d.cwd"
                  :options="folders"
                  :aria-label="tt('Folder')"
                />
              </div>
            </div>

            <div class="flex flex-col gap-3 border-t border-line pt-4">
              <button
                type="button"
                class="flex items-center text-left text-strong"
                :aria-expanded="state.advanced"
                @click="state.advanced = !state.advanced"
              >
                <span class="flex-1">{{ tt('Advanced settings') }}</span>
                <UiIcon
                  name="down"
                  :size="12"
                  class="text-muted transition-transform duration-150"
                  :class="state.advanced && 'rotate-180'"
                />
              </button>
              <template v-if="state.advanced">
                <div class="flex items-center justify-between gap-3">
                  <span class="text-toned">{{ tt('Permissions') }}</span>
                  <div class="w-[240px] shrink-0">
                    <UiSelect
                      v-model="d.permissionMode"
                      :options="modes"
                      :aria-label="tt('Permissions')"
                    />
                  </div>
                </div>
                <label class="flex items-center justify-between gap-3 text-toned">
                  {{ tt('Run once when back if a time was missed') }}
                  <UiToggle
                    v-model="d.catchUp"
                    :label="tt('Run once when back if a time was missed')"
                  />
                </label>
                <label class="flex items-center justify-between gap-3 text-toned">
                  {{ tt('Each run on its own copy of the repository') }}
                  <UiToggle
                    v-model="d.worktree"
                    :label="tt('Each run on its own copy of the repository')"
                  />
                </label>
                <div
                  v-if="hosts.length > 1"
                  class="flex flex-col gap-2"
                >
                  <div class="flex items-center justify-between gap-3">
                    <span class="text-toned">{{ tt('While its machine is away') }}</span>
                    <div class="w-[240px] shrink-0">
                      <UiSelect
                        v-model="d.awayHostId"
                        :options="hosts"
                        :aria-label="tt('While its machine is away')"
                      />
                    </div>
                  </div>
                  <UiInput
                    v-if="d.awayHostId"
                    v-model="d.repositoryKey"
                    size="md"
                    :aria-label="tt('Repository')"
                    :placeholder="tt('host/owner/repository (default: the folder\'s remote)')"
                  />
                </div>
              </template>
            </div>
          </div>

          <UiNotice
            v-if="state.error"
            variant="error"
            appearance="plain"
            class="shrink-0 px-5 pb-3"
          >
            {{ state.error }}
          </UiNotice>
          <div class="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">
            <UiButton
              size="md"
              @click="state.shown = false"
            >
              {{ tt('Cancel') }}
            </UiButton>
            <UiButton
              variant="primary"
              size="md"
              type="submit"
              :disabled="!canSave"
            >
              {{ d.id ? tt('Save') : tt('Create') }}
            </UiButton>
          </div>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>
