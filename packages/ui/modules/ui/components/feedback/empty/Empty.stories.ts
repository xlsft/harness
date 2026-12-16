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

/** Keep the title and actions reachable in small split views. */
export const Panel: Story = {
  args: { variant: 'panel', title: 'No file open', description: 'Choose a file in the tree.', icon: 'folder' },
  render: args => ({
    components: { UiEmpty },
    setup: () => ({ args }),
    template: '<div class="flex h-24 w-56 border border-line"><UiEmpty v-bind="args" /></div>'
  })
}

/** Test a scrollable failure and its recovery action in a short split. */
export const PanelError: Story = {
  args: { variant: 'panel', tone: 'error', title: 'Unable to load this session. Check your connection and retry.' },
  render: args => ({
    components: { UiButton, UiEmpty },
    setup: () => ({ args }),
    template: '<div class="flex h-24 w-56 border border-line"><UiEmpty v-bind="args"><UiButton>Retry</UiButton></UiEmpty></div>'
  })
}
