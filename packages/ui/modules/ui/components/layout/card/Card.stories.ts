import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiButton from '../../element/button/Button.vue'
import UiCard from './Card.vue'

const meta = {
  title: 'Layout/Card',
  component: UiCard,
  render: args => ({
    components: { UiCard },
    setup: () => ({ args }),
    template: '<UiCard v-bind="args">Details for this step.</UiCard>'
  })
} satisfies Meta<typeof UiCard>

export default meta
type Story = StoryObj<typeof meta>

/** Content without a header or footer. */
export const Default: Story = {}

/** A long title wraps while the status stays visible. */
export const Pending: Story = {
  args: { title: 'Allow access to this workspace and its selected folders?', status: 'Waiting', icon: 'shield', tone: 'accent' }
}

/** Header, edge-to-edge content and actions in a separate footer. */
export const Sections: Story = {
  args: { title: 'Changes', variant: 'flush', tone: 'info' },
  render: args => ({
    components: { UiCard, UiButton },
    setup: () => ({ args }),
    template: `<UiCard v-bind="args">
      <template #header><span class="text-muted">Draft</span></template>
      <template #trailing><UiButton>Details</UiButton></template>
      <div class="bg-raised p-3">One file changed</div>
      <template #footer><div><UiButton variant="primary">Review</UiButton></div></template>
    </UiCard>`
  })
}
