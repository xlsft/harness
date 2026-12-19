<script setup lang="ts">
import { useChromeSettings } from '~/composables/settings/useChromeSettings'

const { data: chrome, failure } = useChromeSettings()
</script>

<template>
  <UiSettingsSection
    :title="tt('Your Chrome')"
  >
    <p
      v-if="chrome"
      class="text-[12px] text-muted"
    >
      {{ tt('A session\'s browser can use your own Chrome, with your sign-ins, from the Browser pane\'s menu. {0} Every site asks once; these never ask again on this device.', [chrome.available ? tt('Chrome is ready to connect.') : tt('Turn on remote debugging at chrome://inspect/#remote-debugging first.')]) }}
    </p>
    <ul
      v-if="chrome?.sites.length"
      class="set-list mt-2"
    >
      <li
        v-for="site in chrome.sites"
        :key="site"
        class="set-tile flex items-center gap-2 px-4 py-3 text-[12.5px] text-strong"
      >
        <span class="min-w-0 flex-1 truncate">{{ site }}</span>
        <UiButton
          size="md"
          tone="danger"
          :disabled="chrome.pending"
          @click="chrome.revoke(site)"
        >
          {{ tt('Revoke') }}
        </UiButton>
      </li>
    </ul>
    <p
      v-else-if="chrome"
      class="mt-2 text-[12px] text-muted"
    >
      {{ tt('No site is always allowed.') }}
    </p>
    <p
      v-if="failure || chrome?.error"
      role="alert"
      class="mt-2 text-[12px] text-bad"
    >
      {{ failure || chrome?.error }}
    </p>
  </UiSettingsSection>
</template>
