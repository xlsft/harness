<script setup lang="ts">
import type { GitLabConnectionInput } from '~/lib/vcs/types'

const gitlab = defineModel<Required<GitLabConnectionInput>>({ required: true })
const credentials = computed<{
  key: Exclude<keyof GitLabConnectionInput, 'baseUrl' | 'name' | 'allowPrivateNetwork'>
  label: string
  type: 'text' | 'password'
  placeholder?: string
}[]>(() => [
  { key: 'clientId', label: tt('OAuth application id'), type: 'text' },
  { key: 'clientSecret', label: tt('OAuth application secret'), type: 'password' },
  { key: 'accessToken', label: tt('Group or project access token'), type: 'password', placeholder: tt('Group or project access token (optional)') },
  { key: 'webhookSecret', label: tt('Webhook secret'), type: 'password', placeholder: tt('Webhook secret (optional)') }
])
</script>

<template>
  <UiInput
    v-model="gitlab.name"
    :aria-label="tt('Name')"
    :placeholder="tt('Name')"
  />
  <UiInput
    v-model="gitlab.baseUrl"
    aria-label="GitLab URL"
    placeholder="https://gitlab.com"
  />
  <UiInput
    v-for="field in credentials"
    :key="field.key"
    v-model="gitlab[field.key]"
    :aria-label="field.label"
    :type="field.type"
    :placeholder="field.placeholder ?? field.label"
    autocomplete="off"
  />
  <div class="flex items-center gap-2 text-[12px] text-muted">
    <UiToggle
      v-model="gitlab.allowPrivateNetwork"
      :label="tt('On a private network')"
    /> {{ tt('On a private network') }}
  </div>
</template>
