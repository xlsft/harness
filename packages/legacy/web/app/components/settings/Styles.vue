<script setup lang="ts">
import { create } from '@bufbuild/protobuf'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { DocumentKind, PutDocumentRequestSchema, type Document, type PutDocumentRequest } from '~/gen/harness/sync/v1/sync_pb'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'
import { resolveBuiltins, resolveViews, STYLE_VIEWS } from '~/stores/styles.store'
import { errorText } from '~/lib/error'

const styles = useStylesStore()
const access = useAccess()
const toast = useToast()
const builtins = resolveBuiltins()
const views = resolveViews()
const request = ref<PutDocumentRequest>()
const state = ref<{ busy?: boolean, error?: string, original?: Document, retry: number }>({ retry: 0 })
const { data, failure } = useSettingsRead(async () => {
  await styles.read()
  return true
}, undefined, computed<number>(() => state.value.retry))

const methods = {
  edit(document?: Document) {
    state.value.original = document
    state.value.error = undefined
    request.value = create(PutDocumentRequestSchema, {
      ref: { scope: document?.scope ?? Scope.USER, kind: DocumentKind.OUTPUT_STYLE, key: document?.key },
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
  options(scope: Scope, key: 'outputStyle' | 'transcriptView') {
    const options = key === 'transcriptView'
      ? STYLE_VIEWS.map(value => ({ value, label: views[value] }))
      : [...builtins, ...styles.presets.filter(d => scope === Scope.USER || d.scope === Scope.ORG).map(d => ({ value: d.key, label: d.key }))]
    if (scope === Scope.USER) options.unshift({ value: '', label: tt('Use server default') })
    return options
  },
  selected(scope: Scope, key: 'outputStyle' | 'transcriptView') {
    const value = styles.preference(scope, key)
    if (value && methods.options(scope, key).some(option => option.value === value)) return value
    if (scope === Scope.USER) return ''
    return key === 'outputStyle' ? 'default' : 'normal'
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
  <template v-else>
    <UiSettingsSection
      v-for="scope in admin ? [Scope.USER, Scope.ORG] : [Scope.USER]"
      :key="scope"
      :title="scope === Scope.USER ? tt('My defaults') : tt('Server defaults')"
      :description="scope === Scope.USER ? tt('Your choices override server defaults. Output style applies to new sessions.') : tt('Used by everyone without a personal override.')"
    >
      <div class="set-grid">
        <UiSettingsSelect
          v-for="key in (['transcriptView', 'outputStyle'] as const)"
          :key="key"
          :label="key === 'transcriptView' ? tt('Transcript view') : tt('Output style')"
          :model-value="methods.selected(scope, key)"
          :options="methods.options(scope, key)"
          :disabled="state.busy"
          @update:model-value="methods.change(() => styles.saveDefault(scope, key, $event || undefined))"
        />
      </div>
    </UiSettingsSection>
    <section class="mt-2 mb-6 flex flex-col gap-3">
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-sm font-semibold text-strong">
          {{ tt('Output styles') }}
        </h3>
        <UiButton
          size="md"
          :disabled="state.busy"
          @click="methods.edit()"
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
          <UiMonogram icon="box" />
          <span class="flex-1 text-sm text-strong">{{ item.label }}</span>
          <span class="set-desc">{{ tt('Built-in') }}</span>
        </div>
        <SettingsProviderTile
          v-for="preset in styles.presets"
          :key="preset.id"
          :name="preset.key"
          :icon="preset.scope === Scope.ORG ? 'server' : 'box'"
          @click="methods.edit(preset)"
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
  </template>
</template>
