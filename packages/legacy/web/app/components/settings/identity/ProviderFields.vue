<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import type { SsoProviderDraft } from '~/composables/settings/useSsoProviderForm'

defineProps<{ writable: boolean }>()
const form = defineModel<SsoProviderDraft>({ required: true })
const copyText = useCopyText()
</script>

<template>
  <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
    <UiField
      v-model="form.name"
      :label="tt('Name on the sign-in button')"
      required
      :disabled="!writable"
      :placeholder="tt('Corp SSO')"
    />
    <label class="flex items-center gap-2 self-end text-[12px] text-toned">
      <UiToggle
        v-model="form.enabled"
        :disabled="!writable"
        :label="tt('Enabled')"
      />{{ tt('Enabled') }}
    </label>
  </div>

  <template v-if="form.protocol === 'oidc'">
    <UiField
      v-model="form.issuer"
      :label="tt('Issuer URL')"
      :disabled="!writable"
      placeholder="https://idp.example.com/realms/corp"
      spellcheck="false"
    />
    <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
      <UiField
        v-model="form.clientId"
        :label="tt('Client ID')"
        :disabled="!writable"
        spellcheck="false"
        autocomplete="off"
      />
      <UiField
        v-model="form.clientSecret"
        :label="form.clientSecretSet ? tt('Client secret (set; leave blank to keep it)') : tt('Client secret')"
        type="password"
        :disabled="!writable"
        autocomplete="new-password"
        :placeholder="form.clientSecretSet ? '••••••••' : tt('Empty for a public client')"
      />
    </div>
    <UiField
      v-model="form.scopes"
      :label="tt('Extra scopes, besides openid, email and profile')"
      :disabled="!writable"
      placeholder="groups"
      spellcheck="false"
    />
    <div
      v-if="form.redirectUri"
      class="flex items-center gap-2 text-[11.5px] text-muted"
    >
      <span>{{ tt('Redirect URI to register') }}</span>
      <code class="min-w-0 flex-1 truncate border border-default bg-default px-2 py-1 text-[11.5px] text-strong select-all">{{ form.redirectUri }}</code>
      <UiButton
        size="md"
        @click="copyText(form.redirectUri)"
      >
        {{ tt('Copy') }}
      </UiButton>
    </div>
  </template>

  <template v-else>
    <UiField
      v-model="form.idpSsoUrl"
      :label="tt('Identity provider\'s sign-in URL')"
      :disabled="!writable"
      placeholder="https://idp.example.com/sso/saml"
      spellcheck="false"
    />
    <UiField
      v-model="form.idpEntityId"
      :label="tt('Identity provider\'s entity ID')"
      :disabled="!writable"
      placeholder="https://idp.example.com/entity"
      spellcheck="false"
    />
    <UiField
      v-model="form.idpCertificate"
      :label="tt('Identity provider\'s signing certificate (PEM)')"
      multiline
      :disabled="!writable"
      placeholder="-----BEGIN CERTIFICATE-----"
    />
    <dl
      v-if="form.samlAcsUrl"
      class="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11.5px]"
    >
      <dt class="text-muted">
        {{ tt('ACS URL') }}
      </dt><dd class="m-0 truncate text-toned select-all">
        {{ form.samlAcsUrl }}
      </dd>
      <dt class="text-muted">
        {{ tt('Entity ID') }}
      </dt><dd class="m-0 truncate text-toned select-all">
        {{ form.samlEntityId }}
      </dd>
      <dt class="text-muted">
        {{ tt('Metadata') }}
      </dt><dd class="m-0 truncate text-toned select-all">
        {{ form.samlMetadataUrl }}
      </dd>
    </dl>
  </template>

  <details class="text-[12px] text-toned">
    <summary class="cursor-pointer text-[12px] text-muted">
      {{ tt('Attribute names, who may sign in') }}
    </summary>
    <div class="mt-3 flex flex-col gap-3">
      <SettingsIdentityAttributes
        v-model:username="form.usernameAttribute"
        v-model:email="form.emailAttribute"
        v-model:name="form.nameAttribute"
        v-model:groups="form.groupsAttribute"
        :protocol="form.protocol"
        :readonly="!writable"
      />
      <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <UiField
          v-model="form.allowedDomains"
          :label="tt('Allowed email domains, one per line')"
          multiline
          :disabled="!writable"
          placeholder="corp.example.com"
        />
        <UiField
          v-model="form.allowedGroups"
          :label="tt('Allowed groups, one per line')"
          multiline
          :disabled="!writable"
        />
      </div>
      <label class="flex items-center gap-2 text-[12px] text-toned">
        <UiToggle
          v-model="form.autoCreateUsers"
          :disabled="!writable"
          :label="tt('Create accounts at first sign-in')"
        />{{ tt('Create accounts at first sign-in') }}
      </label>
    </div>
  </details>

  <div class="flex flex-col gap-1.5">
    <span class="text-[11.5px] text-muted">{{ tt('Group to role rules, re-checked at every sign-in. First match wins; no match is a plain user. No rules: roles are managed in Users.') }}</span>
    <SettingsIdentityMappings
      v-model="form.roleMappings"
      :readonly="!writable"
      :placeholder="tt('Group name from the provider')"
    />
  </div>
</template>
