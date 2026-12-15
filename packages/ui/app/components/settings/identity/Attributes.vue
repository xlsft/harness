<script setup lang="ts">
import type { SsoProtocol } from '~/lib/enterprise/types'

const props = defineProps<{ protocol?: SsoProtocol, readonly?: boolean }>()
const username = defineModel<string>('username', { required: true })
const email = defineModel<string>('email', { required: true })
const name = defineModel<string>('name', { required: true })
const groups = defineModel<string>('groups')

const fields = computed(() => {
  const login = tt('Username attribute')
  const address = tt('Email attribute')
  if (!props.protocol) return [
    { model: username, label: login, placeholder: 'uid' },
    { model: email, label: address, placeholder: 'mail' },
    { model: name, label: tt('Display name attribute'), placeholder: 'cn' }
  ]
  const oidc = props.protocol === 'oidc'
  return [
    { model: email, label: address, placeholder: 'email' },
    { model: name, label: tt('Name attribute'), placeholder: oidc ? 'name' : 'displayName' },
    { model: username, label: login, placeholder: oidc ? 'preferred_username' : 'username' },
    { model: groups, label: tt('Groups attribute'), placeholder: 'groups' }
  ]
})
</script>

<template>
  <div :class="protocol ? 'grid grid-cols-2 gap-3 max-sm:grid-cols-1' : 'flex w-[300px] gap-2 max-sm:w-full'">
    <label
      v-for="field in fields"
      :key="field.label"
      :class="protocol ? 'flex flex-col gap-1 text-[11.5px] text-muted' : 'min-w-0 flex-1'"
    >
      <span v-if="protocol">{{ field.label }}</span>
      <UiInput
        v-model="field.model.value"
        :aria-label="field.label"
        :disabled="readonly"
        :placeholder="field.placeholder"
        spellcheck="false"
        size="regular"
        class="w-full bg-default"
      />
    </label>
  </div>
</template>
