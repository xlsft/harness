import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiButton from '../../element/button/Button.vue'
import UiEmpty from './Empty.vue'

const meta = {
  title: 'Feedback/Empty',
  component: UiEmpty,
  args: { title: 'Nothing matches.' }
} satisfies Meta<typeof UiEmpty>

export default meta
type Story = StoryObj<typeof meta>

/** Show a compact message inside a list. */
export const Default: Story = {}

/** Offer a next step when a collection is empty. */
export const Action: Story = {
  args: { title: 'No documents yet.', icon: 'page', description: 'Add your first document to get started.' },
  render: args => ({
    components: { UiButton, UiEmpty },
    setup: () => ({ args }),
    template: '<UiEmpty v-bind="args"><UiButton size="md">Add a document</UiButton></UiEmpty>'
  })
}
