<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { useTrackerChoices } from '~/composables/issues/useTrackerChoices'
import { errorText } from '~/lib/library/types'
import type { StageInit } from '~/lib/issues/types'
import { useIssuesStore } from '~/stores/issues.store'

type Binding = NonNullable<StageInit['inputs' | 'outputs']>[number]

const props = defineProps<{ trackers: ReturnType<typeof useTrackerChoices> }>()
const emit = defineEmits<{ remove: [] }>()
const binding = defineModel<Binding>({ required: true })
const project = defineModel<string>('project', { default: '' })
const issues = useIssuesStore()
const fieldsId = useId()
const input = computed(() => 'query' in binding.value ? binding.value : undefined)
const output = computed(() => 'fields' in binding.value ? binding.value : undefined)
const key = computed(() => props.trackers.keyOf(binding.value.connection))
const known = computed<boolean>(() => !binding.value.connection.id || !!props.trackers.reference(key.value))
const term = computed<string>(() => input.value?.query ?? project.value.trim())
const preview = ref<{ pending?: boolean, error?: string, values?: string[] }>({})

function select(value: string) {
  const connection = props.trackers.reference(value)
  if (connection) binding.value.connection = connection
}

watch([key, term], () => {
  preview.value = {}
}, { flush: 'sync' })

async function check() {
  if (!known.value || !term.value.trim() || preview.value.pending) return
  preview.value = { pending: true }
  const request = preview.value
  const { connection } = binding.value
  try {
    request.values = input.value
      ? (await issues.searchConnection(connection, term.value)).map(issue => issue.id)
      : (await issues.listFields(connection, term.value)).map(field => field.name)
  } catch (cause) {
    request.error = errorText(cause)
  } finally {
    request.pending = undefined
  }
}
</script>

<template>
  <div class="flex flex-col gap-1 border-l-2 border-line pl-2">
    <div class="flex flex-wrap items-center gap-2 text-[12px] text-toned">
      <span class="w-[46px]">{{ input ? tt('Input') : tt('Output') }}</span>
      <div
        v-if="known"
        class="w-[170px] shrink-0"
      >
        <UiSelect
          :model-value="key"
          :options="trackers.options.value"
          :aria-label="tt('Connection')"
          @update:model-value="select(String($event))"
        />
      </div>
      <span
        v-else
        class="text-muted"
        :title="binding.connection.id"
      >{{ input ? tt('A connection on another device') : binding.connection.id }}</span>
      <template v-if="input">
        <UiInput
          v-model="input.query"
          :placeholder="trackers.queryExample(key)"
          :aria-label="tt('Query')"
          class="min-w-45 flex-1 font-mono"
        />
        <label class="flex items-center gap-1">
          {{ tt('every') }}
          <input
            v-model.number="input.intervalSeconds"
            type="number"
            min="60"
            max="86400"
            :aria-label="tt('Seconds between polls')"
            class="h-7 w-18 border border-line bg-transparent px-2 text-xs text-strong outline-none focus:border-accent"
          >
          {{ tt('s') }}
        </label>
        <UiButton
          size="sm"
          :disabled="!known || !term.trim() || preview.pending"
          @click="check"
        >
          {{ tt('Test') }}
        </UiButton>
      </template>
      <UiButton
        size="sm"
        variant="ghost"
        @click="emit('remove')"
      >
        {{ tt('Remove') }}
      </UiButton>
    </div>
    <UiNotice
      v-if="preview.error"
      variant="error"
      appearance="plain"
    >
      {{ preview.error }}
    </UiNotice>
    <template v-if="input && preview.values">
      <p
        v-if="preview.values.length"
        class="m-0 text-xs text-muted"
      >
        {{ preview.values.join(', ') }}
      </p>
      <UiEmpty
        v-else
        :title="tt('Nothing matches.')"
      />
    </template>
    <template v-if="output">
      <datalist :id="fieldsId">
        <option
          v-for="name in preview.values"
          :key="name"
          :value="name"
        />
      </datalist>
      <div
        v-for="(field, index) in output.fields"
        :key="index"
        class="flex flex-wrap items-center gap-2 text-[12px] text-toned"
      >
        <span class="w-[46px]">{{ tt('sets') }}</span>
        <UiInput
          v-model="field.name"
          :placeholder="tt('Field, such as Stage')"
          :aria-label="tt('Field')"
          :list="fieldsId"
          class="w-38"
        />
        <UiInput
          v-model="field.value"
          :placeholder="tt('Value, such as Review')"
          :aria-label="tt('Value')"
          class="w-38"
        />
        <UiInput
          v-model="project"
          :placeholder="tt('Project to read fields from')"
          :aria-label="tt('Project to read fields from')"
          class="w-42"
        />
        <UiButton
          size="sm"
          variant="ghost"
          :disabled="!known || !term || preview.pending"
          @click="check"
        >
          {{ tt('Load fields') }}
        </UiButton>
      </div>
      <UiInput
        v-model="output.comment"
        :placeholder="tt('A comment to post as well (optional)')"
        :aria-label="tt('Comment')"
      />
    </template>
  </div>
</template>
