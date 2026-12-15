import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiWordmark from './Wordmark.vue'

const meta = {
  title: 'Element/Wordmark',
  component: UiWordmark,
  render: args => ({
    components: { UiWordmark },
    setup: () => ({ args }),
    template: '<UiWordmark class="w-52" />'
  })
} satisfies Meta<typeof UiWordmark>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default Wordmark appearance. */
export const Default: Story = {}
