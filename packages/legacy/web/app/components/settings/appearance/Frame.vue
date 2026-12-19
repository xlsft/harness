<script setup lang="ts">
import { nextTick, onMounted, shallowRef, useTemplateRef } from 'vue'
import { useAppearanceSettings } from '~/composables/settings/useAppearanceSettings'
import { CODE_SIZE_DEFAULT, type Theme, type ThemeKind } from '~/themes'

const {
  appearance, kind, themes, isCustom, removeTheme, setTheme, mode, uiSize, codeSize,
  uiSizes, codeSizes, mathFont, mathOptions, fontFields, saveFont, previews, importFile, locales, locale, pickLocale
} = useAppearanceSettings()
const screenReader = useScreenReader()
const picker = useTemplateRef<HTMLInputElement>('picker')
const rows = useTemplateRef<HTMLElement[]>('rows')

const removing = shallowRef<Theme>()
async function confirmRemoval() {
  if (!removing.value) return false
  removeTheme(removing.value)
  return true
}

function onPick() {
  const input = picker.value
  if (!input) return
  const file = input.files?.[0]
  input.value = ''
  if (file) void importFile(file)
}

const MODES = [
  { value: 'system', label: tt('System'), hint: 'follows the OS' },
  { value: 'light', label: tt('Light') },
  { value: 'dark', label: tt('Dark') }
]

onMounted(async () => {
  await nextTick()
  for (const row of rows.value ?? []) {
    row.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
})

const KINDS: { kind: ThemeKind, title: string, desc: string }[] = [
  { kind: 'light', title: tt('Light theme'), desc: tt('Used in light mode, and in System mode while the OS is light.') },
  { kind: 'dark', title: tt('Dark theme'), desc: tt('Used in dark mode, and in System mode while the OS is dark.') }
]
</script>

<template>
  <div class="flex items-start gap-3">
    <h2 class="set-h flex-1">
      {{ tt('Appearance') }}
    </h2>
    <UiButton
      size="md"
      @click="picker?.click()"
    >
      <UiIcon
        name="upload"
        :size="12"
      />{{ tt('Import VS Code theme…') }}
    </UiButton>
    <input
      ref="picker"
      type="file"
      accept=".json,application/json"
      class="hidden"
      @change="onPick"
    >
  </div>
  <p class="set-sub">
    {{ tt('Choose a theme and make code and conversations easier to read.') }}
  </p>
  <UiSettingsSelect
    v-model="mode"
    :label="tt('Mode')"
    :description="tt('Light, dark, or the same as the system.')"
    :options="MODES"
    :select-label="tt('Appearance mode')"
  />
  <div
    v-for="k in KINDS"
    :key="k.kind"
    class="set-row flex-col !items-stretch gap-2.5"
  >
    <div class="set-label">
      <span>{{ k.title }}<span
        v-if="kind === k.kind"
        class="ml-2 text-[11.5px] text-muted"
      >{{ tt('in use') }}</span></span>
      <span class="set-desc">{{ k.desc }}</span>
    </div>
    <div
      ref="rows"
      role="radiogroup"
      :aria-label="k.title"
      class="flex snap-x gap-2.5 overflow-x-auto pb-2"
    >
      <button
        v-for="t in themes.filter(x => x.kind === k.kind)"
        :key="t.id"
        type="button"
        role="radio"
        :aria-checked="appearance[k.kind] === t.id"
        class="flex w-[180px] shrink-0 snap-start flex-col overflow-hidden border bg-default text-left outline-none focus-visible:border-accent"
        :class="appearance[k.kind] === t.id ? 'border-accent' : 'border-line hover:border-line-strong'"
        @click="setTheme(k.kind, t.id)"
      >
        <SettingsAppearanceTheme :theme="t" />
        <span class="flex h-8 items-center gap-2 border-t border-line px-2.5 text-[12.5px]">
          <span
            class="min-w-0 flex-1 truncate text-strong"
            :title="t.name"
          >{{ t.name }}</span>
          <span
            v-if="isCustom(t)"
            role="button"
            :aria-label="tt('Remove {0}', [t.name])"
            :title="tt('Remove')"
            class="text-muted hover:text-bad"
            tabindex="0"
            @keydown.enter.stop.prevent="removing = t"
            @keydown.space.stop.prevent="removing = t"
            @click.stop="removing = t"
          ><UiIcon
            name="trash"
            :size="12"
          /></span>
          <UiIcon
            v-if="appearance[k.kind] === t.id"
            name="check"
            :size="13"
            class="text-accent"
          />
        </span>
      </button>
    </div>
  </div>
  <SettingsProviderRemove
    v-if="removing"
    external
    open
    :target="removing.name"
    :action="tt('Remove')"
    :warning="tt('Removing a selected theme restores the default theme.')"
    :remove="confirmRemoval"
    @update:open="removing = undefined"
  />
  <UiSettingsSelect
    v-model="uiSize"
    :label="tt('Text size')"
    :description="tt('The interface\'s text; everything else scales with it.')"
    :options="uiSizes"
  />
  <UiSettingsSelect
    v-model="mathFont"
    :label="tt('Math font')"
    :description="tt('Formulas. The theme picks one; choose another to override it for this browser.')"
    :options="mathOptions"
  />

  <h2 class="set-h mt-8">
    {{ tt('Accessibility') }}
  </h2>
  <p class="set-sub">
    {{ tt('Choose your language and screen reader preferences. Color-blind themes are available above.') }}
  </p>
  <UiSettingsToggle
    :label="tt('Screen reader mode')"
    :description="tt('Says when the agent starts, finishes or needs you, and reads its answers; takes away motion and decoration. For this browser.')"
    :model-value="screenReader.enabled.value"
    @update:model-value="screenReader.set"
  />
  <UiSettingsSelect
    v-if="locales.length > 1"
    :label="tt('Language')"
    :model-value="locale"
    :options="locales"
    @update:model-value="pickLocale"
  />

  <h2 class="set-h mt-8">
    {{ tt('Code') }}
  </h2>
  <p class="set-sub">
    {{ tt('Code blocks, diffs, inline code and command output, in your light and dark theme.') }}
  </p>
  <div class="set-row !items-stretch gap-3 max-md:flex-col">
    <div
      v-for="{ theme: t, font } in previews"
      :key="t.id"
      class="flex min-w-0 flex-1 flex-col gap-1.5"
    >
      <span class="text-[11.5px] text-muted">{{ t.name }}</span>
      <SettingsAppearanceCode
        :theme="t"
        :size="appearance.codeSize || CODE_SIZE_DEFAULT"
        :font="font"
      />
    </div>
  </div>
  <UiSettingsRow
    v-for="field in fontFields"
    :key="field.key"
    :label="field.label"
    :description="field.description"
  >
    <UiInput
      :model-value="appearance[field.key]"
      :placeholder="field.placeholder"
      :aria-label="field.label"
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      maxlength="120"
      size="regular"
      class="w-50 shrink-0"
      @change="saveFont(field.key, $event)"
    />
  </UiSettingsRow>
  <UiSettingsSelect
    v-model="codeSize"
    :label="tt('Code font size')"
    :description="tt('Code and the terminal; independent of the text size.')"
    :options="codeSizes"
  />
</template>
