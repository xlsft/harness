import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiButton from './Button.vue'

const meta = {
  title: 'Element/Button',
  component: UiButton,
  args: { size: 'md' },
  render: args => ({
    components: { UiButton },
    setup: () => ({ args }),
    template: '<UiButton v-bind="args">Save</UiButton>'
  })
} satisfies Meta<typeof UiButton>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Button appearance. */
export const Default: Story = {}

/** Preview the primary variant. */
export const Primary: Story = { args: { variant: 'primary' } }

/** Preview the danger variant. */
export const Danger: Story = { args: { tone: 'danger' } }

/** Preview the ghost variant. */
export const Ghost: Story = { args: { variant: 'ghost' } }
