<script setup lang="ts">
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { resolveViews, STYLE_VIEWS } from '~/stores/styles.store'
import { errorText } from '~/lib/error'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'

const props = defineProps<{ server?: boolean }>()
const styles = useStylesStore()
const toast = useToast()
const state = ref<{ busy?: boolean, retry: number }>({ retry: 0 })
const { data, failure } = useSettingsRead(async () => {
  await styles.read()
  return true
}, undefined, computed<number>(() => state.value.retry))
const views = resolveViews()
const options: { value: string, label: string }[] = STYLE_VIEWS.map(value => ({ value, label: views[value] }))
if (!props.server) options.unshift({ value: '', label: tt('Use server default') })

async function save(value: string) {
  if (state.value.busy) return
  state.value.busy = true
  try {
    await styles.saveDefault(scope.value, 'transcriptView', value || undefined)
    toast.add({ title: tt('Saved'), color: 'success' })
  } catch (cause) {
    toast.add({ title: tt('Could not save changes'), description: errorText(cause), color: 'error' })
  } finally {
    state.value.busy = undefined
  }
}

const scope = computed<Scope>(() => props.server ? Scope.ORG : Scope.USER)
</script>

<template>
  <UiNotice
    v-if="failure"
    variant="error"
  >
    {{ failure }}
    <UiButton @click="state.retry++">
      {{ tt('Retry') }}
    </UiButton>
  </UiNotice>
  <SettingsLoader v-else-if="!data" />
  <UiSettingsSelect
    v-else
    :label="tt('Transcript view')"
    :model-value="options.find(item => item.value === styles.preference(scope, 'transcriptView'))?.value ?? (server ? 'normal' : '')"
    :options="options"
    :disabled="state.busy"
    @update:model-value="save"
  />
</template>
