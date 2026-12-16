<script setup lang="ts">
import type { PanelControls } from '~~/modules/ui/types'
import type { SessionState } from '~/lib/session/types'
import { capabilityLabel } from '~/lib/plugins/types'
import { usePluginFrame } from '~/composables/extensions/usePluginFrame'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const { frame, page, current, capability, problem, stopped, networkLater, load, onLoad, decide, allowNetwork } = usePluginFrame(() => props.session)
</script>

<template>
  <UiPanel
    :label="current?.title ?? tt('Plugin')"
    :controls="controls"
    :refresh="{ label: tt('Reload') }"
    @refresh="load"
  >
    <template #title>
      <span class="min-w-0 flex-1 truncate font-display text-[13px] text-strong">
        {{ current?.title ?? tt('Plugin') }}<span
          v-if="page"
          class="ml-2 text-[11.5px] text-muted"
        >{{ page.doc.pluginName }}</span>
      </span>
    </template>

    <div
      v-if="capability && page"
      role="alertdialog"
      :aria-label="tt('Allow {0}?', [page.doc.pluginName])"
      class="flex shrink-0 flex-col gap-2 border-b border-line bg-surface px-3.5 py-2.5 text-[12.5px]"
      data-plugin-ask
    >
      <p class="m-0 text-toned">
        {{ tt('{0} asks to:', [page.doc.pluginName]) }} <span class="text-strong">{{ capabilityLabel(capability) }}</span>
      </p>
      <p class="m-0 text-[11.5px] text-muted">
        {{ tt('On this device only, for this version of the plugin. Revoke it in Extensions.') }}
      </p>
      <div class="flex gap-1.5">
        <UiButton
          variant="primary"
          size="sm"
          @click="decide(true)"
        >
          {{ tt('Allow') }}
        </UiButton>
        <UiButton
          size="sm"
          @click="decide(false)"
        >
          {{ tt('Don\'t allow') }}
        </UiButton>
      </div>
    </div>

    <div
      v-if="page?.doc.networkPending.length && !networkLater && !stopped"
      class="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3.5 py-2 text-[12px]"
      data-plugin-network
    >
      <span class="min-w-0 flex-1 text-toned">{{ tt('{0} wants to reach {1}. It runs offline until you allow it.', [page.doc.pluginName, page.doc.networkPending.join(', ')]) }}</span>
      <UiButton
        size="xs"
        @click="allowNetwork"
      >
        {{ tt('Allow') }}
      </UiButton>
      <UiButton
        size="xs"
        variant="ghost"
        tone="muted"
        @click="networkLater = true"
      >
        {{ tt('Not now') }}
      </UiButton>
    </div>

    <iframe
      v-if="page && !stopped"
      ref="frame"
      :key="page.nonce"
      :srcdoc="page.srcdoc"
      :title="current?.title"
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      class="min-h-0 w-full flex-1 border-0"
      @load="onLoad"
    />
    <UiEmpty
      v-else-if="stopped"
      variant="panel"
      tone="muted"
      :title="tt('This pane tried to leave its page and was stopped.')"
    >
      <UiButton
        size="sm"
        @click="load"
      >
        {{ tt('Reload') }}
      </UiButton>
    </UiEmpty>
    <UiEmpty
      v-else-if="problem"
      variant="panel"
      tone="error"
      :title="problem"
    />
    <UiEmpty
      v-else-if="!current"
      variant="panel"
      tone="muted"
      :title="tt('No plugin pane open')"
    />
  </UiPanel>
</template>
