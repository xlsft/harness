<script setup lang="ts">
import type { IconName } from '~~/modules/ui/utils/icons'
import { create } from '@bufbuild/protobuf'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { DocumentKind, PutDocumentRequestSchema, type Document, type PutDocumentRequest } from '~/gen/harness/sync/v1/sync_pb'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'
import { resolveBuiltins } from '~/stores/styles.store'
import { errorText } from '~/lib/error'

const styles = useStylesStore()
const access = useAccess()
const toast = useToast()
const STYLE_ICONS: Record<string, IconName> = {
  default: 'chat',
  proactive: 'ai',
  concise: 'list',
  explanatory: 'info',
  learning: 'doc'
}
const builtins = resolveBuiltins()
const request = ref<PutDocumentRequest>()
const state = ref<{ busy?: boolean, error?: string, original?: Document, retry: number }>({ retry: 0 })
const { data, failure } = useSettingsRead(async () => {
  await styles.read()
  return true
}, undefined, computed<number>(() => state.value.retry))

const methods = {
  edit(scope: Scope, document?: Document) {
    state.value.original = document
    state.value.error = undefined
    request.value = create(PutDocumentRequestSchema, {
      ref: { scope: document?.scope ?? scope, kind: DocumentKind.OUTPUT_STYLE, key: document?.key },
      baseVersion: document?.version ?? 0n, content: document?.content, targetRoles: document?.targetRoles, source: 'web'
    })
  },
  async change(action: () => Promise<void>) {
    if (state.value.busy) return false
    state.value.busy = true
    state.value.error = undefined
    try {
      await action()
      request.value = undefined
      toast.add({ title: tt('Saved'), color: 'success' })
      return true
    } catch (cause) {
      state.value.error = errorText(cause)
      toast.add({ title: tt('Could not save changes'), description: state.value.error, color: 'error' })
      return false
    } finally {
      state.value.busy = undefined
    }
  },
  submit() {
    const draft = request.value
    if (!draft?.ref || !draft.content.trim()) return
    draft.ref.key = draft.ref.key.trim()
    if (!draft.ref.key) return
    return methods.change(() => styles.save(draft))
  },
  presets(scope: Scope) {
    return styles.presets.filter(item => scope === Scope.USER || item.scope === Scope.ORG)
  },
  options(scope: Scope) {
    const options = [...builtins, ...methods.presets(scope).map(d => ({ value: d.key, label: d.key }))]
    if (scope === Scope.USER) options.unshift({ value: '', label: tt('Use server default') })
    return options
  },
  selected(scope: Scope) {
    const value = styles.preference(scope, 'outputStyle')
    if (value && methods.options(scope).some(option => option.value === value)) return value
    return scope === Scope.USER ? '' : 'default'
  }
}
const admin = computed<boolean>(() => access.can('policy.documents'))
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
  <SettingsScope
    v-else
    v-slot="{ scope }"
    :editable="admin"
    :label="tt('Output styles')"
  >
    <UiSettingsSection
      :key="scope"
      class="mb-6"
      :title="tt('Defaults')"
      :description="scope === Scope.USER ? tt('Your choices override server defaults. Output style applies to new sessions.') : tt('Used by everyone without a personal override.')"
    >
      <UiSettingsSelect
        :label="tt('Output style')"
        :model-value="methods.selected(scope)"
        :options="methods.options(scope)"
        :disabled="state.busy"
        @update:model-value="methods.change(() => styles.saveDefault(scope, 'outputStyle', $event || undefined))"
      />
    </UiSettingsSection>
    <section class="mb-6 flex flex-col gap-3">
      <div class="flex items-center justify-between gap-3">
        <h3 class="set-h">
          {{ tt('Output styles') }}
        </h3>
        <UiButton
          size="md"
          :disabled="state.busy"
          @click="methods.edit(scope)"
        >
          <UiIcon
            name="plus"
            :size="14"
          />{{ tt('Add style') }}
        </UiButton>
      </div>
      <div class="set-list">
        <div
          v-for="item in builtins"
          :key="item.value"
          class="set-tile flex items-center gap-3 px-4 py-3"
        >
          <UiMonogram :icon="STYLE_ICONS[item.value] ?? 'box'" />
          <span class="flex-1 text-sm text-strong">{{ item.label }}</span>
          <span class="set-desc">{{ tt('Built-in') }}</span>
        </div>
        <SettingsProviderTile
          v-for="preset in methods.presets(scope)"
          :key="preset.id"
          :name="preset.key"
          @click="methods.edit(scope, preset)"
        >
          {{ preset.scope === Scope.ORG ? tt('Global') : tt('Yours') }}
        </SettingsProviderTile>
      </div>
    </section>
    <SettingsAddDialog
      v-if="request?.ref"
      :title="state.original?.key ?? tt('Add style')"
      :busy="state.busy"
      :error="state.error"
      @close="request = undefined"
    >
      <div class="flex flex-col gap-4 text-sm">
        <label class="flex flex-col gap-2">
          {{ tt('Name') }}
          <UiInput
            v-model="request.ref.key"
            :maxlength="200"
            :disabled="!!state.original || state.busy"
          />
        </label>
        <label
          v-if="admin && !state.original"
          class="flex flex-col gap-2"
        >
          {{ tt('Available to') }}
          <UiSelect
            :model-value="String(request.ref.scope)"
            :options="[{ value: String(Scope.USER), label: tt('Only me') }, { value: String(Scope.ORG), label: tt('Everyone') }]"
            @update:model-value="request.ref.scope = Number($event)"
          />
        </label>
        <label class="flex flex-col gap-2">
          {{ tt('Style instructions') }}
          <UiTextarea
            v-model="request.content"
            rows="8"
            variant="plain"
            :readonly="request.ref.scope === Scope.ORG && !admin"
            :disabled="state.busy"
          />
        </label>
      </div>
      <template
        v-if="admin || request.ref.scope === Scope.USER"
        #footer
      >
        <span
          v-if="state.original && styles.isDefault(state.original)"
          class="set-desc"
        >{{ tt('Choose another default before deleting this style.') }}</span>
        <SettingsProviderRemove
          v-else-if="state.original"
          :target="state.original.key"
          :action="tt('Delete')"
          :warning="tt('This removes the preset for everyone who uses it.')"
          :remove="() => methods.change(() => styles.remove(state.original!))"
        />
        <UiButton
          size="md"
          :disabled="state.busy || !request.ref.key.trim() || !request.content.trim() || request.content === state.original?.content"
          @click="methods.submit"
        >
          {{ state.busy ? tt('Saving…') : tt('Save') }}
        </UiButton>
      </template>
    </SettingsAddDialog>
  </SettingsScope>
</template>
