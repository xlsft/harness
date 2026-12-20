<script setup lang="ts">
import { USER_PASSWORD_MIN_LENGTH } from '~/composables/users/useUserActions'
import type { NewUser } from '~/lib/users/types'

const form = defineModel<NewUser>({ required: true })
const { options } = useRoles()
</script>

<template>
  <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
    <UiField
      v-model="form.name"
      :label="tt('Name')"
      required
      autocomplete="off"
    />
    <UiField
      v-model="form.username"
      :label="form.ldap ? tt('Username (directory)') : tt('Username (optional)')"
      :required="form.ldap"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      pattern="[a-zA-Z0-9_.]{3,30}"
      title="3-30 letters, digits, _ or ."
    />
    <UiField
      v-model="form.email"
      :label="tt('Email')"
      type="email"
      required
      autocomplete="off"
    />
    <label class="flex flex-col gap-1 text-[11.5px] text-muted">{{ tt('Role') }}
      <UiSelect
        v-model="form.role"
        :aria-label="tt('Role')"
        :options="options"
      />
    </label>
  </div>
  <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-toned">
    <label class="flex items-center gap-2">
      <UiToggle
        v-model="form.ldap"
        :label="tt('Directory user')"
      />{{ tt('Signs in through LDAP (no local password)') }}
    </label>
    <label
      v-if="!form.ldap"
      class="flex items-center gap-2"
    >
      <UiToggle
        v-model="form.generatePassword"
        :label="tt('Generate a password')"
      />{{ tt('Generate a password and show it once') }}
    </label>
  </div>
  <UiField
    v-if="!form.ldap && !form.generatePassword"
    v-model="form.password"
    :label="tt('Password')"
    type="password"
    :minlength="USER_PASSWORD_MIN_LENGTH"
    required
    autocomplete="new-password"
    class="max-w-[320px]"
  />
</template>
