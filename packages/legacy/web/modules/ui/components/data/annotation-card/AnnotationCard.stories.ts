import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiAnnotationCard from './AnnotationCard.vue'

const meta = {
  title: 'Data/AnnotationCard',
  component: UiAnnotationCard,
  args: { quote: 'Review the deployment steps.', comment: 'Check the first step', index: 0, multiple: false }
} satisfies Meta<typeof UiAnnotationCard>

export default meta
type Story = StoryObj<typeof meta>

/** Preview a comment with its selected passage. */
export const Default: Story = {}

/** Show the fallback title when the selection has no comment. */
export const WithoutComment: Story = { args: { comment: '' } }

/** Show numbering and truncation in a narrow card. */
export const Multiple: Story = {
  args: { multiple: true, index: 1 },
  decorators: [() => ({ template: '<div class="w-40"><story /></div>' })]
}
