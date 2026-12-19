<script setup lang="ts">
import { useAppearanceSettings } from '~/composables/settings/useAppearanceSettings'
import { CODE_SIZE_DEFAULT } from '~/themes'

const {
  appearance, mode, uiSize, codeSize,
  uiSizes, codeSizes, mathFont, mathOptions, fontFields, saveFont, previews, locales, locale, pickLocale
} = useAppearanceSettings()
const screenReader = useScreenReader()
const access = useAccess()
const MODES = [
  { value: 'system', label: tt('System'), hint: 'follows the OS' },
  { value: 'light', label: tt('Light') },
  { value: 'dark', label: tt('Dark') }
]
</script>

<template>
  <SettingsScope
    v-slot="{ server }"
    :editable="access.can('branding.write') || access.can('policy.documents')"
    :label="tt('Appearance')"
  >
    <template v-if="!server">
      <SettingsThemes :title="tt('Appearance')">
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
      </SettingsThemes>
      <SettingsAppearanceTranscript />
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
    <template v-else>
      <SettingsServerFrame v-if="access.can('branding.write')" />
      <SettingsAppearanceTranscript
        v-if="access.can('policy.documents')"
        server
      />
    </template>
  </SettingsScope>
</template>
