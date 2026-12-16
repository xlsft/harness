import { defineAsyncComponent, type Component } from 'vue'
import type { PaneName } from './registry'

/** Lazy workspace views consumed only by the pane host. */
export const PANE_VIEWS = {
  details: defineAsyncComponent<Component>(() => import('~/components/details/Pane.vue')),
  terminal: defineAsyncComponent<Component>(() => import('~/components/terminal/Pane.vue')),
  browser: defineAsyncComponent<Component>(() => import('~/components/browser/Pane.vue')),
  files: defineAsyncComponent<Component>(() => import('~/components/files/Pane.vue')),
  diff: defineAsyncComponent<Component>(() => import('~/components/diff/Pane.vue')),
  sidechat: defineAsyncComponent<Component>(() => import('~/components/sideChat/Pane.vue')),
  tasks: defineAsyncComponent<Component>(() => import('~/components/tasks/Pane.vue')),
  agents: defineAsyncComponent<Component>(() => import('~/components/agents/Pane.vue')),
  simulator: defineAsyncComponent<Component>(() => import('~/components/simulator/Pane.vue')),
  artifact: defineAsyncComponent<Component>(() => import('~/components/artifacts/Pane.vue')),
  sentfile: defineAsyncComponent<Component>(() => import('~/components/files/Sent.vue')),
  visual: defineAsyncComponent<Component>(() => import('~/components/visual/Pane.vue')),
  plugin: defineAsyncComponent<Component>(() => import('~/components/plugin/Pane.vue'))
} satisfies Record<PaneName, Component>
