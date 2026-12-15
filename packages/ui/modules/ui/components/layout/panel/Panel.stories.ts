import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiPanel from './Panel.vue'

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
