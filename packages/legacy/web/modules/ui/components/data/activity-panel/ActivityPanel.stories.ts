import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiActivityPanel from './ActivityPanel.vue'

const meta = {
  title: 'Data/ActivityPanel',
  component: UiActivityPanel,
  args: {
    title: 'Exports',
    empty: { title: 'No exports', description: 'Start an export to see progress.', icon: 'file' },
    items: [{ id: 'Report' }, { id: 'Notes' }],
    isRunning: (item: { id: string }) => item.id === 'Report',
    stopLabel: 'Stop export'
  },
  render: args => ({
    components: { UiActivityPanel },
    setup: () => ({ args }),
    template: `<div class="h-80 w-80">
      <UiActivityPanel v-bind="args">
        <template #summary="{ item }">{{ item.id }}</template>
        <template #default="{ open, running }">
          <p v-if="open" class="p-3">{{ running ? 'Preparing the file' : 'File saved' }}</p>
        </template>
      </UiActivityPanel>
    </div>`
  })
} satisfies Meta<typeof UiActivityPanel>

export default meta
type Story = StoryObj<typeof meta>

/** Inspect one item at a time. */
export const Default: Story = {}

/** Expand several rows, starting with the first running item. */
export const Multiple: Story = { args: { multiple: true } }

/** Show the panel after all completed items have been cleared. */
export const Empty: Story = { args: { items: [] } }
