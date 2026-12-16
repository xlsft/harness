<script setup lang="ts">
// The model, effort and permission mode chips with their menus: the same on the new-session screen and in a session.
// With an ACP agent's model (acpModes set) the mode chip follows what the agent reports, and goes away without modes;
// the effort levels are whatever the caller was told, the agent's own included.
import type { AcpMode } from '~/gen/harness/agent/v1/acp_pb'
import type { ModelScope } from '~/lib/acp/modelChoices'
import type { PermissionModeName } from '~/lib/session/types'
import { MODE_LABEL, type EffortLevel } from '~/utils/composer'

const props = defineProps<{
  model: string
  // The engine of `model` when it is an agent's.
  modelEngine?: string
  label: string
  provider?: string
  efforts: EffortLevel[]
  effort?: string
  // The level the model or agent recommends, marked in the slider.
  recommended?: string
  mode?: PermissionModeName
  scope?: ModelScope
  acpModes?: { modes: AcpMode[], current: string }
}>()
const emit = defineEmits<{
  'update:model': [id: string, engine: string]
  'update:effort': [level: string]
  'update:mode': [mode: PermissionModeName]
  'update:acpMode': [modeId: string]
}>()
const store = useSessionStore()
const menu = ref<'' | 'model' | 'effort' | 'mode'>('')
const effortLabel = computed<string>(() => props.efforts.find(l => l.id === props.effort)?.label ?? props.effort ?? '')
const modeLabel = computed<string | undefined>(() => {
  const { acpModes, mode } = props
  if (!acpModes) return mode && MODE_LABEL[mode]
  if (!acpModes.modes.length) return
  return acpModes.modes.find(m => m.id === acpModes.current)?.name ?? acpModes.current
})
const modeOptions = computed(() => props.acpModes
  ? props.acpModes.modes.map(m => ({
      key: m.id, label: m.name, detail: m.description, cls: '', sep: false,
      pick: () => emit('update:acpMode', m.id)
    }))
  : store.availableModes.map(m => ({ ...m, pick: () => emit('update:mode', m.key) })))
const noModels = computed(() => props.scope?.kind === 'session' && props.scope.engine === 'harness' && !store.models.some(m => !m.offline))
watch([menu, noModels], ([m, empty]) => {
  if (m !== 'model') return
  if (empty) {
    menu.value = ''
    return
  }
  void store.refreshModels().catch(() => {})
})
// "/model" and "/effort" without a value open the picker.
const picker = usePickerRequest()
watch(picker, (p) => {
  if (!p) return
  menu.value = p
  picker.value = ''
})
</script>

<template>
  <UiMenu
    :open="menu === 'model'"
    side="top"
    size="xxl"
    :label="tt('Model')"
    @update:open="menu = $event ? 'model' : ''"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="tt('Model')"
        :title="provider"
        :disabled="noModels"
        class="truncate px-2 py-1 text-[11.5px] text-strong hover:bg-hover aria-expanded:bg-hover disabled:opacity-50"
      >
        {{ label }}
      </button>
    </template>
    <ComposerModels
      :selected="model"
      :selected-engine="modelEngine"
      :scope="scope"
      @pick="(id, engine) => { emit('update:model', id, engine); menu = '' }"
    />
  </UiMenu>

  <UiPicker
    v-if="effort && efforts.length"
    :open="menu === 'effort'"
    layout="custom"
    class="max-sm:hidden @max-[560px]:hidden"
    :label="tt('Effort')"
    :value="effortLabel"
    @update:open="menu = $event ? 'effort' : ''"
  >
    <UiLevelSlider
      :label="tt('Effort')"
      :model-value="effort"
      :levels="efforts"
      :recommended="recommended"
      @update:model-value="emit('update:effort', $event)"
    />
  </UiPicker>

  <UiMenu
    v-if="modeLabel !== undefined"
    :open="menu === 'mode'"
    side="top"
    size="xl"
    :label="acpModes ? tt('Agent mode') : tt('Permission mode')"
    @update:open="menu = $event ? 'mode' : ''"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="acpModes ? tt('Agent mode') : tt('Permission mode')"
        class="shrink-0 px-2 py-1 text-[11.5px] whitespace-nowrap text-strong hover:bg-hover aria-expanded:bg-hover"
      >
        {{ modeLabel }}
      </button>
    </template>
    <UiMenuItem
      v-for="option in modeOptions"
      :key="option.key"
      role="menuitemradio"
      reserve
      :checked="option.key === (acpModes?.current ?? mode)"
      :description="option.detail"
      :class="option.sep && 'border-t border-t-default'"
      @click="option.pick(); menu = ''"
    >
      <span :class="option.cls">{{ option.label }}</span>
    </UiMenuItem>
  </UiMenu>
</template>
