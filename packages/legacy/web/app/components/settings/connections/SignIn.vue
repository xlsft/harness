<script setup lang="ts">
import {
  AUTH_HELP, AUTH_LABELS, TrackerAuthMethod, takesLogin, takesSecret,
  type OptionChoice, type ProviderAuthHint, type ProviderOptionField, type SignInForm, type SignInSpec
} from '~/lib/issues/types'

const props = withDefaults(defineProps<{
  spec: SignInSpec
  address?: boolean
  addressChanged?: boolean
  choicesFor?: Record<string, OptionChoice[]>
  hideOptions?: string[]
  addressPlaceholder?: string
}>(), { address: true, addressPlaceholder: '', choicesFor: () => ({}), hideOptions: () => [] })
const form = defineModel<SignInForm>({ required: true })

function resolveSelect({ key, required, allowedValues, defaultValue }: ProviderOptionField) {
  const supplied = props.choicesFor[key]
  if (!supplied && !allowedValues.length) return
  const value = form.value.options[key] ?? (supplied ? '' : defaultValue)
  const options: OptionChoice[] = supplied ? [...supplied] : allowedValues.map(value => ({ value, label: value }))
  // A previously saved code host can disappear from the available connections.
  if (supplied && value && !options.some(option => option.value === value)) {
    options.push({ value, label: value, hint: tt('not listed') })
  }
  if (!required) options.unshift({ value: '', label: supplied ? tt('None') : tt('Default') })
  return { value, options, wide: !!supplied }
}

const setOption = (key: string, value: string) => {
  form.value.options = { ...form.value.options, [key]: value }
}

const authOptions = computed<OptionChoice[]>(() => props.spec.authMethods.map(m => ({ value: String(m), label: AUTH_LABELS[m] ?? '' })))
const hint = computed<ProviderAuthHint | undefined>(() => props.spec.authHints.find(h => h.method === form.value.auth))
const help = computed<string>(() => hint.value?.help || AUTH_HELP[form.value.auth] || '')
const secretLabel = computed<string>(() => hint.value?.secretLabel || (form.value.auth === TrackerAuthMethod.PASSWORD ? tt('Password') : tt('Token')))
const loginLabel = computed<string>(() => hint.value?.loginLabel || (form.value.auth === TrackerAuthMethod.EMAIL_TOKEN ? tt('Account email') : tt('Login')))

const fields = computed<{ field: ProviderOptionField, select: ReturnType<typeof resolveSelect> }[]>(() => props.spec.optionFields
  .filter(field => !props.hideOptions.includes(field.key))
  .map(field => ({ field, select: resolveSelect(field) })))
</script>

<template>
  <div class="flex flex-col gap-2">
    <UiInput
      v-if="address"
      v-model="form.baseUrl"
      size="regular"
      :placeholder="addressPlaceholder || spec.defaultBaseUrl || spec.baseUrlPlaceholder || tt('https://example.com')"
      :aria-label="tt('Address')"
      class="min-w-[240px]"
    />
    <div
      v-if="spec.authMethods.length"
      class="flex flex-wrap items-center gap-2 text-[12.5px] text-toned"
    >
      <span>{{ tt('Sign in with') }}</span>
      <div class="w-[190px] shrink-0">
        <UiSelect
          :model-value="String(form.auth)"
          :options="authOptions"
          :aria-label="tt('Sign in with')"
          @update:model-value="form.auth = Number($event)"
        />
      </div>
      <UiInput
        v-if="takesLogin(form.auth)"
        v-model="form.login"
        size="regular"
        :placeholder="loginLabel"
        :aria-label="loginLabel"
        autocomplete="off"
        class="w-[200px]"
      />
      <UiInput
        v-if="takesSecret(form.auth)"
        v-model="form.secret"
        size="regular"
        type="password"
        autocomplete="new-password"
        :placeholder="form.id && !addressChanged ? tt('Leave empty to keep the stored one') : secretLabel"
        :aria-label="secretLabel"
        class="min-w-[200px] flex-1"
      />
      <template v-if="form.auth === TrackerAuthMethod.OAUTH">
        <UiInput
          v-model="form.oauthClientId"
          size="regular"
          :placeholder="tt('OAuth client id')"
          :aria-label="tt('OAuth client id')"
          class="w-[190px]"
        />
        <UiInput
          v-model="form.oauthClientSecret"
          size="regular"
          type="password"
          autocomplete="new-password"
          :placeholder="tt('Client secret, for a confidential client')"
          :aria-label="tt('Client secret')"
          class="w-[240px]"
        />
      </template>
    </div>
    <p
      v-if="spec.authMethods.length && help"
      class="m-0 text-[11.5px] text-muted"
    >
      {{ help }}
    </p>
    <div
      v-for="{ field, select } in fields"
      :key="field.key"
      class="flex flex-wrap items-center gap-2 text-[12.5px] text-toned"
    >
      <span class="w-[160px] shrink-0">{{ field.label }}<span v-if="field.required"> *</span></span>
      <div
        v-if="select"
        :class="select.wide ? 'min-w-[200px] flex-1' : 'w-[200px] shrink-0'"
      >
        <UiSelect
          :model-value="select.value"
          :options="select.options"
          :aria-label="field.label"
          @update:model-value="setOption(field.key, $event)"
        />
      </div>
      <UiInput
        v-else
        size="regular"
        :model-value="form.options[field.key] ?? ''"
        :placeholder="field.placeholder || field.defaultValue"
        :aria-label="field.label"
        class="min-w-[200px] flex-1"
        @update:model-value="setOption(field.key, $event ?? '')"
      />
      <span
        v-if="field.help"
        class="w-full text-[11.5px] text-muted"
      >{{ field.help }}</span>
    </div>
  </div>
</template>
