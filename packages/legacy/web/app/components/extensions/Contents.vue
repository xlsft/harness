<script setup lang="ts">
import ExtensionsFacts from './Facts.vue'
import type { ExtensionFact } from '~/composables/extensions/useExtensionFacts'
import { capabilityLabel, type PluginContentsVM } from '~/lib/plugins/types'

const props = defineProps<{ contents: PluginContentsVM }>()

const rows = computed<ExtensionFact[]>(() => {
  const content = props.contents
  const facts: ExtensionFact[] = []
  if (content.skills.length) facts.push({ label: tt('Skills'), value: content.skills.join(', ') })
  if (content.commands.length) facts.push({ label: tt('Commands'), value: content.commands.join(', ') })
  if (content.agents.length) facts.push({ label: tt('Agents'), value: content.agents.join(', ') })
  if (content.outputStyles.length) facts.push({ label: tt('Output styles'), value: content.outputStyles.join(', ') })
  if (content.allowedTools.length) facts.push({ label: tt('Tools without asking'), value: content.allowedTools.join(', '), format: 'warning' })
  if (content.hooks.length) facts.push({ label: tt('Hooks'), slot: 'hooks' })
  if (content.mcpServers.length) facts.push({ label: tt('Connectors'), slot: 'servers' })
  if (content.panes.length) facts.push({ label: tt('Panes'), value: content.panes.map(pane => `${pane.title} (${pane.page})`).join(', ') })
  if (content.statusItems.length) facts.push({ label: tt('Status bar'), slot: 'status' })
  if (content.uiCapabilities.length || content.uiNetwork.length) facts.push({ label: tt('Its panes may ask to'), slot: 'capabilities' })
  if (content.skipped.length) facts.push({ label: tt('Not acted on'), value: content.skipped.join(', '), format: 'muted' })
  return facts
})
</script>

<template>
  <ExtensionsFacts
    :groups="[rows]"
    data-contents
  >
    <template #hooks>
      <span
        v-for="(h, i) in contents.hooks"
        :key="i"
        class="break-all text-warn"
      >{{ h.event }}<template v-if="h.matcher"> ({{ h.matcher }})</template><template v-if="h.fromSkill">{{ tt(', while {0} runs', [h.fromSkill]) }}</template>: <code>{{ h.command }}</code></span>
    </template>
    <template #servers>
      <span
        v-for="m in contents.mcpServers"
        :key="m.name"
        class="break-all text-warn"
      >{{ m.name }} ({{ m.transport }}): <code>{{ m.command }}</code></span>
    </template>
    <template #status>
      <span
        v-for="it in contents.statusItems"
        :key="it.id"
        class="break-words"
      >{{ it.text }}: <template v-if="it.pane">{{ tt('opens {0}', [contents.panes.find(p => p.id === it.pane)?.title ?? it.pane]) }}</template><template v-else>{{ tt('sends “{0}”', [it.prompt]) }}</template></span>
    </template>
    <template #capabilities>
      <span
        v-for="c in contents.uiCapabilities"
        :key="c"
      >{{ capabilityLabel(c) }}</span>
      <span
        v-if="contents.uiNetwork.length"
        class="break-all text-warn"
      >{{ capabilityLabel('network', contents.uiNetwork) }}</span>
    </template>
  </ExtensionsFacts>
</template>
