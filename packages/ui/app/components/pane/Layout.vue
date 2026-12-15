<script setup lang="ts">
// Renders a pane layout tree: a split becomes a Reka UI SplitterGroup (row = side by side, col = stacked)
// with a resize handle between children; a leaf is a PaneHost. Sizes are saved per group by Reka.
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import type { SessionState } from '~/lib/session/types'
import { nodeKey, splitShare, type LayoutNode } from '~/lib/panes/layout'

defineProps<{ node: LayoutNode, session: SessionState }>()
</script>

<template>
  <PaneHost
    v-if="node.kind === 'pane'"
    :pane="node.pane"
    :session="session"
  />
  <!-- Keyed by the order of its children: Reka reads a panel's order once, and panes swapped by dragging would keep
       resizing as if they were still in their old places (the divider moving them the opposite way). -->
  <SplitterGroup
    v-else
    :key="node.children.map(nodeKey).join('|')"
    :direction="node.dir === 'row' ? 'horizontal' : 'vertical'"
    :auto-save-id="`harness-split-${session.meta.id}-${node.dir}-${nodeKey(node)}`"
    class="size-full"
  >
    <template
      v-for="(child, i) in node.children"
      :key="nodeKey(child)"
    >
      <UiSplitHandle
        v-if="i > 0"
        :dir="node.dir"
      />
      <SplitterPanel
        :id="nodeKey(child)"
        :order="i"
        :default-size="splitShare(node, child)"
        :min-size="10"
        class="min-h-0 min-w-0"
      >
        <PaneLayout
          :node="child"
          :session="session"
        />
      </SplitterPanel>
    </template>
  </SplitterGroup>
</template>
