import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiSlider from './Slider.vue'

const meta = {
  title: 'Form/Slider',
  component: UiSlider,
  args: { label: 'Volume', min: 1, max: 100, modelValue: 30 },
  render: args => ({
    components: { UiSlider },
    setup: () => ({ args }),
    data: () => ({ value: args.modelValue }),
    template: '<UiSlider v-bind="args" v-model="value" />'
  })
} satisfies Meta<typeof UiSlider>

export default meta
type Story = StoryObj<typeof meta>

/** Adjust an integer with the pointer or keyboard. */
export const Default: Story = {}

/** Show a fixed value when no other choice is available. */
export const Fixed: Story = { args: { min: 30, max: 30 } }

/** Show a bounded number of marks on a large integer range. */
export const Ticks: Story = { args: { ticks: 16 } }
