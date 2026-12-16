import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiDisclosureRow from './DisclosureRow.vue'

const meta = {
  title: 'Layout/DisclosureRow',
  component: UiDisclosureRow,
  args: { expanded: false },
  render: args => ({
    components: { UiDisclosureRow },
    setup: () => ({ args, expanded: ref(args.expanded) }),
    template: `<UiDisclosureRow v-bind="args" :expanded="expanded" @toggle="expanded = !expanded">
      <template #summary><span class="flex-1">Review permissions</span><span>3 members</span></template>
      Members can read and comment on changes.
    </UiDisclosureRow>`
  })
} satisfies Meta<typeof UiDisclosureRow>

export default meta
type Story = StoryObj<typeof meta>

/** A compact row with details mounted on demand. */
export const Collapsed: Story = {}

/** Allow summary content to wrap at narrow widths. */
export const Expanded: Story = { args: { expanded: true, wrap: true } }
