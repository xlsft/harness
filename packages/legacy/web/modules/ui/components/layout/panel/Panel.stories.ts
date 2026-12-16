import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiInput from '../../form/input/Input.vue'
import UiButton from '../../element/button/Button.vue'
import UiMenuItem from '../../overlay/menu-item/MenuItem.vue'
import UiPanel from './Panel.vue'
import UiTabs from '../../navigation/tabs/Tabs.vue'

const meta = {
  title: 'Layout/Panel',
  component: UiPanel,
  args: { label: 'Workspace', title: 'Project workspace' },
  render: args => ({
    components: { UiPanel },
    setup() {
      const expanded = ref(false)
      const closed = ref(false)
      const expand = () => {
        expanded.value = true
      }
      const close = () => {
        closed.value = true
      }
      return { args, closed, expanded, expand, close }
    },
    template: `<div :class="expanded ? 'h-96 w-full' : 'h-56 w-80'" class="border border-line">
      <button v-if="closed" @click="closed = false">Reopen</button>
      <UiPanel v-else v-bind="args" :controls="{ close, expand: expanded ? undefined : expand }">
        <template #actions><button v-if="expanded" @click="expanded = false">Restore</button></template>
        <div class="p-3">Panel content</div>
      </UiPanel>
    </div>`
  })
} satisfies Meta<typeof UiPanel>

export default meta
type Story = StoryObj<typeof meta>

/** Exercise host actions without a workspace store. */
export const Default: Story = {}
/** Keep the action area visible when the title cannot fit. */
export const LongTitle: Story = { args: { title: 'Project workspace with a long translated name' } }

/** Preview a narrow split without shrinking the Storybook viewport. */
export const NarrowSplit: Story = {
  render: () => ({
    components: { UiPanel, UiTabs },
    setup() {
      const tabs = ref([{ label: 'Build output', value: 1 }, { label: 'Second terminal', value: 2 }])
      const selected = ref(2)
      function close(value: number) {
        tabs.value = tabs.value.filter(tab => tab.value !== value)
        if (selected.value === value) selected.value = tabs.value[0]?.value ?? 0
      }
      return { tabs, selected, close }
    },
    template: `<div class="w-52 h-56 border border-line">
      <UiPanel label="Terminal" title="Terminal">
        <template #tabs>
          <UiTabs v-model="selected" variant="workspace" label="Shells" :tabs="tabs" @close="close" />
        </template>
        <div class="p-3">Panel content</div>
      </UiPanel>
    </div>`
  })
}

/** Keep navigation controls outside the draggable header. */
export const Toolbar: Story = {
  args: { toolbarSize: 'sm' },
  render: args => ({
    components: { UiPanel, UiInput, UiButton },
    setup() {
      const query = ref('')
      return { args, query }
    },
    template: `<div class="h-56 w-80 border border-line">
      <UiPanel v-bind="args">
        <template #toolbar>
          <UiInput v-model="query" class="min-w-0 flex-1" aria-label="Filter" placeholder="Filter" />
          <UiButton :disabled="!query" @click="query = ''">Clear</UiButton>
        </template>
        <div class="p-3">Panel content</div>
      </UiPanel>
    </div>`
  })
}

/** Exercise refresh and host controls alongside a long title in a narrow pane. */
export const Refresh: Story = {
  render: () => ({
    components: { UiPanel },
    setup() {
      const pending = ref(false)
      const revision = ref(0)
      const closed = ref(false)
      function close() {
        closed.value = true
      }
      function refresh() {
        pending.value = true
      }
      function finish() {
        revision.value++
        pending.value = false
      }
      return { pending, revision, closed, close, refresh, finish }
    },
    template: `<div class="w-52 h-56 border border-line">
      <button v-if="closed" @click="closed = false">Reopen</button>
      <UiPanel v-else label="Preview" title="Project workspace preview" :controls="{ close }"
        :refresh="{ label: 'Reload preview', pending, disabled: pending }" @refresh="refresh">
        <div class="p-3">
          Revision {{ revision }}
          <button v-if="pending" @click="finish">Finish loading</button>
        </div>
      </UiPanel>
    </div>`
  })
}

/** Let a multi-action header flow onto additional rows in narrow panes. */
export const WrappedActions: Story = {
  args: { wrapActions: true },
  render: args => ({
    components: { UiPanel, UiButton },
    setup: () => ({ args }),
    template: `<div class="h-56 w-64 border border-line">
      <UiPanel v-bind="args">
        <template #actions>
          <UiButton>Rename</UiButton>
          <UiButton>Sharing settings</UiButton>
          <UiButton>Download a copy</UiButton>
          <UiButton tone="danger">Delete</UiButton>
        </template>
        <div class="p-3">Panel content</div>
      </UiPanel>
    </div>`
  })
}

/** Toggle a preference or close the panel menu from a command. */
export const SettingsMenu: Story = {
  render: args => ({
    components: { UiPanel, UiMenuItem },
    setup: () => ({ args, open: ref<boolean>(false), wrap: ref<boolean>(false) }),
    template: `<div class="h-56 w-64 border border-line">
      <UiPanel v-bind="args" v-model:menu-open="open" menu-label="Editor settings">
        <template #menu>
          <UiMenuItem role="menuitemcheckbox" :checked="wrap" @click="wrap = !wrap">Wrap lines</UiMenuItem>
          <UiMenuItem @click="open = false">Done</UiMenuItem>
        </template>
        <div class="p-3">{{ wrap ? 'Wrapping enabled' : 'Wrapping disabled' }}</div>
      </UiPanel>
    </div>`
  })
}
