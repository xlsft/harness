<script setup lang="ts">
import { useConnectionForm, type ConnectionFormProps } from '~/composables/settings/useConnectionForm'
import { TrackerConnectionScope, VCS_OPTION_KEYS } from '~/lib/issues/types'
import type { UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<ConnectionFormProps>()
const emit = defineEmits<{ close: [] }>()
const vcsChoices = useVcsChoices()
const { form, credentialNotice, addressChanged, knowledge, lenders, spec, save, note, testing, canTest, test } = useConnectionForm(props, () => emit('close'))

const label = computed<string>(() => {
  if (props.connection) return tt('Change {0}', [form.value.name])
  return props.variant === 'tracker' ? tt('Connect a tracker') : tt('Connect a knowledge source')
})
const signInOptions = computed<UiSelectOption[]>(() => [
  ...lenders.value.map(t => ({ value: t.id, label: tt('Use the sign-in of {0}', [t.name]) })),
  ...(props.capability?.authMethods.length ? [{ value: '', label: tt('Its own sign-in') }] : [])
])
</script>

<template>
  <form
    :aria-label="label"
    class="flex flex-col gap-3"
    @submit.prevent="save.submit"
  >
    <UiInput
      v-model="form.name"
      size="regular"
      :placeholder="tt('Name')"
      :aria-label="tt('Name')"
      class="w-full"
    />
    <div
      v-if="signInOptions.length > 1 || form.borrow"
      class="flex flex-wrap items-center gap-2 text-xs text-toned"
    >
      <span>{{ tt('Sign-in') }}</span>
      <div class="w-75 max-w-full">
        <UiSelect
          v-model="form.borrow"
          :options="signInOptions"
          :aria-label="tt('Sign-in')"
        />
      </div>
    </div>
    <p
      v-if="form.borrow"
      class="m-0 text-xs text-muted"
    >
      {{ tt('Signs in as that tracker connection, every time: a new token there is used here at once, and nothing is copied.') }}
    </p>
    <SettingsConnectionsSignIn
      v-model="form.signIn"
      :spec="spec"
      :address-changed="addressChanged"
      :address-placeholder="form.borrow ? tt('Its own address, if not the tracker\'s (optional)') : undefined"
      :choices-for="scope === TrackerConnectionScope.ADMIN ? vcsChoices : {}"
      :hide-options="scope === TrackerConnectionScope.DEVICE ? VCS_OPTION_KEYS : []"
    />
    <p
      v-if="form.borrow && form.signIn.baseUrl.trim()"
      class="m-0 text-xs text-muted"
    >
      {{ tt('The tracker\'s sign-in is sent to this address: use it only for a host of the same service.') }}
    </p>
    <UiInput
      v-if="knowledge?.queryLanguage"
      v-model="form.query"
      size="regular"
      :placeholder="tt('Narrow them, in {0}: {1}', [knowledge.queryLanguage, knowledge.queryExample])"
      :aria-label="tt('Which documents')"
      class="w-full"
    />
    <label
      v-if="scope === TrackerConnectionScope.ADMIN && !form.borrow"
      class="flex items-center gap-1.5 text-xs text-toned"
    >
      <UiToggle
        v-model="form.allowPrivateNetwork"
        :label="tt('Allow a private network address')"
      />
      {{ tt('Allow a private network address') }}
    </label>
    <p
      v-if="credentialNotice"
      role="alert"
      class="text-xs text-bad"
    >
      {{ credentialNotice }}
    </p>
    <UiNotice
      v-if="save.error.value"
      variant="error"
    >
      {{ save.error.value }}
    </UiNotice>
    <div class="flex flex-wrap items-center gap-2">
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="save.pending.value || !!credentialNotice"
      >
        {{ tt('Save') }}
      </UiButton>
      <UiButton
        size="md"
        :disabled="!canTest"
        @click="test"
      >
        {{ tt('Test') }}
      </UiButton>
      <UiButton
        size="md"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <span
        role="status"
        class="text-xs text-muted"
      >{{ testing ? tt('Testing…') : note }}</span>
    </div>
  </form>
</template>
