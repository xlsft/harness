import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiGroupChip from './GroupChip.vue'

const meta = {
  title: 'Element/GroupChip',
  component: UiGroupChip,
  args: { name: 'Engineering' }
} satisfies Meta<typeof UiGroupChip>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default GroupChip appearance. */
export const Default: Story = {}

/** Preview the longname variant. */
export const LongName: Story = { args: { name: 'Systems and infrastructure engineering' } }
