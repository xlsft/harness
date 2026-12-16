import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiLoader from './Loader.vue'

const meta = {
  title: 'Feedback/Loader',
  component: UiLoader,
  parameters: { layout: 'fullscreen' }
} satisfies Meta<typeof UiLoader>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Loader appearance. */
export const Default: Story = {}

export const Inline: Story = {
  args: { variant: 'inline' },
  parameters: { layout: 'centered' }
}
